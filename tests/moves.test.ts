import test from "node:test";
test("RotateY180 preserves base import magnitude and reverses card orientation", () => {
  const { timeline: t, node: n } = harness({ a: [row(5, ["180"])] });
  t.start(0, [{ key: "a" }]);
  t.tick(0.5);
  assert.ok(Math.abs(n.scale.x) < 1e-9);
  t.tick(0.5);
  assert.equal(n.scale.x, 3);
  assert.equal(n.scale.y, 3);
  assert.ok(
    t
      .getDiagnostics()
      .some((d) => d.kind === "orthographic-rotation-projection"),
  );
});
test("Unity proxy mode leaves source y and Euler sign for the scene proxy", () => {
  const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
  const t = new MoveTimeline({
    coordinateSpace: "unity",
    table: { a: [row(2, ["100"]), row(6, ["90"])] },
    actors: { getActorView: () => node, playAnimation: () => {} },
  });
  t.start(0, [{ key: "a" }]);
  t.tick(1);
  assert.equal(node.y, 100);
  assert.ok(Math.abs(node.rotation - Math.PI / 2) < 1e-9);
});
import assert from "node:assert/strict";
import {
  MoveTimeline,
  type MoveRow,
  type MoveChannel,
} from "../src/render/moves.ts";
const row = (
  type: number,
  value: string[],
  extra: Partial<MoveRow> = {},
): MoveRow => ({
  Key: "test",
  MoveType: type,
  MoveValue: value,
  EaseType: 0,
  Duration: 1,
  Delay: 0,
  IsRelative: true,
  ...extra,
});
function harness(table: Record<string, MoveRow[]>, random?: () => number) {
  const node = { x: 10, y: 20, rotation: 0, alpha: 1, scale: { x: -3, y: 3 } },
    animations: unknown[] = [];
  const timeline = new MoveTimeline({
    table,
    random,
    actors: {
      getActorView: () => node,
      playAnimation: (...args) => animations.push(args),
    },
  });
  return { node, animations, timeline };
}
test("five parallel channels compose positions and preserve base flipped import scale", () => {
  const { timeline: t, node: n } = harness({
    x: [row(1, ["100"])],
    y: [row(2, ["50"])],
    s: [row(9, ["2", "2"])],
    r: [row(6, ["90"])],
    noop: [row(0, [])],
  });
  t.start(
    0,
    ["x", "y", "s", "r", "noop"].map((key) => ({ key })),
  );
  t.tick(0.5);
  assert.equal(n.x, 60);
  assert.equal(n.y, -5);
  assert.equal(n.scale.x, -4.5);
  assert.equal(n.scale.y, 4.5);
  assert.ok(Math.abs(n.rotation + Math.PI / 4) < 1e-9);
});
test("rows sharing a key start in parallel according to Delay, never concatenate", () => {
  const { timeline: t, node: n } = harness({
    a: [row(1, ["100"]), row(2, ["80"], { Delay: 0.5 })],
  });
  t.start(0, [{ key: "a" }]);
  t.tick(0.75);
  assert.equal(n.x, 85);
  assert.equal(n.y, 0);
});
test("animation negative-duration sentinel fires once at its delayed start", () => {
  const { timeline: t, animations } = harness({
    a: [row(18, ["Sad_3", "0", "0"], { Duration: -1, Delay: 0.25 })],
  });
  t.start(0, [{ key: "a" }]);
  t.tick(0.2);
  assert.equal(animations.length, 0);
  t.tick(0.1);
  t.tick(5);
  assert.deepEqual(animations, [[0, "Sad_3", true]]);
});
test("new start cancels old timeline without an old animation callback", () => {
  const { timeline: t, animations } = harness({
    a: [row(18, ["Old"], { Delay: 2 })],
    b: [row(18, ["New"], { Duration: -1 })],
  });
  t.start(0, [{ key: "a" }]);
  t.start(0, [{ key: "b" }]);
  t.tick(3);
  assert.deepEqual(animations, [[0, "New", true]]);
});
test("actor disappearance/replacement prevents writes to detached views", () => {
  const old = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
  let current = old;
  const t = new MoveTimeline({
    table: { a: [row(1, ["100"])] },
    actors: { getActorView: () => current, playAnimation: () => {} },
  });
  t.start(0, [{ key: "a" }]);
  current = { ...old, scale: { x: 1, y: 1 } };
  t.tick(1);
  assert.equal(old.x, 0);
  assert.equal(current.x, 0);
  assert.equal(t.isRunning(), false);
});
test("missing built-ins are explicit diagnostics rather than invented bounce animations", () => {
  const { timeline: t } = harness({});
  t.start(0, [{ key: "UnverifiedPopUp" }, { key: "UnverifiedBounce" }]);
  assert.equal(
    t.getDiagnostics().filter((d) => d.kind === "unknown-move-key").length,
    2,
  );
});
test("clear cancels a delayed action and leaves the current rendered transform intact", () => {
  const {
    timeline: t,
    node: n,
    animations,
  } = harness({ a: [row(1, ["100"]), row(18, ["Later"], { Delay: 2 })] });
  t.start(0, [{ key: "a" }]);
  t.tick(0.5);
  t.clear();
  t.tick(3);
  assert.equal(n.x, 60);
  assert.equal(animations.length, 0);
});
test("same-track targets replace the track property; IsRelative is not read by the source function", () => {
  const table = {
    a: [row(1, ["100"]), row(1, ["200"], { Delay: 0.5, IsRelative: false })],
  };
  const a = harness(table),
    b = harness(table);
  a.timeline.start(0, [{ key: "a" }]);
  b.timeline.start(0, [{ key: "a" }]);
  a.timeline.tick(1);
  for (let i = 0; i < 4; i++) b.timeline.tick(0.25);
  assert.equal(a.node.x, b.node.x);
  assert.equal(a.node.x, 135);
});
test("positive MoveTime rescales both source delay and duration as a whole key", () => {
  const { timeline: t, node: n } = harness({
    a: [row(1, ["100"], { Delay: 1, Duration: 1 })],
  });
  t.start(0, [{ key: "a", duration: 4 }]);
  t.tick(2);
  assert.equal(n.x, 10);
  t.tick(1);
  assert.equal(n.x, 60);
});
test("source PopUp starts scale zero and returns to the base flipped import scale", () => {
  const { timeline: t, node: n } = harness({});
  t.start(0, [{ key: "PopUp" }]);
  assert.equal(Math.abs(n.scale.x), 0);
  t.tick(0.8);
  assert.equal(n.scale.x, -3);
  assert.equal(n.scale.y, 3);
  t.tick(0.2);
  assert.equal(n.scale.x, -3);
  assert.equal(n.scale.y, 3);
});
test("source Bounce1 affects only track scale Y and returns to one", () => {
  const { timeline: t, node: n } = harness({});
  t.start(0, [{ key: "Bounce1" }]);
  t.tick(0.5);
  assert.ok(Math.abs(n.scale.y - 3.6) < 1e-9);
  assert.equal(n.scale.x, -3);
  t.tick(0.5);
  assert.equal(n.scale.y, 3);
});
test("ease code 5 is custom OutQuad", () => {
  const { timeline: t, node: n } = harness({
    a: [row(1, ["100"], { EaseType: 5 })],
  });
  t.start(0, [{ key: "a" }]);
  t.tick(0.5);
  assert.equal(n.x, 85);
});
test("custom rows ignore IsMoveFlippable and channel flip, as the source function does", () => {
  const { timeline: t, node: n } = harness({
    a: [row(1, ["100"], { IsMoveFlippable: true })],
  });
  t.start(0, [{ key: "a", flip: true }]);
  t.tick(1);
  assert.equal(n.x, 110);
  assert.equal(n.scale.x, -3);
});
test("source Fade13 uses percent instead of byte opacity", () => {
  const { timeline: t, node: n } = harness({ fade: [row(13, ["50"])] });
  t.start(0, [{ key: "fade" }]);
  t.tick(1);
  assert.equal(n.alpha, 0.5);
});

