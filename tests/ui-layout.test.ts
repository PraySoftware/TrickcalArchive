import test from "node:test";
import assert from "node:assert/strict";
import { resolveRect, childOrder } from "../src/ui/layout.ts";
import { PrefabView } from "../src/ui/prefab.ts";
test("Unity 64-bit child IDs match string component IDs after JSON number parsing", () => {
  const children = JSON.parse(
    '[{"m_PathID":9042254800452473941},{"m_PathID":9091156287489347783}]',
  );
  assert.equal(childOrder(children, "9091156287489347783"), 1);
  assert.equal(
    childOrder([{ m_PathID: "9042254800452473941" }], "9042254800452473941"),
    0,
  );
});
test("source top-right AutoButton keeps exact offset and size", () => {
  const r = resolveRect(
    {
      m_AnchorMin: { x: 1, y: 1 },
      m_AnchorMax: { x: 1, y: 1 },
      m_AnchoredPosition: { x: -246, y: -83 },
      m_SizeDelta: { x: 126, y: 126 },
      m_Pivot: { x: 0.5, y: 0.5 },
    },
    1704,
    1136,
  );
  assert.deepEqual(r, {
    x: 1395,
    y: 20,
    width: 126,
    height: 126,
    pivotX: 63,
    pivotY: 63,
  });
});
test("full stretch uses offsets without assuming aspect ratio", () => {
  assert.deepEqual(
    resolveRect(
      {
        m_AnchorMin: { x: 0, y: 0 },
        m_AnchorMax: { x: 1, y: 1 },
        m_SizeDelta: { x: -20, y: -40 },
        m_Pivot: { x: 0.5, y: 0.5 },
      },
      800,
      600,
    ),
    { x: 10, y: 20, width: 780, height: 560, pivotX: 390, pivotY: 280 },
  );
});
test("bottom pivot converts Unity upward y to screen downward y", () => {
  const r = resolveRect(
    {
      m_AnchorMin: { x: 0.5, y: 0 },
      m_AnchorMax: { x: 0.5, y: 0 },
      m_SizeDelta: { x: 200, y: 50 },
      m_AnchoredPosition: { x: 0, y: 10 },
      m_Pivot: { x: 0.5, y: 0 },
    },
    1000,
    700,
  );
  assert.equal(r.y, 640);
  assert.equal(r.x, 400);
});
test("stretch anchor reference respects noncentral pivot", () => {
  const r = resolveRect(
    {
      m_AnchorMin: { x: 0.2, y: 0.1 },
      m_AnchorMax: { x: 0.8, y: 0.9 },
      m_SizeDelta: { x: 20, y: 10 },
      m_Pivot: { x: 0, y: 1 },
    },
    1000,
    500,
  );
  assert.equal(r.x, 200);
  assert.ok(Math.abs(r.y - 50) < 1e-9);
  assert.ok(Math.abs(r.width - 620) < 1e-9);
  assert.equal(r.height, 410);
});
test("PrefabView.protectTransform prevents resize/setActive layout passes from clobbering active popup scale/slide tweens", async () => {
  const layout = {
    runtimeLayout: true,
    nodes: [
      { path: "PopupRoot", active: true, transform: { m_AnchorMin: { x: 0.5, y: 0.5 }, m_AnchorMax: { x: 0.5, y: 0.5 }, m_SizeDelta: { x: 400, y: 300 }, m_AnchoredPosition: { x: 0, y: 0 }, m_Pivot: { x: 0.5, y: 0.5 }, m_LocalScale: { x: 1, y: 1, z: 1 } } },
      { path: "PopupRoot/Child", active: true, transform: { m_AnchorMin: { x: 0, y: 0 }, m_AnchorMax: { x: 1, y: 1 }, m_SizeDelta: { x: 0, y: 0 }, m_Pivot: { x: 0.5, y: 0.5 }, m_LocalScale: { x: 1, y: 1, z: 1 } } },
    ],
    images: [],
    texts: [],
    components: [],
  };
  const view = await PrefabView.create(layout as any, { ui: {} }, "PopupRoot", 1000, 600);
  const root = view.getNode("PopupRoot")!;
  view.protectTransform("PopupRoot", { scale: true, position: true });
  root.scale.set(0.01);
  root.y = 950;
  view.setActive("PopupRoot/Child", false);
  view.resize(1200, 800);
  assert.equal(root.scale.x, 0.01, "protected scale must not snap back to 1 during async layout pass");
  assert.equal(root.y, 950, "protected slide position must not snap back during async layout pass");
  view.protectTransform("PopupRoot", null);
  view.resize(1200, 800);
  assert.equal(root.scale.x, 1, "unprotected scale restores to authored RectTransform scale");
  view.destroy();
});
