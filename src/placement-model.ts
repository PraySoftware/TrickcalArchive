export interface PlacementTransform {
  x: number;
  y: number;
  rotation: number;
  scale: number;
  size: number;
}
export interface PlacementStart extends PlacementTransform {
  center: { x: number; y: number };
  pointer: { x: number; y: number };
}
export function samplePlacement(
  start: PlacementStart,
  point: { x: number; y: number },
  mode: 'move' | 'rotate' | 'scale',
): PlacementTransform {
  if (mode === 'move')
    return {
      x: start.x + point.x - start.pointer.x,
      y: start.y + point.y - start.pointer.y,
      rotation: start.rotation,
      scale: start.scale,
      size: start.size,
    };
  const from = { x: start.pointer.x - start.center.x, y: start.pointer.y - start.center.y },
    to = { x: point.x - start.center.x, y: point.y - start.center.y };
  if (mode === 'rotate') {
    const angle = Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x),
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      x = start.x - start.center.x,
      y = start.y - start.center.y;
    const rotation =
      ((((start.rotation + angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) -
      Math.PI;
    return {
      x: start.center.x + x * cos - y * sin,
      y: start.center.y + x * sin + y * cos,
      rotation,
      scale: start.scale,
      size: start.size,
    };
  }
  const distance = Math.hypot(from.x, from.y),
    ratio = distance > 1e-6 ? Math.hypot(to.x, to.y) / distance : 1,
    size = Math.max(0.5, Math.min(2, start.size * ratio)),
    factor = size / start.size;
  return {
    x: start.center.x + (start.x - start.center.x) * factor,
    y: start.center.y + (start.y - start.center.y) * factor,
    rotation: start.rotation,
    scale: start.scale * factor,
    size,
  };
}
