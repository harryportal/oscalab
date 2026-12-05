/** Educational x86-64 4-level paging model (4 KiB pages). Page tables are a small fixed example, not a real process. */

export const LEVELS = ["PML4", "PDPT", "PD", "PT"] as const;
export type Level = (typeof LEVELS)[number];
export const PAGE_SHIFT = 12n;
const MASK9 = 0x1ffn;

/** A table entry: points to the next table's frame, or (in a PT) to a data frame. */
export type Entry = { present: boolean; frame: bigint; writable: boolean; user: boolean; note?: string };
/** Page tables keyed by the physical frame number that holds each table. */
export type PageTables = Map<bigint, Map<number, Entry>>;

export type Region = { name: string; start: bigint; pages: number; writable: boolean; note: string };
export type AddressSpace = {
  cr3Frame: bigint;
  tables: PageTables;
  regions: Region[];
  frames: Map<bigint, string>;
};

export function decompose(va: bigint) {
  return {
    pml4: Number((va >> 39n) & MASK9),
    pdpt: Number((va >> 30n) & MASK9),
    pd: Number((va >> 21n) & MASK9),
    pt: Number((va >> 12n) & MASK9),
    offset: Number(va & 0xfffn),
    vpn: va >> PAGE_SHIFT,
  };
}
export const isCanonical = (va: bigint) => {
  const top = va >> 47n;
  return top === 0n || top === 0x1ffffn;
};
export const indexOf = (va: bigint, level: Level) => {
  const d = decompose(va);
  return [d.pml4, d.pdpt, d.pd, d.pt][LEVELS.indexOf(level)];
};

/** Builds the example address space: code, heap and stack regions, one swapped-out page and the tables mapping them. */
export function buildAddressSpace(): AddressSpace {
  let nextFrame = 0x100n;
  const tables: PageTables = new Map();
  const frames = new Map<bigint, string>();
  const newTable = (label: string) => {
    const f = nextFrame++;
    tables.set(f, new Map());
    frames.set(f, label);
    return f;
  };
  const cr3Frame = newTable("PML4 table");
  const regions: Region[] = [
    { name: "Code (.text)", start: 0x400000n, pages: 3, writable: false, note: "Read-only, executable" },
    { name: "Heap", start: 0x602000n, pages: 2, writable: true, note: "Grows upward via brk/mmap" },
    {
      name: "Stack",
      start: 0x7ffffffde000n,
      pages: 2,
      writable: true,
      note: "Grows downward from the top of user space",
    },
  ];
  let dataFrame = 0x2a0n;
  for (const region of regions) {
    for (let p = 0; p < region.pages; p++) {
      const va = region.start + (BigInt(p) << PAGE_SHIFT);
      let table = cr3Frame;
      for (const level of LEVELS.slice(0, 3)) {
        const idx = indexOf(va, level);
        const entries = tables.get(table)!;
        if (!entries.has(idx)) {
          const child = newTable(`${LEVELS[LEVELS.indexOf(level) + 1]} table`);
          entries.set(idx, { present: true, frame: child, writable: true, user: true });
        }
        table = entries.get(idx)!.frame;
      }
      // The last code page is swapped out: present = 0 makes the hardware raise a page fault.
      const swapped = region.name.startsWith("Code") && p === region.pages - 1;
      const frame = swapped ? 0n : dataFrame++;
      if (!swapped) frames.set(frame, `${region.name} page ${p}`);
      tables.get(table)!.set(indexOf(va, "PT"), {
        present: !swapped,
        frame,
        writable: region.writable,
        user: true,
        note: swapped ? "Swapped out to disk" : undefined,
      });
    }
  }
  return { cr3Frame, tables, regions, frames };
}

export type WalkStep = {
  level: Level;
  tableFrame: bigint;
  index: number;
  entryAddress: bigint;
  entry: Entry | null;
};
export type Fault = { kind: "non-canonical" | "not-present" | "protection"; level?: Level; message: string };
export type Translation = {
  va: bigint;
  write: boolean;
  tlbHit: boolean;
  steps: WalkStep[];
  memoryReads: number;
  pa: bigint | null;
  frame: bigint | null;
  fault: Fault | null;
};
export type TlbEntry = { vpn: bigint; frame: bigint; writable: boolean };

