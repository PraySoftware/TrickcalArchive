import test from "node:test";
import assert from "node:assert/strict";
import { multiplyGraphicColor } from "../src/ui/colors.ts";
test("source SDF MainColor multiplies RegularColor including alpha", () => {
  const c = multiplyGraphicColor(
    {
      r: 0.10196078568696976,
      g: 0.10196078568696976,
      b: 0.10196078568696976,
      a: 0.5,
    },
    {
      r: 0.10196078568696976,
      g: 0.10196078568696976,
      b: 0.10196078568696976,
      a: 0.8,
    },
  );
  assert.equal(Math.round(c.r * 255), 3);
  assert.equal(c.a, 0.4);
});
test("missing color factors default to white without overriding a dark source tint", () => {
  assert.deepEqual(
    multiplyGraphicColor(undefined, { r: 0.1, g: 0.2, b: 0.3, a: 0 }),
    { r: 0.1, g: 0.2, b: 0.3, a: 0 },
  );
});
