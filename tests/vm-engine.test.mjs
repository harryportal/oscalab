import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAddressSpace,
  decompose,
  isCanonical,
  parseAddress,
  simulateAccesses,
  translate,
} from "../src/vm-engine.ts";

test("48-bit virtual addresses split into four 9-bit indices and a 12-bit offset", () => {
  const d = decompose(0x7ffffffde123n);
  assert.deepEqual([d.pml4, d.pdpt, d.pd, d.pt, d.offset], [255, 511, 511, 478, 0x123]);
  const z = decompose(0x401abcn);
  assert.deepEqual([z.pml4, z.pdpt, z.pd, z.pt, z.offset], [0, 0, 2, 1, 0xabc]);
});

test("canonical form requires bits 63..48 to copy bit 47", () => {
  assert(isCanonical(0x00007fffffffffffn));
  assert(isCanonical(0xffff800000000000n));
  assert(!isCanonical(0x0000800000000000n));
  const space = buildAddressSpace();
  const { result } = translate(space, [], 0x0000800000000000n);
  assert.equal(result.fault?.kind, "non-canonical");
  assert.equal(result.steps.length, 0);
});

test("a mapped address walks four levels, then the same page hits in the TLB", () => {
  const space = buildAddressSpace();
  const [first, second] = simulateAccesses(space, [
    { va: 0x401000n, write: false },
    { va: 0x401ff8n, write: false },
  ]);
  assert.equal(first.translation.tlbHit, false);
  assert.equal(first.translation.steps.length, 4);
  assert.equal(first.translation.memoryReads, 4);
  assert.deepEqual(
    first.translation.steps.map((s) => s.level),
    ["PML4", "PDPT", "PD", "PT"],
  );
  assert.equal(first.translation.steps[0].tableFrame, space.cr3Frame);
  assert.equal(first.translation.pa & 0xfffn, 0n);
  assert.equal(second.translation.tlbHit, true);
  assert.equal(second.translation.memoryReads, 0);
  assert.equal(second.translation.pa, first.translation.pa + 0xff8n, "offset is preserved, frame reused");
});

test("unmapped and swapped-out pages fault at the level where present = 0", () => {
  const space = buildAddressSpace();
  const unmapped = translate(space, [], 0x10n).result;
  assert.equal(unmapped.fault?.kind, "not-present");
  assert.equal(unmapped.fault?.level, "PD", "PML4[0] and PDPT[0] exist for the code region; PD[0] does not");
  const swapped = translate(space, [], 0x402000n).result;
  assert.equal(swapped.fault?.level, "PT");
  assert.match(swapped.fault.message, /swapped/);
  assert.equal(swapped.pa, null);
});

test("writes to read-only code fault; the TLB evicts least recently used entries", () => {
  const space = buildAddressSpace();
  assert.equal(translate(space, [], 0x400010n, true).result.fault?.kind, "protection");
  const vas = [0x400000n, 0x401000n, 0x602000n, 0x603000n, 0x7ffffffde000n];
  const frames = simulateAccesses(
    space,
    vas.map((va) => ({ va, write: false })),
    4,
  );
  const last = frames[frames.length - 1].tlbAfter;
  assert.equal(last.length, 4);
  assert(!last.some((e) => e.vpn === 0x400n), "oldest entry evicted");
  assert.equal(last[0].vpn, 0x7ffffffden);
});

test("address parsing accepts hex/decimal and rejects junk", () => {
  assert.equal(parseAddress("0x401000"), 0x401000n);
  assert.equal(parseAddress("401000h"), 0x401000n);
  assert.equal(parseAddress("4096"), 4096n);
  assert.equal(parseAddress("0x7fff_ffff_e000"), 0x7fffffffe000n);
  for (const bad of ["", "xyz", "-1", "0x", "0x1ffffffffffffffff"])
    assert.equal(parseAddress(bad), null, bad);
});
