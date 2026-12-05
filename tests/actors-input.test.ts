import test from "node:test";
import assert from "node:assert/strict";
import { GestureInputGate } from "../src/actors/input-gate.ts";
const up = (id = 1) => ({
  type: "pointerup",
  pointerId: id,
  button: 0,
  pointerType: "mouse",
});
test("a claimed gesture consumes its exact native terminal event even after retargeting", () => {
  const gate = new GestureInputGate();
  gate.claim(1, 0);
  const native = up();
  gate.end(native);
  assert.equal(gate.consumeAdvance({ nativeEvent: native }), true);
  assert.equal(gate.consumeAdvance({ nativeEvent: native }), true);
  assert.equal(gate.consumeAdvance(up()), false);
});
test("a target-agnostic tap can finish a claim when actor pointerup was never delivered", () => {
  const gate = new GestureInputGate();
  gate.claim(1, 0);
  const native = up();
  assert.equal(gate.consumeAdvance({ nativeEvent: native }), true);
  assert.equal(gate.consumeAdvance({ nativeEvent: up(2) }), false);
});
test("the very next ordinary pointer sequence is allowed without waiting for a timeout", () => {
  const gate = new GestureInputGate();
  gate.claim(1, 0);
  gate.end(up());
  gate.nextPointer({ pointerId: 1 });
  assert.equal(gate.consumeAdvance({ nativeEvent: up() }), false);
  assert.equal(
    gate.consumeClick({ type: "click", pointerId: 1, button: 0, detail: 1 }),
    false,
  );
});
test("native click matching this gesture is consumed once but keyboard clicks and other pointers remain valid", () => {
  const gate = new GestureInputGate();
  gate.claim(1, 0);
  gate.end(up());
  assert.equal(
    gate.consumeClick({ type: "click", pointerId: 2, button: 0, detail: 1 }),
    false,
  );
  assert.equal(
    gate.consumeClick({ type: "click", button: 0, detail: 0 }),
    false,
  );
  assert.equal(
    gate.consumeClick({ type: "click", pointerId: 1, button: 0, detail: 1 }),
    true,
  );
  assert.equal(
    gate.consumeClick({ type: "click", pointerId: 1, button: 0, detail: 1 }),
    false,
  );
});
test("pointercancel cannot suppress a future unrelated release with the same pointer id", () => {
  const gate = new GestureInputGate();
  gate.claim(1, 0);
  gate.end({ type: "pointercancel", pointerId: 1, button: -1 });
  assert.equal(gate.consumeAdvance({ nativeEvent: up() }), false);
});
