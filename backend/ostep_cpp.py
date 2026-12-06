"""Fixed native C++ programs used by the OSTEP host observations."""
import subprocess
import sys
import tempfile
import os
import resource
import signal
import shutil
from ostep_models import MODELS, model_source
from pathlib import Path


PROGRAMS = {
    4: ('''#include <iostream>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

int main() {
    int channel[2];
    if (pipe(channel) != 0) return 1;
    pid_t child = fork();
    if (child < 0) return 1;
    if (child == 0) {
        close(channel[0]);
        pid_t ids[] = {getpid(), getppid()};
        if (write(channel[1], ids, sizeof(ids)) != sizeof(ids)) _exit(1);
        close(channel[1]);
        _exit(0);
    }
    close(channel[1]);
    pid_t ids[2];
    ssize_t received = read(channel[0], ids, sizeof(ids));
    close(channel[0]);
    int status = 0;
    if (waitpid(child, &status, 0) != child) return 1;
    if (received != sizeof(ids) || !WIFEXITED(status)) return 1;
    std::cout << "Child started\\tPID " << ids[0] << ", parent PID " << ids[1] << ".\\n";
    std::cout << "Child exited\\tThe parent collected exit code " << WEXITSTATUS(status) << ".\\n";
}
''', ('pid_t child = fork();', 'waitpid(child, &status, 0)')),
}

