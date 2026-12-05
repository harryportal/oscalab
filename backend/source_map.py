"""Parse `objdump -d -l` output into per-instruction source lines and machine-code bytes.

Works with both LLVM objdump (macOS, `; /path/file.cpp:3`) and GNU objdump (Linux, `/path/file.cpp:3`).
"""
import re

SOURCE_LINE = re.compile(r'^;?\s*\S*experiment\.cpp:(\d+)')
INSTRUCTION = re.compile(r'^\s*([0-9a-f]+):\s*((?:[0-9a-f]{2} )+)?\s*(.*?)\s*$')
SYMBOL = re.compile(r'^[0-9a-f]+ <(.+)>:\s*$')


def parse_objdump(dump, symbol):
    """Return [{'offset', 'bytes', 'text', 'line'}] for `symbol`, offsets relative to its first byte."""
    out, inside, line, start = [], False, None, None
    for raw in dump.splitlines():
        header = SYMBOL.match(raw)
        if header:
            if inside:
                break
            inside = header.group(1) == symbol
            continue
        if not inside:
            continue
        src = SOURCE_LINE.match(raw)
        if src:
            line = int(src.group(1))
            continue
        m = INSTRUCTION.match(raw)
        if not m or not (m.group(2) or m.group(3)):
            continue
        address = int(m.group(1), 16)
        data = (m.group(2) or '').split()
        if not m.group(3) and out:
            out[-1]['bytes'] += data  # GNU objdump wraps long encodings onto a bytes-only line
            continue
        if start is None:
            start = address
        out.append({'offset': address - start, 'bytes': data, 'text': m.group(3), 'line': line})
    for item in out:
        item['bytes'] = ' '.join(item['bytes']) or None
    return out