test("Approach retains its fixed 2.7s hop even with a shorter scale MoveTime", () => {
  const { timeline: t, node: n } = harness({});
  t.start(0, [{ key: "Approach", duration: 0.6 }]);
  assert.ok(Math.abs(n.scale.y - 1.9999979138374329) < 1e-8);
  t.tick(0.15);
  assert.equal(n.y, 0);
  t.tick(0.45);
  assert.equal(n.scale.y, 3);
  assert.equal(t.isRunning(), true);
  t.tick(2.1);
  assert.equal(n.y, 20);
  assert.equal(t.isRunning(), false);
});
test("BackStep scales both scale duration and hop timing; TongTong ignores MoveTime", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "BackStep", duration: 0.6 }]);
  assert.equal(a.node.scale.y, 3);
  a.timeline.tick(0.6);
  assert.ok(Math.abs(a.node.scale.y - 1.9999979138374329) < 1e-8);
  assert.equal(a.node.y, 20);
  const b = harness({});
  b.timeline.start(0, [{ key: "TongTong", duration: 0.1 }]);
  b.timeline.tick(0.15);
  assert.equal(b.node.y, 0);
  assert.equal(b.timeline.isRunning(), true);
  b.timeline.tick(2.55);
  assert.equal(b.node.y, 20);
  assert.equal(b.timeline.isRunning(), false);
});
test("MoveTo world slots subtract base position and delayed sibling targets", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "MoveTo5" }]);
  a.timeline.tick(0.5);
  assert.equal(a.node.x, 764);
  const b = harness({});
  b.timeline.start(0, [{ key: "MoveTo4" }, { key: "MoveTo5", delay: 0.5 }]);
  b.timeline.tick(0.5);
  assert.equal(b.node.x, 382);
  b.timeline.tick(0.5);
  assert.equal(b.node.x, 764);
});
test("source offscreen moves use 3000 source units and only explicit permitted MoveFlip", () => {
  for (const [key, flip, x, y] of [
    ["MoveOutLeft", false, -3000, 20],
    ["MoveOutLeft", true, 3000, 20],
    ["MoveOutTop", true, 10, -3000],
    ["MoveOutBottom", false, 10, 3000],
  ] as const) {
    const a = harness({});
    a.timeline.start(0, [{ key, flip }]);
    a.timeline.tick(2);
    assert.equal(a.node.x, x);
    assert.equal(a.node.y, y);
  }
  const a = harness({});
  a.timeline.start(0, [{ key: "MoveInBottom" }]);
  assert.equal(a.node.y, 3000);
  a.timeline.tick(1.5);
  assert.equal(a.node.y, 20);
});
test("Bounce2 jumps position and FallDown rotates with source move flip", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "Bounce2" }]);
  a.timeline.tick(0.5);
  assert.equal(a.node.y, -30);
  assert.equal(a.node.scale.y, 3);
  a.timeline.tick(0.5);
  assert.equal(a.node.y, 20);
  for (const flip of [false, true]) {
    const b = harness({});
    b.timeline.start(0, [{ key: "FallDown", flip }]);
    b.timeline.tick(0.5);
    assert.ok(
      Math.abs(b.node.rotation - ((flip ? -1 : 1) * Math.PI) / 2) < 1e-9,
    );
  }
});
test("Flip and Roll preserve import scale, while Appear and Disappear fade", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "Flip" }]);
  a.timeline.tick(0.5);
  assert.equal(a.node.scale.x, 3);
  assert.equal(a.node.scale.y, 3);
  const b = harness({});
  b.timeline.start(0, [{ key: "Roll" }]);
  b.timeline.tick(0.5);
  assert.equal(b.node.scale.x, 3);
  b.timeline.tick(0.5);
  assert.equal(b.node.scale.x, -3);
  const c = harness({});
  c.timeline.start(0, [{ key: "Appear" }]);
  assert.equal(c.node.alpha, 0);
  c.timeline.tick(1);
  assert.equal(c.node.alpha, 1);
  c.timeline.start(0, [{ key: "Disappear" }]);
  c.timeline.tick(1);
  assert.equal(c.node.alpha, 0);
});
test("a delayed Appear supersedes the instantaneous Disappear in prologue event 320", () => {
  for (const reverse of [false, true]) {
    const { timeline, node } = harness({});
    const channels = [{ key: "Disappear", duration: -1 }, { key: "Appear", delay: 0.45 }];
    // Other episodes place the later fade in the lower-numbered channel.
    timeline.start(1, reverse ? channels.reverse() : channels);
    assert.equal(node.alpha, 0);
    timeline.tick(0.44);
    assert.equal(node.alpha, 0);
    timeline.tick(0.51);
    assert.ok(Math.abs(node.alpha - 0.75) < 1e-8);
    timeline.tick(0.62);
    assert.equal(node.alpha, 1);
    timeline.tick(4);
    assert.equal(node.alpha, 1);
  }
});

