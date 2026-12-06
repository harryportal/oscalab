"""Emulate a constrained Clang-compiled x86-64 Mach-O function with Unicorn.

Uses the actual __text bytes from a relocatable Mach-O object; no Keystone.
This is NOT a sandbox and does not implement an OS or dynamic linker.
"""
import struct
import subprocess
import tempfile
from pathlib import Path

from source_map import parse_objdump

STACK_WINDOW = 128


def stack_window(rsp, stack_base, stack_size):
    """16-byte aligned window around RSP; covers the red zone used by leaf functions."""
    start = max(stack_base, (rsp - 64) & ~0xF)
    return start, min(STACK_WINDOW, stack_base + stack_size - start)


def extract_macho_function(blob, symbol='_Z7computeiii'):
    """Return the function's actual machine bytes from a 64-bit Mach-O object.

    Reject relocations inside the function: without a linker those bytes cannot
    be executed faithfully. Also reject unsupported or malformed object layouts.
    """
    if len(blob) < 32 or blob[:4] != b'\xcf\xfa\xed\xfe':
        raise ValueError('Expected a 64-bit little-endian Mach-O object')
    magic, cpu, subtype, filetype, ncmds, sizeofcmds, flags, reserved = struct.unpack_from('<8I', blob)
    if cpu != 0x01000007 or filetype != 1:
        raise ValueError('Expected an x86-64 relocatable Mach-O object')
    sections = []
    symtab = None
    cursor = 32
    for _ in range(ncmds):
        if cursor + 8 > len(blob):
            raise ValueError('Malformed Mach-O load commands')
        cmd, size = struct.unpack_from('<II', blob, cursor)
        if size < 8 or cursor + size > len(blob):
            raise ValueError('Malformed Mach-O load command size')
        if cmd == 0x19:  # LC_SEGMENT_64
            if size < 72:
                raise ValueError('Malformed Mach-O segment')
            count = struct.unpack_from('<I', blob, cursor + 64)[0]
            for i in range(count):
                off = cursor + 72 + i * 80
                if off + 80 > cursor + size:
                    raise ValueError('Malformed Mach-O section')
                sectname = blob[off:off+16].split(b'\0')[0]
                segname = blob[off+16:off+32].split(b'\0')[0]
                addr, length, dataoff, align, reloff, nreloc = struct.unpack_from('<QQIIII', blob, off+32)
                sections.append((sectname, segname, addr, length, dataoff, reloff, nreloc))
        elif cmd == 0x2:  # LC_SYMTAB
            if size < 24:
                raise ValueError('Malformed Mach-O symbol table')
            symtab = struct.unpack_from('<IIII', blob, cursor + 8)
        cursor += size
    target_section = next(((i+1, s) for i, s in enumerate(sections) if s[0] == b'__text' and s[1] == b'__TEXT'), None)
    if target_section is None or symtab is None:
        raise ValueError('Missing __TEXT,__text section or symbol table')
    section_index, sec = target_section
    _, _, base, length, dataoff, reloff, nreloc = sec
    symoff, nsyms, stroff, strsize = symtab
    if dataoff + length > len(blob) or stroff + strsize > len(blob) or symoff + nsyms*16 > len(blob):
        raise ValueError('Truncated Mach-O object')
    strings = blob[stroff:stroff+strsize]
    symbols = []
    for i in range(nsyms):
        strx, typ, sect, desc, value = struct.unpack_from('<IBBHQ', blob, symoff+i*16)
        if strx >= len(strings):
            continue
        name = strings[strx:].split(b'\0', 1)[0].decode('utf-8', 'replace')
        if sect == section_index and (typ & 0x0e) == 0x0e:
            symbols.append((name, value))
    # Mach-O prepends one underscore to the C++ mangled symbol.
    matches = [value for name, value in symbols if name in ('_' + symbol, symbol)]
    if len(matches) != 1:
        raise ValueError('Could not locate compute(int,int,int) in object symbols')
    start = matches[0] - base
    next_offsets = [v-base for _, v in symbols if v > matches[0]]
    end = min(next_offsets, default=length)
    if not (0 <= start < end <= length):
        raise ValueError('Invalid function boundaries')
    if reloff + nreloc*8 > len(blob):
        raise ValueError('Truncated Mach-O relocations')
    for i in range(nreloc):
        raw = struct.unpack_from('<I', blob, reloff + i*8)[0]
        if raw & 0x80000000:
            raise ValueError('Scattered relocations are unsupported')
        if start <= raw < end:
            raise ValueError('Function contains unresolved relocations (calls/globals are unsupported)')
    return bytes(blob[dataoff+start:dataoff+end])


