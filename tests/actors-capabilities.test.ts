import test from "node:test";
import assert from "node:assert/strict";
import { resolveCapabilities } from "../src/actors/capabilities.ts";
const animations = [
  "Idle_1",
  "Touch_Idle",
  "Touch_End",
  "Pat_Idle",
  "Pat_End",
  "Tickle_Idle_1",
  "Tickle_Idle_2",
  "Tickle_End",
  "Smash_End_1",
];
const bones = ["Character_Ball_Move", "Character_Pat", "Character_Tickle"];
test("resource candidates never silently grant scene permission", () => {
  const c = resolveCapabilities(animations, bones);
  assert.deepEqual(c.candidates, ["pinch", "pat", "tickle", "smash"]);
  assert.deepEqual(c.enabled, []);
});
test("explicit whitelist only enables supported gestures", () => {
  const c = resolveCapabilities(["Touch_Idle"], bones, ["pinch", "smash"]);
  assert.deepEqual(c.enabled, []);
  assert.deepEqual(c.unavailable, ["pinch", "smash"]);
});
test("bone is required even when every animation is available", () => {
  assert.deepEqual(resolveCapabilities(animations, [], ["pat"]).enabled, []);
});
test("supported subset preserves exact source animation names", () => {
  const c = resolveCapabilities(animations, bones, ["pat", "smash"]);
  assert.deepEqual(c.enabled, ["pat", "smash"]);
  assert.equal(c.actions.pat?.start, "Pat_Idle");
  assert.equal(c.actions.smash?.end, "Smash_End_1");
});
