export type Gesture = "pinch" | "pat" | "tickle" | "smash";
export type Point = { x: number; y: number };
export type GestureEvent = {
  gesture: Gesture;
  phase: "start" | "during" | "end" | "cancel";
  dx?: number;
  dy?: number;
};
export interface GestureConfig {
  shortPressSeconds: number;
  tickleThreshold: number;
}
export class GestureMachine {
  private config: GestureConfig;
  private held: {
    pointer: number;
    target: "head" | "pinch" | "tickle";
    allowed: readonly Gesture[];
    origin: Point;
    last: Point;
    elapsed: number;
    length: number;
    started: boolean;
    during: boolean;
  } | null = null;
  constructor(config: Partial<GestureConfig> = {}) {
    this.config = {
      shortPressSeconds: config.shortPressSeconds ?? 0.15,
      tickleThreshold: config.tickleThreshold ?? 0.25,
    };
    if (
      !Object.values(this.config).every(
        (value) => Number.isFinite(value) && value >= 0,
      )
    )
      throw new Error("Invalid gesture calibration");
  }
  get isActive(): boolean {
    return this.held !== null;
  }
  press(
    pointer: number,
    target: "head" | "pinch" | "tickle",
    allowed: readonly Gesture[],
    point: Point,
  ): GestureEvent[] {
    if (
      this.held ||
      (target === "head"
        ? !allowed.some((g) => g === "pat" || g === "smash")
        : !allowed.includes(target))
    )
      return [];
    const started =
      target !== "head" ||
      (!allowed.includes("smash") && allowed.includes("pat"));
    this.held = {
      pointer,
      target,
      allowed: [...allowed],
      origin: { ...point },
      last: { ...point },
      elapsed: 0,
      length: 0,
      started,
      during: false,
    };
    return started
      ? [{ gesture: target === "head" ? "pat" : target, phase: "start" }]
      : [];
  }
  tick(dt: number, point: Point, inside: boolean): GestureEvent[] {
    const h = this.held;
    if (!h || !Number.isFinite(dt) || dt < 0) return [];
    h.elapsed += dt;
    if (h.target === "head") {
      if (
        !h.started &&
        h.elapsed > this.config.shortPressSeconds &&
        h.allowed.includes("pat")
      ) {
        h.started = true;
        return [{ gesture: "pat", phase: "start" }];
      }
      return [];
    }
    if (h.target === "pinch")
      return [
        {
          gesture: "pinch",
          phase: "during",
          dx: point.x - h.origin.x,
          dy: point.y - h.origin.y,
        },
      ];
    if (inside && !h.during) {
      h.length += Math.hypot(point.x - h.last.x, point.y - h.last.y) * dt;
      h.last = { ...point };
      if (h.length > this.config.tickleThreshold) {
        h.during = true;
        return [{ gesture: "tickle", phase: "during" }];
      }
    }
    return [];
  }
  release(pointer: number): GestureEvent[] {
    const h = this.held;
    if (!h || h.pointer !== pointer) return [];
    this.held = null;
    if (h.target === "head") {
      if (
        !h.started &&
        h.elapsed <= this.config.shortPressSeconds &&
        h.allowed.includes("smash")
      )
        return [{ gesture: "smash", phase: "end" }];
      return h.started ? [{ gesture: "pat", phase: "end" }] : [];
    }
    return [{ gesture: h.target, phase: "end" }];
  }
  cancel(): GestureEvent[] {
    const h = this.held;
    this.held = null;
    return h?.started
      ? [{ gesture: h.target === "head" ? "pat" : h.target, phase: "cancel" }]
      : [];
  }
}
