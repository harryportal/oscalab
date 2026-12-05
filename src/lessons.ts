import type { PageId } from "./ui-logic";

export type Lesson = {
  id: string;
  title: string;
  chapter: string;
  summary: string;
  lab: PageId;
  objectives: string[];
  sections: { heading: string; body: string[]; code?: string }[];
  prediction: { question: string; options: string[]; answer: number; explanation: string };
  steps: { id: string; text: string }[];
  exercises: { id: string; prompt: string; hint: string }[];
};

export const LESSONS: Lesson[] = [
  {
    id: "scheduling",
    title: "CPU scheduling: who runs next?",
    chapter: "OSTEP ch. 7 — Scheduling: Introduction",
    summary:
      "Compare FCFS, SJF and Round Robin and the trade-off between turnaround and response time.",
    lab: "scheduling",
    objectives: [
      "Define turnaround time and response time.",
      "Explain why SJF minimises average turnaround when all jobs arrive together.",
      "Predict how the Round Robin quantum changes the number of context switches.",
    ],
    sections: [
      {
        heading: "The mechanism and the policy",
        body: [
          "The OS virtualises one CPU by switching between processes. The mechanism is limited direct execution: a timer interrupt returns control to the kernel. The policy is the scheduler, which picks the next ready process.",
          "Turnaround time is completion time minus arrival time. Response time is first-run time minus arrival time. Interactive systems care about response; batch systems care about turnaround.",
        ],
      },
      {
        heading: "Three classic policies",
        body: [
          "First Come, First Served runs jobs to completion in arrival order. A long job at the front delays everyone (the convoy effect).",
          "Shortest Job First runs the shortest job next. It minimises average turnaround when all jobs arrive together, but needs to know job lengths.",
          "Round Robin runs each job for one quantum, then switches. Smaller quanta improve response time but add context switches, each with a real cost.",
        ],
        code: "// One timer interrupt every quantum:\nwhile (true) {\n    run(current, quantum);\n    ready_queue.push_back(current);\n    current = ready_queue.pop_front();\n}",
      },
    ],
    prediction: {
      question: "With three processes of 7, 4 and 5 ms, which policy finishes P2 (4 ms) earliest?",
      options: ["First Come, First Served", "Shortest Job First", "Round Robin with a 2 ms quantum"],
      answer: 1,
      explanation:
        "SJF runs the 4 ms job first, so it completes at t = 4 ms. FCFS runs P1 first; Round Robin interleaves all three.",
    },
    steps: [
      { id: "s1", text: "Run Round Robin with a 2 ms quantum to the end; note the context switches." },
      { id: "s2", text: "Set the quantum to 1 ms and compare the switch count." },
      { id: "s3", text: "Switch to Shortest Job First and check the finishing order." },
    ],
    exercises: [
      {
        id: "e1",
        prompt: "Compute the average turnaround time for FCFS and SJF on this workload.",
        hint: "All jobs arrive at t = 0; turnaround = completion time.",
      },
      {
        id: "e2",
        prompt: "Why does a very large quantum make Round Robin behave like FCFS?",
        hint: "What happens if every job finishes within its first slice?",
      },
    ],
  },
  {
    id: "race",
    title: "Race conditions and atomicity",
    chapter: "OSTEP ch. 26–28 — Concurrency, Locks",
    summary:
      "counter++ splits into load, add and store; an unlucky interleaving loses an update.",
    lab: "race",
    objectives: [
      "Explain why a high-level statement need not be atomic.",
      "Identify the critical section in a read-modify-write sequence.",
      "Describe how a lock restores correctness.",
    ],
    sections: [
      {
        heading: "One line of C, three instructions",
        body: [
          "counter++ compiles to a load into a register, an add, and a store. Each thread has its own registers, but the counter is in shared memory.",
          "If the OS switches threads between the load and the store, both threads can read the same old value. The second store overwrites the first, losing one increment.",
        ],
        code: "mov eax, DWORD PTR counter   ; load\nadd eax, 1                   ; modify\nmov DWORD PTR counter, eax   ; store",
      },
      {
        heading: "Critical sections and locks",
        body: [
          "The load-add-store sequence is a critical section: it must not interleave with another thread's copy. A mutex makes it mutually exclusive.",
          "Locks are built on atomic hardware instructions such as lock xadd and compare-and-swap.",
        ],
      },
    ],
    prediction: {
      question:
        "Two threads each increment a shared counter (initially 0) once, with no lock. Which final values are possible?",
      options: ["Only 2", "1 or 2", "0, 1 or 2"],
      answer: 1,
      explanation:
        "Each thread stores at least once, so the counter is at least 1. It is 2 if the increments don't overlap, 1 if both load before either stores.",
    },
    steps: [
      { id: "s1", text: "Step until both threads have loaded the counter." },
      { id: "s2", text: "Continue to the end and confirm the lost update." },
    ],
    exercises: [
      {
        id: "e1",
        prompt: "Reorder the six steps so the final value is 2.",
        hint: "Let one thread finish its store before the other loads.",
      },
      {
        id: "e2",
        prompt: "Where should lock() and unlock() go?",
        hint: "Around the smallest region that must be atomic.",
      },
    ],
  },
  {
    id: "paging",
    title: "Paging, page tables and the TLB",
    chapter: "OSTEP ch. 18–20 — Paging, TLBs, Smaller Tables",
    summary:
      "Split an x86-64 virtual address, walk four levels of page tables, and see the TLB cache translations.",
    lab: "vm",
    objectives: [
      "Split a 48-bit virtual address into four 9-bit indices and a 12-bit offset.",
      "Describe a page-table walk and why multi-level tables save memory.",
      "Explain how the TLB avoids walks, and what a page fault means.",
    ],
    sections: [
      {
        heading: "Pages and frames",
        body: [
          "Virtual memory divides the address space into fixed-size pages (4 KiB on x86-64), each mapped to a physical frame. The low 12 bits are the page offset and are not translated.",
          "A flat page table for a 48-bit address space needs 2^36 entries per process. x86-64 uses a four-level radix tree instead: PML4, PDPT, PD and PT, each indexed by 9 bits.",
        ],
        code: "47      39 38     30 29     21 20     12 11        0\n[ PML4  ] [ PDPT  ] [  PD   ] [  PT   ] [  offset  ]",
      },
      {
        heading: "The TLB and page faults",
        body: [
          "A walk costs up to four memory reads. The translation lookaside buffer (TLB) caches recent translations so most accesses skip the walk.",
          "If an entry on the walk is not present, the CPU raises a page fault. The OS then loads the page from disk, allocates a zeroed page, or kills the process for an invalid access.",
        ],
      },
    ],
    prediction: {
      question: "You access 0x401000 and then 0x401ff8. How many page walks happen if the TLB starts empty?",
      options: ["Zero", "One", "Two"],
      answer: 1,
      explanation:
        "Both addresses are in the same 4 KiB page (0x401000–0x401fff). The first access walks and fills the TLB; the second hits.",
    },
    steps: [
      { id: "s1", text: "Translate the first preset address and follow the four-level walk." },
      { id: "s2", text: "Translate an address on the same page and confirm a TLB hit." },
      { id: "s3", text: "Try the unmapped preset to trigger a page fault." },
    ],
    exercises: [
      {
        id: "e1",
        prompt: "How many bytes of page tables does a process need to map one 4 KiB page?",
        hint: "One page for each of the four levels.",
      },
      {
        id: "e2",
        prompt: "Why must TLBs be flushed (or tagged) on a context switch?",
        hint: "Two processes can use the same virtual address.",
      },
    ],
  },
  {
    id: "coherence",
    title: "Caches and coherence on multicore CPUs",
    chapter: "OSTEP ch. 10 — Multiprocessor Scheduling",
    summary:
      "Follow MESI states as cores read and write one cache line, and see why false sharing hurts.",
    lab: "coherence",
    objectives: [
      "Name the four MESI states and what each means.",
      "Explain how a write by one core invalidates other copies.",
      "Recognise false sharing.",
    ],
    sections: [
      {
        heading: "Why coherence is needed",
        body: [
          "Each core has a private cache. If two cores cache a line and one writes it, the other copy goes stale. A coherence protocol tracks each line's state to keep caches consistent.",
          "In MESI a line is Modified (dirty, only copy), Exclusive (clean, only copy), Shared (clean, possibly other copies) or Invalid.",
        ],
      },
      {
        heading: "Cache affinity and false sharing",
        body: [
          "Schedulers try to keep a thread on the same CPU so its cache stays warm (cache affinity, OSTEP ch. 10).",
          "False sharing occurs when independent variables share one 64-byte line. Writes from different cores keep invalidating each other's copy although the data never overlaps.",
        ],
      },
    ],
    prediction: {
      question:
        "Core 0 and core 1 have both read line 64 (state S). Core 0 writes it. What is core 1's state afterwards?",
      options: ["Shared", "Invalid", "Modified"],
      answer: 1,
      explanation:
        "The write needs exclusive ownership: core 0's copy becomes Modified and core 1's is invalidated.",
    },
    steps: [
      { id: "s1", text: "Run the Shared cache line scenario and follow E → S → M." },
      { id: "s2", text: "Switch to False sharing and count the bus transactions." },
    ],
    exercises: [
      {
        id: "e1",
        prompt:
          "Make the two cores write to different cache lines. What happens to invalidations?",
        hint: "Lines are 64 bytes; addresses 64 and 128 are on different lines.",
      },
    ],
  },
  {
    id: "ooo",
    title: "Pipelines and out-of-order execution",
    chapter: "CPU architecture (beyond OSTEP)",
    summary: "How renaming removes false dependencies and a reorder buffer retires in program order.",
    lab: "ooo",
    objectives: [
      "Distinguish true (read-after-write) dependencies from false ones.",
      "Explain what register renaming and the reorder buffer do.",
      "Relate execution-unit latency to when dependent instructions can issue.",
    ],
    sections: [
      {
        heading: "Executing out of order, retiring in order",
        body: [
          "A core fetches and decodes in order, then executes independent micro-operations as soon as their inputs are ready. The reorder buffer (ROB) tracks program order so results become architecturally visible in order.",
          "Renaming maps each architectural destination to a fresh physical register. Two writes to r1 no longer conflict, so only true data dependencies limit parallelism.",
        ],
        code: "MUL r3, r1, r2   ; 3-cycle multiply\nADD r4, r2, 10   ; independent: can run while MUL is busy\nADD r5, r3, r4   ; must wait for both",
      },
    ],
    prediction: {
      question: "In the default program, can ADD r4, r2, 10 complete before MUL r3, r1, r2?",
      options: ["Yes", "No"],
      answer: 0,
      explanation:
        "ADD r4 needs only r2 and a 1-cycle ALU, so it finishes while the 3-cycle multiply runs. Both still retire in program order.",
    },
    steps: [
      { id: "s1", text: "Step until the MUL is executing; check which instructions wait." },
      { id: "s2", text: "Set the ROB capacity to 4 and see dispatch stall." },
    ],
    exercises: [
      {
        id: "e1",
        prompt: "Write a program where renaming lets two writes to the same register proceed in parallel.",
        hint: "Use MOV r1, … twice with independent consumers.",
      },
    ],
  },
  {
    id: "branches",
    title: "Branch prediction and speculation",
    chapter: "CPU architecture (beyond OSTEP)",
    summary: "Drive a 2-bit saturating counter with an outcome sequence and count mispredictions.",
    lab: "branch",
    objectives: [
      "Explain why pipelines predict branches.",
      "Trace a 2-bit saturating counter through its four states.",
      "Design an outcome pattern that defeats a simple predictor.",
    ],
    sections: [
      {
        heading: "Guessing the future",
        body: [
          "The front end fetches far ahead. At a conditional branch it cannot wait for the condition, so it predicts the direction and fetches speculatively.",
          "A 2-bit counter changes its prediction only after two wrong guesses in a row, so it tolerates a loop's single not-taken exit.",
        ],
      },
    ],
    prediction: {
      question: "Starting from Weak taken, how many mispredictions does T T T T N give?",
      options: ["0", "1", "2"],
      answer: 1,
      explanation:
        "The four taken outcomes are predicted correctly (the counter saturates at Strong taken); only the final N is mispredicted.",
    },
    steps: [
      { id: "s1", text: "Run the default sequence and count the mispredictions." },
      { id: "s2", text: "Enter an alternating T N T N pattern and compare." },
    ],
    exercises: [
      {
        id: "e1",
        prompt: "Find a sequence of 8 outcomes that a 2-bit counter mispredicts at least 6 times.",
        hint: "Alternate around the weak states.",
      },
    ],
  },
];
export const lessonById = (id: string | null) => LESSONS.find((l) => l.id === id);
