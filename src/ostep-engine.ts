export type Chapter = {
  number: number;
  title: string;
  group: "CPU virtualization" | "Memory virtualization" | "Concurrency";
  input: string;
  choices: [string, string];
  host?: boolean;
};

export type ScenarioEvent = { title: string; detail: string; state: string; sourceLine?: number };

export function scenarioSource(source: string, chapter: number): string {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`    case ${chapter}:`));
  if (start < 0) return "";
  let end = start + 1;
  while (end < lines.length && !/^    case \d+:/.test(lines[end]) && lines[end] !== "  }") end++;
  return lines.slice(start, end).join("\n");
}

export function scenarioSourceLine(source: string, title: string): number | null {
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const start = lines[index].indexOf("emit(");
    if (start < 0) continue;
    const expression = lines[index].slice(start + 5).split(",")[0];
    const strings = expression.matchAll(/(["'`])([^"'`]+)\1/g);
    for (const match of strings) {
      const prefix = match[2].split("${")[0];
      if (prefix && (match[1] === "`" ? title.startsWith(prefix) : title === prefix)) return index + 1;
    }
  }
  return null;
}

export const CHAPTERS: Chapter[] = [
  { number: 4, title: "The abstraction: The process", group: "CPU virtualization", input: "CPU bursts", choices: ["CPU-bound", "I/O-bound"], host: true },
  { number: 5, title: "Interlude: Process API", group: "CPU virtualization", input: "Child exit code", choices: ["Wait for child", "Run independently"], host: true },
  { number: 6, title: "Mechanism: Limited direct execution", group: "CPU virtualization", input: "User instructions", choices: ["System call", "Timer interrupt"] },
  { number: 7, title: "Scheduling: Introduction", group: "CPU virtualization", input: "First job length", choices: ["FIFO", "Shortest job first"] },
  { number: 8, title: "Scheduling: The multi-level feedback queue", group: "CPU virtualization", input: "Long job length", choices: ["Quantum 1", "Quantum 2"] },
  { number: 9, title: "Scheduling: Proportional share", group: "CPU virtualization", input: "Tickets for A", choices: ["Lottery", "Stride"] },
  { number: 10, title: "Multiprocessor scheduling", group: "CPU virtualization", input: "Jobs", choices: ["Shared queue", "Private queues"] },
  { number: 13, title: "The abstraction: Address spaces", group: "Memory virtualization", input: "Address (× 16)", choices: ["Process A", "Process B"] },
  { number: 14, title: "Interlude: Memory API", group: "Memory virtualization", input: "Pages", choices: ["Allocate and touch", "Allocate only"], host: true },
  { number: 15, title: "Mechanism: Address translation", group: "Memory virtualization", input: "Virtual address (× 16)", choices: ["Base 1000", "Base 2000"] },
  { number: 16, title: "Segmentation", group: "Memory virtualization", input: "Offset (× 16)", choices: ["Code segment", "Heap segment"] },
  { number: 17, title: "Free-space management", group: "Memory virtualization", input: "Request size", choices: ["First fit", "Best fit"] },
  { number: 18, title: "Paging: Introduction", group: "Memory virtualization", input: "Virtual address (× 7)", choices: ["Mapping A", "Mapping B"] },
  { number: 19, title: "Paging: Faster translations (TLBs)", group: "Memory virtualization", input: "References", choices: ["Repeated pages", "Distinct pages"] },
  { number: 20, title: "Paging: Smaller tables", group: "Memory virtualization", input: "Mapped pages", choices: ["Contiguous", "Spread out"] },
  { number: 21, title: "Beyond physical memory: Mechanisms", group: "Memory virtualization", input: "Requested page", choices: ["Resident", "On disk"] },
  { number: 22, title: "Beyond physical memory: Policies", group: "Memory virtualization", input: "Available frames", choices: ["FIFO", "LRU"] },
  { number: 23, title: "The VAX/VMS virtual memory system", group: "Memory virtualization", input: "Working-set pages", choices: ["Local reclaim", "Global free list"] },
  { number: 26, title: "Concurrency: An introduction", group: "Concurrency", input: "Starting counter", choices: ["Interleaved", "Serial"] },
  { number: 27, title: "Interlude: Thread API", group: "Concurrency", input: "Work units", choices: ["Join", "Detached"], host: true },
  { number: 28, title: "Locks", group: "Concurrency", input: "Iterations (× 100)", choices: ["Blocking mutex", "Spin lock"], host: true },
  { number: 29, title: "Lock-based concurrent data structures", group: "Concurrency", input: "Queue items", choices: ["Single lock", "Separate locks"], host: true },
  { number: 30, title: "Condition variables", group: "Concurrency", input: "Work units", choices: ["While predicate", "If predicate"], host: true },
  { number: 31, title: "Semaphores", group: "Concurrency", input: "Available permits", choices: ["Counting", "Binary"] , host: true },
  { number: 32, title: "Common concurrency problems", group: "Concurrency", input: "Work units", choices: ["Opposite lock order", "Consistent lock order"] },
  { number: 33, title: "Event-based concurrency", group: "Concurrency", input: "I/O wait ticks", choices: ["Blocking", "Event loop"] },
];

export function runScenario(chapter: number, variant: number, count: number): ScenarioEvent[] {
  if (!CHAPTERS.some((item) => item.number === chapter) || !Number.isInteger(count) || count < 1 || count > 8 || ![0, 1].includes(variant)) {
    throw new Error("Invalid chapter or scenario input.");
  }
  const events: ScenarioEvent[] = [];
  const emit = (title: string, detail: string, state: string) => events.push({ title, detail, state });
  switch (chapter) {
    case 4: {
      emit("Created", "The OS creates a process and its address space.", "new → ready");
      for (let index = 1; index <= count; index++) {
        emit("Scheduled", `CPU burst ${index} runs.`, "ready → running");
        if (variant === 1 && index < count) emit("I/O", "The process waits for I/O, then becomes runnable.", "running → blocked → ready");
      }
      emit("Exit", "The process finishes and the OS collects its status.", "running → exited");
      break;
    }
    case 5:
      emit("fork", "The parent creates a child with a separate address space.", "parent + child");
      emit("exec", "The child replaces its program image; its process identity remains.", "child → new program");
      emit(variant ? "Independent execution" : "wait", variant ? "Parent and child can proceed independently." : "The parent waits for the child's exit status.", `example status ${count}`);
      break;
    case 6:
      emit("Dispatch", "The kernel restores process state and enters user mode.", "kernel → user");
      emit("Execute", `The process runs ${count} user instructions.`, "user mode");
      emit(variant ? "Timer interrupt" : "System call", variant ? "A timer interrupt returns control to the kernel." : "A system call traps into the kernel for a privileged operation.", "user → kernel");
      emit("Resume", "The kernel returns to a process in user mode.", "kernel → user");
      break;
    case 7: {
      const jobs = [{ id: "A", time: count }, { id: "B", time: 3 }, { id: "C", time: 5 }];
      if (variant) jobs.sort((first, second) => first.time - second.time);
      let elapsed = 0;
      let total = 0;
      for (const job of jobs) {
        elapsed += job.time;
        total += elapsed;
        emit(`Finish ${job.id}`, `Job ${job.id} runs for ${job.time} ticks; all jobs arrived at 0.`, `completion ${elapsed} · average turnaround ${(total / (events.length + 1)).toFixed(1)}`);
      }
      break;
    }
    case 8: {
      const jobs = [{ id: "A", left: count + 2, level: 0 }, { id: "B", left: 3, level: 0 }];
      let clock = 0;
      const quantum = variant + 1;
      while (jobs.some((job) => job.left > 0)) {
        const job = jobs.filter((item) => item.left > 0).sort((first, second) => first.level - second.level)[0];
        const used = Math.min(job.left, quantum * (job.level + 1));
        job.left -= used;
        clock += used;
        emit(`Run ${job.id}`, `Priority ${job.level}, quantum ${quantum * (job.level + 1)}; used ${used} ticks.`, `t=${clock} · ${job.left} ticks left`);
        if (job.left) job.level = Math.min(1, job.level + 1);
      }
      break;
    }
    case 9: {
      let passA = 0, passB = 0, winsA = 0, winsB = 0, seed = 42;
      for (let turn = 0; turn < 8; turn++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const ticket = seed % (count + 4);
        const a = variant ? passA <= passB : ticket < count;
        if (a) { winsA++; passA += 100 / count; } else { winsB++; passB += 25; }
        emit(`Allocation ${turn + 1}`, variant ? `Lowest pass runs ${a ? "A" : "B"}; stride is inversely proportional to tickets.` : `Seeded draw ${ticket} selects ${a ? "A" : "B"}.`, `A: ${winsA} · B: ${winsB} · tickets ${count}:4`);
      }
      break;
    }
    case 10: {
      const loads = [0, 0];
      emit("Initial queues", `There are ${count} jobs and two idle cores.`, "core 0: 0 · core 1: 0");
      for (let job = 0; job < count; job++) {
        const core = variant ? 0 : loads[0] <= loads[1] ? 0 : 1;
        loads[core]++;
        emit(`Assign job ${job + 1}`, variant ? "All jobs arrive on core 0's private queue; migration is not modelled." : "A shared queue assigns the next job to the less-loaded core.", `core 0: ${loads[0]} · core 1: ${loads[1]}`);
      }
      break;
    }
    case 13: {
      const virtual = count * 16;
      const base = variant ? 8000 : 4000;
      emit("Virtual address", `Process ${variant ? "B" : "A"} accesses virtual address ${virtual}.`, "virtual address space");
      emit("Translation", "Each process has an independent virtual address space; this example uses a simple base.", `physical address ${base + virtual}`);
      break;
    }
    case 14:
      emit("Allocate", `Request ${count} pages of memory.`, `${count} pages reserved`);
      if (!variant) emit("Touch", "Write to each page; an OS may allocate physical memory on first access.", `${count} pages touched`);
      emit("Release", "Release the allocation when it is no longer needed.", "mapping closed");
      break;
    case 15: {
      const address = count * 16, base = variant ? 2000 : 1000, bound = 96;
      emit("Virtual address", `The process references virtual address ${address}.`, `base ${base} · bound ${bound}`);
      emit("Bounds check", `Virtual address ${address} must be less than the bound ${bound}.`, address < bound ? "valid" : "protection fault");
      if (address < bound) emit("Relocate", `The hardware adds the base ${base}.`, `physical address ${base + address}`);
      break;
    }
    case 16: {
      const offset = count * 16, base = variant ? 4000 : 1000, limit = 80;
      emit("Select segment", `${variant ? "Heap" : "Code"} has base ${base} and limit ${limit}.`, `offset ${offset}`);
      emit("Check and translate", offset < limit ? `Offset is within the segment; add its base.` : "Offset exceeds the segment limit.", offset < limit ? `physical address ${base + offset}` : "segmentation fault");
      break;
    }
    case 17: {
      const holes = [8, 4, 6];
      emit("Free list", `Available blocks have sizes ${holes.join(", ")}; request ${count}.`, holes.join(" · "));
      const fits = holes.map((size, index) => ({ size, index })).filter((hole) => hole.size >= count);
      if (variant) fits.sort((first, second) => first.size - second.size);
      if (!fits.length) emit("Allocation fails", "No individual free block is large enough, even if total free space is sufficient.", "external fragmentation");
      else {
        const chosen = fits[0];
        holes[chosen.index] -= count;
        emit("Split block", `${variant ? "Best" : "First"} fit chooses the block of size ${chosen.size}.`, `remaining blocks: ${holes.filter(Boolean).join(", ") || "none"}`);
      }
      break;
    }
    case 18: {
      const address = count * 7, page = Math.floor(address / 16), offset = address % 16;
      const table = variant ? [1, 3, 0, 2] : [3, 0, 2, 1];
      emit("Split address", `${address} / 16 gives virtual page ${page} and offset ${offset}.`, `VPN ${page} · offset ${offset}`);
      emit("Page-table lookup", `The page table maps virtual page ${page} to frame ${table[page]}.`, `physical address ${table[page] * 16 + offset}`);
      break;
    }
    case 19: {
      const tlb: number[] = [];
      let hits = 0;
      emit("Initial TLB", "The two-entry translation cache starts empty.", "TLB [] · hits 0/0");
      for (let index = 0; index < count; index++) {
        const page = variant ? index : index % 2;
        const hit = tlb.includes(page);
        if (hit) { hits++; tlb.splice(tlb.indexOf(page), 1); }
        else if (tlb.length === 2) tlb.shift();
        tlb.push(page);
        emit(`Reference page ${page}`, hit ? "TLB hit: use the cached translation." : "TLB miss: consult the page table and fill the TLB.", `TLB [${tlb.join(", ")}] · hits ${hits}/${index + 1}`);
      }
      break;
    }
    case 20: {
      const pages = Array.from({ length: count }, (_, index) => variant ? index * 8 : index);
      const tables = new Set(pages.map((page) => Math.floor(page / 8)));
      emit("Map pages", `Virtual pages: ${pages.join(", ")}. Each second-level table covers 8 pages.`, `${count} mapped pages`);
      emit("Allocate tables", "A two-level table allocates only second-level tables containing mapped pages.", `1 directory + ${tables.size} second-level tables`);
      break;
    }
    case 21:
      emit("Lookup", `The process references virtual page ${count}.`, variant ? "not present" : "resident");
      if (variant) {
        emit("Page fault", "The kernel finds a frame, possibly evicting another page, then reads the requested page from disk.", "process blocked");
        emit("Update and retry", "The kernel updates the page table and restarts the faulting instruction.", "present → runnable");
      } else emit("Access", "The present page-table entry supplies the physical frame.", "access completes");
      break;
    case 22: {
      const capacity = Math.min(count, 8), frames: string[] = [], references = ["A", "B", "C", "A", "D", "A", "B"];
      let faults = 0;
      for (const page of references) {
        const found = frames.indexOf(page);
        if (found < 0) { faults++; if (frames.length === capacity) frames.shift(); frames.push(page); }
        else if (variant) { frames.splice(found, 1); frames.push(page); }
        emit(`Reference ${page}`, found < 0 ? `Miss: ${frames.length === capacity ? "load page, evicting the oldest when full" : "load into a free frame"}.` : `Hit${variant ? "; move it to most recently used" : ""}.`, `[${frames.join(" ")}] · faults ${faults}`);
      }
      break;
    }
    case 23: {
      const resident: number[] = [];
      const free: number[] = [];
      emit("Working set", `This simplified VAX/VMS-inspired model limits the process to ${count} resident pages.`, "resident [] · free []");
      for (let page = 1; page <= count + 2; page++) {
        if (resident.length === count) {
          const evicted = resident.shift()!;
          if (variant) free.push(evicted);
          emit("Reclaim oldest", variant ? `Page ${evicted} moves to a simplified global free list.` : `Page ${evicted} leaves the process's working set.`, `resident [${resident.join(", ")}] · free [${free.join(", ")}]`);
        }
        resident.push(page);
        emit(`Reference page ${page}`, "A missing page is brought into the working set.", `resident [${resident.join(", ")}] · free [${free.join(", ")}]`);
      }
      break;
    }
    case 26: {
      const start = count;
      emit("Initial value", "Both threads intend to increment the same counter.", `counter ${start}`);
      if (!variant) {
        emit("Both load", `Each thread reads ${start} before either stores.`, `T1=${start} · T2=${start}`);
        emit("Both store", "The second store overwrites the first increment.", `counter ${start + 1}`);
      } else {
        emit("Thread 1", "The first thread loads, increments and stores.", `counter ${start + 1}`);
        emit("Thread 2", "The second thread reads the updated value and stores its increment.", `counter ${start + 2}`);
      }
      break;
    }
    case 27:
      emit("Create thread", `The parent starts a thread with ${count} units of work.`, "running");
      emit(variant ? "Detach" : "Join", variant ? "A detached thread releases its resources on termination; it cannot be joined." : "The parent waits until the joinable thread terminates.", variant ? "detached" : "joined");
      break;
    case 28:
      emit("Acquire", "Thread A acquires the lock and enters its critical section.", "owner A");
      emit("Contend", variant ? `Thread B repeatedly checks the lock while A runs ${count} work units.` : `Thread B blocks while A runs ${count} work units.`, variant ? "B spinning" : "B waiting");
      emit("Release", "A releases the lock, allowing B to acquire it.", "owner B");
      break;
    case 29:
      emit("Enqueue", `A producer adds ${count} items to a queue.`, `${count} queued`);
      emit("Dequeue", variant ? "Separate head and tail locks can allow an enqueue and dequeue to proceed concurrently, subject to the queue implementation." : "A single lock protects the entire queue, serializing operations.", `${count - 1} queued`);
      break;
    case 30:
      emit("Check predicate", "The consumer holds the mutex and finds that the queue is empty.", "predicate false");
      emit("Wait", "The condition wait releases the mutex and blocks atomically.", "consumer waiting");
      emit("Spurious wake", variant ? "An if check does not recheck after waking; the consumer can continue when the queue is still empty." : "A while loop rechecks the predicate and waits again because the queue is still empty.", variant ? "potential bug" : "predicate false → wait");
      if (!variant) emit("Producer notifies", `A producer supplies ${count} work units and notifies the waiting consumer.`, "predicate true → proceed");
      break;
    case 31: {
      const permits = variant ? 1 : count;
      emit("Initialize", `The semaphore starts with ${permits} permit${permits === 1 ? "" : "s"}.`, `value ${permits}`);
      for (let index = 1; index <= permits; index++) emit(`Acquire ${index}`, "An available permit is consumed.", `value ${permits - index}`);
      emit("Contend", "The next blocking wait cannot proceed until another thread posts.", "waiting");
      emit("Post", "A post releases a permit and can wake a waiting thread.", "one permit released");
      break;
    }
    case 32:
      emit("First locks", `Two threads begin ${count} work units.`, variant ? "A holds L1; B waits for L1" : "A holds L1; B holds L2");
      emit("Second locks", variant ? "Both threads acquire locks in the same order, preventing a cycle." : "A waits for L2 while B waits for L1: neither can proceed.", variant ? "no circular wait" : "deadlock");
      break;
    case 33:
      emit("Request A", `A starts an I/O operation taking ${count} ticks.`, variant ? "register completion event" : "thread blocks");
      emit("Request B", variant ? "The event loop processes B while A's I/O is pending." : "A single blocking worker waits for A before starting B.", variant ? "B runs during wait" : "B waits behind A");
      emit("Completion", "A's I/O completes and its remaining work can run.", "A completes");
      break;
  }
  return events;
}