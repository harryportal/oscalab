import test from "node:test";
import assert from "node:assert/strict";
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
