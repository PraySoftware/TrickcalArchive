import test from "node:test";
import assert from "node:assert/strict";
import { nativeStoryAnimation, prepareNativeStoryAnimation, nativeBattleStanding } from "../src/actors/native-animation.ts";

test("native authored motion selects its exact available name", () => {
    assert.deepEqual(nativeStoryAnimation("Happy_11", false, ["Happy_11", "Idle_1"]), { name: "Happy_11", source: "authored", availability: "loaded" });
});
test("native missing or empty authored standing motion chooses the exact Idle_1 literal", () => {
    for (const requested of [undefined, "", "Close_2", "idle_1"])
        assert.deepEqual(nativeStoryAnimation(requested, false, ["Idle_1", "Close_1"]), { name: "Idle_1", source: "native-default", availability: "loaded" });
});
test("native BattleStanding selects Idle and never borrows standing Idle_1", () => {
    assert.deepEqual(nativeStoryAnimation("Missing", true, ["Idle", "Idle_1"]), { name: "Idle", source: "native-default", availability: "loaded" });
    assert.deepEqual(nativeStoryAnimation("Missing", true, ["Idle_1"]), { name: "Idle", source: "native-default", availability: "missing" });
});
test("native HasHeroAnimation accepts deferred names without claiming they are decoded", () => {
    assert.deepEqual(nativeStoryAnimation("Special", false, ["Idle_1"], ["Special"]), { name: "Special", source: "authored", availability: "deferred" });
    assert.equal(nativeStoryAnimation("special", false, ["Idle_1"], ["Special"]).name, "Idle_1");
});
test("native motion preparation tries only the requested clip when loading succeeds", () => {
    const calls: string[] = [];
    assert.equal(prepareNativeStoryAnimation("Happy_1", name => { calls.push(name); return true; }), true);
    assert.deepEqual(calls, ["Happy_1"]);
});
test("native failed preparation loads both original default clips but keeps the failed result", () => {
    const calls: string[] = [];
    assert.equal(prepareNativeStoryAnimation("Special", name => { calls.push(name); return name === "Idle_1"; }), false);
    assert.deepEqual(calls, ["Special", "Idle_1", "Idle"]);
});

test("native BattleStanding classification includes monster types4/5", () => {
    for (let type=0;type<8;type++) assert.equal(nativeBattleStanding(type), [1,3,4,5].includes(type));
});