/** Translates one access, consulting and updating the TLB (most-recently-used first, LRU eviction). */
export function translate(space: AddressSpace, tlb: TlbEntry[], va: bigint, write = false, capacity = 4) {
  const result: Translation = {
    va,
    write,
    tlbHit: false,
    steps: [],
    memoryReads: 0,
    pa: null,
    frame: null,
    fault: null,
  };
  let nextTlb = tlb;
  if (!isCanonical(va)) {
    result.fault = {
      kind: "non-canonical",
      message: "Bits 63–48 must copy bit 47. The CPU raises a general-protection fault before any lookup.",
    };
    return { result, tlb: nextTlb };
  }
  const { vpn, offset } = decompose(va);
  const hit = tlb.find((e) => e.vpn === vpn);
  if (hit) {
    result.tlbHit = true;
    nextTlb = [hit, ...tlb.filter((e) => e !== hit)];
    if (write && !hit.writable) {
      result.fault = {
        kind: "protection",
        level: "PT",
        message: "Write to a read-only page: protection fault.",
      };
      return { result, tlb: nextTlb };
    }
    result.frame = hit.frame;
    result.pa = (hit.frame << PAGE_SHIFT) | BigInt(offset);
    return { result, tlb: nextTlb };
  }
  let table = space.cr3Frame;
  let writable = true;
  for (const level of LEVELS) {
    const index = indexOf(va, level);
    const entry = space.tables.get(table)?.get(index) ?? null;
    result.steps.push({
      level,
      tableFrame: table,
      index,
      entryAddress: (table << PAGE_SHIFT) + BigInt(index * 8),
      entry,
    });
    result.memoryReads++;
    if (!entry || !entry.present) {
      result.fault = {
        kind: "not-present",
        level,
        message: entry?.note
          ? `${level} entry ${index} has present = 0 (${entry.note.toLowerCase()}). The OS must load the page and retry.`
          : `${level} entry ${index} is not present: no mapping exists. The OS will usually deliver SIGSEGV.`,
      };
      return { result, tlb: nextTlb };
    }
    writable &&= entry.writable;
    table = entry.frame;
  }
  if (write && !writable) {
    result.fault = {
      kind: "protection",
      level: "PT",
      message: "Write to a read-only page: protection fault.",
    };
    return { result, tlb: nextTlb };
  }
  result.frame = table;
  result.pa = (table << PAGE_SHIFT) | BigInt(offset);
  nextTlb = [{ vpn, frame: table, writable }, ...tlb].slice(0, capacity);
  return { result, tlb: nextTlb };
}

export type Access = { va: bigint; write: boolean };
export type AccessFrame = {
  access: Access;
  translation: Translation;
  tlbBefore: TlbEntry[];
  tlbAfter: TlbEntry[];
};
export function simulateAccesses(space: AddressSpace, accesses: Access[], capacity = 4): AccessFrame[] {
  let tlb: TlbEntry[] = [];
  return accesses.map((access) => {
    const before = tlb;
    const { result, tlb: after } = translate(space, tlb, access.va, access.write, capacity);
    tlb = after;
    return { access, translation: result, tlbBefore: before, tlbAfter: after };
  });
}

/** Parses "0x401000", "401000h" or decimal; returns null for anything else or values beyond 64 bits. */
export function parseAddress(text: string): bigint | null {
  const t = text.trim().replace(/_/g, "");
  let value: bigint;
  if (/^0x[0-9a-f]+$/i.test(t)) value = BigInt(t);
  else if (/^[0-9a-f]+h$/i.test(t)) value = BigInt("0x" + t.slice(0, -1));
  else if (/^\d+$/.test(t)) value = BigInt(t);
  else return null;
  return value <= 0xffffffffffffffffn ? value : null;
}
export const hex = (v: bigint, pad = 0) => "0x" + v.toString(16).padStart(pad, "0");
