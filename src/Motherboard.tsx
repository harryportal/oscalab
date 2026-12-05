import React, { useState } from "react";
import { ArrowRight, Cpu, Info, Layers, MemoryStick, Play, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import "./motherboard.css";
import LiveMachine from "./LiveMachine";
import CpuLab from "./DeepCpu";
import { useCallback } from "react";
import "./machine-bridge.css";
export type BoardLab = "scheduling" | "race" | "memory";
type Part = {
  id: string;
  name: string;
  sub: string;
  role: string;
  detail: string;
  connection: string;
  lab?: BoardLab;
  x: number;
  y: number;
};
const parts: Part[] = [
  {
    id: "cpu",
    name: "CPU / processor",
    sub: "LGA processor socket",
    role: "Executes instructions",
    detail:
      "The CPU contains cores, registers, caches and execution units. The operating system schedules threads onto logical CPUs, handles interrupts and coordinates context switches. The package sits in a socket under a cooler on a real machine.",
    connection: "Explore scheduling and how the OS shares processor time.",
    lab: "scheduling",
    x: 396,
    y: 250,
  },
  {
    id: "ram",
    name: "System memory",
    sub: "4× DDR5 DIMM slots",
    role: "Stores active program data",
    detail:
      "DRAM holds the physical pages that back process address spaces. The memory controller translates requests into DRAM commands. The OS maintains page tables; the CPU MMU and TLB perform address translation.",
    connection: "Follow a virtual address through a page table into a physical frame.",
    lab: "memory",
    x: 680,
    y: 255,
  },
  {
    id: "chipset",
    name: "Platform chipset",
    sub: "PCH / I/O hub",
    role: "Connects peripheral I/O",
    detail:
      "The chipset routes many lower-bandwidth I/O devices to the CPU. Modern systems connect high-speed PCIe and memory directly to the CPU, while the chipset provides additional connectivity.",
    connection: "Explore device I/O and interrupts (future lesson).",
    x: 557,
    y: 485,
  },
  {
    id: "pcie",
    name: "PCI Express slots",
    sub: "Expansion bus",
    role: "Connects GPUs and devices",
    detail:
      "PCIe is a high-speed point-to-point interconnect. Devices can use DMA to transfer data and raise interrupts to notify the CPU. The OS configures devices and exposes driver interfaces.",
    connection: "Explore device drivers, DMA and interrupts (future lesson).",
    x: 296,
    y: 554,
  },
  {
    id: "vrm",
    name: "Voltage regulation",
    sub: "VRM power stages",
    role: "Supplies stable CPU power",
    detail:
      "Voltage regulator modules convert power from the PSU into lower, tightly regulated voltages for the CPU. This is hardware power delivery, not the OS scheduler.",
    connection:
      "Hardware context: the OS can request performance states, but does not directly implement VRM switching.",
    x: 239,
    y: 163,
  },
  {
    id: "storage",
    name: "NVMe SSD",
    sub: "M.2 PCIe storage",
    role: "Persistent block storage",
    detail:
      "NVMe drives attach over PCIe and store data persistently. The OS sends I/O commands through a driver; filesystems organize persistent blocks into files, directories and metadata.",
    connection: "Explore filesystems, block I/O and crash consistency (future lesson).",
    x: 448,
    y: 411,
  },
  {
    id: "firmware",
    name: "UEFI firmware",
    sub: "Flash / boot firmware",
    role: "Initializes hardware at boot",
    detail:
      "Firmware runs before the operating system, initializes hardware and loads a bootloader. The bootloader loads the OS kernel, which takes over control of the machine.",
    connection: "Explore boot sequence and privilege transitions (future lesson).",
    x: 666,
    y: 526,
  },
  {
    id: "network",
    name: "Network controller",
    sub: "Ethernet / networking",
    role: "Moves packets to and from the host",
    detail:
      "The network controller receives and transmits frames, often using DMA ring buffers and interrupts. The OS network stack processes packets and provides sockets to applications.",
    connection: "Explore interrupt-driven I/O (future lesson).",
    x: 155,
    y: 438,
  },
];
const traces = Array.from({ length: 100 }, (_, i) => {
  const y = 38 + ((i * 47) % 595);
  const x = 30 + ((i * 73) % 710);
  const len = 25 + ((i * 29) % 130);
  return {
    d: `M${x} ${y} h${len * 0.36} l${len * 0.14} ${i % 2 ? 9 : -9} h${len * 0.5}`,
    opacity: 0.12 + (i % 4) * 0.035,
  };
});
const pinArray = (x: number, y: number, w: number, h: number, vertical = false) =>
  Array.from({ length: vertical ? Math.floor(h / 9) : Math.floor(w / 9) }, (_, i) => (
    <rect
      key={i}
      x={vertical ? x : x + i * 9}
      y={vertical ? y + i * 9 : y}
      width={vertical ? 5 : 4}
      height={vertical ? 4 : 5}
      fill="#a8a58a"
      opacity=".75"
    />
  ));
function BoardSvg({
  selected,
  onSelect,
  signals,
}: {
  selected: string;
  onSelect: (s: string) => void;
  signals: boolean;
}) {
  const click = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelect(id);
  };
  const active = (id: string) => (selected === id ? "selected-part" : "");
  return (
    <svg
      className="motherboard-svg"
      viewBox="0 0 820 660"
      role="group"
      aria-label="Detailed top-down illustration of a desktop motherboard with interactive CPU, memory, chipset, PCIe, SSD, networking, firmware and power components"
    >
      <defs>
        <linearGradient id="pcb" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#243d37" />
          <stop offset=".52" stopColor="#152d2a" />
          <stop offset="1" stopColor="#0b1c1e" />
        </linearGradient>
        <linearGradient id="metal" x1="0" x2="1" y1="0" y2="1">
          <stop stopColor="#d4d9d3" />
          <stop offset=".3" stopColor="#707e7d" />
          <stop offset=".65" stopColor="#aeb9b5" />
          <stop offset="1" stopColor="#4b5a5d" />
        </linearGradient>
        <linearGradient id="heatsink" x1="0" x2="1">
          <stop stopColor="#252f33" />
          <stop offset=".5" stopColor="#566268" />
          <stop offset="1" stopColor="#1d292e" />
        </linearGradient>
        <filter id="shadow">
          <feDropShadow dx="0" dy="9" stdDeviation="10" floodColor="#000" floodOpacity=".6" />
        </filter>
        <pattern id="fibers" width="13" height="13" patternUnits="userSpaceOnUse">
          <path d="M0 0H13M0 0V13" stroke="#a4e6bf" strokeWidth=".3" opacity=".13" />
        </pattern>
        <pattern id="pins" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1" fill="#b8a97a" opacity=".6" />
        </pattern>
      </defs>
      <g filter="url(#shadow)">
        <path
          d="M72 16H744Q760 16 760 32V611Q760 628 744 628H72Q56 628 56 612V33Q56 16 72 16Z"
          fill="url(#pcb)"
          stroke="#45695b"
          strokeWidth="3"
        />
        <path
          d="M72 16H744Q760 16 760 32V611Q760 628 744 628H72Q56 628 56 612V33Q56 16 72 16Z"
          fill="url(#fibers)"
        />
        <path d="M80 40H735V606H80Z" fill="none" stroke="#5d9478" strokeWidth="1" opacity=".24" />
      </g>
      {[
        [85, 43],
        [731, 43],
        [85, 597],
        [731, 597],
        [86, 320],
        [731, 320],
      ].map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r="9" fill="#071012" stroke="#678576" strokeWidth="2" />
          <circle cx={x} cy={y} r="4" fill="#334842" />
        </g>
      ))}
      <g fill="none" stroke="#65bd90" strokeWidth="1.1">
        {traces.map((t, i) => (
          <path key={i} d={t.d} opacity={t.opacity} />
        ))}
      </g>
      <g opacity=".25" fill="none" stroke="#89c7a6" strokeWidth="1">
        {Array.from({ length: 20 }, (_, i) => (
          <path key={i} d={`M${300 + i * 4} 115 V${130 + (i % 5) * 5} H${590 + i * 2} V${145 + i * 5}`} />
        ))}
      </g>
      <g>
        <rect x="57" y="75" width="31" height="224" rx="3" fill="#8c9797" stroke="#c1c7c2" />
        <rect x="62" y="86" width="22" height="27" fill="#222d32" />
        <rect x="62" y="119" width="22" height="32" fill="#2d3d46" />
        <rect x="62" y="157" width="22" height="21" fill="#1b252c" />
        <rect x="62" y="187" width="22" height="37" fill="#242e38" />
        <rect x="62" y="233" width="22" height="55" fill="#1b2930" />
        {Array.from({ length: 4 }, (_, i) => (
          <rect key={i} x="65" y={240 + i * 10} width="16" height="5" rx="1" fill="#4b6372" />
        ))}
      </g>
      <g className={"board-part " + active("vrm")} onClick={click("vrm")}>
        <rect x="110" y="61" width="282" height="70" rx="5" fill="url(#heatsink)" stroke="#84908c" />
        {Array.from({ length: 17 }, (_, i) => (
          <rect
            key={i}
            x={117 + i * 16}
            y="66"
            width="7"
            height="60"
            rx="1"
            fill={i % 2 ? "#151e22" : "#66747a"}
            opacity=".88"
          />
        ))}
        <rect x="112" y="146" width="83" height="160" rx="4" fill="url(#heatsink)" stroke="#65747b" />
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x="117" y={153 + i * 15} width="73" height="7" fill={i % 2 ? "#222c30" : "#59686d"} />
        ))}
        <rect className="hit" x="108" y="58" width="290" height="254" rx="8" />
      </g>
      <g className={"board-part " + active("cpu")} onClick={click("cpu")}>
        <rect
          x="278"
          y="137"
          width="230"
          height="225"
          rx="8"
          fill="#131e20"
          stroke="#a4b4b0"
          strokeWidth="6"
        />
        <rect
          x="293"
          y="150"
          width="202"
          height="200"
          rx="4"
          fill="#29383b"
          stroke="#b0bbb5"
          strokeWidth="2"
        />
        <rect
          x="309"
          y="165"
          width="171"
          height="171"
          rx="5"
          fill="url(#metal)"
          stroke="#e1e4d7"
          strokeWidth="2"
        />
        <rect x="324" y="180" width="142" height="141" rx="3" fill="#889997" stroke="#d8dcd4" />
        <path d="M334 190H456M334 311H456" stroke="#d5e2dc" opacity=".65" />
        <text
          x="395"
          y="225"
          fill="#263b3c"
          fontSize="14"
          fontWeight="700"
          textAnchor="middle"
          letterSpacing="3"
        >
          CPU
        </text>
        <text x="395" y="249" fill="#304244" fontSize="9" textAnchor="middle">
          MULTI-CORE PROCESSOR
        </text>
        <text x="395" y="267" fill="#34494a" fontSize="8" textAnchor="middle">
          LGA SOCKET
        </text>
        <path d="M289 142V358M500 142V358" stroke="#e3e5d6" strokeWidth="4" />
        <rect className="hit" x="278" y="137" width="230" height="225" rx="8" />
      </g>
      <g className={"board-part " + active("ram")} onClick={click("ram")}>
        {Array.from({ length: 4 }, (_, i) => {
          const x = 565 + i * 34;
          return (
            <g key={i}>
              <rect
                x={x}
                y="87"
                width="24"
                height="340"
                rx="3"
                fill="#0a1315"
                stroke="#66766d"
                strokeWidth="2"
              />
              <rect
                x={x + 4}
                y="103"
                width="16"
                height="305"
                fill={i % 2 ? "#222e30" : "#182b2b"}
                stroke="#8f9c82"
                strokeWidth=".7"
              />
              {Array.from({ length: 8 }, (_, j) => (
                <rect
                  key={j}
                  x={x + 5}
                  y={112 + j * 36}
                  width="14"
                  height="24"
                  fill="#111c1e"
                  stroke="#4b6560"
                  strokeWidth=".6"
                />
              ))}
              <rect x={x - 2} y="83" width="28" height="10" fill="#b0b6a9" />
              <rect x={x - 2} y="419" width="28" height="10" fill="#b0b6a9" />
            </g>
          );
        })}
        <rect className="hit" x="561" y="80" width="136" height="353" rx="7" />
      </g>
      <g className={"board-part " + active("storage")} onClick={click("storage")}>
        <rect
          x="306"
          y="388"
          width="257"
          height="47"
          rx="4"
          fill="#202a2b"
          stroke="#6d8780"
          strokeWidth="2"
        />
        <rect x="316" y="394" width="237" height="34" rx="2" fill="#263d38" stroke="#97ac8b" />
        <rect x="324" y="399" width="49" height="23" fill="#111d1d" />
        <rect x="379" y="399" width="49" height="23" fill="#111d1d" />
        <rect x="434" y="399" width="49" height="23" fill="#111d1d" />
        <text x="513" y="415" fontSize="10" fill="#c7d9ce" fontWeight="700">
          NVMe
        </text>
        <circle cx="550" cy="411" r="4" fill="#c4b998" />
        <rect className="hit" x="304" y="386" width="261" height="51" rx="4" />
      </g>
      <g className={"board-part " + active("chipset")} onClick={click("chipset")}>
        <rect
          x="489"
          y="449"
          width="136"
          height="125"
          rx="5"
          fill="url(#heatsink)"
          stroke="#8a9893"
          strokeWidth="2"
        />
        {Array.from({ length: 13 }, (_, i) => (
          <rect
            key={i}
            x={495 + i * 10}
            y="453"
            width="4"
            height="117"
            fill={i % 2 ? "#192529" : "#647479"}
          />
        ))}
        <rect x="515" y="478" width="84" height="67" fill="#1a292a" stroke="#94a9a1" />
        <text x="557" y="507" fill="#c4d2cc" fontSize="12" fontWeight="700" textAnchor="middle">
          PCH
        </text>
        <text x="557" y="523" fill="#819e96" fontSize="8" textAnchor="middle">
          CHIPSET
        </text>
        <rect className="hit" x="489" y="449" width="136" height="125" rx="5" />
      </g>
      <g className={"board-part " + active("pcie")} onClick={click("pcie")}>
        {[465, 519, 573].map((y, i) => (
          <g key={i}>
            <rect
              x="123"
              y={y}
              width={i === 1 ? 335 : 305}
              height="20"
              rx="2"
              fill="#101b1e"
              stroke="#889a91"
              strokeWidth="2"
            />
            <rect x="139" y={y + 5} width={i === 1 ? 305 : 275} height="8" fill="#3b5050" />
            {Array.from({ length: Math.floor((i === 1 ? 305 : 275) / 7) }, (_, j) => (
              <path key={j} d={`M${146 + j * 7} ${y + 6}v6`} stroke="#b6a98c" strokeWidth="1" />
            ))}
            <rect x="132" y={y - 3} width="7" height="26" fill="#d4d9c8" />
            <rect x={i === 1 ? 444 : 414} y={y - 3} width="10" height="26" fill="#c1c9bb" />
          </g>
        ))}
        <rect className="hit" x="120" y="460" width="345" height="137" rx="5" />
      </g>
      <g className={"board-part " + active("network")} onClick={click("network")}>
        <rect x="111" y="345" width="92" height="81" rx="3" fill="#2c4140" stroke="#7d9690" />
        <rect x="121" y="354" width="73" height="62" fill="#111d20" stroke="#526962" />
        <text x="158" y="381" textAnchor="middle" fill="#a8bdb2" fontSize="9">
          LAN
        </text>
        <text x="158" y="396" textAnchor="middle" fill="#657e76" fontSize="8">
          2.5G
        </text>
        <rect className="hit" x="108" y="342" width="98" height="88" rx="5" />
      </g>
      <g className={"board-part " + active("firmware")} onClick={click("firmware")}>
        <rect x="637" y="471" width="63" height="91" rx="4" fill="#1b2c2a" stroke="#6d8d80" />
        <rect x="647" y="482" width="43" height="69" fill="#111a1d" stroke="#768f85" />
        <text x="669" y="509" fill="#a8bcb2" textAnchor="middle" fontSize="8">
          UEFI
        </text>
        <text x="669" y="525" fill="#81958e" textAnchor="middle" fontSize="7">
          FLASH
        </text>
        <rect className="hit" x="633" y="467" width="71" height="98" rx="5" />
      </g>
      <g>
        <rect x="708" y="89" width="35" height="117" rx="3" fill="#d7d9bd" stroke="#89968b" />
        <rect x="713" y="96" width="25" height="102" fill="#1c2928" />
        {pinArray(715, 100, 20, 95, true)}
        <text x="725" y="224" fill="#91b09d" textAnchor="middle" fontSize="8">
          ATX 24P
        </text>
      </g>
      <g fill="#b7c5ae" opacity=".65" fontSize="8" fontFamily="monospace">
        <text x="116" y="330">
          AUDIO CODEC
        </text>
        <text x="291" y="377">
          M.2_1 / PCIe 4.0
        </text>
        <text x="105" y="617">
          OS LAB // SYSTEM BOARD REV 1.0
        </text>
        <text x="641" y="602">
          PCB / ATX
        </text>
        <text x="540" y="69">
          DDR5_A1 A2 B1 B2
        </text>
      </g>
      {signals && (
        <g
          className="signal-layer"
          fill="none"
          stroke="#69f4bd"
          strokeWidth="3"
          strokeDasharray="8 9"
          strokeLinecap="round"
        >
          <path d="M508 248H548V244H562" />
          <path d="M395 360V387" />
          <path d="M509 345H535V449" />
          <path d="M295 345H260V467" />
          <path d="M624 510H637" />
        </g>
      )}
      {parts.map((p) => (
        <g
          key={p.id}
          className={"board-marker " + (selected === p.id ? "marker-selected" : "")}
          onClick={click(p.id)}
          role="button"
          tabIndex={0}
          aria-label={`Inspect ${p.name}`}
          aria-pressed={selected === p.id}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(p.id);
            }
          }}
        >
          <circle cx={p.x} cy={p.y} r="13" />
          <circle cx={p.x} cy={p.y} r="4" />
          <title>{p.name}</title>
        </g>
      ))}
    </svg>
  );
}
export default function Motherboard({ openLab }: { openLab: (lab: BoardLab) => void }) {
  const [selected, setSelected] = useState("cpu");
  const [signals, setSignals] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [showLabels, setShowLabels] = useState(true);
  const [photoreal, setPhotoreal] = useState(true);
  const [immersive, setImmersive] = useState(false);
  const [machineEvent, setMachineEvent] = useState({
    scenario: "switch",
    step: 0,
    phase: "Ready",
    focus: "core",
    thread: "T1",
    mode: "user",
    bus: "Idle",
  });
  const onMachineEvent = useCallback((event: typeof machineEvent) => setMachineEvent(event), []);
  const current = parts.find((p) => p.id === selected)!;
  return (
    <div className="board-page">
      <div className="board-heading">
        <div>
          <div className="eyebrow">
            HARDWARE EXPLORER <span>/</span> INTERACTIVE SYSTEM BOARD
          </div>
          <h1>Inside the machine.</h1>
          <p>
            Explore a desktop motherboard. Select a component to see what it does—and how the operating system
            interacts with it.
          </p>
        </div>
        <div className="board-live">
          <span className="online-dot" /> SYSTEM ONLINE{" "}
          <span className="board-live-sub">ATX / CONCEPT MODEL</span>
        </div>
      </div>
      <div className="board-workspace">
        <div className="board-stage">
          <div className="board-toolbar">
            <span>
              <span className="online-dot" /> MOTHERBOARD · TOP VIEW
            </span>
            <div>
              <button className={photoreal ? "tool-active" : ""} onClick={() => setPhotoreal((v) => !v)}>
                {photoreal ? "Photo view" : "Diagram view"}
              </button>
              <button onClick={() => setSignals((v) => !v)} className={signals ? "tool-active" : ""}>
                {signals ? "●" : "○"} Signal paths
              </button>
              <button onClick={() => setShowLabels((v) => !v)} className={showLabels ? "tool-active" : ""}>
                Labels
              </button>
              <button
                aria-label="Zoom out"
                onClick={() => setZoom((v) => Math.max(0.8, Math.round((v - 0.1) * 10) / 10))}
              >
                <ZoomOut size={15} />
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                aria-label="Zoom in"
                onClick={() => setZoom((v) => Math.min(1.4, Math.round((v + 0.1) * 10) / 10))}
              >
                <ZoomIn size={15} />
              </button>
              <button
                aria-label="Reset view"
                onClick={() => {
                  setZoom(1);
                  setSelected("cpu");
                }}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          </div>
          <div className="board-canvas">
            <div className="board-art" style={{ transform: `scale(${zoom})` }}>
              {photoreal ? (
                <div className="board-photo-wrap">
                  <img src="/motherboard-photo.png" alt="Photorealistic top-down illustrative motherboard" />
                  <div className="board-photo-hotspots">
                    {[
                      { id: "cpu", x: 52, y: 32 },
                      { id: "ram", x: 73, y: 31 },
                      { id: "storage", x: 46, y: 55 },
                      { id: "chipset", x: 70, y: 72 },
                      { id: "pcie", x: 40, y: 74 },
                      { id: "network", x: 13, y: 35 },
                      { id: "firmware", x: 84, y: 72 },
                    ].map((p) => (
                      <button
                        key={p.id}
                        title={p.id}
                        aria-label={`Inspect ${p.id}`}
                        className={selected === p.id ? "active" : ""}
                        style={{ left: `${p.x}%`, top: `${p.y}%` }}
                        onClick={() => setSelected(p.id)}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <BoardSvg selected={selected} onSelect={setSelected} signals={signals} />
              )}
              {showLabels && !photoreal && (
                <div className="board-overlay-labels">
                  {parts.map((p) => (
                    <button
                      key={p.id}
                      className={"board-label " + (selected === p.id ? "board-label-selected" : "")}
                      style={{ left: `${(p.x / 820) * 100}%`, top: `${(p.y / 660) * 100}%` }}
                      onClick={() => setSelected(p.id)}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {photoreal && (
            <button
              className="board-cpu-portal"
              onClick={() => setImmersive(true)}
              title="Zoom into the CPU and inspect live execution"
            >
              <Cpu size={20} />
              <span>ZOOM INTO CPU</span>
              <ArrowRight size={16} />
            </button>
          )}
          <div className="board-stage-footer">
            <span>ILLUSTRATIVE ATX BOARD · COMPONENT PLACEMENT VARIES BY MODEL</span>
            <span>
              CLICK A COMPONENT TO INSPECT <ArrowRight size={13} />
            </span>
          </div>
        </div>
        <div className="board-inspector">
          <div className="inspector-heading">
            <span>
              <Info size={15} /> COMPONENT INSPECTOR
            </span>
            <span>
              0{parts.findIndex((p) => p.id === selected) + 1} / 0{parts.length}
            </span>
          </div>
          <div className="inspector-icon">
            <Cpu size={25} />
            <span>HARDWARE / {selected.toUpperCase()}</span>
          </div>
          <h2>{current.name}</h2>
          <div className="inspector-sub">{current.sub}</div>
          <div className="inspector-tag">{current.role}</div>
          <div className="inspector-section">
            <h3>What you're looking at</h3>
            <p>{current.detail}</p>
          </div>
          <div className="inspector-section">
            <h3>Connection to the OS</h3>
            <p>{current.connection}</p>
          </div>
          {current.lab ? (
            <button className="inspector-launch" onClick={() => openLab(current.lab!)}>
              <Play size={16} /> Open interactive simulation <ArrowRight size={16} />
            </button>
          ) : (
            <div className="inspector-soon">Interactive lesson coming in a later release</div>
          )}
          <div className="inspector-parts-title">SELECT ANOTHER COMPONENT</div>
          <div className="inspector-parts">
            {parts.map((p) => (
              <button
                key={p.id}
                className={p.id === selected ? "chosen" : ""}
                onClick={() => setSelected(p.id)}
              >
                {p.name}
                <ArrowRight size={12} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="bridge-entry">
        <div>
          <span className="eyebrow">HARDWARE → EXECUTION</span>
          <h2>Follow an instruction through the machine.</h2>
          <p>
            Zoom into the CPU, step through a program, and watch the corresponding components on the
            motherboard respond.
          </p>
        </div>
        <button className="inspector-launch" onClick={() => setImmersive(true)}>
          <Cpu size={17} /> Enter connected CPU lab <ArrowRight size={16} />
        </button>
      </div>
      <LiveMachine />
      {immersive && (
        <div
          className="machine-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Connected CPU and motherboard simulator"
        >
          <div className="machine-overlay-top">
            <div>
              <span className="eyebrow">OS LAB / CONNECTED MACHINE</span>
              <h2>
                Inside the machine <span>· Live execution</span>
              </h2>
            </div>
            <button onClick={() => setImmersive(false)} className="machine-close">
              Close explorer ×
            </button>
          </div>
          <div className="machine-linked-grid">
            <div className="machine-hardware">
              <div className="machine-hardware-heading">
                <strong>MOTHERBOARD / HARDWARE PATH</strong>
                <span>EVENT {String(machineEvent.step).padStart(2, "0")}</span>
              </div>
              <div className="machine-photo">
                <img src="/motherboard-photo.png" alt="Illustrative ATX motherboard with CPU and DRAM" />
                <div
                  className={
                    "machine-point machine-point-cpu " + (machineEvent.focus !== "ram" ? "active" : "")
                  }
                  style={{ left: "52%", top: "32%" }}
                >
                  CPU
                </div>
                <div
                  className={
                    "machine-point machine-point-ram " + (machineEvent.focus === "ram" ? "active" : "")
                  }
                  style={{ left: "74%", top: "31%" }}
                >
                  DRAM
                </div>
                <div
                  className={
                    "machine-point machine-point-storage " +
                    (machineEvent.scenario === "memory" ? "active" : "")
                  }
                  style={{ left: "44%", top: "56%" }}
                >
                  NVMe
                </div>
                <svg className="machine-signal" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path className={machineEvent.step > 0 ? "flowing" : ""} d="M52 32 L74 31" />
                  <path
                    className={machineEvent.scenario === "memory" && machineEvent.step > 0 ? "flowing" : ""}
                    d="M52 32 L44 56"
                  />
                </svg>
              </div>
              <div className="machine-live-readout">
                <div>
                  <small>EXECUTING THREAD</small>
                  <strong>{machineEvent.thread}</strong>
                </div>
                <div>
                  <small>PRIVILEGE</small>
                  <strong>{machineEvent.mode.toUpperCase()}</strong>
                </div>
                <div>
                  <small>ACTIVE UNIT</small>
                  <strong>{machineEvent.focus.toUpperCase()}</strong>
                </div>
              </div>
              <div className="machine-event-description">
                <strong>{machineEvent.phase}</strong>
                <p>{machineEvent.bus}</p>
                <small>
                  Highlighted paths show conceptual communication, not measured electrical signals. CPU
                  pipeline stages and timing are illustrative.
                </small>
              </div>
            </div>
            <div className="machine-cpu-pane">
              <CpuLab onMachineEvent={onMachineEvent} />
            </div>
          </div>
        </div>
      )}
      <div className="board-note">
        <Layers size={17} />
        <p>
          <strong>How realistic is this?</strong> Photo view is an AI-generated illustrative motherboard
          image; diagram view is a schematic model. Neither represents a particular product or a
          circuit-accurate design. Components and relationships are educational; signal paths are conceptual,
          not physical trace routing. Actual CPU scheduling and address translation happen inside the
          processor and operating system, not visibly on the PCB.
        </p>
      </div>
      <div className="board-journey">
        <div>
          <span className="eyebrow">GO DEEPER</span>
          <h2>From hardware to operating systems</h2>
          <p>Start at a physical component, then dive into the software mechanism that makes it useful.</p>
        </div>
        <div className="board-journey-cards">
          <button onClick={() => openLab("scheduling")}>
            <Cpu size={19} /> CPU Scheduling <ArrowRight size={16} />
          </button>
          <button onClick={() => openLab("race")}>
            <Layers size={19} /> Race Conditions <ArrowRight size={16} />
          </button>
          <button onClick={() => openLab("memory")}>
            <MemoryStick size={19} /> Address Translation <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