test("later hides and same-time writes respect source order without resetting concurrent motion", () => {
  const { timeline, node } = harness({ slide: [row(1, ["100"], { Duration: 2 })] });
  node.alpha = 0.8;
  timeline.start(1, [
    { key: "Disappear", delay: 1, duration: 0.5 },
    { key: "Disappear", duration: -1 },
    { key: "Appear", duration: -1 },
    { key: "slide" },
  ]);
  assert.equal(node.alpha, 0.8);
  timeline.tick(1.5);
  assert.equal(node.alpha, 0);
  assert.equal(node.x, 85);
  timeline.tick(0.5);
  assert.equal(node.alpha, 0);
  assert.equal(node.x, 110);
});

test("a delayed custom opacity tween starts from the current opacity across channels", () => {
  const { timeline, node } = harness({ fade: [row(13, ["100"])] });
  timeline.start(1, [{ key: "Disappear", duration: -1 }, { key: "fade", delay: 0.5 }]);
  timeline.tick(0.5);
  assert.equal(node.alpha, 0);
  timeline.tick(0.5);
  assert.equal(node.alpha, 0.5);
  timeline.tick(0.5);
  assert.equal(node.alpha, 1);
});
test("Find performs its two discontinuous source callbacks and finishes centered", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "Find" }]);
  assert.equal(a.node.x, -3000);
  assert.equal(a.node.y, 3000);
  assert.equal(a.node.scale.y, 3);
  a.timeline.tick(0.2);
  assert.equal(a.node.x, -1273);
  assert.equal(a.node.y, 1300);
  assert.ok(Math.abs(a.node.scale.x - 4.99999988079) < 1e-8);
  a.timeline.tick(0.8);
  assert.equal(a.node.x, 3000);
  assert.equal(a.node.y, 3000);
  a.timeline.tick(1.5);
  assert.equal(a.node.x, 10);
  assert.equal(a.node.y, 3020);
  a.timeline.tick(0.2);
  assert.equal(a.node.x, 10);
  assert.equal(a.node.y, 20);
  assert.equal(a.node.rotation, 0);
  assert.equal(a.timeline.isRunning(), false);
});
test("negative MoveTime completes a built-in once at external MoveDelay", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "MoveTo5", duration: -1, delay: 0.5 }]);
  a.timeline.tick(0.49);
  assert.equal(a.node.x, 10);
  a.timeline.tick(0.01);
  assert.equal(a.node.x, 764);
  assert.equal(a.timeline.isRunning(), false);
});
test("native CrazyBounce with a replayed random stream is independent of tick size and restores rest", () => {
  const a = harness({}, () => .2),
    b = harness({}, () => .2);
  for (const x of [a, b]) x.timeline.start(0, [{ key: "CrazyBounce" }]);
  a.timeline.tick(0.375);
  for (let i = 0; i < 3; i++) b.timeline.tick(0.125);
  assert.deepEqual(a.node, b.node);
  assert.notEqual(a.node.y, 20);
  assert.notEqual(a.node.scale.y, 3);
  assert.notEqual(a.node.rotation, 0);
  a.timeline.tick(0.625);
  assert.deepEqual(a.node, {
    x: 10,
    y: 20,
    rotation: 0,
    alpha: 1,
    scale: { x: -3, y: 3 },
  });
  assert.equal(
    a.timeline.getDiagnostics().some((d) => d.kind.includes("approximation")),
    false,
  );
});
test("all three source Shake variants move and return without retaining offsets", () => {
  for (const [key, d] of [
    ["ShakeLow", 0.3],
    ["ShakeMiddle", 0.3],
    ["ShakeHigh", 0.5],
  ] as const) {
    const a = harness({});
    a.timeline.start(0, [{ key }]);
    a.timeline.tick(d / 2);
    assert.notDeepEqual([a.node.x, a.node.y], [10, 20]);
    a.timeline.tick(d / 2);
    assert.deepEqual([a.node.x, a.node.y], [10, 20]);
  }
});

