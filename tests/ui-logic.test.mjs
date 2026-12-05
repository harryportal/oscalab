import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGE_IDS, applyAction, changedKeys, keyToAction, parseRoute, routeHash } from "../src/ui-logic.ts";

test("routes round-trip for every page and fall back for unknown hashes", () => {
  for (const id of PAGE_IDS) assert.equal(parseRoute(routeHash(id)), id);
  assert.equal(parseRoute("#ooo"), "ooo");
  assert.equal(parseRoute("#/codecpu?x=1"), "codecpu");
  for (const bad of ["", "#", "#/", "#/nope", "#/__proto__", "#/constructor"])
    assert.equal(parseRoute(bad), "board", bad);
});

test("keyboard shortcuts map to playback actions and ignore modifier combos", () => {
  assert.equal(keyToAction({ key: "ArrowRight" }), "next");
  assert.equal(keyToAction({ key: "ArrowLeft" }), "back");
  assert.equal(keyToAction({ key: "Home" }), "start");
  assert.equal(keyToAction({ key: "End" }), "end");
  assert.equal(keyToAction({ key: " " }), "toggle");
  assert.equal(keyToAction({ key: "a" }), null);
  assert.equal(keyToAction({ key: "ArrowRight", metaKey: true }), null);
  assert.equal(keyToAction({ key: "ArrowLeft", altKey: true }), null);
  assert.equal(keyToAction({ key: " ", ctrlKey: true }), null);
});

test("playback actions clamp to the timeline", () => {
  assert.equal(applyAction(0, 5, "next"), 1);
  assert.equal(applyAction(5, 5, "next"), 5);
  assert.equal(applyAction(0, 5, "back"), 0);
  assert.equal(applyAction(3, 5, "back"), 2);
  assert.equal(applyAction(3, 5, "start"), 0);
  assert.equal(applyAction(1, 5, "end"), 5);
  assert.equal(applyAction(0, 0, "next"), 0);
});

test("changed registers are detected between frames", () => {
  const before = { rax: "0x0", rbx: "0x1", rip: "0x10" };
  const after = { rax: "0x5", rbx: "0x1", rip: "0x13" };
  assert.deepEqual([...changedKeys(after, before)].sort(), ["rax", "rip"]);
  assert.equal(changedKeys(after, undefined).size, 0);
  assert.equal(changedKeys(undefined, before).size, 0);
});
