import assert from "node:assert/strict";
import test from "node:test";
import { simulate, parseProgram, DEFAULT_PROGRAM } from "../src/ooo-engine.ts";
test("computes values and retires all instructions in program order", () => {
  const frames = simulate(DEFAULT_PROGRAM, { width: 2, robSize: 8 });
  assert.equal(frames.at(-1).retired, 7);
  assert.equal(frames.at(-1).architectural.r7, 87);
  const completed = frames.at(-1).entries;
  for (let i = 1; i < completed.length; i++) assert.ok(completed[i].retiredAt >= completed[i - 1].retiredAt);
});
test("register renaming preserves true dependencies and removes false ones", () => {
  const f = simulate("MOV r1, 2\nMOV r1, 3\nADD r2, r1, 5", { width: 2, robSize: 4 }).at(-1);
  assert.equal(f.architectural.r1, 3);
  assert.equal(f.architectural.r2, 8);
  assert.deepEqual(f.entries[2].deps, [9]);
});
test("issue can be out of order while retirement stays ordered", () => {
  const f = simulate("LOAD r1, 100\nMUL r2, r1, 3\nADD r3, 5, 6", { width: 2, robSize: 8 }).at(-1);
  assert.equal(f.architectural.r2, 126);
  assert.equal(f.architectural.r3, 11);
  assert.ok(f.entries[2].completedAt < f.entries[1].completedAt);
  assert.ok(f.entries[2].retiredAt >= f.entries[1].retiredAt);
});
test("rejects malformed and oversized programs", () => {
  assert.throws(() => parseProgram("SYSCALL"), /Line 1/);
  assert.throws(() => parseProgram("ADD r1, r2"), /expects 3/);
  assert.throws(() => parseProgram("MOV r8, 3"), /Line 1/);
  assert.throws(() => parseProgram(Array(41).fill("MOV r1, 1").join("\n")), /1–40/);
});