test("custom None ease resolves to source OutQuad rather than Linear", () => {
  const a = harness({ a: [row(1, ["100"], { EaseType: -1 })] });
  a.timeline.start(0, [{ key: "a" }]);
  a.timeline.tick(0.5);
  assert.equal(a.node.x, 85);
});

test("built-in y uses a Unity proxy once and includes its source base offset", () => {
  const node = {
    x: 382,
    y: -600,
    rotation: 0,
    alpha: 1,
    scale: { x: -1.5, y: 1.5 },
  };
  const t = new MoveTimeline({
    table: {},
    coordinateSpace: "unity",
    actors: { getActorView: () => node, playAnimation: () => {} },
  });
  t.start(0, [{ key: "MoveInBottom" }]);
  assert.equal(node.y, -3000);
  t.tick(1.5);
  assert.equal(node.y, -600);
});

function colorHarness(
  table: Record<string, MoveRow[]>,
  color = { r: 1, g: 1, b: 1, a: 1 },
) {
  const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: -3, y: 3 } };
  const timeline = new MoveTimeline({
    table,
    actors: {
      getActorView: () => node,
      getActorColor: () => color,
      playAnimation: () => {},
    },
  });
  return { node, color, timeline };
}

test("RGB rows divide source bytes by 255 and preserve unwritten color and alpha", () => {
  const a = colorHarness(
    { r: [row(15, ["0"])] },
    { r: 1, g: 0.7, b: 0.3, a: 0.4 },
  );
  a.timeline.start(0, [{ key: "r" }]);
  a.timeline.tick(0.5);
  assert.deepEqual(a.color, { r: 0.5, g: 0.7, b: 0.3, a: 0.4 });
  a.color.g = 0.2;
  a.timeline.tick(0.5);
  assert.deepEqual(a.color, { r: 0, g: 0.2, b: 0.3, a: 0.4 });
  assert.equal(a.node.alpha, 1);
});

