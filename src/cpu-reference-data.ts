import type { Unit } from "./trace-to-cpu";

export type ReferenceSource = { title: string; author: string; edition: string; filename: string; url?: string };
export type Citation = { source: keyof typeof REFERENCE_SOURCES; location: string };
export type ComponentLesson = {
  overview: string;
  sections: { title: string; paragraphs: string[] }[];
  example: string;
  takeaway: string;
  sources: Citation[];
};

export const REFERENCE_SOURCES = {
  sarangi: { title: "Basic Computer Architecture", author: "Smruti R. Sarangi", edition: "Version 3.09, 2025", filename: "archbook.pdf" },
  hennessy: { title: "Computer Architecture: A Quantitative Approach", author: "John L. Hennessy and David A. Patterson", edition: "Fifth edition", filename: "Computer Architecture A Quantitative Approach (5th edition).pdf" },
  fog: { title: "The microarchitecture of Intel, AMD and VIA CPUs", author: "Agner Fog", edition: "2026-05-23", filename: "microarchitecture.pdf", url: "https://www.agner.org/optimize/microarchitecture.pdf" },
  mit: { title: "Computation Structures lecture notes", author: "MIT 6.004 course staff", edition: "2015–2017", filename: "lectures.pdf", url: "https://computationstructures.org/" },
} as const satisfies Record<string, ReferenceSource>;

