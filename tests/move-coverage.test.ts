import test from "node:test";
import assert from "node:assert/strict";
import { MoveTimeline, type MoveRow } from "../src/render/moves.ts";
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
const row = (type: number, values: string[], extra: Partial<MoveRow> = {}): MoveRow => ({ Key: "custom", MoveType: type, MoveValue: values, Duration: 1, Delay: 0, EaseType: 0, ...extra });
function setup(table: Record<string, MoveRow[]> = {}) {
    const node = { x: 382, y: -600, rotation: 0, alpha: 1, scale: { x: -3, y: 3 } };
    const animations: unknown[] = [];
    const events: unknown[] = [];
    const t = new MoveTimeline({ table, coordinateSpace: "unity", actors: { getActorView: () => node, playAnimation: (...a) => animations.push(a) }, onEvent: e => events.push(e) });
    return { node, t, animations, events };
}
test("native Grow and Decrease use Vector3.one and the exact two-thirds constant", () => {
    const a = setup();
    a.t.start(0, [{ key: "Grow" }]);
    near(a.node.scale.y, 3 * 0.6666659712791443);
    a.t.tick(3);
    near(a.node.scale.y, 3);
    a.t.start(0, [{ key: "Decrease", duration: 2 }]);
    a.t.tick(2);
    near(a.node.scale.y, 3 * 0.6666659712791443);
});
test("native BounceInLeft initializes position and 30-degree tilt then joins OutBack rotation", () => {
    const a = setup();
    a.t.start(0, [{ key: "BounceInLeft" }]);
    assert.equal(a.node.x, -3000);
    near(a.node.rotation, Math.PI / 6);
    a.t.tick(.5);
    near(a.node.x, -463.5);
    assert.ok(a.node.rotation < 0);
    a.t.tick(.5);
    assert.equal(a.node.x, 382);
    near(a.node.rotation, 0);
});
test("native BounceOutLeft tilts with InBack in half its translation duration", () => {
    const a = setup();
    a.t.start(0, [{ key: "BounceOutLeft", flip: true, duration: 2 }]);
    a.t.tick(.5);
    assert.ok(a.node.rotation < 0);
    a.t.tick(.5);
    near(a.node.rotation, Math.PI / 6);
    a.t.tick(1);
    assert.equal(a.node.x, 3000);
});
test("native CrossLtoR starts beyond screen and crosses in source units with flip", () => {
    for (const flip of [false, true]) {
        const a = setup();
        a.t.start(0, [{ key: "CrossLtoR", flip }]);
        assert.equal(a.node.x, flip ? 3000 : -3000);
        a.t.tick(1.5);
        assert.equal(a.node.x, flip ? -3000 : 3000);
    }
});
test("CrossBtoT follows the vertical axis and respects flip and custom duration", () => {
    for (const flip of [false, true]) {
        const a = setup();
        a.t.start(0, [{ key: "CrossBtoT", flip, duration: 2 }]);
        assert.equal(a.node.y, flip ? 3000 : -3000);
        a.t.tick(2);
        assert.equal(a.node.y, flip ? -3000 : 3000);
        assert.equal(a.node.x, 382);
    }
});
test("native BouncyMove has four relative 20-unit legs and returns to its parent anchor", () => {
    const a = setup();
    a.t.start(0, [{ key: "BouncyMove" }]);
    for (const [x, y] of [[402, -620], [382, -600], [362, -620], [382, -600]]) {
        a.t.tick(.25);
        near(a.node.x, x);
        near(a.node.y, y);
    }
    assert.equal(a.t.isRunning(), false);
});
test("native Faint retains its real 3.5-second sequence including yoyo legs, x flip and fall", () => {
    const a = setup();
    a.t.start(0, [{ key: "Faint" }]);
    a.t.tick(1);
    near(a.node.x, 352);
    near(a.node.y, -600);
    a.t.tick(.5);
    near(a.node.scale.x, 3);
    a.t.tick(1);
    near(a.node.x, 382);
    near(a.node.y, -600);
    a.t.tick(.5);
    near(a.node.rotation, 0);
    a.t.tick(.5);
    near(a.node.rotation, Math.PI);
    assert.equal(a.t.isRunning(), false);
});
test("native RepeatType does not loop by itself, and Event stays inert with animation looping", () => {
    const a = setup({ custom: [row(1, ["100"], { MoveRepeatType: 1, Event: "0.3" }), row(18, ["Happy"], { Event: "False" })] });
    a.t.start(0, [{ key: "custom" }]);
    a.t.tick(2);
    assert.equal(a.node.x, 482);
    assert.deepEqual(a.animations, [[0, "Happy", true]]);
    assert.deepEqual(a.events, []);
    assert.equal(a.t.getDiagnostics().some(d => /repeat|event/.test(d.kind)), false);
});
test("native builtins preserve external delay, overshoot equivalence, instant completion and cancellation", () => {
    const a = setup(), b = setup();
    for (const h of [a, b])
        h.t.start(0, [{ key: "Faint", delay: .3 }]);
    a.t.tick(5);
    for (let i = 0; i < 50; i++)
        b.t.tick(.1);
    assert.deepEqual(a.node, b.node);
    const c = setup();
    c.t.start(0, [{ key: "CrossLtoR", duration: -1, delay: 1 }]);
    assert.equal(c.node.x, 382);
    c.t.tick(1);
    assert.equal(c.node.x, 3000);
    assert.equal(c.t.isRunning(), false);
    c.t.start(0, [{ key: "Grow", delay: 2 }]);
    c.t.clear();
    c.t.tick(5);
    assert.equal(c.node.scale.y, 3);
});
test("FadeNew uses captured composite alpha and releases only the final non-looping restore", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } }, fade = { alpha: .2 };
    let captures = 0, releases = 0;
    const t = new MoveTimeline({ table: { a: [row(19, ["50"]), row(19, ["100"], { Delay: 1 })] }, actors: { getActorView: () => node, playAnimation: () => { }, acquireRenderTextureFade: () => { captures++; return fade; }, releaseRenderTextureFade: () => { releases++; } } });
    t.start(0, [{ key: "a" }]);
    t.tick(.5);
    near(fade.alpha, .35);
    assert.equal(node.alpha, 1);
    t.tick(1.5);
    assert.equal(fade.alpha, 1);
    assert.equal(releases, 1);
    assert.equal(captures, 2);
});
test("FadeNew adapters are optional and cancellation cannot release a newer captured image", () => {
    const a = setup({ custom: [row(19, ["100"], { Delay: 1 })] });
    a.t.start(0, [{ key: "custom" }]);
    a.t.tick(2);
    assert.ok(a.t.getDiagnostics().some(d => d.kind === "missing-render-texture-fade"));
    const fade = { alpha: 0 };
    let releases = 0;
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
    const t = new MoveTimeline({ table: { a: [row(19, ["100"])] }, actors: { getActorView: () => node, playAnimation: () => { }, acquireRenderTextureFade: () => fade, releaseRenderTextureFade: () => { releases++; } } });
    t.start(0, [{ key: "a" }]);
    t.tick(.5);
    t.clear();
    t.tick(10);
    assert.equal(releases, 0);
    near(fade.alpha, .5);
});
test("native custom shakes use floor(duration*vibrato) waypoints and scalar strength", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
    const t = new MoveTimeline({ random: () => 0, coordinateSpace: "unity", table: { a: [row(10, ["20"], { EaseType: 0 })] }, actors: { getActorView: () => node, playAnimation: () => { } } });
    t.start(0, [{ key: "a" }]);
    t.tick(1 / 15);
    near(node.x, 20);
    near(node.y, 0);
    t.tick(1 / 15);
    near(node.x, 0);
    near(node.y, 20);
    t.tick(13 / 15);
    near(node.x, 0);
    near(node.y, 0);
    assert.equal(t.isRunning(), false);
    assert.equal(t.getDiagnostics().some(d => d.kind === "unsupported-move-type"), false);
});
test("native scale/rotation shake has three-dimensional orientation and returns to rest", () => {
    for (const type of [11, 12]) {
        const a = setup({ custom: [row(type, ["20"])] });
        a.t.start(0, [{ key: "custom" }]);
        a.t.tick(.2);
        assert.notDeepEqual(a.node, { x: 382, y: -600, rotation: 0, alpha: 1, scale: { x: -3, y: 3 } });
        a.t.tick(.8);
        near(a.node.scale.x, -3);
        near(a.node.scale.y, 3);
        near(a.node.rotation, 0);
        assert.equal(a.t.getDiagnostics().some(d => d.kind === "unsupported-move-type"), false);
    }
});
test("custom shakes survive time overshoot and duration zero without stale offsets", () => {
    const a = setup({ custom: [row(10, ["20"], { Duration: 0 }), row(11, [".2"], { Delay: 1, Duration: .5 }), row(12, ["10"], { Delay: 2, Duration: 1 })] });
    a.t.start(0, [{ key: "custom" }]);
    a.t.tick(5);
    near(a.node.x, 382);
    near(a.node.y, -600);
    near(a.node.scale.x, -3);
    near(a.node.scale.y, 3);
    near(a.node.rotation, 0);
    assert.equal(a.t.isRunning(), false);
});
test("native default InOutFlash truncates overshoot to one flash and uses InOutQuad", () => {
    const a = setup({ custom: [row(1, ["100"], { EaseType: 34 })] });
    a.t.start(0, [{ key: "custom" }]);
    a.t.tick(.25);
    near(a.node.x, 394.5);
    a.t.tick(.5);
    near(a.node.x, 469.5);
    a.t.tick(.25);
    near(a.node.x, 482);
    assert.equal(a.t.getDiagnostics().some(d => d.kind === "unsupported-move-ease"), false);
});
test("animation callback cancellation cannot overwrite a replacement timeline at the same boundary", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
    let t: MoveTimeline;
    t = new MoveTimeline({ table: { a: [row(1, ["100"]), row(18, ["Switch"], { Delay: .5 })], b: [row(1, ["500"], { Duration: 0 })] }, actors: { getActorView: () => node, playAnimation: () => { t.start(0, [{ key: "b" }]); } } });
    t.start(0, [{ key: "a" }]);
    t.tick(1);
    assert.equal(node.x, 550);
    assert.equal(t.isRunning(), false);
});
test("native restart loops sample all crossed boundaries and clear cancels subsequent cycles", () => {
    const a = setup(), b = setup();
    for (const h of [a, b])
        h.t.start(0, [{ key: "BouncyMove", loop: true, delay: .1 }]);
    a.t.tick(3.45);
    for (let i = 0; i < 69; i++)
        b.t.tick(.05);
    near(a.node.x, b.node.x);
    near(a.node.y, b.node.y);
    assert.equal(a.t.isRunning(), true);
    assert.equal(a.t.getDiagnostics().some(d => d.kind.includes("assumption")), false);
    a.t.clear();
    const before = structuredClone(a.node);
    a.t.tick(10);
    assert.deepEqual(a.node, before);
});
test("replacement timelines created by a callback do not consume the old frame delta", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
    let t: MoveTimeline;
    t = new MoveTimeline({ table: { a: [row(1, ["100"]), row(18, ["Switch"], { Delay: .5 })], b: [row(1, ["500"])] }, actors: { getActorView: () => node, playAnimation: () => { t.start(0, [{ key: "b" }]); } } });
    t.start(0, [{ key: "a" }]);
    t.tick(1);
    assert.equal(node.x, 50);
    t.tick(.5);
    assert.equal(node.x, 300);
});
test("legacy FadeRenderTexture starts at inverse opacity then restores source alpha and destroys its composite", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: .7, scale: { x: 1, y: 1 } }, fade = { alpha: 1 };
    const calls: unknown[] = [];
    const t = new MoveTimeline({ table: { a: [row(14, ["80"])] }, actors: { getActorView: () => node, playAnimation: () => { }, acquireRenderTextureFade: (_slot, initial) => { calls.push(["acquire", initial]); fade.alpha = initial!; node.alpha = 1; return fade; }, releaseRenderTextureFade: (_slot, final) => { calls.push(["release", final]); node.alpha = final!; } } });
    t.start(0, [{ key: "a" }]);
    near(fade.alpha, .2);
    near(node.alpha, 1);
    t.tick(.5);
    near(fade.alpha, .5);
    near(node.alpha, 1);
    t.tick(.5);
    near(node.alpha, .8);
    t.tick(1);
    near(node.alpha, .8);
    assert.deepEqual(calls, [["acquire", 1 - .8], ["release", .8]]);
});
test("native DisappearWithRenderTexture/AppearWithRenderTexture use legacy composite rather than per-mesh fade", () => {
    for (const [key, end] of [["DisappearWithRenderTexture", 0], ["AppearWithRenderTexture", 1]] as const) {
        const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } }, fade = { alpha: 1 };
        let released: number | undefined;
        const t = new MoveTimeline({ table: {}, actors: { getActorView: () => node, playAnimation: () => { }, acquireRenderTextureFade: (_slot, initial) => { fade.alpha = initial!; return fade; }, releaseRenderTextureFade: (_slot, final) => { released = final; } } });
        t.start(0, [{ key }]);
        assert.equal(fade.alpha, 1 - end);
        t.tick(1);
        assert.equal(fade.alpha, end);
        assert.equal(node.alpha, end);
        assert.equal(released, end);
        assert.equal(t.isRunning(), false);
    }
});
test("native GetLoopType makes Grow and crossing movements yoyo instead of restart", () => {
    const a = setup();
    a.t.start(0, [{ key: "Grow", loop: true }]);
    a.t.tick(3.75);
    near(a.node.scale.y, 3 * (.6666659712791443 + (1 - .6666659712791443) * .9375));
    a.t.tick(2.25);
    near(a.node.scale.y, 3 * .6666659712791443);
    const b = setup();
    b.t.start(0, [{ key: "CrossLtoR", loop: true }]);
    b.t.tick(2.25);
    near(b.node.x, 1500);
    b.t.tick(.75);
    near(b.node.x, -3000);
    assert.equal(b.t.getDiagnostics().some(d => d.kind.includes("assumption")), false);
});
test("legacy cleanup belongs to the complete containing sequence, and infinite loops never complete it", () => {
    for (const loop of [false, true]) {
        const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } }, fade = { alpha: 1 };
        const releases: number[] = [];
        const t = new MoveTimeline({ table: { a: [row(14, ["80"], { Duration: .5 }), row(1, ["100"], { Delay: 1, Duration: 1 })] }, actors: { getActorView: () => node, playAnimation: () => { }, acquireRenderTextureFade: (_slot, initial) => { fade.alpha = initial!; return fade; }, releaseRenderTextureFade: (_slot, final) => { releases.push(final!); } } });
        t.start(0, [{ key: "a", loop }]);
        t.tick(.5);
        assert.deepEqual(releases, []);
        t.tick(1.5);
        assert.deepEqual(releases, loop ? [] : [.8]);
    }
});
test("zero-duration legacy fade completes its containing sequence immediately", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } }, fade = { alpha: 1 };
    let final: number | undefined;
    const t = new MoveTimeline({ table: { a: [row(14, ["80"], { Duration: 0 })] }, actors: { getActorView: () => node, playAnimation: () => { }, acquireRenderTextureFade: (_slot, initial) => { fade.alpha = initial!; return fade; }, releaseRenderTextureFade: (_slot, a) => { final = a; } } });
    t.start(0, [{ key: "a" }]);
    assert.equal(final, .8);
    assert.equal(node.alpha, .8);
    assert.equal(t.isRunning(), false);
});
test("native shake snapping rounds half units to even for both signs", () => {
    for (const strength of [2.5, -2.5, 3.5, -3.5]) {
        const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
        const t = new MoveTimeline({ random: () => 0, table: { a: [row(10, [String(strength)])] }, actors: { getActorView: () => node, playAnimation: () => { } } });
        t.start(0, [{ key: "a" }]);
        t.tick(1 / 15);
        assert.equal(node.x, Math.sign(strength) * (Math.abs(strength) === 2.5 ? 2 : 4));
    }
});
test("native builtin ShakeLow uses 15-per-second vibration and the same scalar distribution as custom shakes", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
    const t = new MoveTimeline({ random: () => 0, coordinateSpace: "unity", table: {}, actors: { getActorView: () => node, playAnimation: () => { } } });
    t.start(0, [{ key: "ShakeLow" }]);
    t.tick(.075);
    assert.equal(node.x, 10);
    assert.equal(node.y, 0);
    t.tick(.075);
    assert.equal(node.x, 0);
    assert.equal(node.y, 10);
    t.tick(.15);
    assert.equal(node.x, 0);
    assert.equal(node.y, 0);
    assert.equal(t.getDiagnostics().some(d => d.kind.includes("approximation")), false);
});
test("native CrazyBounce uses vector strength and native clamp-normalize distribution", () => {
    const node = { x: 382, y: -600, rotation: 0, alpha: 1, scale: { x: -3, y: 3 } };
    const t = new MoveTimeline({ random: () => .125, coordinateSpace: "unity", table: {}, actors: { getActorView: () => node, playAnimation: () => { } } });
    t.start(0, [{ key: "CrazyBounce" }]);
    t.tick(.125);
    assert.equal(node.x, 382);
    assert.equal(node.y, -520);
    near(node.rotation, Math.PI / 6);
    near(Math.hypot(node.scale.x / -3 - 1, node.scale.y / 3 - 1), Math.hypot(.2, .2));
    t.tick(.875);
    near(node.scale.x, -3);
    near(node.scale.y, 3);
    near(node.rotation, 0);
    assert.equal(node.y, -600);
    assert.equal(t.getDiagnostics().some(d => d.kind.includes("approximation")), false);
});
test("native channel Restart reuses its startup random path rather than drawing new waypoints", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
    let draws = 0;
    const random = () => { draws++; return .2; };
    const t = new MoveTimeline({ random, table: { a: [row(10, ["20"])] }, actors: { getActorView: () => node, playAnimation: () => { } } });
    t.start(0, [{ key: "a", loop: true }]);
    const initialDraws = draws;
    t.tick(.5);
    const first = { x: node.x, y: node.y };
    t.tick(1);
    assert.deepEqual({ x: node.x, y: node.y }, first);
    assert.equal(draws, initialDraws);
});
test("native channel Restart reuses first-cycle color start values", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } }, color = { r: 1, g: 1, b: 1, a: 1 };
    const t = new MoveTimeline({ table: { a: [row(15, ["0"])] }, actors: { getActorView: () => node, getActorColor: () => color, playAnimation: () => { } } });
    t.start(0, [{ key: "a", loop: true }]);
    t.tick(1.5);
    near(color.r, .5);
});
test("native Incremental channel loops add each tween's original change per completed parent cycle", () => {
    const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } }, color = { r: 1, g: 1, b: 1, a: 1 };
    const t = new MoveTimeline({ coordinateSpace: "unity", table: { a: [row(1, ["100"], { MoveRepeatType: 2 }), row(7, ["2"]), row(6, ["90"]), row(15, ["127.5"])] }, actors: { getActorView: () => node, getActorColor: () => color, playAnimation: () => { } } });
    t.start(0, [{ key: "a", loop: true }]);
    t.tick(1.5);
    near(node.x, 150);
    near(node.scale.x, 2.5);
    near(node.rotation, 3 * Math.PI / 4);
    near(color.r, .25);
});
test("native custom channel Yoyo reads first-row MoveRepeatType instead of legacy LoopType", () => {
    const a = setup({ custom: [row(1, ["100"], { MoveRepeatType: 1, LoopType: 0 })] });
    a.t.start(0, [{ key: "custom", loop: true }]);
    a.t.tick(1.25);
    near(a.node.x, 457);
    const b = setup({ custom: [row(1, ["100"], { MoveRepeatType: 0, LoopType: 1 })] });
    b.t.start(0, [{ key: "custom", loop: true }]);
    b.t.tick(1.25);
    near(b.node.x, 407);
});