test("parallel RGB commands write channels directly while transform scales multiply separately", () => {
  const a = colorHarness({
    r: [row(15, ["128"])],
    g: [row(16, ["64"])],
    b: [row(17, ["32"])],
    s: [row(9, ["2", "2"])],
  });
  a.timeline.start(0, [{ key: "r" }, { key: "g" }, { key: "b" }, { key: "s" }]);
  a.timeline.tick(1);
  assert.deepEqual(a.color, { r: 128 / 255, g: 64 / 255, b: 32 / 255, a: 1 });
  assert.deepEqual(a.node.scale, { x: -6, y: 6 });
  assert.equal(
    a.timeline.getDiagnostics().some((d) => d.kind === "unsupported-move-type"),
    false,
  );
});

test("delayed color row captures current channel at start and gives identical coarse and fine ticks", () => {
  const rows = { a: [row(15, ["0"]), row(15, ["255"], { Delay: 0.5 })] };
  const a = colorHarness(rows),
    b = colorHarness(rows);
  for (const h of [a, b]) h.timeline.start(0, [{ key: "a" }]);
  a.timeline.tick(1);
  for (let i = 0; i < 4; i++) b.timeline.tick(0.25);
  assert.equal(a.color.r, 0.75);
  assert.deepEqual(a.color, b.color);
});

