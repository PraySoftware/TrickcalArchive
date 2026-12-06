import test from "node:test";
import assert from "node:assert/strict";
import { Animation, AnimationState, AnimationStateData, SkeletonData, Skeleton, MixBlend } from "@esotericsoftware/spine-core";
import { InteractionPlayback } from "../src/actors/playback.ts";
const rows = [
    { Ani: "Story", TrackIndex: 0, GroupUid: 10 }, { Ani: "Track_1", TrackIndex: 1, GroupUid: 10 },
    { Ani: "Happy", TrackIndex: 0, GroupUid: 11 }, { Ani: "Track_1", TrackIndex: 1, GroupUid: 11 },
    { Ani: "Touch_Idle", TrackIndex: 0, GroupUid: 12 }, { Ani: "Track_2", TrackIndex: 1, GroupUid: 12 },
];
function state() {
    const data = new SkeletonData();
    for (const name of ["Story", "Happy", "Touch_Idle", "Touch_End", "Track_1", "Track_2", "Aux"])
        data.animations.push(new Animation(name, [], .2));
    return new AnimationState(new AnimationStateData(data));
}
test("native authored blend rows play their looping companion on its exact source track", () => {
    const s = state(), p = new InteractionPlayback(s, rows);
    p.setStory("Story", false);
    assert.equal(s.getCurrent(0)?.animation?.name, "Story");
    assert.equal(s.getCurrent(1)?.animation?.name, "Track_1");
    assert.equal(s.getCurrent(1)?.loop, true);
    assert.equal(s.getCurrent(1)?.mixBlend, MixBlend.replace);
});
test("native unchanged companion retains its entry and elapsed track time across main motions", () => {
    const s = state(), p = new InteractionPlayback(s, rows); p.setStory("Story", true); s.update(.13);
    const companion = s.getCurrent(1); p.setStory("Happy", true);
    assert.ok(companion); assert.equal(s.getCurrent(1), companion); assert.equal(companion.trackTime, .13);
});
test("native interaction and queued story return update their configured companion groups", () => {
    const s = state(), p = new InteractionPlayback(s, rows); p.setStory("Story", true);
    p.play("Touch_Idle", true); assert.equal(s.getCurrent(1)?.animation?.name, "Track_2");
    p.end("Touch_End"); assert.equal(s.getCurrent(1), null);
    const skeleton = new Skeleton(s.data.skeletonData);
    for (let i=0;i<25;i++) { s.update(.01); s.apply(skeleton); }
    assert.equal(s.getCurrent(0)?.animation?.name, "Story"); assert.equal(s.getCurrent(1)?.animation?.name, "Track_1");
});
test("native known skin without blend rows clears stale higher tracks after resetting their times", () => {
    const s = state(), p = new InteractionPlayback(s, []); s.setAnimation(2, "Aux", true); s.update(.1);
    let endedAt = -1; s.addListener({ end: entry => { if (entry.trackIndex === 2) endedAt = entry.trackTime; } });
    p.setStory("Story", true); assert.equal(s.getCurrent(2), null); assert.equal(endedAt, 0);
});
test("native missing companion clips are skipped without borrowing an unrelated track", () => {
    const s = state(), p = new InteractionPlayback(s, [{ Ani: "Story", TrackIndex: 0, GroupUid: 1 }, { Ani: "Missing", TrackIndex: 1, GroupUid: 1 }]);
    s.setAnimation(1, "Aux", true); p.setStory("Story", true); assert.equal(s.getCurrent(1), null);
});
test("changing native skin blend rows updates the current main motion without restarting it", () => {
    const s = state(), p = new InteractionPlayback(s, rows); p.setStory("Story", true); s.update(.1); const main = s.getCurrent(0);
    p.setBlendingRows([{ Ani: "Story", TrackIndex: 0, GroupUid: 5 }, { Ani: "Track_2", TrackIndex: 1, GroupUid: 5 }]);
    assert.equal(s.getCurrent(0), main); assert.equal(main?.trackTime, .1); assert.equal(s.getCurrent(1)?.animation?.name, "Track_2");
});
