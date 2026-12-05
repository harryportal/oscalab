import type { PageId } from "./ui-logic";

export const GLOSSARY: { term: string; definition: string; page?: PageId }[] = [
  {
    term: "Architectural state",
    definition:
      "Registers and memory as defined by the ISA, visible to software after an instruction retires.",
    page: "codecpu",
  },
  {
    term: "Branch predictor",
    definition:
      "Front-end hardware that guesses branch direction and target so fetching can continue speculatively.",
    page: "branch",
  },
  {
    term: "Cache line",
    definition:
      "The unit of transfer between cache levels and memory; 64 bytes on mainstream x86-64 and Arm cores.",
    page: "coherence",
  },
  {
    term: "Coherence (MESI)",
    definition:
      "A protocol tracking each cache line as Modified, Exclusive, Shared or Invalid so private caches stay consistent.",
    page: "coherence",
  },
  {
    term: "Context switch",
    definition:
      "The OS saving one thread's state and restoring another's, usually triggered by a timer interrupt or a blocking call.",
    page: "scheduling",
  },
  {
    term: "Critical section",
    definition: "Code that accesses shared state and must not run concurrently with another thread's copy.",
    page: "race",
  },
  { term: "Decode", definition: "Translating ISA instructions into internal micro-operations.", page: "cpu" },
  {
    term: "Effective address",
    definition: "The address computed from base + index × scale + displacement in an x86 memory operand.",
    page: "codecpu",
  },
  {
    term: "Execution unit",
    definition: "A functional unit such as an integer ALU, multiplier, load/store unit or vector unit.",
    page: "ooo",
  },
  {
    term: "False sharing",
    definition:
      "Independent data placed on the same cache line, causing coherence traffic between cores that never share data.",
    page: "coherence",
  },
  {
    term: "IPC",
    definition:
      "Instructions per cycle. In OS Lab this is always a simulated value, never a hardware measurement.",
    page: "insights",
  },
  {
    term: "Issue queue / reservation station",
    definition: "Holds decoded µops until their operands are ready and an execution unit is free.",
    page: "ooo",
  },
  {
    term: "Last-level cache (LLC)",
    definition: "The largest on-chip cache, usually shared by all cores, before DRAM.",
    page: "multicore",
  },
  {
    term: "Micro-operation (µop)",
    definition: "An internal operation produced by decoding; one x86 instruction may become several.",
    page: "ooo",
  },
  {
    term: "Page fault",
    definition:
      "An exception raised when a page-table entry needed for a translation is not present or not permitted.",
    page: "vm",
  },
  {
    term: "Page table walk",
    definition:
      "Hardware reading successive page-table levels (PML4 → PDPT → PD → PT on x86-64) to translate an address.",
    page: "vm",
  },
  {
    term: "Physical register",
    definition: "A hardware register that renaming assigns to an architectural destination.",
    page: "ooo",
  },
  {
    term: "Quantum (time slice)",
    definition: "How long a thread may run before a preemptive scheduler considers switching.",
    page: "scheduling",
  },
  {
    term: "Race condition",
    definition: "A bug where the result depends on the timing of concurrent operations on shared data.",
    page: "race",
  },
  {
    term: "Red zone",
    definition:
      "128 bytes below RSP that System V leaf functions may use without adjusting the stack pointer.",
    page: "codecpu",
  },
  {
    term: "Register renaming",
    definition:
      "Mapping architectural registers to physical registers to remove false (WAR/WAW) dependencies.",
    page: "ooo",
  },
  {
    term: "Reorder buffer (ROB)",
    definition: "Tracks in-flight µops in program order so they retire (commit) in order.",
    page: "ooo",
  },
  {
    term: "Retire / commit",
    definition: "Making an instruction's result part of the architectural state, in program order.",
    page: "ooo",
  },
  {
    term: "Speculative execution",
    definition:
      "Executing instructions before it is known they are needed, discarding the results if the guess was wrong.",
    page: "branch",
  },
  {
    term: "TLB",
    definition:
      "Translation lookaside buffer: a cache of recent virtual-page-to-physical-frame translations.",
    page: "vm",
  },
  {
    term: "Unicorn",
    definition:
      "A CPU emulator. OS Lab uses it on macOS to execute real compiled x86-64 bytes; it does not model timing.",
    page: "codecpu",
  },
];

export const CONCEPTS: { name: string; items: { title: string; page?: PageId; lesson?: string }[] }[] = [
  {
    name: "Virtualization",
    items: [
      { title: "Processes & Process API" },
      { title: "Limited Direct Execution", page: "codecpu" },
      { title: "CPU Scheduling", page: "scheduling", lesson: "scheduling" },
      { title: "Multi-Level Feedback Queue" },
      { title: "Multiprocessor Scheduling", page: "multicore", lesson: "coherence" },
      { title: "Address Spaces", page: "vm" },
      { title: "Paging", page: "vm", lesson: "paging" },
      { title: "Translation Lookaside Buffers", page: "vm", lesson: "paging" },
      { title: "Multi-level Page Tables", page: "vm", lesson: "paging" },
      { title: "Page Replacement" },
    ],
  },
  {
    name: "Concurrency",
    items: [
      { title: "Threads & Thread API" },
      { title: "Race Conditions", page: "race", lesson: "race" },
      { title: "Locks & Spinlocks", lesson: "race" },
      { title: "Condition Variables" },
      { title: "Semaphores" },
      { title: "Concurrency Bugs" },
      { title: "Deadlocks" },
    ],
  },
  {
    name: "Hardware & CPU",
    items: [
      { title: "Pipelines & Out-of-Order Execution", page: "ooo", lesson: "ooo" },
      { title: "Branch Prediction", page: "branch", lesson: "branches" },
      { title: "Caches & Coherence", page: "coherence", lesson: "coherence" },
      { title: "Motherboard & Devices", page: "board" },
    ],
  },
  {
    name: "Persistence",
    items: [
      { title: "I/O Devices", page: "board" },
      { title: "Hard Disk Drives" },
      { title: "RAID" },
      { title: "File Systems" },
      { title: "Crash Consistency & Journaling" },
    ],
  },
];
