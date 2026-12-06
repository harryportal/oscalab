import assert from "node:assert/strict";
import test from "node:test";
import { CPU_REFERENCE, CPU_REFERENCE_UNITS, REFERENCE_SOURCES } from "../src/cpu-reference-data.ts";

test("every CPU component has detailed lessons and attributed sources", () => {
  const expected = ["fetch", "predict", "decode", "rename", "scheduler", "alu", "vector", "loadstore", "prefetch", "l1", "l2", "llc", "tlb", "memory", "retire", "interrupt", "interconnect"];
  assert.deepEqual([...CPU_REFERENCE_UNITS].sort(), expected.sort());
  for (const [unit, lesson] of Object.entries(CPU_REFERENCE)) {
    assert(lesson.overview.length > 50, unit);
    assert(lesson.sections.length >= 2, unit);
    assert(lesson.sections.every((section) => section.title && section.paragraphs.length >= 2 && section.paragraphs.every((paragraph) => paragraph.length > 80)), unit);
    assert(lesson.example && lesson.takeaway, unit);
    assert(lesson.sources.length >= 2, unit);
    for (const citation of lesson.sources) {
      assert(REFERENCE_SOURCES[citation.source], unit);
      assert(citation.location, unit);
    }
  }
});

test("references use the four readable source materials", () => {
  assert.deepEqual(Object.keys(REFERENCE_SOURCES).sort(), ["fog", "hennessy", "mit", "sarangi"]);
  assert(Object.values(REFERENCE_SOURCES).every((source) => source.filename.endsWith(".pdf")));
  assert.match(REFERENCE_SOURCES.fog.url, /^https:\/\//);
  assert.match(REFERENCE_SOURCES.mit.url, /^https:\/\//);
});
