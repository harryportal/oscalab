import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CHAPTERS, runScenario, scenarioSource, scenarioSourceLine } from "../src/ostep-engine.ts";
import { chapterExample, exampleSourceLine } from "../src/ostep-examples.ts";

const modelSource = readFileSync(new URL("../src/ostep-engine.ts", import.meta.url), "utf8");

test("every technical chapter has runnable, bounded scenarios", () => {
  assert.deepEqual(CHAPTERS.map((chapter) => chapter.number), [4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 26, 27, 28, 29, 30, 31, 32, 33]);
  for (const chapter of CHAPTERS) {
    const source = scenarioSource(modelSource, chapter.number);
    assert.ok(source, `source for chapter ${chapter.number}`);
    for (const variant of [0, 1]) for (let count = 1; count <= 8; count++) {
      const events = runScenario(chapter.number, variant, count);
      const example = chapterExample(chapter.number, variant);
      assert.ok(example, `example for chapter ${chapter.number}`);
      assert.ok(events.length >= 2 && events.length <= 30, `chapter ${chapter.number}`);
      for (const event of events) {
        assert.ok(event.title && event.detail && event.state);
        assert.doesNotMatch(`${event.detail} ${event.state}`, /undefined|NaN/);
        assert.ok(scenarioSourceLine(source, event.title), `chapter ${chapter.number}: ${event.title}`);
        assert.ok(exampleSourceLine(example, event.title), `example chapter ${chapter.number}: ${event.title}`);
      }
    }
  }
});

test("scheduling, translation and replacement respond to inputs", () => {
  assert.match(runScenario(7, 0, 8)[0].title, /A/);
  assert.match(runScenario(7, 1, 8)[0].title, /B/);
  assert.match(runScenario(15, 0, 2).at(-1).state, /1032/);
  assert.match(runScenario(15, 0, 8).at(-1).state, /fault/);
  assert.notDeepEqual(runScenario(22, 0, 3), runScenario(22, 1, 3));
});

test("invalid inputs are rejected", () => {
  assert.throws(() => runScenario(99, 0, 3));
  assert.throws(() => runScenario(4, 0, 0));
  assert.throws(() => runScenario(4, 2, 1));
});