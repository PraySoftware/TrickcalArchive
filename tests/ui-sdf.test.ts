import test from "node:test";
import assert from "node:assert/strict";
import { buildSdfGrid, sdfCoverage, sdfLayers } from "../src/ui/sdf-model.ts";
const asset = {
  sprites: {
    SourceSprite: { width: 24, height: 24, border: [12, 12, 12, 12] },
    SDFSprite: { width: 15, height: 15, border: [7.6, 7.6, 7.6, 7.6] },
  },
  borderOffset: { x: 64, y: 64, z: 64, w: 64 },
  pixelsPerUnitMultiplier: 1,
  settings: {
    MainColor: { r: 0.1, g: 0.1, b: 0.1, a: 1 },
    RegularColor: { r: 0.1, g: 0.1, b: 0.1, a: 1 },
    OutlineColor: { r: 0.1, g: 0.1, b: 0.1, a: 0.95 },
    ShadowColor: { r: 0.1, g: 0.1, b: 0.1, a: 0.85 },
    RenderRegular: 1,
    RenderOutline: 1,
    RenderShadow: 1,
    OutlineWidth: 0.35,
    ShadowWidth: 0.35,
    ShadowOffset: { x: 0, y: 0 },
  },
};
test("SDF sliced geometry preserves the source corners and adds the original 64 unit expansion", () => {
  const g = buildSdfGrid(asset, 400, 300, "outline");
  assert.deepEqual(g.x, [-64, 12, 388, 464]);
  assert.deepEqual(g.y, [-64, 12, 288, 364]);
  assert.ok(Math.abs(g.u[1] - 0.5066666666666666) < 1e-10);
  assert.ok(Math.abs(g.u[2] - 0.49333333333333335) < 1e-10);
  const r = buildSdfGrid(asset, 400, 300, "regular");
  assert.deepEqual(r.x, [0, 12, 388, 400]);
  assert.deepEqual(r.u, [0, 0.5, 0.5, 1]);
});
test("small regular sliced rectangles shrink paired borders without negative geometry", () => {
  const g = buildSdfGrid(asset, 10, 8, "regular");
  assert.deepEqual(g.x, [0, 5, 5, 10]);
  assert.deepEqual(g.y, [0, 4, 4, 8]);
});
test("compiled SDF alpha uses inverted distance and different outline/shadow edge intervals", () => {
  assert.equal(sdfCoverage(0.8, 0.35, 0.01, "outline"), 1);
  assert.equal(sdfCoverage(0.64, 0.35, 0.01, "outline"), 0);
  assert.ok(Math.abs(sdfCoverage(0.655, 0.35, 0.01, "outline") - 0.5) < 1e-10);
  assert.ok(Math.abs(sdfCoverage(0.645, 0.35, 0.01, "shadow") - 0.5) < 1e-10);
  assert.equal(sdfCoverage(0.65, 0.35, 0.01, "shadow"), 1);
});
test("SDF layers retain independent render switches, source widths and multiplied vertex colors", () => {
  const layers = sdfLayers(asset);
  assert.deepEqual(
    layers.map((x) => x.kind),
    ["shadow", "outline", "regular"],
  );
  const regular = layers[2];
  assert.equal(regular.color[0], 3 / 255);
  assert.equal(layers[1].width, 0.35);
  assert.equal(layers[0].width, 0.35);
  const changed = structuredClone(asset);
  changed.settings.RenderRegular = 0;
  assert.deepEqual(
    sdfLayers(changed).map((x) => x.kind),
    ["shadow", "outline"],
  );
});

test("SDF UV divisions use the serialized Sprite Rect when PNG metadata is a different size", () => {
  const changed = {
    ...asset,
    sprites: {
      ...asset.sprites,
      SDFSprite: {
        ...asset.sprites.SDFSprite,
        width: 30,
        sourceData: { m_Rect: { width: 15, height: 15 } },
      },
    },
  };
  const g = buildSdfGrid(changed, 400, 300, "outline");
  assert.ok(Math.abs(g.u[1] - 0.5066666666666666) < 1e-10);
});
