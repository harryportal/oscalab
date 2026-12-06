import assert from "node:assert/strict";
import test from "node:test";

function memoryStorage() {
  const values = new Map();
  return {
    values,
    failWrites: false,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (this.failWrites) throw new Error("Storage full");
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  };
}

const compiled = {
  trace: [{ rip: "0x10", instruction: "ret", registers: {} }],
  assembly: [{ address: "0x10", instruction: "ret", line: 1 }],
  source: "int main() { return 7; }",
  standard: "17",
  optimization: "1",
  compiledAt: 123,
  diagnostics: "compiler notes",
  truncated: true,
  microarchitecture: { model: "test", entries: [] },
};

test("draft and compiled trace survive a tab reload", async () => {
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  const initial = await import("../src/store.ts?session-initial");
  assert.equal(initial.workbenchStore.set({ source: "unsaved edit", standard: "17", optimization: "1", step: 1 }), true);
  assert.equal(initial.traceStore.set({ compiled }), true);
  const reloaded = await import("../src/store.ts?session-reloaded");
  assert.deepEqual(reloaded.workbenchStore.get(), { source: "unsaved edit", standard: "17", optimization: "1", step: 1 });
  assert.deepEqual(reloaded.traceStore.get().compiled, compiled);
});

test("storage failure does not restore an outdated trace", async () => {
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  const store = await import("../src/store.ts?session-full");
  assert.equal(store.traceStore.set({ compiled }), true);
  sessionStorage.failWrites = true;
  const replacement = { ...compiled, source: "new source" };
  assert.equal(store.traceStore.set({ compiled: replacement }), false);
  assert.equal(store.traceStore.get().compiled.source, "new source");
  assert.equal(sessionStorage.getItem("oslab.trace"), null);
  assert.equal(store.workbenchStore.set({ source: "unsaved edit" }), false);
  assert.equal(store.workbenchStore.get().source, "unsaved edit");
});