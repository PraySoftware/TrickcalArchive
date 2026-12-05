import test from "node:test";
import assert from "node:assert/strict";
import { gridCells } from "../src/ui/runtime-layout.ts";
test("source popup button GridLayout gives zero-size buttons their exact cells", () => {
  const cells = gridCells(2, 1410, 190, {
    m_CellSize: { x: 446, y: 136 },
    m_Spacing: { x: 34, y: 0 },
    m_ChildAlignment: 4,
    m_Padding: { m_Bottom: 20 },
  });
  assert.deepEqual(cells, [
    { x: 242, y: 17, width: 446, height: 136 },
    { x: 722, y: 17, width: 446, height: 136 },
  ]);
});
test("fixed column grid wraps and respects lower-right source corner", () => {
  const cells = gridCells(3, 300, 200, {
    m_CellSize: { x: 100, y: 50 },
    m_Spacing: { x: 0, y: 10 },
    m_Constraint: 1,
    m_ConstraintCount: 2,
    m_StartCorner: 3,
  });
  assert.equal(cells[0]?.x, 100);
  assert.equal(cells[0]?.y, 60);
  assert.equal(cells[2]?.y, 0);
});
