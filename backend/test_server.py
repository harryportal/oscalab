import unittest
from server import compile_trace, health

class HealthTests(unittest.TestCase):
    def test_health_reports_capabilities(self):
        result=health()
        self.assertTrue(result['ok'])
        self.assertIn(result['tracer'],('ptrace','unicorn'))
        self.assertIsInstance(result['standalone'],bool)

class TraceTests(unittest.TestCase):
    def test_real_execution(self):
        result=compile_trace('int compute(int a, int b, int c) { return a*b+c+10; }',3,7,5,'0')
        self.assertNotIn('error',result)
        self.assertGreater(len(result['trace']),3)
        self.assertEqual(int(result['trace'][-1]['registers']['rax'],16)&0xffffffff,36)
        self.assertTrue(any('imul' in x['instruction'] for x in result['assembly']))
    def test_optimization(self):
        result=compile_trace('int compute(int a, int b, int c) { return a+b+c; }',3,7,5,'2')
        self.assertNotIn('error',result)
        self.assertEqual(int(result['trace'][-1]['registers']['rax'],16)&0xffffffff,15)
    def test_compile_error(self):
        result=compile_trace('int compute(int a, int b, int c) { return missing; }',3,7,5,'0')
        self.assertEqual(result['error'],'Compilation failed')
    def test_reject_includes(self):
        with self.assertRaises(ValueError):
            compile_trace('#include <cstdlib>\nint compute(int a,int b,int c){return 1;}',1,2,3,'0')
if __name__=='__main__': unittest.main()

class StandaloneTests(unittest.TestCase):
    def test_standalone_main_and_pipeline(self):
        result = compile_trace('#include <cstdint>\nint main(){ volatile int x=4; return x+3; }',0,0,0,'0','program')
        self.assertTrue(result.get('trace'), result)
        self.assertEqual(result['mode'],'program')
        self.assertTrue(result['microarchitecture']['entries'])
        self.assertIn('not measured',result['microarchitecture']['model'])
