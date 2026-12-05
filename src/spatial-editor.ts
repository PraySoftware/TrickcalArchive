import { Graphics, Point, Text, type Application, type Container } from 'pixi.js';
import type { Spine } from '@esotericsoftware/spine-pixi';
import type { Bounds, CharacterEntry } from './characters-model.ts';
import {
  samplePlacement,
  type PlacementStart,
  type PlacementTransform,
} from './placement-model.ts';
export interface PlacementItem {
  id: string;
  slot: number;
}
type Handles = {
  id: string;
  rotate: { x: number; y: number };
  scale: { x: number; y: number };
  center: { x: number; y: number };
};
export class SpatialEditor {
  private drag?: {
    id: string;
    view: Container;
    pointer: number;
    mode: 'move' | 'rotate' | 'scale';
    start: PlacementStart;
    current: PlacementTransform;
  };
  private items: PlacementItem[] = [];
  private area: Bounds = { x: 0, y: 0, width: 1, height: 1 };
  private outline = new Graphics();
  private label = new Text('', {
    fontFamily: 'Bobo, sans-serif',
    fontSize: 13,
    fill: 0x40592c,
    fontWeight: 'bold',
  });
  private handles?: Handles;
  constructor(
    private app: Application,
    private getView: (slot: number) => Container | undefined,
    private state: () => {
      entries: CharacterEntry[];
      arranging: boolean;
      selectedId: string;
      onSelect: (id: string) => void;
      onPlace: (
        id: string,
        position: NonNullable<CharacterEntry['position']>,
        actualScale: number,
        rotation: number,
        size: number,
      ) => void;
    },
  ) {
    this.outline.eventMode = 'none';
    this.label.eventMode = 'none';
    app.stage.addChild(this.outline, this.label);
    const canvas = app.view as HTMLCanvasElement;
    canvas.addEventListener('pointerdown', this.down, true);
    canvas.addEventListener('pointermove', this.move, true);
    canvas.addEventListener('pointerup', this.up, true);
    canvas.addEventListener('pointercancel', this.cancel, true);
    window.addEventListener('blur', this.cancel);
    window.addEventListener('keydown', this.key);
  }
  configure(items: PlacementItem[], area: Bounds) {
    this.cancel();
    this.items = items;
    this.area = area;
    this.handles = undefined;
  }
  getHandles() {
    return this.handles ? structuredClone(this.handles) : undefined;
  }
  private geometry(view: Container) {
    const spine = view.children[0] as Spine,
      b = spine.getLocalBounds();
    const points = [
      new Point(b.x, b.y),
      new Point(b.x + b.width, b.y),
      new Point(b.x + b.width, b.y + b.height),
      new Point(b.x, b.y + b.height),
    ].map((p) => view.toGlobal(p));
    const center = { x: (points[0].x + points[2].x) / 2, y: (points[0].y + points[2].y) / 2 },
      top = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 },
      length = Math.max(1, Math.hypot(top.x - center.x, top.y - center.y));
    const safe = (point: { x: number; y: number }) => ({
      x: Math.max(this.area.x + 22, Math.min(this.area.x + this.area.width - 22, point.x)),
      y: Math.max(125, Math.min(this.area.y + this.area.height - 22, point.y)),
    });
    return {
      points,
      center,
      top,
      rotate: safe({
        x: top.x + ((top.x - center.x) / length) * 34,
        y: top.y + ((top.y - center.y) / length) * 34,
      }),
      scale: safe({ x: points[2].x, y: points[2].y }),
    };
  }
  private down = (event: PointerEvent) => {
    if (
      !this.state().arranging ||
      event.button !== 0 ||
      this.drag ||
      document.querySelector('[role="dialog"][data-state="open"]')
    )
      return;
    const point = new Point(event.clientX, event.clientY),
      handles = this.handles;
    if (handles) {
      const item = this.items.find((i) => i.id === handles.id),
        view = item && this.getView(item.slot);
      if (view) {
        if (Math.hypot(point.x - handles.rotate.x, point.y - handles.rotate.y) < 23) {
          this.begin(event, item!.id, view, 'rotate');
          return;
        }
        if (Math.hypot(point.x - handles.scale.x, point.y - handles.scale.y) < 23) {
          this.begin(event, item!.id, view, 'scale');
          return;
        }
      }
    }
    for (const item of [...this.items].reverse()) {
      const view = this.getView(item.slot),
        spine = view?.children[0] as Spine | undefined;
      if (!view || !spine) continue;
      if (
        spine.children.some(
          (mesh) =>
            mesh.worldVisible &&
            mesh.worldAlpha > 0 &&
            (mesh as unknown as { containsPoint?: (p: Point) => boolean }).containsPoint?.(point),
        )
      ) {
        this.begin(event, item.id, view, 'move');
        return;
      }
    }
  };
  private begin(
    event: PointerEvent,
    id: string,
    view: Container,
    mode: 'move' | 'rotate' | 'scale',
  ) {
    event.preventDefault();
    event.stopImmediatePropagation();
    this.state().onSelect(id);
    const size = this.state().entries.find((e) => e.id === id)?.size ?? 1,
      start = {
        x: view.x,
        y: view.y,
        rotation: view.rotation,
        scale: Math.abs(view.scale.x),
        size,
        center: this.geometry(view).center,
        pointer: { x: event.clientX, y: event.clientY },
      };
    this.drag = { id, view, pointer: event.pointerId, mode, start, current: { ...start } };
    (this.app.view as HTMLCanvasElement).setPointerCapture(event.pointerId);
  }
  private move = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    drag.current = samplePlacement(drag.start, { x: event.clientX, y: event.clientY }, drag.mode);
    this.apply(drag.view, drag.current);
  };
  private apply(view: Container, pose: PlacementTransform) {
    view.position.set(pose.x, pose.y);
    view.rotation = pose.rotation;
    view.scale.set(pose.scale);
  }
  private up = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    this.move(event);
    this.drag = undefined;
    try {
      (this.app.view as HTMLCanvasElement).releasePointerCapture(event.pointerId);
    } catch {}
    this.state().onPlace(
      drag.id,
      {
        x: Math.max(-1, Math.min(2, (drag.current.x - this.area.x) / this.area.width)),
        y: Math.max(-1, Math.min(2, (drag.current.y - this.area.y) / this.area.height)),
      },
      drag.current.scale,
      (drag.current.rotation * 180) / Math.PI,
      drag.current.size,
    );
  };
  private key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') this.cancel();
  };
  private cancel = () => {
    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    if (!drag.view.destroyed) this.apply(drag.view, drag.start);
    try {
      (this.app.view as HTMLCanvasElement).releasePointerCapture(drag.pointer);
    } catch {}
  };
  tick() {
    this.outline.clear();
    this.label.visible = false;
    this.handles = undefined;
    if (!this.state().arranging || document.querySelector('[role="dialog"][data-state="open"]')) {
      this.cancel();
      return;
    }
    const item = this.items.find((i) => i.id === this.state().selectedId),
      view = item && this.getView(item.slot);
    if (!view || view.destroyed) return;
    const { points, center, top, rotate, scale } = this.geometry(view);
    this.handles = { id: item!.id, center, rotate, scale };
    this.outline.lineStyle(2, 0xffd449, 0.95).moveTo(points[0].x, points[0].y);
    for (const p of [...points.slice(1), points[0]]) this.outline.lineTo(p.x, p.y);
    this.outline.moveTo(top.x, top.y).lineTo(rotate.x, rotate.y);
    this.outline.moveTo(points[2].x, points[2].y).lineTo(scale.x, scale.y);
    for (const p of [rotate, scale])
      this.outline.lineStyle(2, 0x83b83b).beginFill(0xffffec).drawCircle(p.x, p.y, 15).endFill();
    this.outline
      .lineStyle(2, 0x608631)
      .arc(rotate.x, rotate.y, 7, -Math.PI * 0.8, Math.PI * 0.7)
      .moveTo(rotate.x - 7, rotate.y - 5)
      .lineTo(rotate.x - 6, rotate.y + 1)
      .lineTo(rotate.x - 1, rotate.y - 3);
    this.outline
      .moveTo(scale.x - 6, scale.y + 6)
      .lineTo(scale.x + 6, scale.y - 6)
      .moveTo(scale.x, scale.y - 6)
      .lineTo(scale.x + 6, scale.y - 6)
      .lineTo(scale.x + 6, scale.y)
      .moveTo(scale.x - 6, scale.y)
      .lineTo(scale.x - 6, scale.y + 6)
      .lineTo(scale.x, scale.y + 6);
    const entry = this.state().entries.find((e) => e.id === item!.id),
      pose = this.drag?.id === item!.id ? this.drag.current : undefined;
    this.label.text = `${Math.round(((pose?.rotation ?? view.rotation) * 180) / Math.PI)}° · ${Math.round((pose?.size ?? entry?.size ?? 1) * 100)}%`;
    this.label.position.set(
      Math.max(8, Math.min(this.app.screen.width - this.label.width - 20, rotate.x + 25)),
      Math.max(105, rotate.y - 10),
    );
    this.label.visible = true;
    this.outline
      .lineStyle(1, 0xc4d994)
      .beginFill(0xffffec, 0.95)
      .drawRoundedRect(
        this.label.x - 7,
        this.label.y - 5,
        this.label.width + 14,
        this.label.height + 10,
        8,
      )
      .endFill();
  }
  destroy() {
    this.cancel();
    const canvas = this.app.view as HTMLCanvasElement;
    canvas.removeEventListener('pointerdown', this.down, true);
    canvas.removeEventListener('pointermove', this.move, true);
    canvas.removeEventListener('pointerup', this.up, true);
    canvas.removeEventListener('pointercancel', this.cancel, true);
    window.removeEventListener('blur', this.cancel);
    window.removeEventListener('keydown', this.key);
    this.outline.destroy();
    this.label.destroy();
  }
}
