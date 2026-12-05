export interface Vec2 {
  x: number;
  y: number;
}
export function childOrder(
  children: readonly { m_PathID: number | string }[],
  componentId: string,
): number {
  return children.findIndex(
    (ref) =>
      String(ref.m_PathID) === componentId ||
      (typeof ref.m_PathID === "number" &&
        Number(componentId) === ref.m_PathID),
  );
}
export interface RectTransform {
  m_AnchorMin?: Vec2;
  m_AnchorMax?: Vec2;
  m_AnchoredPosition?: Vec2;
  m_SizeDelta?: Vec2;
  m_Pivot?: Vec2;
  m_LocalScale?: { x: number; y: number; z?: number };
  m_LocalRotation?: { x: number; y: number; z: number; w: number };
  m_LocalPosition?: { x: number; y: number; z?: number };
  m_Children?: { m_PathID: number | string; m_FileID?: number }[];
  [key: string]: unknown;
}
export function resolveRect(
  rect: RectTransform,
  parentWidth: number,
  parentHeight: number,
) {
  const min = rect.m_AnchorMin ?? { x: 0.5, y: 0.5 },
    max = rect.m_AnchorMax ?? min,
    pivot = rect.m_Pivot ?? { x: 0.5, y: 0.5 },
    size = rect.m_SizeDelta ?? { x: 0, y: 0 },
    position = rect.m_AnchoredPosition ??
      rect.m_LocalPosition ?? { x: 0, y: 0 };
  const width = parentWidth * (max.x - min.x) + size.x,
    height = parentHeight * (max.y - min.y) + size.y,
    pivotX = width * pivot.x,
    pivotY = height * (1 - pivot.y);
  return {
    x: parentWidth * (min.x + (max.x - min.x) * pivot.x) + position.x - pivotX,
    y:
      parentHeight * (1 - min.y - (max.y - min.y) * pivot.y) -
      position.y -
      pivotY,
    width,
    height,
    pivotX,
    pivotY,
  };
}