PROGRAMS.update({
    5: (r'''#include <cstdlib>
#include <iostream>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc == 3) return std::atoi(argv[2]);
    if (argc != 2) return 1;
    pid_t child = fork();
    if (child < 0) return 1;
    if (child == 0) {
        execl(argv[0], argv[0], "--child", argv[1], static_cast<char *>(nullptr));
        _exit(127);
    }
    int status = 0;
    if (waitpid(child, &status, 0) != child || !WIFEXITED(status)) return 1;
    if (WEXITSTATUS(status) == 127) return 1;
    std::cout << "fork\tCreated child process " << child << " from process " << getpid() << ".\n";
    std::cout << "exec and wait\tChild replaced its program and exited with code " << WEXITSTATUS(status) << ".\n";
}
''', ('pid_t child = fork();', 'waitpid(child, &status, 0)')),
    14: (r'''#include <cstdlib>
#include <iostream>
#include <sys/mman.h>
#include <unistd.h>

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    int pages = std::atoi(argv[1]);
    long page_size = sysconf(_SC_PAGESIZE);
    if (page_size <= 0) return 1;
    size_t bytes = pages * static_cast<size_t>(page_size);
    void *region = mmap(nullptr, bytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
    if (region == MAP_FAILED) return 1;
    auto *memory = static_cast<unsigned char *>(region);
    for (int page = 0; page < pages; ++page) memory[page * page_size] = page + 1;
    if (munmap(region, bytes) != 0) return 1;
    std::cout << "Map memory\tAllocated an anonymous " << bytes << "-byte mapping (" << pages << " pages).\n";
    std::cout << "Touch pages\tWrote one byte to each of " << pages << " pages.\n";
    std::cout << "Unmap memory\tClosed the mapping. Physical frame placement is not observed.\n";
}
''', ('void *region = mmap(', 'memory[page * page_size]', 'if (munmap(')),
    27: (r'''#include <iostream>
#include <thread>
#include <unistd.h>

int main() {
    std::thread::id worker_id;
    std::thread worker([&] { worker_id = std::this_thread::get_id(); });
    worker.join();
    std::cout << "Thread started\tC++ thread ID " << worker_id << " ran inside process " << getpid() << ".\n";
    std::cout << "Thread joined\tThe parent waited for the thread to finish.\n";
}
''', ('std::thread worker(', 'worker.join();')),
    28: (r'''#include <cstdlib>
#include <iostream>
#include <mutex>
#include <thread>

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    int iterations = std::atoi(argv[1]) * 100;
    std::mutex lock;
    int counter = 0;
    auto increment = [&] {
        for (int i = 0; i < iterations; ++i) {
            std::lock_guard<std::mutex> guard(lock);
            ++counter;
        }
    };
    std::thread first(increment), second(increment);
    first.join();
    second.join();
    std::cout << "Lock critical section\tTwo threads each incremented " << iterations << " times under a mutex.\n";
    std::cout << "Final counter\tObserved " << counter << "; expected " << iterations * 2 << ".\n";
}
''', ('std::lock_guard<std::mutex> guard(lock);', '++counter;')),
    29: (r'''#include <cstdlib>
#include <iostream>
#include <mutex>
#include <queue>
#include <thread>

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    int count = std::atoi(argv[1]);
    std::queue<int> items;
    std::mutex lock;
    std::thread producer([&] {
        for (int i = 0; i < count; ++i) {
            std::lock_guard<std::mutex> guard(lock);
            items.push(i);
        }
    });
    producer.join();
    std::cout << "Enqueue\tA producer thread inserted " << count << " items into a mutex-protected queue.\n";
    std::cout << "Dequeue\tThe consumer received [";
    for (int i = 0; i < count; ++i) {
        std::lock_guard<std::mutex> guard(lock);
        if (items.empty()) return 1;
        if (i) std::cout << ", ";
        std::cout << items.front();
        items.pop();
    }
    std::cout << "].\n";
}
''', ('items.push(i);', 'items.pop();')),
    30: (r'''#include <chrono>
#include <condition_variable>
#include <iostream>
#include <mutex>
#include <thread>

int main() {
    std::mutex mutex;
    std::condition_variable condition;
    bool ready = false;
    bool awakened = false;
    std::thread worker([&] {
        std::unique_lock<std::mutex> lock(mutex);
        awakened = condition.wait_for(lock, std::chrono::seconds(3), [&] { return ready; });
    });
    {
        std::lock_guard<std::mutex> lock(mutex);
        ready = true;
    }
    condition.notify_one();
    worker.join();
    if (!awakened) return 1;
    std::cout << "Wait\tThe worker checked a shared predicate while holding the condition mutex.\n";
    std::cout << "Notify and join\tThe parent set the predicate, notified the worker and joined it.\n";
}
''', ('condition.wait_for(', 'condition.notify_one();')),
    31: (r'''#include <cstdlib>
#include <iostream>
#include <semaphore>

int main(int argc, char **argv) {
    if (argc != 2) return 1;
    int permits = std::atoi(argv[1]);
    std::counting_semaphore<8> semaphore(permits);
    for (int i = 0; i < permits; ++i) semaphore.acquire();
    bool extra = semaphore.try_acquire();
    if (extra) return 1;
    semaphore.release(permits);
    std::cout << "Acquire permits\tAcquired " << permits << " of " << permits << " available permits.\n";
    std::cout << "Try another\tNonblocking acquire returned " << std::boolalpha << extra << "; all permits were then released.\n";
}
''', ('semaphore.acquire();', 'semaphore.try_acquire();')),
})

HOST_CHAPTERS = tuple(PROGRAMS)


def source_example(chapter, mode='host'):
    if mode == 'model':
        return {'source': model_source(chapter), 'lines': []}
    if mode != 'host' or type(chapter) is not int or chapter not in PROGRAMS:
        raise ValueError('Host observation is unavailable for this chapter.')
    source, anchors = PROGRAMS[chapter]
    lines = source.splitlines()
    positions = [next((index for index, line in enumerate(lines, 1) if anchor in line), None) for anchor in anchors]
    if any(position is None for position in positions):
        raise RuntimeError('Host source mapping is unavailable.')
    return {'source': source, 'lines': positions}


