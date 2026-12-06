type Anchor = [RegExp, string];
type Example = { source: string; anchors: Anchor[] };

const EXAMPLES: Record<number, Example> = {
  4: { source: `pid = fork();
make_ready(pid);
while (has_work(pid)) {
    run_cpu_burst(pid);
    if (needs_io(pid)) wait_for_io(pid);
}
exit_process(pid);`, anchors: [[/^Created$/, "pid = fork"], [/^Scheduled$/, "run_cpu_burst"], [/^I\/O$/, "wait_for_io"], [/^Exit$/, "exit_process"]] },
  5: { source: `pid_t pid = fork();
if (pid == 0) {
    execve(program, args, env);
    _exit(1);
}
if (should_wait) waitpid(pid, &status, 0);
else continue_parent_work();`, anchors: [[/^fork$/, "pid_t pid = fork"], [/^exec$/, "execve("], [/^wait$/, "waitpid("], [/^Independent execution$/, "continue_parent_work"]] },
  6: { source: `restore_user_registers(process);
enter_user_mode();
run_user_instructions();
if (syscall_requested) trap_to_kernel();
if (timer_expired) interrupt_kernel();
return_to_user();`, anchors: [[/^Dispatch$/, "enter_user_mode"], [/^Execute$/, "run_user_instructions"], [/^System call$/, "trap_to_kernel"], [/^Timer interrupt$/, "interrupt_kernel"], [/^Resume$/, "return_to_user"]] },
  7: { source: `if (policy == SJF) sort_by_length(jobs);
for (Job &job : jobs) {
    clock += job.duration;
    job.turnaround = clock - job.arrival;
    finish(job);
}`, anchors: [[/^Finish /, "finish(job)"]] },
  8: { source: `while (!all_finished()) {
    Job &job = highest_priority_ready();
    int used = run(job, quantum[job.level]);
    job.remaining -= used;
    if (job.remaining > 0) demote(job);
}`, anchors: [[/^Run /, "int used = run"]] },
  9: { source: `for (int turn = 0; turn < 8; ++turn) {
    if (policy == LOTTERY) winner = draw_ticket();
    else winner = lowest_pass();
    run_one_tick(winner);
    winner.pass += winner.stride;
}`, anchors: [[/^Allocation /, "run_one_tick"]] },
  10: { source: `int load[2] = {0, 0};
for (Job job : jobs) {
    int core = private_queue ? 0 : least_loaded(load);
    enqueue(core, job);
    ++load[core];
}`, anchors: [[/^Initial queues$/, "int load"], [/^Assign job /, "enqueue(core"]] },
  13: { source: `Process &process = select_process();
unsigned virtual_address = address;
unsigned physical_address = process.base + virtual_address;`, anchors: [[/^Virtual address$/, "unsigned virtual_address"], [/^Translation$/, "unsigned physical_address"]] },
  14: { source: `void *region = mmap(nullptr, bytes, READ_WRITE, ANONYMOUS, -1, 0);
if (touch_pages) {
    for (int page = 0; page < pages; ++page)
        static_cast<char *>(region)[page * page_size] = 1;
}
munmap(region, bytes);`, anchors: [[/^Allocate$/, "mmap("], [/^Touch$/, "static_cast"], [/^Release$/, "munmap("]] },
  15: { source: `unsigned virtual_address = input;
if (virtual_address >= bound) protection_fault();
else physical_address = base + virtual_address;`, anchors: [[/^Virtual address$/, "unsigned virtual_address"], [/^Bounds check$/, "if (virtual_address"], [/^Relocate$/, "else physical_address"]] },
  16: { source: `Segment segment = select_segment(address);
unsigned offset = segment_offset(address);
if (offset >= segment.limit) protection_fault();
else physical_address = segment.base + offset;`, anchors: [[/^Select segment$/, "Segment segment"], [/^Check and translate$/, "if (offset"]] },
  17: { source: `Block *block = first_fit ? find_first(free_list, size)
                         : find_best(free_list, size);
if (!block) allocation_failed();
else split_and_allocate(*block, size);`, anchors: [[/^Free list$/, "Block *block"], [/^Allocation fails$/, "allocation_failed"], [/^Split block$/, "split_and_allocate"]] },
  18: { source: `unsigned vpn = address / page_size;
unsigned offset = address % page_size;
unsigned frame = page_table[vpn];
unsigned physical_address = frame * page_size + offset;`, anchors: [[/^Split address$/, "unsigned vpn"], [/^Page-table lookup$/, "unsigned frame"]] },
  19: { source: `TLB tlb(2);
for (unsigned page : references) {
    if (tlb.contains(page)) ++hits;
    else tlb.insert(page_table[page]);
}`, anchors: [[/^Initial TLB$/, "TLB tlb"], [/^Reference page /, "if (tlb.contains"]] },
  20: { source: `for (unsigned page : mapped_pages) {
    unsigned directory_index = page / entries_per_table;
    allocate_table_if_needed(directory_index);
    map_page(page);
}`, anchors: [[/^Map pages$/, "for (unsigned page"], [/^Allocate tables$/, "allocate_table_if_needed"]] },
  21: { source: `Entry entry = page_table[page];
if (!entry.present) {
    frame = page_in_from_disk(page);
    page_table[page] = present(frame);
    retry_instruction();
} else access(entry.frame);`, anchors: [[/^Lookup$/, "Entry entry"], [/^Page fault$/, "page_in_from_disk"], [/^Update and retry$/, "retry_instruction"], [/^Access$/, "else access"]] },
  22: { source: `for (Page page : references) {
    if (!frames.contains(page)) {
        if (frames.full()) evict(fifo_or_lru(frames));
        frames.load(page);
        ++faults;
    } else update_lru_if_enabled(page);
}`, anchors: [[/^Reference /, "if (!frames.contains"]] },
  23: { source: `for (Page page : references) {
    if (working_set.full()) {
        Page old = working_set.remove_oldest();
        if (global_policy) free_list.push(old);
    }
    working_set.add(page);
}`, anchors: [[/^Working set$/, "for (Page page"], [/^Reclaim oldest$/, "remove_oldest"], [/^Reference page /, "working_set.add"]] },
  26: { source: `int counter = initial;
int t1 = counter, t2 = counter;
counter = t1 + 1;
counter = t2 + 1;
// Serial order instead: each thread reads after the preceding store.
counter = counter + 1; // thread 1
counter = counter + 1; // thread 2`, anchors: [[/^Initial value$/, "int counter"], [/^Both load$/, "int t1"], [/^Both store$/, "counter = t2"], [/^Thread 1$/, "// thread 1"], [/^Thread 2$/, "// thread 2"]] },
  27: { source: `pthread_t thread;
pthread_create(&thread, nullptr, worker, nullptr);
if (joinable) pthread_join(thread, nullptr);
else pthread_detach(thread);`, anchors: [[/^Create thread$/, "pthread_create"], [/^Join$/, "pthread_join"], [/^Detach$/, "pthread_detach"]] },
  28: { source: `lock.acquire();
critical_section();
// A competing thread blocks or spins until the lock is free.
other_thread.try_acquire();
lock.release();`, anchors: [[/^Acquire$/, "lock.acquire"], [/^Contend$/, "other_thread.try_acquire"], [/^Release$/, "lock.release"]] },
  29: { source: `lock(queue_mutex);
queue.push(item);
unlock(queue_mutex);
lock(queue_mutex);
item = queue.pop();
unlock(queue_mutex);`, anchors: [[/^Enqueue$/, "queue.push"], [/^Dequeue$/, "queue.pop"]] },
  30: { source: `lock(mutex);
while (queue.empty()) {
    condition.wait(mutex);
}
consume(queue.front());
// Producer: enqueue under the mutex, then notify.
condition.notify_one();`, anchors: [[/^Check predicate$/, "while (queue.empty"], [/^Wait$/, "condition.wait"], [/^Spurious wake$/, "while (queue.empty"], [/^Producer notifies$/, "condition.notify_one"]] },
  31: { source: `Semaphore slots(permits);
for (int i = 0; i < permits; ++i) slots.wait();
slots.wait(); // waits if no permit remains
slots.post();`, anchors: [[/^Initialize$/, "Semaphore slots"], [/^Acquire /, "for (int i"], [/^Contend$/, "waits if no permit"], [/^Post$/, "slots.post"]] },
  32: { source: `// A and B deadlock if they acquire these locks in opposite order.
lock(first);
lock(second);
work();
unlock(second);
unlock(first);`, anchors: [[/^First locks$/, "lock(first)"], [/^Second locks$/, "lock(second)"]] },
  33: { source: `start_async_io(request_a);
if (blocking) wait_for_io(request_a);
process(request_b);
on_io_complete(request_a);`, anchors: [[/^Request A$/, "start_async_io"], [/^Request B$/, "process(request_b)"], [/^Completion$/, "on_io_complete"]] },
};

