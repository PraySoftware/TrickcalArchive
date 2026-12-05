export interface GraphicColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}
export function multiplyGraphicColor(
  main?: GraphicColor,
  regular?: GraphicColor,
): Required<GraphicColor> {
  return {
    r: (main?.r ?? 1) * (regular?.r ?? 1),
    g: (main?.g ?? 1) * (regular?.g ?? 1),
    b: (main?.b ?? 1) * (regular?.b ?? 1),
    a: (main?.a ?? 1) * (regular?.a ?? 1),
  };
}
