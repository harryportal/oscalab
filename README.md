# OS Lab — CPU engine update (December 2026)

## New: cycle-stepped out-of-order CPU lab

Choose **Out-of-order CPU** in the sidebar. Edit a small teaching-ISA program (MOV, ADD, MUL, LOAD), change dispatch/retirement width and reorder-buffer capacity, and step through actual deterministic model transitions. Inspect the register alias table, physical register values, in-flight operations, issue/complete/retire cycles and committed architectural registers. The model enforces true data dependencies, one issue per execution-unit class per cycle, configurable instruction latencies, and in-order retirement. It is **not** a cycle-accurate x86 processor or a representation of actual hardware internals.

Run model tests: `npm run test:cpu` (Node 22+).

## Real execution remains separate

The **C++ to CPU** lab traces a standalone `main()` using Linux ptrace or macOS emulation with Qiling and Zig. The backend also retains its Unicorn function-mode API on macOS. The backend is not a security sandbox: never expose it publicly or run untrusted source.

## Run

`npm install && npm run dev` for the UI. For C++ execution, install backend requirements in a Python virtual environment and run `python backend/server.py`. On macOS, install `backend/requirements-macos.txt` (Unicorn, Capstone, Qiling and Zig).

On macOS, standalone mode builds a static x86-64 Linux executable with Zig and runs it under Qiling. User-function instructions are traced; library instructions run without trace entries. Output and exit status appear in diagnostics. The first compilation may take several minutes while Zig builds its runtime cache. Execution is emulated, not native or cycle-accurate. The historical notes below describe earlier versions and may not reflect current capabilities.

In the C++ Workbench, choose C++11, C++14, C++17, C++20 (the default), or C++23 before compiling. Availability depends on the installed compiler; unsupported standards are reported as compiler diagnostics.

The Workbench keeps its draft, settings, playback position and latest trace in browser session storage for the current tab, so they survive page reloads. A warning appears if browser storage is unavailable or full.

Unified Execution models branch prediction and recovery, bounded load/store queues, SIMD execution resources and simultaneous trace replicas. New macOS Qiling traces capture XMM/YMM 0–15 architectural snapshots when vector instructions are present; other vector values may be unavailable. These are teaching models: wrong-path instructions are not captured, replicas are not observed native threads, and timings are not hardware measurements.

**Hardware → CPU Component Reference** provides searchable, source-cited lessons with an AI-generated illustrative die and a conceptual functional map. Component positions on the image are not physical measurements, and DRAM is external to the die. The lessons are available offline; citations identify the supplied books and, where available, link to online sources.

OSTEP chapter experiments use editable C++20 programs. Host observations exercise real OS APIs; model programs simulate the selected behavior. Edited programs run natively with the user's permissions, not in a security sandbox. Run only trusted code. The Format action requires `clang-format` (available through Xcode command line tools on macOS).

---

# OS Lab

An interactive operating systems learning prototype inspired by *Operating Systems: Three Easy Pieces*.

## Start locally

Requires Node.js 20+ and an internet connection for the initial dependency install.

```bash
npm install
npm run dev
```