export const CPU_REFERENCE = {
  fetch: {
    overview: "The front end obtains instruction bytes for a predicted instruction address and keeps a supply of work available for decode.",
    sections: [
      { title: "From address to bytes", paragraphs: ["The program counter identifies where the next instruction begins. Fetch requests bytes through the instruction-side memory hierarchy; translation and permission checks determine whether the virtual address can be used. An instruction cache hit returns a block of bytes, not necessarily exactly one instruction.", "A fetch block may contain several instructions, a partial instruction, or a branch. On variable-length instruction sets such as x86, the front end must also find instruction boundaries. Fetch width, alignment, cache-line crossings and instruction-TLB misses can limit how many useful instructions reach decode."] },
      { title: "Speculation and recovery", paragraphs: ["The branch predictor proposes where fetching should continue before a branch has resolved. This improves the chance that later pipeline stages have work, but the bytes may be from a path that will never retire. A redirect discards or invalidates younger work according to the processor's recovery design.", "Fetch is distinct from data prefetching: instruction fetch supplies the instruction stream, while a data prefetcher predicts future data accesses. Instruction-side prefetch mechanisms can also exist; their design varies by processor."] },
    ],
    example: "A loop crosses a cache-line boundary. Even if its arithmetic is fast, a miss or a front-end bandwidth limit can leave execution units waiting for instructions.",
    takeaway: "A fast execution unit cannot help when the front end cannot deliver useful instructions quickly enough.",
    sources: [{ source: "sarangi", location: "§9.2.1, p. 361; §10.3, p. 417" }, { source: "fog", location: "§9.2, p. 125; §11.2–11.3, pp. 152–153" }, { source: "mit", location: "Lecture 15, Pipelining the Beta, p. 427" }],
  },
  predict: {
    overview: "Branch prediction estimates the future control-flow path so the front end can work ahead of a branch's actual resolution.",
    sections: [
      { title: "Direction and destination", paragraphs: ["For a conditional branch, a direction predictor estimates taken versus not taken. A target predictor or branch target buffer supplies a likely destination; indirect branches and returns have additional target-prediction challenges. A return-address stack is commonly used to predict matching call/return destinations.", "Predictors learn from previous behavior using structures indexed by branch addresses and, in more sophisticated designs, branch history. Their exact algorithms and sizes are implementation-specific. A prediction is a hypothesis, not a change to the program's architectural result."] },
      { title: "What happens when it is wrong", paragraphs: ["The branch eventually executes with its actual inputs. If the predicted path was wrong, the processor redirects fetch and removes younger speculative work so that it cannot retire. Work and memory-system effects may already have occurred, so recovery is not free.", "A misprediction's cost depends on how far the wrong path advanced, front-end refill time and other bottlenecks. A branch that is taken often is not automatically hard to predict; irregular outcomes or competing history patterns are often more important."] },
    ],
    example: "A loop branch is taken repeatedly and then falls through once. A simple history-based predictor can learn the repeated direction but may miss when the loop exits.",
    takeaway: "Prediction hides control-flow latency; it does not guarantee that speculative instructions will commit.",
    sources: [{ source: "fog", location: "§3.1, p. 14; §3.13, p. 36" }, { source: "sarangi", location: "§10.11.1, p. 485" }, { source: "hennessy", location: "§3.3, p. 162" }],
  },
  decode: {
    overview: "Decode interprets instruction bytes and turns them into internal operations and control information for the rest of the core.",
    sections: [
      { title: "Instruction versus internal operation", paragraphs: ["An instruction-set architecture defines the programmer-visible meaning of an instruction. Many modern implementations translate instructions into one or more internal micro-operations, while simpler processors can use different internal organizations. One ISA instruction is therefore not guaranteed to occupy one execution slot or have one fixed latency.", "Decoders identify operation type, operands, immediate values and addressing modes. Some instructions need several internal operations or a microcode sequence. A decoded-operation cache, where implemented, can supply previously decoded work and reduce repeated front-end decoding."] },
      { title: "Why throughput varies", paragraphs: ["A core has finite decode bandwidth, and complex or unusual encodings may use different decoder resources. Instruction length, alignment and the mix of simple and complex instructions can affect throughput even when the arithmetic itself is independent.", "A micro-operation cache is not the same thing as the instruction cache: one holds an internal decoded representation and the other holds instruction bytes. Their capacities and indexing are architecture-specific."] },
    ],
    example: "A simple register add might become one internal operation, while an instruction involving memory may require separate address, memory and arithmetic work.",
    takeaway: "Decode translates architectural instructions into work the implementation can schedule; the mapping is not universal.",
    sources: [{ source: "sarangi", location: "§9.5.2, p. 382; §10.3, p. 417" }, { source: "fog", location: "§2.1, p. 11; §9.2–9.3, pp. 125–126" }, { source: "mit", location: "Lectures 13 and 15, pp. 349 and 427" }],
  },
  rename: {
    overview: "Register renaming separates architectural register names from physical storage so independent instructions are not unnecessarily serialized.",
    sections: [
      { title: "Eliminating false dependencies", paragraphs: ["Architectural names such as RAX are part of the ISA. A renaming mechanism maps each new destination to a physical register or another internal result location. Later instructions bind to the appropriate producer, allowing multiple versions of an architectural name to coexist.", "This removes write-after-write and write-after-read name conflicts; it cannot remove a true read-after-write dependency. A consumer still has to wait for the producer whose value it actually needs. Mapping tables, free lists and checkpoints vary across implementations."] },
      { title: "Relationship to the reorder buffer", paragraphs: ["In an out-of-order core, in-flight work is tracked until it can retire in program order. The reorder buffer and physical-register management work together but are not interchangeable: one tracks ordering and completion, while the other manages versions and storage.", "Speculation needs recovery of a correct mapping after a misprediction or exception. The physical result of an instruction may exist before retirement, but that does not make it an architecturally committed result."] },
    ],
    example: "Two independent instructions both write RAX. Renaming can give their results separate physical destinations, avoiding a false output dependency while preserving the original retirement order.",
    takeaway: "Renaming removes name dependencies, not genuine data dependencies or architectural ordering.",
    sources: [{ source: "fog", location: "§2.2, p. 12; §9.1, p. 125" }, { source: "sarangi", location: "§10.11.4, p. 492" }, { source: "hennessy", location: "Chapter 3, instruction-level parallelism" }],
  },
  scheduler: {
    overview: "The scheduler holds in-flight operations, watches their inputs and selects ready operations for available execution resources.",
    sections: [
      { title: "Waiting for operands", paragraphs: ["After allocation and renaming, an operation may enter an issue queue or reservation station. It carries references to its source producers. When a producer completes, dependent work can become ready; a true dependency prevents a consumer from issuing too early.", "Selection is constrained by more than readiness: available ports, execution units, queue entries and scheduling policies all matter. Different cores may have separate queues or different port mappings. A ready operation may still wait because the needed resource is busy."] },
      { title: "Out-of-order issue", paragraphs: ["A younger independent operation can execute while an older operation waits, for example on a cache miss. This is the source of instruction-level parallelism, but the amount available is bounded by the in-flight window, dependency chains and resources.", "Out-of-order execution does not imply out-of-order architectural retirement. The scheduler decides when internal work starts; retirement enforces precise architectural ordering later."] },
    ],
    example: "A load waits for memory while an independent integer addition issues. An addition that consumes the loaded value remains blocked until its input is ready.",
    takeaway: "Ready work, free execution capacity and a large enough window are all necessary to hide latency.",
    sources: [{ source: "fog", location: "§2, p. 11; §9.10, p. 131" }, { source: "sarangi", location: "§10.11.4, p. 492" }, { source: "hennessy", location: "Chapter 3, instruction-level parallelism" }],
  },
  alu: {
    overview: "Integer execution units perform arithmetic, comparisons, shifts and logical operations on integer data.",
    sections: [
      { title: "Operations and flags", paragraphs: ["An integer ALU can compute operations such as addition, subtraction, bitwise logic and shifts. Comparisons often produce condition information instead of a general-purpose destination. The exact set of operations and whether they update flags are defined by the ISA and implemented by the core.", "A complex instruction may be decomposed into multiple internal operations. Multiplication and division can use distinct hardware and have different latencies or throughput from simple integer addition."] },
      { title: "Latency versus throughput", paragraphs: ["Latency is the delay from input availability to result availability; throughput describes how frequently independent operations can be accepted or completed. A machine may have several integer execution paths but fewer multipliers or dividers, and different instructions can use different ports.", "A dependency chain measures how quickly successive dependent results become ready. Independent additions can overlap, so their total throughput can be much higher than the rate of a single dependent chain."] },
    ],
    example: "In x = x + 1 repeated in a loop, each addition needs the previous result. Four unrelated accumulators can expose more parallel work than one long chain.",
    takeaway: "Count dependencies and available execution resources, not just the number of arithmetic instructions.",
    sources: [{ source: "sarangi", location: "§9.2, p. 361; §10.9, p. 467" }, { source: "fog", location: "§9.10, p. 131; §11.9, p. 155" }, { source: "mit", location: "Lecture 13, Building the Beta, p. 349" }],
  },
  vector: {
    overview: "Vector and floating-point units operate on floating-point values and, for SIMD instructions, multiple data elements packed into registers.",
    sections: [
      { title: "Lanes and instruction semantics", paragraphs: ["SIMD means one instruction describes similar operations on multiple lanes. For example, a 256-bit register can hold eight 32-bit floating-point lanes. The actual operation, lane width, rounding and exception behavior depend on the instruction and ISA.", "Scalar floating-point instructions operate on a single element even when they use a vector register. Vector register width alone does not tell you how many elements are active; masks and instruction semantics can restrict activity."] },
      { title: "Performance and data movement", paragraphs: ["Vector speedup depends on available execution throughput, dependencies, memory bandwidth, alignment and the ability to arrange data into suitable lanes. Wider registers do not automatically make every program proportionally faster.", "The app's execution model uses illustrative SIMD resource timings. New macOS emulator traces can expose selected XMM/YMM architectural snapshots, but that does not measure a physical CPU's internal pipeline or cover every vector register and instruction."] },
    ],
    example: "Adding two arrays of floats may process several elements per vector instruction. A dependent reduction still needs a way to combine the lanes into one result.",
    takeaway: "Vectorization changes the amount of data described by an instruction, but memory and dependencies still constrain performance.",
    sources: [{ source: "hennessy", location: "Chapter 4, §4.2, p. 264" }, { source: "sarangi", location: "§12.5.1, p. 613; §8.4–8.5, pp. 341–347" }, { source: "fog", location: "§11.9, p. 155" }],
  },
  loadstore: {
    overview: "The load/store subsystem calculates addresses and manages memory operations while preserving the architecture's required behavior.",
    sections: [
      { title: "Addresses, queues and caches", paragraphs: ["A load reads data and a store writes data. Address-generation hardware forms effective addresses from operands such as base, index and displacement; translation and protection checks then apply. Load and store queues track in-flight operations, while stores may wait in a buffer before becoming visible through the memory hierarchy.", "A load that overlaps an older store may need to wait or receive data from that store through forwarding. Whether forwarding works depends on details such as size, alignment and the implementation. An unknown older store address makes a safe decision harder."] },
      { title: "Ordering and speculation", paragraphs: ["A processor may overlap independent memory operations, but its observable behavior must respect the ISA's memory-ordering rules. Store buffering, speculation and coherence are related but distinct mechanisms; a cache hit by itself does not establish synchronization between threads.", "Cache misses, limited queue entries, address dependencies and serialization can all constrain throughput. The app's queue and forwarding display is an address-based teaching model, not a measurement of a hardware load/store queue."] },
    ],
    example: "A store writes four bytes at an address and a later same-size load reads them. A processor may forward the value from the store buffer rather than waiting for the cache write to finish.",
    takeaway: "Memory ordering, address generation, forwarding and cache access are separate parts of a load/store operation.",
    sources: [{ source: "fog", location: "§9.13–9.14, pp. 136–137; §11.12–11.13, p. 160" }, { source: "sarangi", location: "§9.2.5, p. 372; §10.7, p. 438" }, { source: "hennessy", location: "§3.11, p. 221; §5.6, p. 392" }],
  },
  prefetch: {
    overview: "A data prefetcher predicts future memory needs and requests data before a demand load asks for it.",
    sections: [
      { title: "Prediction and cache placement", paragraphs: ["A prefetcher can watch an access stream and predict another cache line, for example the next line or one at a recurring stride. Different processors use multiple algorithms and place them at different levels. A prefetch is a prediction, so a requested line might never be used.", "If a useful line arrives before a later demand access, that access may avoid a longer miss. If the request arrives too late, it may only partially hide latency. If it arrives much too early, the line may be evicted before use."] },
      { title: "Costs and limits", paragraphs: ["Prefetch requests consume bandwidth and cache space. Inaccurate predictions can evict useful data, increase contention or interfere with other cores. Policies may throttle requests or avoid crossing address boundaries; the exact rules are processor-specific.", "The explorer's next-line experiment assumes a small cache and immediate completion. It illustrates the idea of usefulness and pollution, but it does not reveal the host processor's actual prefetch decisions or timing."] },
    ],
    example: "A sequential scan of adjacent cache lines is friendly to a next-line predictor. A scattered access pattern can generate many unused requests instead.",
    takeaway: "Prefetching trades extra traffic and capacity for the possibility of hiding future demand latency.",
    sources: [{ source: "hennessy", location: "§2.2, hardware prefetching, p. 91" }, { source: "sarangi", location: "§11.1.8, p. 515; §11.3.4, p. 538" }, { source: "fog", location: "§8.13, p. 121" }],
  },
  l1: {
    overview: "The L1 data cache is a small, fast cache near a core's execution resources, serving recently used data in cache-line units.",
    sections: [
      { title: "Lines, tags and locality", paragraphs: ["Caches exploit temporal locality, where data is reused, and spatial locality, where nearby bytes are accessed. A cache holds blocks called lines and compares tags to determine whether a requested address is resident. Real caches also have sets, ways, replacement policies and coherence state.", "An L1 hit avoids consulting a slower cache level for that access, but a hit still has latency and the core has finite access bandwidth. A miss does not necessarily mean DRAM: another cache level may supply the line."] },
      { title: "Stores and sharing", paragraphs: ["Stores interact with write policies, ownership and store buffers. In a multicore system, coherent private caches coordinate access to shared lines; different variables can interfere if they share one line, an effect called false sharing.", "The actual physical indexing, associativity, line size and hit latency depend on the processor. The app's cache sizes and timings are simplified teaching choices rather than detected hardware properties."] },
    ],
    example: "Reading adjacent integers often reuses a single line. Reading one integer per widely separated line can cause many more cache misses even with the same number of reads.",
    takeaway: "The L1 cache is fast because it is close and relatively small, not because every memory access is free.",
    sources: [{ source: "sarangi", location: "§11.1.7–11.2.2, pp. 512–518" }, { source: "hennessy", location: "Appendix B.2–B.3; §2.2, p. 78" }, { source: "mit", location: "Lecture 14, The Memory Hierarchy, p. 381" }],
  },
  l2: {
    overview: "L2 is an intermediate cache level that can serve requests missing in L1 before they travel farther through the hierarchy.",
    sections: [
      { title: "Hierarchy and ownership", paragraphs: ["A typical hierarchy balances small, low-latency caches near a core against larger caches that serve more data at greater cost. L2 organization varies: it may be private to a core or shared by a group of cores, and its relationship with other levels differs across designs.", "On an L1 miss, the request may hit in L2, miss to a shared cache, or need a more distant source. Several requests can be outstanding concurrently, limited by miss-tracking entries and available bandwidth."] },
      { title: "Interpreting cache behavior", paragraphs: ["Capacity, associativity and replacement interact with a program's working set. A working set that does not fit L1 may still fit L2 and avoid most long-latency memory requests. Repeated conflicts can cause misses even when total data volume appears small.", "Do not assume that one vendor's inclusion policy, latency or sharing layout applies to all CPUs. The floorplan is a conceptual view rather than a verified product diagram."] },
    ],
    example: "A loop accesses a data set larger than L1 but small enough for L2. After warming up, many L1 misses can be satisfied by L2 rather than DRAM.",
    takeaway: "An L1 miss is only the start of a hierarchy lookup; L2 can provide an important intermediate hit.",
    sources: [{ source: "sarangi", location: "§11.1.7, p. 512; §11.3, p. 532" }, { source: "hennessy", location: "Chapter 2, memory hierarchy design" }, { source: "fog", location: "§11.12, p. 160" }],
  },
  llc: {
    overview: "The last-level cache is the cache level closest to main memory in the hierarchy and is often shared across cores.",
    sections: [
      { title: "Shared capacity", paragraphs: ["A shared last-level cache can satisfy some requests that miss closer caches and can reduce traffic to external memory. Many multicore designs distribute cache capacity across slices connected by an on-chip interconnect, but slice placement and lookup rules differ by processor.", "Because multiple cores share resources, one workload can affect another through capacity and bandwidth contention. A cache miss at this level may lead to memory-controller traffic, though coherent data may also reside in another core's cache."] },
      { title: "Coherence is not the same as capacity", paragraphs: ["Coherence protocols coordinate copies of a cache line so that processors can agree on a valid view of writes. A shared cache and a coherence directory may interact, but a shared cache alone is not a complete explanation of memory ordering or synchronization.", "Inclusive, exclusive and other relationships among cache levels have different tradeoffs. Avoid assuming that a line's presence or absence in one level always determines its presence in every other level."] },
    ],
    example: "Two cores read the same shared data. Their private caches may hold copies while the coherence system tracks the line; a later write can require ownership changes.",
    takeaway: "The LLC is a shared capacity and bandwidth resource, not simply a bigger private L1.",
    sources: [{ source: "hennessy", location: "§5.2, p. 351; §5.4, p. 378" }, { source: "sarangi", location: "§12.4.5–12.4.6, p. 596" }, { source: "mit", location: "Lectures 14 and 21, pp. 381 and 626" }],
  },
  tlb: {
    overview: "A translation lookaside buffer caches address translations and associated protection information for virtual-memory accesses.",
    sections: [
      { title: "Translation", paragraphs: ["Programs normally use virtual addresses. Translation uses page-table information maintained by the operating system to find a physical address and determine whether an access is permitted. A TLB caches recent translation information so that a page-table lookup is not required on every access.", "Instruction and data accesses can use distinct translation structures, and some CPUs have multiple TLB levels or support multiple page sizes. The exact organization is implementation-specific."] },
      { title: "Misses and faults", paragraphs: ["A TLB miss means the translation is not in that cache; it does not automatically mean the page is absent or invalid. A page-table walk can find a valid mapping and fill the TLB. A fault occurs when the access cannot proceed under the current mapping or permissions and requires software handling.", "Translation caching interacts with address-space changes and mapping updates. Systems use architecture-specific mechanisms to avoid using stale translations when mappings change."] },
    ],
    example: "A load first touches a valid mapped page whose translation is not cached. A page-table walk can refill the TLB; no page fault is required if the mapping and permissions are valid.",
    takeaway: "A TLB miss and a page fault are different events, and neither is the same as a data-cache miss.",
    sources: [{ source: "sarangi", location: "§11.4.3–11.4.5, pp. 546–553" }, { source: "hennessy", location: "§2.4, p. 105; Appendix B.4" }, { source: "mit", location: "Lecture 16, Virtual Memory, p. 479" }],
  },
  memory: {
    overview: "The memory controller manages requests between the processor's on-chip hierarchy and external memory such as DRAM.",
    sections: [
      { title: "Requests to DRAM", paragraphs: ["When a request cannot be satisfied by an appropriate on-chip source, it can reach a memory controller. The controller schedules operations to memory channels and DRAM banks, subject to timing and ordering constraints. Modern DRAM has internal rows and banks; accesses do not all have identical cost.", "A controller can have several requests in flight. Locality, bank conflicts, queueing, channel bandwidth and the pattern of reads and writes can affect observed latency and throughput."] },
      { title: "Latency is not bandwidth", paragraphs: ["Latency describes how long a particular request takes; bandwidth describes how much data can be transferred over time. Multiple independent requests can overlap and use available bandwidth even when each individual request has substantial latency.", "The app shows a conceptual controller and simulated cache/memory timing. It does not measure DRAM timings, physical channels, row-buffer state or the actual memory controller of the current machine."] },
    ],
    example: "A linked-list traversal can expose a long chain of dependent misses. Independent array streams may have more opportunities to overlap requests, subject to available bandwidth.",
    takeaway: "Memory performance depends on overlap, locality and contention as well as a nominal access latency.",
    sources: [{ source: "hennessy", location: "§2.3, p. 96; §2.5, p. 112" }, { source: "sarangi", location: "§11.3, p. 532" }, { source: "mit", location: "Lecture 14, The Memory Hierarchy, p. 381" }],
  },
  retire: {
    overview: "Retirement makes completed instructions part of the architectural execution in the required program order.",
    sections: [
      { title: "Completion versus commitment", paragraphs: ["In an out-of-order processor, an instruction can finish execution before older instructions. Its result may be available internally to dependent work, but the machine must still preserve a precise architectural view. Retirement advances through eligible instructions in program order.", "A reorder buffer or a related structure records in-flight ordering and completion. A completed instruction near the back of the window may wait behind an older cache miss, exception or other unresolved event before it can retire."] },
      { title: "Precise state and speculation", paragraphs: ["Precise exceptions require the architectural state to correspond to a well-defined point in the instruction stream. If an older instruction faults or a branch is mispredicted, younger speculative results must not be committed as if they were part of the correct execution.", "Stores have additional interactions with store buffers and the memory-ordering model. Retiring a store is not necessarily the same instant at which every other core observes its data."] },
    ],
    example: "A younger add finishes before an older load. It can wait in the reorder buffer until the load completes and both reach the head in program order.",
    takeaway: "Execution can be out of order while architectural commitment remains ordered and precise.",
    sources: [{ source: "fog", location: "§6.7, p. 84; §8.10, p. 118" }, { source: "sarangi", location: "§10.8.3, p. 456; §10.11.4, p. 492" }, { source: "hennessy", location: "Chapter 3, instruction-level parallelism" }],
  },
  interrupt: {
    overview: "Interrupt and exception mechanisms transfer control to privileged software when an event needs operating-system or system-level handling.",
    sections: [
      { title: "Events and handlers", paragraphs: ["An interrupt is generally associated with an external or asynchronous event, while an exception is associated with an instruction or synchronous condition. Terminology and details vary by architecture. The processor identifies a handler and changes the execution context according to architectural rules.", "The operating system's handler may save additional state, inspect the cause, service a device, resolve a fault or terminate a process. A system call is a deliberate transition to a service interface, not the same thing as an arbitrary device interrupt."] },
      { title: "Precise handling", paragraphs: ["For precise exceptions, the visible state must identify a coherent boundary in the instruction stream. Out-of-order execution complicates this because younger work may already have executed; speculative results must not appear as committed work when control is transferred.", "Privilege levels and protection rules restrict which operations software may perform. The specific entry sequence, saved state and return mechanism depend on the ISA and operating system."] },
    ],
    example: "A load accesses a valid virtual address whose page is not currently mapped. A page-fault handler may establish the mapping and resume the instruction, or report an invalid access.",
    takeaway: "Interrupts and exceptions are architectural control transfers; the operating system supplies much of the policy and handler work.",
    sources: [{ source: "sarangi", location: "§10.8, pp. 455–463; §13.6.2, p. 686" }, { source: "mit", location: "Lecture 18, Devices & Interrupts, p. 541" }, { source: "hennessy", location: "§2.4, p. 105" }],
  },
  interconnect: {
    overview: "An on-chip interconnect carries requests and responses among cores, cache slices, memory controllers and other agents.",
    sections: [
      { title: "Moving requests around the chip", paragraphs: ["A multicore chip needs paths for cache requests, data responses, coherence messages and traffic to shared resources. Implementations use different topologies, including rings, meshes and other fabrics. The floorplan's ring/mesh label is conceptual, not a claim about a specific processor.", "Distance, routing, arbitration and traffic levels can influence latency. A shared cache slice or memory controller can become a point of contention even when individual cores have independent work."] },
      { title: "Bandwidth, sharing and coherence", paragraphs: ["Interconnect capacity must be shared among agents. A workload with many misses or coherence transfers can consume bandwidth needed by other cores. Data movement and coherence control traffic may contend for related resources, depending on the design.", "Coherence is a protocol governing shared cache-line behavior; the fabric is a transport mechanism that carries messages. Having a fast connection does not by itself define memory-consistency rules or make a program race-free."] },
    ],
    example: "Two cores repeatedly write different words on the same cache line. Coherence transfers can move ownership between cores and generate interconnect traffic even though the variables differ.",
    takeaway: "A multicore processor's data paths and shared bandwidth matter alongside each core's execution units.",
    sources: [{ source: "sarangi", location: "§12.4.6, p. 596; §12.6, p. 620" }, { source: "hennessy", location: "§5.4, p. 378; Appendix F" }, { source: "mit", location: "Lecture 21, Parallel Processing, p. 626" }],
  },
} satisfies Record<Unit, ComponentLesson>;

export const CPU_REFERENCE_UNITS = Object.keys(CPU_REFERENCE) as Unit[];