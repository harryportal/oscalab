import unittest
from source_map import parse_objdump, parse_user_functions

LLVM = """
t.o:    file format mach-o 64-bit x86-64

0000000000000000 <__Z7computeiii>:
; _Z7computeiii():
; /tmp/x/experiment.cpp:1
       0:       pushq   %rbp
       1:       movq    %rsp, %rbp
; /tmp/x/experiment.cpp:2
       d:       movl    -0x4(%rbp), %eax
0000000000000030 <__Z5otheri>:
      30:       retq
"""
GNU = """
0000000000401106 <compute(int, int, int)>:
compute(int, int, int):
/tmp/oslab_1/experiment.cpp:1
  401106:\t55                   \tpush   rbp
  401107:\t48 89 e5             \tmov    rbp,rsp
/tmp/oslab_1/experiment.cpp:2 (discriminator 1)
  40110a:\t48 b8 01 02 03 04 05 \tmovabs rax,0x807060504030201
  401111:\t06 07 08 
  401114:\tc3                   \tret
0000000000401115 <main>:
  401115:\t55                   \tpush   rbp
"""
PROGRAM = """
0000000000201120 <main>:
; main():
; /tmp/oslab_ql_1/experiment.cpp:4
  201120: 55                           	push	rbp
  201121: 48 89 e5                     	mov	rbp, rsp
; /usr/include/c++/v1/cstdio:12
  201124: e8 17 00 00 00               	call	0x201140 <printf>
; /tmp/oslab_ql_1/experiment.cpp:5
  201129: 31 c0                        	xor	eax, eax
  20112b: c3                           	ret
0000000000201140 <printf>:
; /src/musl/printf.c:3
  201140: 55                           	push	rbp
"""


class SourceMapTests(unittest.TestCase):
    def test_user_functions_only(self):
        out = parse_user_functions(PROGRAM)
        self.assertEqual(sorted(out), [0x201120, 0x201121, 0x201124, 0x201129, 0x20112b])
        self.assertEqual(out[0x201124]['line'], None)
        self.assertEqual(out[0x201124]['text'], 'call 0x201140')
        self.assertEqual(out[0x201129]['line'], 5)
        self.assertEqual(out[0x201120]['text'], 'push rbp')
        self.assertEqual(out[0x201121]['bytes'], '48 89 e5')
        self.assertEqual(out[0x201120]['function'], 'main')
    def test_llvm_lines_and_offsets(self):
        out = parse_objdump(LLVM, '__Z7computeiii')
        self.assertEqual([(x['offset'], x['line']) for x in out], [(0, 1), (1, 1), (0xd, 2)])

    def test_gnu_bytes_wrapping_and_intel_text(self):
        out = parse_objdump(GNU, 'compute(int, int, int)')
        self.assertEqual(len(out), 4)
        self.assertEqual(out[0]['text'], 'push   rbp')
        self.assertEqual(out[2]['bytes'], '48 b8 01 02 03 04 05 06 07 08')
        self.assertEqual(out[2]['line'], 2)
        self.assertEqual(out[3]['offset'], 0x401114 - 0x401106)

    def test_unknown_symbol(self):
        self.assertEqual(parse_objdump(GNU, 'missing'), [])


if __name__ == '__main__':
    unittest.main()