def emulate_function(source, a, b, c, optimization, max_steps=600, standard='20'):
    try:
        from unicorn import Uc, UC_ARCH_X86, UC_MODE_64, UcError
        from unicorn.x86_const import (UC_X86_REG_RAX, UC_X86_REG_RBX, UC_X86_REG_RCX,
            UC_X86_REG_RDX, UC_X86_REG_RDI, UC_X86_REG_RSI, UC_X86_REG_RSP,
            UC_X86_REG_RBP, UC_X86_REG_RIP, UC_X86_REG_EFLAGS)
        from capstone import Cs, CS_ARCH_X86, CS_MODE_64
    except ImportError as exc:
        return {'error': 'macOS emulator dependencies missing',
                'diagnostics': f'{exc}. Install with: python -m pip install -r backend/requirements-macos.txt'}

    with tempfile.TemporaryDirectory(prefix='oslab_mac_') as tmp:
        cpp = Path(tmp) / 'experiment.cpp'
        obj = Path(tmp) / 'experiment.o'
        cpp.write_text(source)
        cmd = ['clang++', '-target', 'x86_64-apple-macos11.0', f'-std=c++{standard}',
               f'-O{optimization}', '-g', '-c', '-fno-stack-protector', '-fno-exceptions',
               '-fno-rtti', '-fno-inline', str(cpp), '-o', str(obj)]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=8)
        if result.returncode:
            return {'error': 'Compilation failed', 'diagnostics': result.stderr[-5000:]}
        try:
            code = extract_macho_function(obj.read_bytes())
        except ValueError as exc:
            return {'error': 'Unsupported compiled function', 'diagnostics': str(exc)}
        if len(code) > 0x10000:
            return {'error': 'Compiled function too large'}
        code_base, stack_base, stack_size, sentinel = 0x100000, 0x200000, 0x20000, 0x300000
        uc = Uc(UC_ARCH_X86, UC_MODE_64)
        uc.mem_map(code_base, 0x10000)
        uc.mem_map(stack_base, stack_size)
        uc.mem_map(sentinel, 0x1000)
        uc.mem_write(code_base, code)
        sp = stack_base + stack_size - 0x100
        uc.mem_write(sp, sentinel.to_bytes(8, 'little'))
        uc.reg_write(UC_X86_REG_RSP, sp)
        for reg, value in ((UC_X86_REG_RDI, a), (UC_X86_REG_RSI, b), (UC_X86_REG_RDX, c)):
            uc.reg_write(reg, value & 0xffffffffffffffff)
        uc.reg_write(UC_X86_REG_RIP, code_base)
        cs = Cs(CS_ARCH_X86, CS_MODE_64)
        instructions = list(cs.disasm(code, code_base))
        decoded = {i.address: f'{i.mnemonic} {i.op_str}'.strip() for i in instructions}
        lines = {}
        try:
            dump = subprocess.run(['objdump', '-d', '-l', '--no-show-raw-insn', str(obj)],
                                  capture_output=True, text=True, timeout=5).stdout
            lines = {code_base + x['offset']: x['line'] for x in parse_objdump(dump, '__Z7computeiii')}
        except (OSError, subprocess.SubprocessError):
            pass  # Source mapping is optional; the trace is still valid without it.
        # A function-only emulator has no OS/runtime. Reject instructions that
        # escape the supported execution model before running any user code.
        forbidden = {'call', 'syscall', 'sysenter', 'int', 'int3', 'iret',
                     'iretq', 'hlt', 'in', 'out', 'wrmsr', 'rdmsr'}
        if any(i.mnemonic in forbidden for i in instructions):
            return {'error': 'Unsupported instruction in compiled function',
                    'diagnostics': 'Calls, system instructions, and interrupts need a full runtime.'}
        assembly = [{'address': hex(i.address), 'instruction': decoded[i.address], 'bytes': i.bytes.hex(' '),
                     'line': lines.get(i.address)} for i in instructions]
        regs = {'rax': UC_X86_REG_RAX, 'rbx': UC_X86_REG_RBX, 'rcx': UC_X86_REG_RCX,
                'rdx': UC_X86_REG_RDX, 'rdi': UC_X86_REG_RDI, 'rsi': UC_X86_REG_RSI,
                'rsp': UC_X86_REG_RSP, 'rbp': UC_X86_REG_RBP, 'rip': UC_X86_REG_RIP,
                'eflags': UC_X86_REG_EFLAGS}
        trace = []
        completed = False

        def snapshot(step, rip, instruction):
            start, size = stack_window(uc.reg_read(UC_X86_REG_RSP), stack_base, stack_size)
            memory = {'base': hex(start), 'bytes': bytes(uc.mem_read(start, size)).hex()} if size > 0 else None
            return {'step': step, 'rip': hex(rip), 'instruction': instruction,
                    'registers': {k: hex(uc.reg_read(v)) for k, v in regs.items()}, 'memory': memory}
        for step in range(max_steps):
            rip = uc.reg_read(UC_X86_REG_RIP)
            if rip == sentinel:
                completed = True
                break
            if rip not in decoded:
                return {'error': 'Execution left the compiled function',
                        'diagnostics': f'RIP={hex(rip)}; only self-contained functions are supported.'}
            trace.append(snapshot(step, rip, decoded[rip]))
            try:
                uc.emu_start(rip, sentinel, count=1)
            except UcError as exc:
                return {'error': 'Emulation stopped', 'diagnostics': str(exc)}
        if uc.reg_read(UC_X86_REG_RIP) == sentinel:
            completed = True
        trace.append(snapshot(len(trace), uc.reg_read(UC_X86_REG_RIP), '[after final step]'))
        return {'assembly': assembly, 'trace': trace, 'diagnostics': result.stderr[-2000:],
                'truncated': not completed, 'compiler': 'clang++', 'optimization': optimization,
                'mode': 'function', 'target': 'compute(int, int, int)',
                'executionBackend': 'Clang Mach-O + Unicorn x86-64 emulator (macOS)',
                'executionNote': 'Actual Clang-generated machine bytes executed in Unicorn; no physical CPU timing.'}
