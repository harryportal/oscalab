import test from "node:test";
import assert from "node:assert/strict";
import { simulateNextLinePrefetch } from "../src/cpu-systems-engine.ts";

test("next-line prefetch changes sequential demand misses and tracks usefulness", () => {
  const addresses = [0x1000, 0x1040, 0x1080, 0x10c0];
  const without = simulateNextLinePrefetch(addresses, false);
  const withPrefetch = simulateNextLinePrefetch(addresses, true);
  assert.equal(without.misses, 4);
  assert.equal(withPrefetch.misses, 1);
  assert.equal(withPrefetch.hits, 3);
  assert.equal(withPrefetch.useful, 3);
  assert.equal(withPrefetch.issued, 4);
  assert.deepEqual(withPrefetch.steps[0].prefetched, 0x1040);
});

test("prefetch respects page boundaries and reports unused evictions", () => {
  const boundary = simulateNextLinePrefetch([0x1fc0], true);
  assert.equal(boundary.steps[0].reason, "page-boundary");
  assert.equal(boundary.issued, 0);
  const scattered = simulateNextLinePrefetch([0x1000, 0x1200, 0x1400, 0x1600], true);
  assert.equal(scattered.useful, 0);
  assert(scattered.unusedEvictions > 0);
  assert.throws(() => simulateNextLinePrefetch([-1], true));
});
import { simulateCoherence, simulateBranches, parseActions, EXAMPLES } from "../src/cpu-systems-engine.ts";
test("read sharing and write invalidation", () => {
  const f = simulateCoherence(EXAMPLES[0].program);
  assert.equal(f[2].cores[0].l1[0].state, "S");
  assert.equal(f[2].cores[1].l1[0].state, "S");
  assert.equal(f[3].cores[1].l1[0].state, "I");
  assert.equal(f[3].cores[0].l1[0].state, "M");
  assert.equal(f.at(-1).memory[64], 9);
});
test("false sharing invalidates same line", () => {
  const f = simulateCoherence(EXAMPLES[1].program);
  assert.equal(f[2].cores[0].l1[0].state, "I");
});
test("independent lines do not invalidate", () => {
  const f = simulateCoherence(EXAMPLES[2].program);
  assert.equal(f[2].cores[0].l1[0].state, "M");
  assert.equal(f[2].cores[1].l1[0].state, "M");
});
test("lost update is observable", () => {
  const f = simulateCoherence(EXAMPLES[3].program);
  assert.equal(f.at(-1).memory[64], 2);
});
test("parser rejects malformed actions", () =>
  assert.throws(() => parseActions("0 WRITE 64"), /missing value/));
test("two bit predictor learns", () => {
  const f = simulateBranches([true, true, true, false], 1);
  assert.equal(f[1].mispredictions, 1);
  assert.equal(f[3].counter, 3);
  assert.equal(f[4].mispredictions, 2);
});
