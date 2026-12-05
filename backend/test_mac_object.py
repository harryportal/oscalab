import subprocess
import tempfile
import unittest
from pathlib import Path
from mac_emulator import extract_macho_function


class MachOTests(unittest.TestCase):
    def compile(self, code):
        with tempfile.TemporaryDirectory() as tmp:
            src, obj = Path(tmp)/'a.cpp', Path(tmp)/'a.o'
            src.write_text(code)
            p = subprocess.run(['clang++', '-target', 'x86_64-apple-macos11.0', '-O1', '-c', str(src), '-o', str(obj)], capture_output=True, text=True)
            if p.returncode:
                self.skipTest(p.stderr)
            return obj.read_bytes()

    def test_extract_machine_code(self):
        code = extract_macho_function(self.compile('int compute(int a,int b,int c){return a*b+c+10;}'))
        self.assertTrue(code)
        self.assertEqual(code[-1], 0xc3)  # ret

    def test_reject_external_relocations(self):
        obj = self.compile('extern int other(int); int compute(int a,int b,int c){return other(a)+b+c;}')
        with self.assertRaisesRegex(ValueError, 'relocations'):
            extract_macho_function(obj)

    def test_reject_invalid_file(self):
        with self.assertRaises(ValueError):
            extract_macho_function(b'not macho')


if __name__ == '__main__':
    unittest.main()