def _limits():
    resource.setrlimit(resource.RLIMIT_CPU, (5, 5))
    resource.setrlimit(resource.RLIMIT_FSIZE, (1024 * 1024, 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def format_source(source):
    if not isinstance(source, str) or len(source) > 16000:
        raise ValueError('Source must be at most 16000 characters.')
    formatter = shutil.which('clang-format')
    if not formatter and sys.platform == 'darwin' and shutil.which('xcrun'):
        found = subprocess.run(['xcrun', '--find', 'clang-format'], capture_output=True, text=True, timeout=5)
        if found.returncode == 0:
            formatter = found.stdout.strip()
    if not formatter:
        raise RuntimeError('clang-format is not installed or available on PATH.')
    result = subprocess.run([formatter, '--style=LLVM'], input=source, capture_output=True, text=True, timeout=5)
    if result.returncode:
        raise RuntimeError(f'C++ formatting failed: {result.stderr[-1000:]}')
    return result.stdout


def observe(chapter, count, source=None, mode='host', variant=0):
    example = source_example(chapter, mode)
    if type(count) is not int or not 1 <= count <= 8:
        raise ValueError('Count must be between 1 and 8.')
    if type(variant) is not int or variant not in (0, 1):
        raise ValueError('Variant must be 0 or 1.')
    if source is not None and (not isinstance(source, str) or len(source) > 16000):
        raise ValueError('Source must be at most 16000 characters.')
    program = example['source'] if source is None else source
    original = program == example['source']
    with tempfile.TemporaryDirectory(prefix='oslab_ostep_') as directory:
        source_file = Path(directory) / 'experiment.cpp'
        binary = Path(directory) / 'experiment'
        source_file.write_text(program)
        build = subprocess.run(['clang++', '-std=c++20', '-pthread', str(source_file), '-o', str(binary)],
                               capture_output=True, text=True, timeout=30)
        if build.returncode:
            raise RuntimeError(f'C++ compilation failed: {build.stderr[-1000:]}')
        with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
            arguments = [str(binary), str(count)] + ([str(variant)] if mode == 'model' else [])
            process = subprocess.Popen(arguments, stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr,
                                       start_new_session=True, preexec_fn=_limits)
            timed_out = False
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                timed_out = True
            finally:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait()
            stdout.seek(0)
            stderr.seek(0)
            output_bytes = stdout.read(16385)
            truncated = len(output_bytes) > 16384
            output_text = output_bytes[:16384].decode(errors='replace')
            error_bytes = stderr.read(4097)
            error_text = error_bytes[:4096].decode(errors='replace')
            if len(error_bytes) > 4096:
                error_text += '\n[Standard error truncated at 4 KiB]'
    raw_output = output_text + ('\n[Output truncated at 16 KiB]' if truncated else '')

    def result(events, error=None):
        response = {'chapter': chapter, 'source': program, 'platform': sys.platform,
                    'stdout': raw_output, 'stderr': error_text,
                    'exitCode': None if timed_out else process.returncode, 'events': events}
        if error:
            response['error'] = error
        return response

    if timed_out:
        return result([], 'Program exceeded the eight-second time limit.')
    if process.returncode:
        return result([], f'Program exited with code {process.returncode}.')
    if mode == 'model' and not truncated:
        output = [line.split('\t', 2) for line in output_text.splitlines()]
        lines = program.splitlines()
        if output and all(len(event) == 3 and event[0].isdigit() and 1 <= int(event[0]) <= len(lines)
                          and 'EVENT(' in lines[int(event[0]) - 1] for event in output):
            return result([{'title': event[1], 'detail': event[2], 'sourceLine': int(event[0])} for event in output]
                          + ([{'title': 'Standard error', 'detail': error_text}] if error_text else []))
    if not original:
        return result([{'title': 'Program output', 'detail': raw_output or 'Program completed without output.'}]
                      + ([{'title': 'Standard error', 'detail': error_text}] if error_text else []))
    if mode == 'model' or truncated:
        return result([], 'C++ model returned invalid or excessive events.')
    output = [line.split('\t', 1) for line in output_text.splitlines()]
    if len(output) != len(example['lines']) or any(len(event) != 2 for event in output):
        return result([], 'Host observation returned invalid events.')
    return result([{'title': event[0], 'detail': event[1], 'sourceLine': line}
                   for event, line in zip(output, example['lines'])]
                  + ([{'title': 'Standard error', 'detail': error_text}] if error_text else []))