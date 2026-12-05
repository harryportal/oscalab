import { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw, SkipForward, Activity, Zap } from "lucide-react";
import "./live-machine.css";
import { useLabActive, usePlaybackKeys } from "./ui";
import { applyAction } from "./ui-logic";

type Event = {
  kind: "dispatch" | "load" | "cache" | "ram" | "interrupt" | "save" | "handler" | "restore" | "storage";
  thread: string;
  title: string;
  detail: string;
  path: string;
  register: string;
  cache: string;
  memory: string;
  irq: string;
};
const events: Event[] = [
  {
    kind: "dispatch",
    thread: "T1",
    title: "Scheduler dispatches thread T1",
    detail:
      "The kernel selects runnable thread T1. Its saved register state is restored and user-mode execution resumes on core 0.",
    path: "cpu",
    register: "RIP 0x401000 · RAX 0",
    cache: "L1 ready",
    memory: "Page A → frame 2",
    irq: "none",
  },
  {
    kind: "load",
    thread: "T1",
    title: "T1 requests a load",
    detail:
      "The CPU issues a load from a virtual address. Address translation and cache lookup happen in hardware; the OS is not involved on every hit.",
    path: "cache",
    register: "RIP 0x401004 · LOAD [A]",
    cache: "L1 lookup",
    memory: "Page A → frame 2",
    irq: "none",
  },
  {
    kind: "cache",
    thread: "T1",
    title: "L1 cache miss; check lower levels",
    detail:
      "The cache hierarchy checks for the requested line. This teaching model compresses L2/L3 into a single shared-cache stage.",
    path: "cache",
    register: "RIP 0x401004 · stalled",
    cache: "L1 MISS · LLC MISS",
    memory: "Frame 2 requested",
    irq: "none",
  },
  {
    kind: "ram",
    thread: "T1",
    title: "Cache line fetched from DRAM",
    detail:
      "The memory controller returns a cache line from DRAM to the CPU caches. The instruction can then complete.",
    path: "ram",
    register: "RAX ← 42 · RIP 0x401008",
    cache: "L1 line A: 42",
    memory: "Frame 2 read",
    irq: "none",
  },
  {
    kind: "storage",
    thread: "T1",
    title: "NVMe command submitted",
    detail:
      "The OS driver places an I/O command in a submission queue and rings the device doorbell. The device can perform DMA without the CPU copying every byte.",
    path: "storage",
    register: "Kernel → user return",
    cache: "L1 line A: 42",
    memory: "DMA buffer allocated",
    irq: "pending I/O",
  },
  {
    kind: "dispatch",
    thread: "T1",
    title: "T1 continues user-mode work",
    detail:
      "While the storage device processes its request, the CPU can execute instructions. Device work and CPU work overlap.",
    path: "cpu",
    register: "RIP 0x401020 · RAX 42",
    cache: "L1 line A: 42",
    memory: "DMA buffer ready",
    irq: "pending I/O",
  },
  {
    kind: "interrupt",
    thread: "T1",
    title: "NVMe completion interrupt arrives",
    detail:
      "The device signals completion (typically via MSI/MSI-X). The CPU recognizes the interrupt at an architectural boundary and enters a kernel interrupt handler.",
    path: "interrupt",
    register: "T1 interrupted at RIP 0x401024",
    cache: "L1 line A: 42",
    memory: "DMA buffer updated",
    irq: "NVMe completion",
  },
  {
    kind: "save",
    thread: "T1",
    title: "CPU enters kernel interrupt context",
    detail:
      "Hardware and kernel entry code preserve the state required to service the interrupt. Exactly which state is saved depends on architecture and entry path.",
    path: "cpu",
    register: "T1 state preserved",
    cache: "L1 line A: 42",
    memory: "DMA buffer updated",
    irq: "in service",
  },
  {
    kind: "handler",
    thread: "T1",
    title: "Driver handles I/O completion",
    detail:
      "The kernel acknowledges the completion, updates I/O state, and may wake a thread waiting for the result. An interrupt does not necessarily cause a context switch.",
    path: "storage",
    register: "Kernel handler executing",
    cache: "L1 line A: 42",
    memory: "Completion visible",
    irq: "acknowledged",
  },
  {
    kind: "save",
    thread: "T1",
    title: "Scheduler decides to switch threads",
    detail:
      "In this illustrative scenario, T1 yields after the handler. The kernel saves its remaining scheduling context and selects ready thread T2.",
    path: "cpu",
    register: "T1 context → saved",
    cache: "L1 line A: 42",
    memory: "T1 stack retained",
    irq: "none",
  },
  {
    kind: "restore",
    thread: "T2",
    title: "Restore T2 and switch address space",
    detail:
      "The kernel loads T2’s saved CPU context and switches to its address-space context as required. TLB behavior depends on architecture and address-space tagging.",
    path: "cpu",
    register: "T2 RIP 0x502000 · RAX 7",
    cache: "Caches may remain warm",
    memory: "T2 page table active",
    irq: "none",
  },
  {
    kind: "ram",
    thread: "T2",
    title: "T2 accesses its memory",
    detail:
      "T2 executes on the same physical core, using its own virtual address space. Hardware translates addresses and accesses the shared physical memory system.",
    path: "ram",
    register: "T2 RIP 0x502004 · RAX 7",
    cache: "L1 line B: 7",
    memory: "Page B → frame 1",
    irq: "none",
  },
];
export default function LiveMachine() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [paths, setPaths] = useState(true);
  const event = events[index];
  useEffect(() => {
    if (!playing) return;
    const handle = window.setInterval(
      () =>
        setIndex((i) => {
          if (i >= events.length - 1) {
            setPlaying(false);
            return i;
          }
          return i + 1;
        }),
      1100 / speed,
    );
    return () => window.clearInterval(handle);
  }, [playing, speed]);
  const history = useMemo(
    () =>
      events
        .slice(0, index + 1)
        .reverse()
        .slice(0, 5),
    [index],
  );
  const go = (i: number) => {
    setIndex(Math.max(0, Math.min(events.length - 1, i)));
    setPlaying(false);
  };
  const labActive = useLabActive();
  useEffect(() => {
    if (!labActive) setPlaying(false);
  }, [labActive]);
  usePlaybackKeys((action) => {
    if (action === "toggle") setPlaying((v) => !v);
    else go(applyAction(index, events.length - 1, action));
  });
  return (
    <section className="machine-lab" aria-label="Live motherboard operating system simulator">
      <div className="machine-top">
        <div>
          <div className="machine-kicker">
            <Activity size={14} /> LIVE SYSTEM TRACE / DETERMINISTIC TEACHING MODEL
          </div>
          <h2>Watch the machine execute.</h2>
          <p>
            Step through CPU execution, cache misses, DRAM reads, device interrupts, and a thread context
            switch. The highlighted routes show conceptual data flow, not literal PCB traces.
          </p>
        </div>
        <div className="machine-status">
          <span className={playing ? "machine-led running" : "machine-led"} />
          {playing ? "RUNNING" : "PAUSED"}{" "}
          <small>
            EVENT {index + 1} / {events.length}
          </small>
        </div>
      </div>
      <div className="machine-layout">
        <div className="machine-visual">
          <div className="machine-visual-top">
            <span>HARDWARE ACTIVITY MAP</span>
            <label>
              <input type="checkbox" checked={paths} onChange={(e) => setPaths(e.target.checked)} /> Show
              routes
            </label>
          </div>
          <svg
            viewBox="0 0 780 440"
            className="machine-diagram"
            role="img"
            aria-label={`Hardware diagram: ${event.title}`}
          >
            <defs>
              <pattern id="machine-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path d="M24 0H0V24" fill="none" stroke="#35524b" strokeWidth=".5" />
              </pattern>
              <linearGradient id="machine-cpu" x1="0" x2="1" y1="0" y2="1">
                <stop stopColor="#6c8582" />
                <stop offset="1" stopColor="#253c40" />
              </linearGradient>
            </defs>
            <rect width="780" height="440" rx="10" fill="#0c1a1b" />
            <rect width="780" height="440" fill="url(#machine-grid)" opacity=".8" />
            <rect
              x="32"
              y="30"
              width="715"
              height="377"
              rx="17"
              fill="#142b28"
              stroke="#4e7b68"
              strokeWidth="3"
            />
            <g opacity=".35" stroke="#5eaa87" fill="none">
              {Array.from({ length: 17 }, (_, i) => (
                <path key={i} d={`M${50 + i * 39} 45 v${30 + (i % 4) * 11} h${20 + (i % 3) * 13}`} />
              ))}
            </g>
            <g>
              <rect
                x="85"
                y="77"
                width="315"
                height="242"
                rx="13"
                fill="#0d1a1d"
                stroke="#9caaa3"
                strokeWidth="7"
              />
              <rect
                x="102"
                y="94"
                width="281"
                height="208"
                rx="8"
                fill="url(#machine-cpu)"
                stroke="#cadbd0"
                strokeWidth="2"
              />
              <text x="242" y="120" textAnchor="middle" fill="#e7f8ee" fontSize="14" fontWeight="700">
                CPU PACKAGE
              </text>
              <text x="242" y="138" textAnchor="middle" fill="#c0d2ce" fontSize="10">
                ONE PHYSICAL CORE · TWO THREADS
              </text>
              <rect
                x="125"
                y="157"
                width="114"
                height="79"
                rx="7"
                fill={event.thread === "T1" ? "#214e6c" : "#25383e"}
                stroke={event.thread === "T1" ? "#78bfff" : "#617e7e"}
                strokeWidth="2"
              />
              <rect
                x="251"
                y="157"
                width="114"
                height="79"
                rx="7"
                fill={event.thread === "T2" ? "#1c5947" : "#25383e"}
                stroke={event.thread === "T2" ? "#65f3b4" : "#617e7e"}
                strokeWidth="2"
              />
              <text x="182" y="188" textAnchor="middle" fill="#e5f2f6" fontSize="17" fontWeight="700">
                T1
              </text>
              <text x="182" y="207" textAnchor="middle" fill="#c3d6dc" fontSize="10">
                {event.thread === "T1" ? "EXECUTING" : "SAVED / READY"}
              </text>
              <text x="308" y="188" textAnchor="middle" fill="#e5f2f6" fontSize="17" fontWeight="700">
                T2
              </text>
              <text x="308" y="207" textAnchor="middle" fill="#c3d6dc" fontSize="10">
                {event.thread === "T2" ? "EXECUTING" : "READY / SAVED"}
              </text>
              <rect x="125" y="249" width="240" height="37" rx="5" fill="#172b31" stroke="#6d9294" />
              <text x="245" y="272" textAnchor="middle" fill="#a5e3e7" fontSize="12">
                L1 / L2 / LLC CACHE
              </text>
            </g>
            <g>
              <rect
                x="481"
                y="72"
                width="215"
                height="137"
                rx="8"
                fill="#101e22"
                stroke="#819b8c"
                strokeWidth="3"
              />
              {[0, 1, 2, 3].map((i) => (
                <g key={i}>
                  <rect
                    x={500 + i * 48}
                    y="87"
                    width="33"
                    height="107"
                    rx="3"
                    fill="#1c3534"
                    stroke="#6caa88"
                  />
                  <rect x={505 + i * 48} y="97" width="23" height="16" fill="#0b1819" />
                  <rect x={505 + i * 48} y="123" width="23" height="16" fill="#0b1819" />
                  <rect x={505 + i * 48} y="149" width="23" height="16" fill="#0b1819" />
                </g>
              ))}
              <text x="589" y="224" textAnchor="middle" fill="#b2dfc4" fontSize="13">
                DDR MEMORY
              </text>
            </g>
            <g>
              <rect
                x="479"
                y="275"
                width="214"
                height="76"
                rx="7"
                fill="#1b3130"
                stroke="#80a18e"
                strokeWidth="3"
              />
              <rect x="491" y="287" width="51" height="49" fill="#0d191b" />
              <rect x="551" y="287" width="51" height="49" fill="#0d191b" />
              <rect x="611" y="287" width="51" height="49" fill="#0d191b" />
              <text x="587" y="371" textAnchor="middle" fill="#b2dfc4" fontSize="13">
                NVMe SSD / PCIe
              </text>
            </g>
            {paths && (
              <g fill="none" strokeLinecap="round" strokeWidth="5" className="machine-routes">
                <path className={event.path === "cache" ? "route-active" : "route-muted"} d="M245 235V250" />
                <path
                  className={event.path === "ram" ? "route-active" : "route-muted"}
                  d="M367 267H428V148H480"
                />
                <path
                  className={event.path === "storage" ? "route-active" : "route-muted"}
                  d="M368 280H435V311H479"
                />
                <path
                  className={event.path === "interrupt" ? "route-irq" : "route-muted"}
                  d="M480 340H450V390H61V196H85"
                />
                <path
                  className={event.path === "cpu" ? "route-active" : "route-muted"}
                  d="M183 149V139H309V149"
                />
              </g>
            )}
            {paths && (event.path === "ram" || event.path === "storage" || event.path === "interrupt") && (
              <circle r="7" fill={event.path === "interrupt" ? "#f7c878" : "#7df6c3"}>
                <animateMotion
                  dur="1.5s"
                  repeatCount="indefinite"
                  path={
                    event.path === "ram"
                      ? "M367 267H428V148H480"
                      : event.path === "storage"
                        ? "M368 280H435V311H479"
                        : "M480 340H450V390H61V196H85"
                  }
                />
              </circle>
            )}
            <text x="390" y="425" textAnchor="middle" fill="#83a99b" fontSize="11">
              SIMPLIFIED LOGICAL ROUTES · NOT PHYSICAL BUS WIRING
            </text>
          </svg>
          <div className="machine-controls">
            <button
              className="machine-primary"
              onClick={() => {
                if (index === events.length - 1) setIndex(0);
                setPlaying((v) => !v);
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? "Pause" : "Play"}
            </button>
            <button onClick={() => go(index + 1)} disabled={index === events.length - 1}>
              <SkipForward size={16} /> Step
            </button>
            <button onClick={() => go(0)}>
              <RotateCcw size={16} /> Reset
            </button>
            <label>
              Speed{" "}
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                <option value={0.5}>0.5×</option>
                <option value={1}>1×</option>
                <option value={2}>2×</option>
              </select>
            </label>
          </div>
          <input
            className="machine-scrubber"
            aria-label="Event position"
            type="range"
            min="0"
            max={events.length - 1}
            value={index}
            onChange={(e) => go(Number(e.target.value))}
          />
          <div className="machine-ticks">
            <span>START</span>
            <span>CPU + CACHE</span>
            <span>I/O INTERRUPT</span>
            <span>CONTEXT SWITCH</span>
          </div>
        </div>
        <div className="machine-inspect">
          <div className="machine-event-label">
            <Zap size={15} /> CURRENT EVENT <span>#{String(index + 1).padStart(2, "0")}</span>
          </div>
          <h3>{event.title}</h3>
          <p>{event.detail}</p>
          <div className="machine-metrics">
            <div>
              <span>RUNNING THREAD</span>
              <strong>{event.thread} / CORE 0</strong>
            </div>
            <div>
              <span>CPU REGISTERS / CONTEXT</span>
              <strong>{event.register}</strong>
            </div>
            <div>
              <span>CACHE</span>
              <strong>{event.cache}</strong>
            </div>
            <div>
              <span>MEMORY</span>
              <strong>{event.memory}</strong>
            </div>
            <div>
              <span>INTERRUPT</span>
              <strong>{event.irq}</strong>
            </div>
          </div>
          <div className="machine-event-label">RECENT EVENTS</div>
          <div className="machine-history">
            {history.map((e, i) => (
              <button key={index - i} onClick={() => go(index - i)}>
                <span>{String(index - i + 1).padStart(2, "0")}</span>
                {e.title}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="machine-disclaimer">
        <strong>Accuracy note:</strong> This is a deterministic conceptual demonstration, not an emulator or
        real-time hardware monitor. The scenario deliberately shows an I/O completion followed by a scheduling
        decision; interrupts do not inherently force context switches. CPU caches, memory controllers and
        interrupt routing are largely internal to chips, not visible on the motherboard surface.
      </div>
    </section>
  );
}