test("completed color rows stop writing, and clear cancels pending writes", () => {
  const a = colorHarness({
    r: [row(15, ["0"])],
    b: [row(17, ["0"], { Delay: 2 })],
  });
  a.timeline.start(0, [{ key: "r" }, { key: "b" }]);
  a.timeline.tick(1);
  assert.equal(a.color.r, 0);
  a.color.r = 0.8;
  a.timeline.tick(0.5);
  assert.equal(a.color.r, 0.8);
  a.timeline.clear();
  a.timeline.tick(10);
  assert.equal(a.color.b, 1);
});

test("missing optional skeleton color target reports a diagnostic while movement continues", () => {
  const a = harness({ a: [row(15, ["0"]), row(1, ["100"])] });
  a.timeline.start(0, [{ key: "a" }]);
  a.timeline.tick(1);
  assert.equal(a.node.x, 110);
  assert.ok(
    a.timeline.getDiagnostics().some((d) => d.kind === "missing-actor-color"),
  );
});
test("OutSideLeft uses the native ±3000 instant side position", () => {
  const a = harness({});
  a.timeline.start(0, [{ key: "OutSideLeft", flip: false }]);
  a.timeline.tick(0);
  assert.ok(a.node.x <= -2999);
  assert.equal(
    a.timeline.getDiagnostics().filter((d) => d.kind === "unknown-move-key")
      .length,
    0,
  );
  const b = harness({});
  b.timeline.start(0, [{ key: "OutSideLeft", flip: true }]);
  b.timeline.tick(0);
  assert.ok(b.node.x >= 2999);
});
test("MoveType 18 missing animation matches native DOTween SafeMode by preserving prior animation and continuing", () => {
  const played: string[] = [];
  const node = { x: 10, y: 20, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
  const timeline = new MoveTimeline({
    table: {
      combo: [
        row(18, ["Angry_4"]),
        row(18, ["Serious_4"]),
        row(1, ["50"]),
      ],
    },
    actors: {
      getActorView: () => node,
      playAnimation: (_slot, name) => {
        if (name === "Serious_4") throw new Error("Animation not found: Serious_4");
        played.push(name);
        return true;
      },
    },
  });
  timeline.start(0, [{ key: "combo" }]);
  timeline.tick(1);
  assert.deepEqual(played, ["Angry_4"]);
  assert.equal(node.x, 60);
  assert.ok(
    timeline.getDiagnostics().some((d) => d.kind === "missing-move-animation" && d.animation === "Serious_4"),
  );
});
test("AppearNew and DisappearNew drive native FadeNewMove (MoveType 19) composite alpha", () => {
  const node = { x: 0, y: 0, rotation: 0, alpha: 1, scale: { x: 1, y: 1 } };
  const fade = { alpha: 1 };
  let released = 0;
  const timeline = new MoveTimeline({
    table: {},
    actors: {
      getActorView: () => node,
      playAnimation: () => true,
      acquireRenderTextureFade: () => fade,
      releaseRenderTextureFade: () => { released++; },
    },
  });
  timeline.start(0, [{ key: "DisappearNew", duration: 0.5 }]);
  assert.equal(fade.alpha, 1);
  timeline.tick(0.5);
  assert.equal(fade.alpha, 0);
  assert.equal(released, 0);
  timeline.start(0, [{ key: "AppearNew", duration: 0.5 }]);
  assert.equal(fade.alpha, 0);
  timeline.tick(0.5);
  assert.equal(fade.alpha, 1);
  assert.equal(released, 1);
});