export function chapterExample(chapter: number, variant = 0): Example | null {
  if (chapter === 28 && variant === 1) return {
    source: `while (lock.test_and_set()) spin();\ncritical_section();\nother_thread.try_acquire();\nlock.clear();`,
    anchors: [[/^Acquire$/, "test_and_set"], [/^Contend$/, "other_thread.try_acquire"], [/^Release$/, "lock.clear"]],
  };
  if (chapter === 29 && variant === 1) return {
    source: `lock(tail_mutex);\nqueue.push(item);\nunlock(tail_mutex);\nlock(head_mutex);\nitem = queue.pop();\nunlock(head_mutex);`,
    anchors: EXAMPLES[29].anchors,
  };
  if (chapter === 30 && variant === 1) return {
    source: `lock(mutex);\nif (queue.empty()) {\n    condition.wait(mutex);\n}\nconsume(queue.front());`,
    anchors: [[/^Check predicate$/, "if (queue.empty"], [/^Wait$/, "condition.wait"], [/^Spurious wake$/, "if (queue.empty"]],
  };
  if (chapter === 32) return {
    source: `thread_a: lock(L1); lock(L2);\nthread_b: lock(${variant ? "L1" : "L2"}); lock(${variant ? "L2" : "L1"});`,
    anchors: [[/^First locks$/, "thread_a"], [/^Second locks$/, "thread_b"]],
  };
  return EXAMPLES[chapter] ?? null;
}

export function exampleSourceLine(example: Example, title: string): number | null {
  const anchor = example.anchors.find(([pattern]) => pattern.test(title));
  if (!anchor) return null;
  const index = example.source.split("\n").findIndex((line) => line.includes(anchor[1]));
  return index < 0 ? null : index + 1;
}