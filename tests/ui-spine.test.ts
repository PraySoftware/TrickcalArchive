import test from "node:test";
import assert from "node:assert/strict";
import { resolveUISpineSetup } from "../src/ui/ui-spine.ts";
const base = {
  id: "paper",
  skeletonUrl: "/paper.skel",
  atlasUrl: "/paper.atlas",
};
test("UI Spine setup never invents an animation or skin from resource candidates", () => {
  const result = resolveUISpineSetup(base, ["Idle_1", "Bounce"], ["Normal"]);
  assert.equal(result.animation, undefined);
  assert.equal(result.skin, undefined);
});
test("explicit source animation, skin, loop and import scale are retained exactly", () => {
  const result = resolveUISpineSetup(
    { ...base, scale: 0.01, animation: "Bounce", skin: "White", loop: true },
    ["Bounce"],
    ["White"],
  );
  assert.equal(result.animation, "Bounce");
  assert.equal(result.skin, "White");
  assert.equal(result.scale, 0.01);
  assert.equal(result.loop, true);
  assert.deepEqual(result.issues, []);
});
test("unknown animation and skin are diagnosed instead of substituted", () => {
  const result = resolveUISpineSetup(
    { ...base, animation: "missing", skin: "missing" },
    ["Idle_1"],
    ["Normal"],
  );
  assert.equal(result.animation, undefined);
  assert.equal(result.skin, undefined);
  assert.deepEqual(result.issues, [
    "missing-ui-spine-animation",
    "missing-ui-spine-skin",
  ]);
});
test("nonfinite import scale is diagnosed rather than applied to transforms", () => {
  const result = resolveUISpineSetup({ ...base, scale: NaN }, [], []);
  assert.equal(result.scale, 1);
  assert.deepEqual(result.issues, ["invalid-ui-spine-scale"]);
});
