import unittest
import http.client
import shutil
import subprocess
import tempfile
import threading
from http.server import HTTPServer
from pathlib import Path
from server import compile_trace, health

class HealthTests(unittest.TestCase):
    def test_health_reports_capabilities(self):
        result=health()
        self.assertTrue(result['ok'])
        self.assertIn(result['tracer'],('ptrace','unicorn','unicorn+qiling'))
        self.assertIsInstance(result['standalone'],bool)

class OstepHostTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which('clang-format') or shutil.which('xcrun'), 'clang-format is not installed')
    def test_format_cpp_source(self):
        from ostep_cpp import format_source
        formatted = format_source('int main(){return 0;}\n')
        self.assertIn('int main() { return 0; }', formatted)

    def test_all_cpp_models_compile_and_run_all_inputs(self):
        from ostep_models import MODELS, model_source
        self.assertEqual(set(MODELS), set(range(4, 11)) | set(range(13, 24)) | set(range(26, 34)))
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'model.cpp'
            binary = Path(directory) / 'model'
            for chapter in MODELS:
                with self.subTest(chapter=chapter):
                    code = model_source(chapter)
                    source.write_text(code)
                    build = subprocess.run(['clang++', '-std=c++20', str(source), '-o', str(binary)], capture_output=True, text=True, timeout=30)
                    self.assertEqual(build.returncode, 0, build.stderr)
                    for count in range(1, 9):
                        for variant in (0, 1):
                            result = subprocess.run([str(binary), str(count), str(variant)], capture_output=True, text=True, timeout=3)
                            self.assertEqual(result.returncode, 0, result.stderr)
                            events = [line.split('\t', 2) for line in result.stdout.splitlines()]
                            self.assertTrue(events, f'chapter {chapter}, count {count}, variant {variant}')
                            for event in events:
                                self.assertEqual(len(event), 3)
                                self.assertIn('EVENT(', code.splitlines()[int(event[0]) - 1])

    def test_scheduling_cpp_model_runs_actual_algorithm(self):
        from ostep_cpp import observe
        fifo = observe(7, 8, mode='model', variant=0)
        sjf = observe(7, 8, mode='model', variant=1)
        self.assertEqual(fifo['events'][0]['title'], 'Finish A')
        self.assertEqual(sjf['events'][0]['title'], 'Finish B')
        for event in sjf['events']:
            self.assertIn('EVENT(', sjf['source'].splitlines()[event['sourceLine'] - 1])

    def test_edited_model_preserves_instrumented_event_lines(self):
        from ostep_cpp import observe, source_example
        source = source_example(7, 'model')['source'].replace('"A", count', '"A", count + 1')
        result = observe(7, 3, source, mode='model')
        self.assertIn('Completion 4', result['events'][0]['detail'])
        self.assertIn('EVENT(', source.splitlines()[result['events'][0]['sourceLine'] - 1])

    @unittest.skipUnless(shutil.which('clang-format') or shutil.which('xcrun'), 'clang-format is not installed')
    def test_formatted_model_still_runs_with_line_mappings(self):
        from ostep_cpp import format_source, observe, source_example
        source = format_source(source_example(7, 'model')['source'])
        result = observe(7, 3, source, mode='model')
        self.assertEqual(len(result['events']), 3)
        self.assertTrue(all('sourceLine' in event for event in result['events']))

    def test_event_loop_orders_blocking_and_async_work(self):
        from ostep_cpp import observe
        blocking = observe(33, 3, mode='model', variant=0)['events']
        event_loop = observe(33, 3, mode='model', variant=1)['events']
        self.assertEqual([event['title'] for event in blocking], ['Request A', 'Completion', 'Request B'])
        self.assertEqual([event['title'] for event in event_loop], ['Request A', 'Request B', 'Completion'])

    def test_edited_cpp_runs_and_does_not_claim_source_mapping(self):
        from ostep_cpp import observe
        source = '#include <iostream>\nint main() { std::cout << "edited result"; }\n'
        result = observe(4, 1, source)
        self.assertEqual(result['source'], source)
        self.assertEqual(result['events'][0]['detail'], 'edited result')
        self.assertNotIn('sourceLine', result['events'][0])

    def test_edited_cpp_output_and_error_are_reported(self):
        from ostep_cpp import observe
        source = '#include <iostream>\n#include <string>\nint main() { std::cout << std::string(20000, \'x\'); std::cerr << "warning"; }\n'
        result = observe(4, 1, source)
        self.assertIn('[Output truncated at 16 KiB]', result['events'][0]['detail'])
        self.assertEqual(result['events'][1]['title'], 'Standard error')
        self.assertEqual(result['events'][1]['detail'], 'warning')
        self.assertIn('[Output truncated at 16 KiB]', result['stdout'])
        self.assertEqual(result['stderr'], 'warning')
        self.assertEqual(result['exitCode'], 0)

    def test_nonzero_exit_preserves_both_output_streams(self):
        from ostep_cpp import observe
        source = '#include <iostream>\nint main() { std::cout << "before"; std::cerr << "failure"; return 7; }\n'
        result = observe(4, 1, source)
        self.assertEqual(result['stdout'], 'before')
        self.assertEqual(result['stderr'], 'failure')
        self.assertEqual(result['exitCode'], 7)
        self.assertIn('code 7', result['error'])

    def test_original_model_exposes_raw_output_and_events(self):
        from ostep_cpp import observe
        result = observe(7, 3, mode='model')
        self.assertIn('Finish A', result['stdout'])
        self.assertEqual(result['stderr'], '')
        self.assertEqual(result['events'][0]['title'], 'Finish A')
        self.assertEqual(result['exitCode'], 0)

    def test_original_host_exposes_raw_output_and_events(self):
        from ostep_cpp import observe
        result = observe(5, 3)
        self.assertIn('fork\tCreated child process', result['stdout'])
        self.assertIn('exec and wait\t', result['stdout'])
        self.assertEqual(result['events'][0]['title'], 'fork')
        self.assertEqual(result['exitCode'], 0)

    def test_timeout_preserves_partial_output(self):
        from ostep_cpp import observe
        source = '#include <iostream>\n#include <unistd.h>\nint main() { std::cout << "started" << std::flush; sleep(30); }\n'
        result = observe(4, 1, source)
        self.assertEqual(result['stdout'], 'started')
        self.assertIsNone(result['exitCode'])
        self.assertIn('time limit', result['error'])

    def test_native_cpp_process(self):
        from ostep_cpp import observe
        result = observe(4, 3)
        self.assertIn('#include <iostream>', result['source'])
        self.assertEqual([event['title'] for event in result['events']], ['Child started', 'Child exited'])
        self.assertIn('exit code 0', result['events'][1]['detail'])
        self.assertIn('fork()', result['source'].splitlines()[result['events'][0]['sourceLine'] - 1])

    def test_bounded_observations(self):
        from ostep_cpp import HOST_CHAPTERS, observe
        for chapter in HOST_CHAPTERS:
            with self.subTest(chapter=chapter):
                result = observe(chapter, 3)
                self.assertEqual(result['chapter'], chapter)
                self.assertTrue(result['events'])
                self.assertTrue(result['source'])
                self.assertIn('int main(', result['source'])
                for event in result['events']:
                    self.assertGreater(event['sourceLine'], 0)
                    self.assertLessEqual(event['sourceLine'], len(result['source'].splitlines()))
        self.assertIn('code 3', observe(5, 3)['events'][-1]['detail'])

    def test_rejects_unbounded_or_unknown_requests(self):
        from ostep_cpp import observe
        for chapter, count in [(4, 0), (4, 9), (4, True), (99, 3), ('4', 3)]:
            with self.subTest(chapter=chapter, count=count), self.assertRaises(ValueError):
                observe(chapter, count)

    def test_cpp_workload_inputs(self):
        from ostep_cpp import observe
        for count in (1, 8):
            with self.subTest(count=count):
                self.assertIn(f'code {count}', observe(5, count)['events'][-1]['detail'])
                self.assertIn(f'{count} pages', observe(14, count)['events'][1]['detail'])
                self.assertIn(f'Observed {count * 200}; expected {count * 200}', observe(28, count)['events'][-1]['detail'])
                self.assertIn(f'Acquired {count} of {count}', observe(31, count)['events'][0]['detail'])

    def test_rejects_nonlocal_or_nonjson_browser_requests(self):
        from server import Handler
        server = HTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            for headers, expected in [
                ({'Origin': 'https://example.com', 'Content-Type': 'application/json'}, 403),
                ({'Origin': 'http://localhost:5179', 'Content-Type': 'text/plain'}, 415),
                ({'Host': 'example.com:8799', 'Content-Type': 'application/json'}, 403),
                ({'Origin': 'http://localhost:5179', 'Content-Type': 'application/json'}, 400),
            ]:
                with self.subTest(headers=headers):
                    connection = http.client.HTTPConnection('127.0.0.1', server.server_port, timeout=3)
                    connection.request('POST', '/api/ostep', body='{"chapter":99}', headers=headers)
                    response = connection.getresponse()
                    self.assertEqual(response.status, expected)
                    response.read()
                    connection.close()
        finally:
            server.shutdown()
            thread.join()
            server.server_close()

