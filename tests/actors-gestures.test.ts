import test from "node:test";
import assert from "node:assert/strict";
import { GestureMachine } from "../src/actors/gestures.ts";

const point = { x: 0, y: 0 };
test("short head press selects smash, never starts pat", () => {
  const g = new GestureMachine();
  assert.deepEqual(g.press(1, "head", ["pat", "smash"], point), []);
  g.tick(0.15, point, true);
  assert.deepEqual(
    g.release(1).map((e) => [e.gesture, e.phase]),
    [["smash", "end"]],
  );
});
test("held head starts pat once after the short window, without movement", () => {
  const g = new GestureMachine();
  g.press(1, "head", ["pat", "smash"], point);
  assert.deepEqual(
    g.tick(0.151, point, true).map((e) => [e.gesture, e.phase]),
    [["pat", "start"]],
  );
  assert.equal(
    g.tick(0.1, point, true).filter((e) => e.phase === "start").length,
    0,
  );
  assert.equal(g.release(1)[0]?.gesture, "pat");
});
test("pat without smash permission starts immediately", () => {
  const g = new GestureMachine();
  assert.equal(g.press(1, "head", ["pat"], point)[0]?.phase, "start");
  assert.equal(g.release(1)[0]?.gesture, "pat");
});
test("smash-only long hold does not become an unauthorized pat", () => {
  const g = new GestureMachine();
  g.press(1, "head", ["smash"], point);
  assert.deepEqual(g.tick(0.2, point, true), []);
  assert.deepEqual(g.release(1), []);
});
test("pinch retains drag displacement and ignores a second pointer", () => {
  const g = new GestureMachine();
  g.press(4, "pinch", ["pinch"], { x: 3, y: 4 });
  assert.deepEqual(g.press(5, "head", ["pat"], point), []);
  assert.deepEqual(g.release(5), []);
  const event = g.tick(0.02, { x: 13, y: -6 }, true)[0];
  assert.equal(event?.dx, 10);
  assert.equal(event?.dy, -10);
  assert.equal(g.release(4)[0]?.phase, "end");
  assert.equal(g.isActive, false);
});
test("tickle needs movement, not time alone; no direction alternation is required", () => {
  const g = new GestureMachine({ tickleThreshold: 0.25 });
  assert.equal(g.press(1, "tickle", ["tickle"], point)[0]?.phase, "start");
  assert.deepEqual(g.tick(2, point, true), []);
  assert.deepEqual(g.tick(0.1, { x: 2, y: 0 }, true), []);
  assert.equal(g.tick(0.1, { x: 3, y: 0 }, true)[0]?.phase, "during");
  assert.deepEqual(g.tick(0.1, { x: 4, y: 0 }, true), []);
});
test("out-of-region tickle movement does not accumulate", () => {
  const g = new GestureMachine();
  g.press(1, "tickle", ["tickle"], point);
  assert.deepEqual(g.tick(0.1, { x: 100, y: 0 }, false), []);
  assert.deepEqual(g.tick(0.1, { x: 1, y: 0 }, true), []);
});
test("cancel releases once, never generates a smash", () => {
  const g = new GestureMachine();
  g.press(1, "head", ["pat", "smash"], point);
  assert.deepEqual(g.cancel(), []);
  assert.deepEqual(g.release(1), []);
  g.press(1, "pinch", ["pinch"], point);
  assert.equal(g.cancel()[0]?.phase, "cancel");
  assert.deepEqual(g.cancel(), []);
});
test("unavailable gestures do not capture a pointer", () => {
  const g = new GestureMachine();
  assert.deepEqual(g.press(1, "pinch", [], point), []);
  assert.equal(g.isActive, false);
});
test("invalid time cannot corrupt gesture state", () => {
  const g = new GestureMachine();
  g.press(1, "head", ["pat", "smash"], point);
  assert.deepEqual(g.tick(Number.NaN, point, true), []);
  assert.deepEqual(g.tick(-1, point, true), []);
  assert.equal(g.release(1)[0]?.gesture, "smash");
});
test("invalid calibration is rejected instead of silently disabling gestures", () => {
  assert.throws(
    () => new GestureMachine({ shortPressSeconds: -1 }),
    /calibration/,
  );
  assert.throws(
    () => new GestureMachine({ tickleThreshold: Infinity }),
    /calibration/,
  );
});