Open the URL printed by Vite (normally http://localhost:5173).

## Included

- **Motherboard Explorer (new):** detailed interactive top-down ATX-style PCB with CPU socket, four RAM slots, VRM, chipset, PCIe, NVMe SSD, UEFI flash, network controller, connector details and PCB traces. Select any component to inspect its function and OS relationship; show/hide conceptual signal paths and labels, zoom, and launch related labs.


- CPU scheduling: Round Robin, FCFS, SJF; step/run/reset, quantum, execution timeline and metrics.
- Race conditions: deterministic two-thread lost-update trace with registers and shared memory.
- Virtual address translation: interactive page table mapping, frame selection and binary/decimal address display.
- OSTEP-inspired concept library, mobile layout and explanatory prompts.

## Scope and modeling assumptions

The motherboard is a representative illustration, not a photo, electrically accurate PCB layout, or model of any specific commercial motherboard. Signal paths are conceptual. The examples are educational simulations, not a real kernel emulator. All scheduling jobs arrive at time zero, context-switch overhead is excluded, and CPU utilization is therefore 100% whenever the scheduler is executing. The race trace is one fixed interleaving. Memory translation uses an 8-bit address space, 64-byte pages and a fixed fully mapped page table.

## Roadmap

Add interactive process creation and context switching, TLBs, page replacement, mutexes, semaphores, deadlocks, filesystems, crash consistency, chapter-based progress and challenge mode.

## Live Machine Trace (new)

The Motherboard Explorer now includes **Watch the machine execute**, a 12-event deterministic teaching trace illustrating dispatch, cache lookup/miss, DRAM fetch, NVMe I/O, completion interrupt, kernel handling, and a subsequent context switch. Use Play/Pause, Step, Reset, speed, and the timeline scrubber. This is a conceptual model, not an emulator or physical trace reconstruction.

## Modern CPU deep dive

The **Inside the CPU** page now includes a photorealistic illustrative die, selectable microarchitecture blocks, and four deterministic step-by-step experiments: out-of-order execution, cache miss to DRAM, branch misprediction, and timer interrupt/context switch. The same component is used inside the motherboard's connected explorer. The die is AI-generated and is not an accurate floorplan of a specific processor. Simulations are conceptual, not cycle accurate.

## Multicore CPU lab (new)
Open **Multicore CPU** from the sidebar. The deterministic simulator models 2 or 4 cores, per-core pipeline stages, private L1/L2 representations, a shared LLC, interconnect traffic, MESI-like line ownership, and scheduler quantum boundaries. Use Play, Step, Reset, the event scrubber, and the core inspector. This is a teaching model, not a cycle-accurate CPU emulator. Each event advances one selected core rather than all cores simultaneously; the UI shows core interleaving and coherence effects.

## Code-driven CPU experiment (new)
Open **C++ to CPU** in the sidebar. Change the three C++ function arguments, then step through the illustrative x86-64 System V instruction sequence. Observe the fetch/decode/execute/retire milestones, integer execution units, architectural registers and return value. This is a deterministic instructional model, not live compilation, a cycle-accurate simulator, or a gem5 integration. We deliberately avoid adding gem5 until a reproducible backend integration can be built and tested.

## Real C++ compilation and instruction tracing (new)

The **C++ to CPU** page now connects to a local Clang/ptrace backend rather than using hardcoded assembly.

### Requirements

- **Linux x86-64** (native tracing uses Linux `ptrace`; this will not run directly on macOS or Windows)
- Python 3.10+, `clang++`, `nm`, and `objdump`
- Node.js and npm for the React frontend

In terminal 1, from the project root:

```bash
python3 backend/server.py
```

In terminal 2:

```bash
npm install
npm run dev
```

Open http://localhost:5173, select **C++ to CPU**, edit `compute(int a, int b, int c)`, and click **Compile & trace real instructions**.

The backend compiles the source with Clang, finds the `compute` symbol, starts the resulting native executable under Linux ptrace, breaks at `compute`, and single-steps its instructions. The frontend displays actual disassembly and snapshots of architectural registers. Compiler errors appear in the UI. The backend limits trace length to 150 instructions and applies basic CPU and address-space resource limits.

**Security:** This backend is **NOT a sandbox**. Compiled C++ is native executable code and can be malicious even without `#include`. Only run code you trust, on a disposable local development environment. The backend binds to `127.0.0.1` and should never be exposed publicly or deployed as a multi-user service. A future public deployment requires real isolation (container/VM boundaries, seccomp, namespaces, resource quotas, and authentication).

**Scope:** This version supports a C++ `int compute(int,int,int)` function, integer inputs, and Clang `-O0/-O1/-O2`. It traces **architectural x86-64 instructions**, not real internal CPU pipeline activity. Linux `ptrace` is not available on macOS; use a Linux x86-64 VM or remote Linux environment for the backend. It does not yet support arbitrary C++ programs, standard library I/O, full memory inspection, or gem5.

### Backend tests

```bash
cd backend
python3 -m unittest -v
```

## Expanded native execution (December 2026)

The **C++ to CPU** lab now offers **Function lab** and **Standalone main()** modes. Standalone mode compiles trusted C++20 source with Clang, allows headers, locates `main` in the executable, and single-steps instructions inside `main` via Linux x86-64 `ptrace`. The trace stops when execution leaves `main` (including external function calls), at an exception/signal, or at the 600-step limit. This is **not full-program instruction tracing**. Code is compiled and executed natively; the backend is **not a security sandbox**. Never use untrusted input or expose the service publicly.

The microarchitecture panel is an **illustrative, explicitly hypothetical two-wide pipeline** derived from the real instruction sequence. It is **not** gem5, cycle-accurate simulation, actual CPU execution-port scheduling, physical-register tracking, or a true reorder buffer. The estimates do not account for dependencies, branch speculation, memory latency or resource conflicts. The next substantial backend milestone is a genuine configurable OoO model or gem5 integration.

## macOS x86-64 function emulation (experimental)

The local backend now detects macOS and uses Clang to compile a **self-contained** `compute(int,int,int)` function to Intel-syntax x86-64 assembly. Keystone assembles that compiler output, and Unicorn emulates the resulting machine instructions while Capstone disassembles them for the trace. This is **not native execution on Apple Silicon**, and it does **not** simulate CPU pipeline timing. The backend still uses Linux `ptrace` on Linux x86-64.

Install the optional macOS dependencies:

```bash
python3 -m pip install -r backend/requirements-macos.txt
python3 backend/server.py
```

Run the frontend using `npm run dev` (any localhost port is supported by the CORS preflight). Choose **Function lab**. The emulator supports self-contained integer functions only: no standard library, syscalls, external function calls, global RIP-relative references, or arbitrary `main()` programs. Unsupported instructions and compilation failures are reported. This is **not a security sandbox**; only run trusted source locally. Do not expose the backend publicly.

The macOS emulator integration is experimental and has **not been end-to-end verified on macOS** in this environment. Python syntax checks passed, but the optional Python packages could not be installed here because package network access is unavailable.

### macOS: Keystone-free x86-64 emulation

The macOS function lab now uses Clang to compile an x86-64 Mach-O object,
extracts the actual `__TEXT,__text` function bytes and emulates them in Unicorn.
**Keystone is no longer required.** It rejects functions with unresolved
relocations, calls, syscalls, or unsupported execution paths. It does not
implement an OS, linker, or sandbox, and is intended for trusted code only.

```sh
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-macos.txt
python -c 'import unicorn, capstone; print("CPU dependencies OK")'
python backend/server.py
```

In a second terminal, run `npm install && npm run dev`.
If an older environment contains a broken Keystone installation, it can stay
installed: this version does not import it. Optionally uninstall with
`python -m pip uninstall keystone-engine`.

The Mach-O extraction tests were run on Linux with Clang's macOS cross-target.
Full Unicorn execution on macOS must still be verified on the user's machine.

## New CPU Memory & Branches lab

The sidebar now includes **CPU Memory & Branches**, containing editable, deterministic experiments for MESI-inspired private L1 coherence, false sharing, lost updates, and a 2-bit saturating branch predictor. Run `npm run test:cpu` to execute the engine tests. The models intentionally simplify cache line contents, writeback, speculative instructions, and timing. They are not a full hardware simulator and should not be confused with the separate Clang/Unicorn architectural execution trace.

### Supported execution versus future work

The Clang/Unicorn function runner remains constrained and is not a sandbox for arbitrary untrusted C++ programs. This release does **not** add arbitrary C++ runtime support, a complete x86 decoder in the OoO engine, gem5, cycle-accurate timing, real performance-counter integration, or an OS kernel emulator. Those require separate substantial development and validation. The CPU Memory & Branches models use their own editable teaching instruction format.

## Unified execution lab (new)

Open **C++ to CPU**, compile a supported function using the local backend, and scroll to **Unified Execution / CPU + Cache + Multicore**. The compiler-produced instruction trace is the input to a deterministic, cycle-stepped teaching simulator. Configure 1/2/4 cores, trace replicas, issue width and quantum; inspect per-core reorder buffers, modelled cache-line movement, inferred DRAM accesses, and event logs. Use Step cycle / Back / Finish / Reset to replay.

**Accuracy boundary:** The architectural instruction sequence and register snapshots come from the real Clang + Unicorn/ptrace path. Core timing, instruction dependencies (heuristically inferred from disassembly), cache hierarchy, and scheduler are simulated. Additional threads are independent *replicas* of the one trace, not real OS threads. The scheduler switches at drained ROB boundaries. Memory addresses are inferred only for simple bracketed operands; unresolved accesses are omitted. The simulator does not implement complete x86 semantics, memory ordering, a coherent multicore cache protocol, or real pipeline timing. This release does not integrate gem5.

Verification: `npm run test:cpu` (16 passing simulation tests) and `python -m unittest discover -s backend -p 'test*.py'` (8 passing backend tests). Browser build not verified in the build environment because npm dependency installation timed out. macOS Unicorn end-to-end execution still requires local verification.

## One-command local startup (macOS / Linux)

From the project root:

```bash
./start.sh
```

The launcher creates `.venv` (preferring Python 3.11), installs the Unicorn/Capstone backend dependencies and npm dependencies if needed, starts the backend and Vite, prints the frontend URL, and stops both when you press Ctrl+C. Logs are in `.run/`. It requires Python 3, Node.js, npm, and Clang. Native tracing still requires Linux x86-64; macOS uses the constrained Unicorn emulator. **The backend is not a sandbox for untrusted code.**
