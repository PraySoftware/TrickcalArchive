import { multiplyGraphicColor } from "./colors.ts";

export type SdfLayerKind = "regular" | "outline" | "shadow";
export interface SdfSprite {
  url?: string;
  width: number;
  height: number;
  border?: number[];
  sourceData?: Record<string, any>;
}
export interface UISdfAsset {
  sprites: { SourceSprite?: SdfSprite; SDFSprite?: SdfSprite };
  borderOffset?: { x: number; y: number; z: number; w: number };
  settings: Record<string, any>;
  pixelsPerUnitMultiplier?: number;
  referencePixelsPerUnit?: number;
  imageType?: number;
  preserveAspect?: boolean | number;
  renderMode?: "shader" | "source-sprite";
  [key: string]: unknown;
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));
export function sdfLayers(asset: UISdfAsset) {
  const s = asset.settings;
  return (["shadow", "outline", "regular"] as const)
    .filter(
      (kind) =>
        s["Render" + kind[0].toUpperCase() + kind.slice(1)] !== 0 &&
        s["Render" + kind[0].toUpperCase() + kind.slice(1)] !== false,
    )
    .map((kind) => {
      const c = multiplyGraphicColor(
        s.MainColor,
        s[kind[0].toUpperCase() + kind.slice(1) + "Color"],
      );
      return {
        kind,
        width:
          kind === "regular"
            ? 0
            : clamp(
                s[kind === "outline" ? "OutlineWidth" : "ShadowWidth"] ?? 0,
              ),
        color: [c.r, c.g, c.b, c.a].map(
          (v) => Math.round(clamp(v) * 255) / 255,
        ),
      };
    });
}
/** Direct scalar equivalent of compiled nickeltin/SDF/UI subprogram 8. */
export function sdfCoverage(
  alpha: number,
  width: number,
  derivative: number,
  kind: "outline" | "shadow",
  shadowSoftness = 0,
  distanceSoftness = 1,
) {
  const distance = 1 - alpha,
    aa = Math.max(derivative * distanceSoftness, 0.0001);
  width = Math.min(width, 0.999000013);
  const lower =
    kind === "shadow" ? Math.max(width - shadowSoftness * 0.5, 0) : width - aa;
  const upper =
    kind === "shadow" ? Math.min(width + aa + shadowSoftness * 0.5, 1) : width;
  const t = clamp((upper - distance) / (upper - lower));
  return t * t * (3 - 2 * t);
}
export function buildSdfGrid(
  asset: UISdfAsset,
  width: number,
  height: number,
  kind: SdfLayerKind,
) {
  const src = asset.sprites.SourceSprite!,
    sdf = asset.sprites.SDFSprite!,
    border = src.border ?? [0, 0, 0, 0];
  const ppu =
    ((src.sourceData?.m_PixelsToUnits ?? 100) /
      (asset.referencePixelsPerUnit ?? 100)) *
    (asset.pixelsPerUnitMultiplier || 1);
  const b = border.map((x) => x / ppu),
    o = asset.borderOffset ?? { x: 0, y: 0, z: 0, w: 0 };
  const fx = Math.min(1, width / Math.max(b[0] + b[2], 0.000001)),
    fy = Math.min(1, height / Math.max(b[1] + b[3], 0.000001));
  const expanded = kind !== "regular",
    s = asset.settings.ShadowOffset ?? { x: 0, y: 0 };
  const dx = kind === "shadow" ? s.x : 0,
    dy = kind === "shadow" ? -s.y : 0;
  const sb = sdf.border ?? [0, 0, 0, 0];
  // The exported URLs represent cropped sprite UV space. Preserve the source
  // serialized logical Rect, even if a future PNG export changes physical size.
  const sw = src.sourceData?.m_Rect?.width ?? src.width,
    sh = src.sourceData?.m_Rect?.height ?? src.height;
  const dw = sdf.sourceData?.m_Rect?.width ?? sdf.width,
    dh = sdf.sourceData?.m_Rect?.height ?? sdf.height;
  return {
    x: [
      expanded ? -o.x / ppu : 0,
      b[0] * fx,
      width - b[2] * fx,
      width + (expanded ? o.z / ppu : 0),
    ].map((v) => v + dx),
    y: [
      expanded ? -o.w / ppu : 0,
      b[3] * fy,
      height - b[1] * fy,
      height + (expanded ? o.y / ppu : 0),
    ].map((v) => v + dy),
    u: expanded
      ? [0, sb[0] / dw, 1 - sb[2] / dw, 1]
      : [0, border[0] / sw, 1 - border[2] / sw, 1],
    v: expanded
      ? [0, sb[3] / dh, 1 - sb[1] / dh, 1]
      : [0, border[3] / sh, 1 - border[1] / sh, 1],
  };
}
