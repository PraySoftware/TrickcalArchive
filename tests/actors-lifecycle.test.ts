import test from "node:test";
import assert from "node:assert/strict";
import { RevisionGate } from "../src/actors/lifecycle.ts";
test("latest apply invalidates all older loads", () => {
  const gate = new RevisionGate();
  const old = gate.begin();
  const next = gate.begin();
  assert.equal(gate.isCurrent(old), false);
  assert.equal(gate.isCurrent(next), true);
});
test("clear invalidates a pending result even without a later apply", () => {
  const gate = new RevisionGate();
  const old = gate.begin();
  gate.invalidate();
  assert.equal(gate.isCurrent(old), false);
});
test("dispose rejects pending and future results", () => {
  const gate = new RevisionGate();
  const old = gate.begin();
  gate.dispose();
  assert.equal(gate.isCurrent(old), false);
  assert.equal(gate.isCurrent(gate.begin()), false);
});