class TraceTests(unittest.TestCase):
    def test_selected_standard_controls_function_compilation(self):
        source = 'static_assert(__cplusplus >= 202002L, "C++20 required");\nint compute(int a,int b,int c){return a+b+c;}'
        old = compile_trace(source, 1, 2, 3, '0', standard='17')
        new = compile_trace(source, 1, 2, 3, '0', standard='20')
        self.assertEqual(old.get('error'), 'Compilation failed')
        self.assertTrue(new.get('trace'), new)

    def test_invalid_standard_is_rejected(self):
        with self.assertRaises(ValueError):
            compile_trace('int compute(int a,int b,int c){return a;}', 1, 2, 3, '0', standard='invalid')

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
    @unittest.skipUnless(__import__('platform').system() == 'Darwin', 'Qiling backend runs on macOS')
    def test_program_captures_vector_register_values(self):
        import struct
        source = ('#include <xmmintrin.h>\n'
                  'int main(){volatile float v=2.0f; __m128 a=_mm_set1_ps(v); '
                  '__m128 b=_mm_add_ps(a,a); float x; _mm_store_ss(&x,b); return x>3.0f ? 0 : 1;}')
        result = compile_trace(source, 0, 0, 0, '1', 'program')
        self.assertNotIn('error', result)
        trace = result['trace']
        index = next(index for index, frame in enumerate(trace) if frame['instruction'].startswith('addss xmm0, xmm0'))
        before = int(trace[index]['vectors']['ymm0'], 16) & 0xffffffff
        after = int(trace[index + 1]['vectors']['ymm0'], 16) & 0xffffffff
        self.assertEqual(struct.unpack('<f', before.to_bytes(4, 'little'))[0], 2.0)
        self.assertEqual(struct.unpack('<f', after.to_bytes(4, 'little'))[0], 4.0)

    @unittest.skipUnless(__import__('platform').system() == 'Darwin', 'Qiling backend runs on macOS')
    def test_selected_standard_controls_program_compilation(self):
        source = 'static_assert(__cplusplus >= 202002L, "C++20 required");\nint main(){return 0;}'
        old = compile_trace(source, 0, 0, 0, '0', 'program', '17')
        new = compile_trace(source, 0, 0, 0, '0', 'program', '20')
        self.assertEqual(old.get('error'), 'Compilation failed')
        self.assertTrue(new.get('trace'), new)

    def test_standalone_main_and_pipeline(self):
        result = compile_trace('#include <cstdint>\nint main(){ volatile int x=4; return x+3; }',0,0,0,'0','program')
        self.assertTrue(result.get('trace'), result)
        self.assertEqual(result['mode'],'program')
        self.assertTrue(result['microarchitecture']['entries'])
        self.assertIn('not measured',result['microarchitecture']['model'])

    @unittest.skipUnless(__import__('platform').system() == 'Darwin', 'Qiling backend runs on macOS')
    def test_program_output_and_helper(self):
        result = compile_trace(
            '#include <cstdio>\nint square(int x){return x*x;}\n'
            'int main(){int sum=0; for(int i=1;i<=4;i++) sum+=square(i); '
            'printf("sum=%d\\n",sum); return sum;}', 0, 0, 0, '0', 'program')
        self.assertNotIn('error', result)
        self.assertEqual(result['stdout'], 'sum=30\n')
        self.assertEqual(result['exitCode'], 30)
        self.assertGreater(len(result['trace']), 20)
        self.assertTrue(any(item['line'] == 2 for item in result['assembly']))
        self.assertTrue(any(item['line'] == 3 for item in result['assembly']))
