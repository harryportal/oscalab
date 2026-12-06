"""Run a whole C++ program (with main) on macOS: zig builds a static x86-64 Linux ELF, Qiling emulates it.

Qiling provides the Linux loader, libc start-up and system calls that bare Unicorn lacks. Only instructions
from functions compiled out of the user's file are traced; libc/libc++ code runs untraced.
"""
import importlib.util
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from source_map import parse_user_functions

REGISTERS = ('rax', 'rbx', 'rcx', 'rdx', 'rdi', 'rsi', 'rsp', 'rbp', 'rip', 'eflags')
STACK_WINDOW = 128
RUN_TIMEOUT_US = 5_000_000
COMPILE_TIMEOUT_S = 600


def available():
    return all(importlib.util.find_spec(m) for m in ('qiling', 'ziglang'))


class _Stream:
    """Minimal file object Qiling can use for the guest's stdin/stdout/stderr."""

    def __init__(self, fd):
        self.fd, self.data = fd, bytearray()

    def write(self, data):
        self.data += data if isinstance(data, (bytes, bytearray)) else str(data).encode()
        return len(data)

    def read(self, size=-1):
        return b''

    def fileno(self):
        return self.fd

    def flush(self):
        pass

    def isatty(self):
        return False

    def close(self):
        pass


def _compile(cpp, exe, optimization, standard):
    cmd = [sys.executable, '-m', 'ziglang', 'c++', '-target', 'x86_64-linux-musl', '-static',
           f'-std=c++{standard}', '-g', f'-O{optimization}', '-fno-inline', '-fno-stack-protector',
           '-fno-sanitize=all', str(cpp), '-o', str(exe)]
    return subprocess.run(cmd, capture_output=True, text=True, timeout=COMPILE_TIMEOUT_S, cwd=cpp.parent)


def _ranges(addresses):
    """Contiguous [begin, end] address ranges for per-range Unicorn hooks (fast: no hook on libc code)."""
    out = []
    for addr in sorted(addresses):
        if out and addr - out[-1][1] <= 16:
            out[-1][1] = addr
        else:
            out.append([addr, addr])
    return out


def run_program(source, optimization, max_steps=600, standard='20'):
    if not available():
        return {'error': 'Whole-program emulation needs Qiling and Zig',
                'diagnostics': 'Install with: python -m pip install -r backend/requirements-macos.txt'}
    from qiling import Qiling
    from qiling.const import QL_VERBOSE
    from unicorn.x86_const import UC_X86_REG_YMM0

    with tempfile.TemporaryDirectory(prefix='oslab_ql_') as tmp:
        root = Path(tmp)
        cpp, exe = root / 'experiment.cpp', root / 'experiment'
        cpp.write_text(source + '\n')
        build = _compile(cpp, exe, optimization, standard)
        if build.returncode:
            return {'error': 'Compilation failed', 'diagnostics': build.stderr[-5000:]}

        dump = subprocess.run(['objdump', '-d', '-l', '-C', '-M', 'intel', str(exe)],
                              capture_output=True, text=True, timeout=30).stdout
        user = parse_user_functions(dump)
        if not user:
            return {'error': 'Could not locate your functions in the binary',
                    'diagnostics': 'Ensure main() is defined and not removed by optimization.'}

        ql = Qiling([str(exe)], str(root), verbose=QL_VERBOSE.DISABLED)
        stdout, stderr = _Stream(1), _Stream(2)
        ql.os.stdin, ql.os.stdout, ql.os.stderr = _Stream(0), stdout, stderr
        # Static-PIE binaries are relocated by the loader; plain static ELFs keep objdump's addresses.
        is_pie = exe.read_bytes()[16] == 3
        base = ql.loader.load_address if is_pie else 0
        live = {base + addr: item for addr, item in user.items()}

        trace = []
        capture_vectors = any(re.search(r'\b[xyz]mm\d+\b', item['text'], re.IGNORECASE) for item in user.values())

        def snapshot(rip, text):
            regs = {r: hex(ql.arch.regs.read(r)) for r in REGISTERS}
            rsp = ql.arch.regs.read('rsp')
            start = (rsp - 64) & ~0xF
            try:
                memory = {'base': hex(start), 'bytes': bytes(ql.mem.read(start, STACK_WINDOW)).hex()}
            except Exception:
                memory = None
            frame = {'step': len(trace), 'rip': hex(rip), 'instruction': text, 'registers': regs, 'memory': memory}
            if capture_vectors:
                frame['vectors'] = {f'ymm{index}': f'0x{ql.arch.regs.read(UC_X86_REG_YMM0 + index):064x}'
                                    for index in range(16)}
            return frame

        def on_code(ql, address, size):
            item = live.get(address)
            if item is None:
                return
            if len(trace) >= max_steps:
                ql.emu_stop()
                return
            trace.append(snapshot(address, item['text']))

        for begin, end in _ranges(live):
            ql.hook_code(on_code, begin=begin, end=end)
        error = None
        try:
            ql.run(timeout=RUN_TIMEOUT_US)
        except Exception as exc:  # guest faults surface as Unicorn/Qiling exceptions
            error = f'{type(exc).__name__}: {exc}'
        if trace:
            trace.append(snapshot(ql.arch.regs.read('rip'), '[after final step]'))

        assembly = [{'address': hex(addr), 'instruction': item['text'], 'bytes': item['bytes'],
                     'line': item['line']} for addr, item in sorted(live.items())]
        output = (stdout.data + stderr.data).decode(errors='replace')
        exit_code = getattr(ql.os, 'exit_code', None)
        notes = [build.stderr[-2000:].strip()]
        if output:
            notes.append('Program output:\n' + output[-3000:])
        if exit_code is not None:
            notes.append(f'Exit code: {exit_code}')
        if error:
            notes.append(f'Emulation stopped: {error}')
        if not trace:
            return {'error': 'No user instructions executed', 'assembly': assembly,
                    'diagnostics': '\n\n'.join(n for n in notes if n)}
        return {'assembly': assembly, 'trace': trace, 'diagnostics': '\n\n'.join(n for n in notes if n),
                'truncated': len(trace) > max_steps, 'compiler': 'zig c++ (clang, musl, static)',
                'optimization': optimization, 'mode': 'program', 'target': 'main',
                'stdout': output, 'exitCode': exit_code,
                'executionBackend': 'Static x86-64 Linux ELF + Qiling emulator (macOS)',
                'executionNote': 'Real machine code executed with emulated Linux system calls; no CPU timing.'}
