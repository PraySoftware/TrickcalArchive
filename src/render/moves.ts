export interface MoveRow {
  Key: string;
  MoveType: number;
  MoveValue: (string | null)[];
  EaseType: number;
  Duration: number;
  Delay: number;
  IsRelative?: boolean;
  LoopType?: number;
  LoopCount?: number;
  MoveRepeatType?: number;
  IsMoveFlippable?: boolean;
  IsSpineFlippable?: boolean;
  Event?: string;
}
export interface MoveChannel {
  key: string | null;
  delay?: number;
  duration?: number;
  loop?: boolean;
  flip?: boolean;
  animationLoop?: boolean;
}
export interface MoveTarget {
  x: number;
  y: number;
  rotation: number;
  alpha: number;
  scale: { x: number; y: number };
}
export interface MoveActors {
  getActorView(slot: number): MoveTarget | undefined;
  getActorColor?(slot: number): MoveColor | undefined;
  playAnimation(slot: number, name: string, loop?: boolean): unknown;
}
export interface MoveColor {
  r: number;
  g: number;
  b: number;
  a: number;
}
export interface MoveOptions {
  table: Record<string, readonly MoveRow[]>;
  actors: MoveActors;
  onEvent?: (event: { slot: number; key: string; event: string }) => void;
  opacityDivisor?: number;
  coordinateSpace?: "pixi" | "unity";
}
export class MoveTimeline {
  private options: MoveOptions;
  private timelines = new Map<number, Timeline>();
  private diagnostics: { kind: string; [key: string]: unknown }[] = [];
  constructor(options: MoveOptions) {
    this.options = options;
  }
  private report(kind: string, details: Record<string, unknown> = {}) {
    this.diagnostics.push({ kind, ...details });
    if (this.diagnostics.length > 256) this.diagnostics.shift();
  }
  start(slot: number, channels: readonly MoveChannel[]): void {
    this.clear(slot);
    const node = this.options.actors.getActorView(slot);
    if (!node) return;
    const timeline: Timeline = {
      node,
      base: read(node),
      clock: 0,
      jobs: [],
      groups: [],
    };
    if (channels.length > 5)
      this.report("too-many-move-channels", { slot, count: channels.length });
    channels.slice(0, 5).forEach((channel, index) => {
      if (!channel.key) return;
      const customRows = this.options.table[channel.key];
      const rows =
        customRows ??
        builtin(
          channel,
          timeline.base,
          channels,
          index,
          this.options.coordinateSpace === "unity" ? 1 : -1,
          (kind, details) =>
            this.report(kind, { slot, channel: index, ...details }),
        );
      if (!rows) {
        this.report("unknown-move-key", {
          slot,
          channel: index,
          key: channel.key,
        });
        return;
      }
      const jobs: Job[] = [];
      const sourceSpan = Math.max(0, ...rows.map((r) => r.Delay + r.Duration));
      const factor =
        customRows && (channel.duration ?? 0) > 0 && sourceSpan > 0
          ? channel.duration! / sourceSpan
          : 1;
      for (const row of rows) {
        if (
          ![0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 15, 16, 17, 18].includes(
            row.MoveType,
          )
        ) {
          this.report("unsupported-move-type", {
            slot,
            key: channel.key,
            type: row.MoveType,
          });
          continue;
        }
        if (row.MoveType === 0) continue;
        const instant = (channel.duration ?? 0) < 0;
        const duration = instant ? 0 : Math.max(0, row.Duration) * factor;
        if (
          !Number.isFinite(duration) ||
          !Number.isFinite(row.Delay) ||
          !Number.isFinite(channel.delay ?? 0)
        ) {
          this.report("invalid-move-timing", { slot, key: channel.key });
          continue;
        }
        if (row.MoveRepeatType)
          this.report("unverified-move-repeat-type", {
            slot,
            key: channel.key,
            value: row.MoveRepeatType,
          });
        if ((row.LoopCount ?? 0) !== 0)
          this.report("unsupported-row-loop", { slot, key: channel.key });
        if (row.Event)
          this.report("move-event-timing-assumption", {
            slot,
            key: channel.key,
            event: row.Event,
          });
        if (row.EaseType > 30 || row.EaseType < -1)
          this.report("unsupported-move-ease", {
            slot,
            key: channel.key,
            ease: row.EaseType,
          });
        const values = row.MoveValue.map((v) =>
          v === null || v === "" ? 0 : Number(v),
        );
        if (row.MoveType !== 18 && !values.every(Number.isFinite)) {
          this.report("invalid-move-value", { slot, key: channel.key });
          continue;
        }
        jobs.push({
          row: { ...row, MoveValue: [...row.MoveValue] },
          channel: { ...channel },
          group: index,
          start:
            Math.max(0, channel.delay ?? 0) +
            (instant ? 0 : Math.max(0, row.Delay) * factor),
          duration,
          values,
          started: false,
          done: false,
          delta: {},
        });
      }
      const period = Math.max(0, ...jobs.map((j) => j.start + j.duration));
      const group: Group = {
        id: index,
        templates: jobs,
        period,
        next: period,
        loop: !!channel.loop && period > 0,
      };
      if (channel.loop && period === 0)
        this.report("zero-length-move-loop", { slot, key: channel.key });
      if (group.loop)
        this.report("channel-loop-restart-assumption", {
          slot,
          key: channel.key,
        });
      timeline.groups.push(group);
      timeline.jobs.push(...jobs);
    });
    timeline.jobs.sort((a, b) => a.start - b.start || a.group - b.group);
    this.timelines.set(slot, timeline);
    this.advance(slot, timeline, 0);
  }
  private track(t: Timeline, group: number) {
    const out: Values = {
      x: 0,
      y: 0,
      sx: 1,
      sy: 1,
      rotation: 0,
      alpha: 1,
      rx: 0,
      ry: 0,
    };
    for (const job of t.jobs)
      if (job.group === group && job.started) Object.assign(out, job.delta);
    return out;
  }
  private compose(t: Timeline) {
    const out = { ...t.base };
    for (const group of t.groups) {
      const value = this.track(t, group.id);
      out.x += value.x;
      out.y += value.y;
      out.rotation += value.rotation;
      out.rx += value.rx;
      out.ry += value.ry;
      out.sx *= value.sx;
      out.sy *= value.sy;
      out.alpha *= value.alpha;
    }
    out.sx *= Math.cos(out.ry);
    out.sy *= Math.cos(out.rx);
    return out;
  }
  private sample(t: Timeline, time: number) {
    for (const job of t.jobs) {
      if (!job.started) continue;
      const progress =
        job.duration === 0
          ? 1
          : time >= job.start + job.duration - 1e-9
            ? 1
            : Math.min(1, Math.max(0, (time - job.start) / job.duration));
      const p = ease(job.row.EaseType, progress);
      if (job.color && !job.done) {
        const color = job.color;
        color.target[color.key] =
          progress === 1 ? color.to : color.from + (color.to - color.from) * p;
      }
      for (const [key, value] of Object.entries(job.change ?? {})) {
        const k = key as Property;
        const from = job.from?.[k] ?? 0;
        job.delta[k] = from + (value! - from) * p;
        if ((job.row as BuiltinRow).roundPosition && (k === "x" || k === "y"))
          job.delta[k] = Math.round(job.delta[k]!);
      }
    }
    write(t.node, this.compose(t));
  }
  private begin(slot: number, t: Timeline, job: Job) {
    const now = this.track(t, job.group);
    job.started = true;
    const r = job.row,
      v = job.values,
      flip = 1;
    if (r.MoveType >= 15 && r.MoveType <= 17) {
      const target = this.options.actors.getActorColor?.(slot);
      const key = (["r", "g", "b"] as const)[r.MoveType - 15];
      if (target && Number.isFinite(target[key]))
        job.color = { target, key, from: target[key], to: (v[0] ?? 0) / 255 };
      else {
        this.report("missing-actor-color", {
          slot,
          key: r.Key,
          type: r.MoveType,
        });
        job.done = true;
      }
      return;
    }
    if (r.MoveType === 18) {
      const name = r.MoveValue[0];
      if (name)
        this.options.actors.playAnimation(
          slot,
          name,
          job.channel.animationLoop ?? true,
        );
      else this.report("missing-move-animation", { slot, key: r.Key });
      job.done = true;
      return;
    }
    const change: Partial<Values> = {};
    const sign = this.options.coordinateSpace === "unity" ? 1 : -1;
    if (r.MoveType === 4 || r.MoveType === 5) {
      change[r.MoveType === 4 ? "rx" : "ry"] = ((v[0] ?? 0) * Math.PI) / 180;
      this.report("orthographic-rotation-projection", {
        slot,
        key: r.Key,
        type: r.MoveType,
      });
    }
    if (r.MoveType === 1 || r.MoveType === 3) change.x = (v[0] ?? 0) * flip;
    if (r.MoveType === 2) change.y = sign * (v[0] ?? 0);
    else if (r.MoveType === 3) change.y = sign * (v[1] ?? 0);
    if (r.MoveType === 6)
      change.rotation = (sign * (v[0] ?? 0) * Math.PI) / 180;
    if ([7, 8, 9].includes(r.MoveType)) {
      if (r.MoveType !== 8) change.sx = v[0] ?? 1;
      if (r.MoveType !== 7)
        change.sy = r.MoveType === 9 ? (v[1] ?? 1) : (v[0] ?? 1);
    }
    if (r.MoveType === 13)
      change.alpha = Math.max(
        0,
        Math.min(1, (v[0] ?? 0) / (this.options.opacityDivisor ?? 100)),
      );
    job.change = change;
    job.from = now;
  }
  private advance(slot: number, t: Timeline, target: number) {
    let iterations = 0;
    while (true) {
      const starts = t.jobs
        .filter((j) => !j.started && j.start <= target + 1e-9)
        .map((j) => j.start);
      const loops = t.groups
        .filter((g) => g.loop && g.next <= target + 1e-9)
        .map((g) => g.next);
      const boundary = Math.min(...starts, ...loops);
      if (!Number.isFinite(boundary)) break;
      if (++iterations > 4096) {
        this.report("move-tick-budget-exceeded", { slot });
        this.clear(slot);
        return;
      }
      this.sample(t, boundary);
      for (const group of t.groups.filter(
        (g) => g.loop && Math.abs(g.next - boundary) < 1e-9,
      )) {
        const offset = group.next;
        t.jobs = t.jobs.filter((j) => j.group !== group.id);
        t.jobs.push(
          ...group.templates.map((j) => ({
            ...j,
            start: j.start + offset,
            started: false,
            done: false,
            delta: {},
            change: undefined,
            from: undefined,
            color: undefined,
          })),
        );
        group.next += group.period;
      }
      for (const job of t.jobs.filter(
        (j) => !j.started && j.start <= boundary + 1e-9,
      )) {
        this.begin(slot, t, job);
        this.sample(t, boundary);
        if (this.timelines.get(slot) !== t) return;
      }
    }
    this.sample(t, target);
    t.clock = target;
    for (const job of t.jobs) {
      if (
        job.started &&
        !job.done &&
        target >= job.start + job.duration - 1e-9
      ) {
        job.done = true;
        if (job.row.Event)
          this.options.onEvent?.({
            slot,
            key: job.row.Key,
            event: job.row.Event,
          });
        if (this.timelines.get(slot) !== t) return;
      }
    }
  }
  tick(dtSeconds: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds < 0) return;
    for (const [slot, t] of this.timelines) {
      if (this.options.actors.getActorView(slot) !== t.node) {
        this.clear(slot);
        continue;
      }
      this.advance(slot, t, t.clock + dtSeconds);
    }
  }
  clear(slot?: number): void {
    if (slot === undefined) this.timelines.clear();
    else this.timelines.delete(slot);
  }
  getDiagnostics() {
    return structuredClone(this.diagnostics);
  }
  isRunning(slot?: number): boolean {
    const active = (t: Timeline) =>
      t.groups.some((g) => g.loop) || t.jobs.some((j) => !j.done);
    return slot === undefined
      ? [...this.timelines.values()].some(active)
      : !!this.timelines.get(slot) && active(this.timelines.get(slot)!);
  }
}
type Property = "x" | "y" | "sx" | "sy" | "rotation" | "alpha" | "rx" | "ry";
type Values = Record<Property, number>;
type Job = {
  row: MoveRow;
  channel: MoveChannel;
  group: number;
  start: number;
  duration: number;
  values: number[];
  started: boolean;
  done: boolean;
  delta: Partial<Values>;
  change?: Partial<Values>;
  from?: Partial<Values>;
  color?: { target: MoveColor; key: "r" | "g" | "b"; from: number; to: number };
};
type Group = {
  id: number;
  templates: Job[];
  period: number;
  next: number;
  loop: boolean;
};
type Timeline = {
  node: MoveTarget;
  base: Values;
  clock: number;
  jobs: Job[];
  groups: Group[];
};
const read = (n: MoveTarget): Values => ({
  x: n.x,
  y: n.y,
  sx: n.scale.x,
  sy: n.scale.y,
  rotation: n.rotation,
  alpha: n.alpha,
  rx: 0,
  ry: 0,
});
const write = (n: MoveTarget, v: Values) => {
  n.x = v.x;
  n.y = v.y;
  n.scale.x = v.sx;
  n.scale.y = v.sy;
  n.rotation = v.rotation;
  n.alpha = Math.max(0, Math.min(1, v.alpha));
};
export function ease(type: number, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (type === -1) return 1 - (1 - t) ** 2;
  if (type === 1) return 1 - Math.cos((t * Math.PI) / 2);
  if (type === 2) return Math.sin((t * Math.PI) / 2);
  if (type === 3) return (1 - Math.cos(t * Math.PI)) / 2;
  if (type >= 4 && type <= 15) {
    const power = 2 + Math.floor((type - 4) / 3),
      mode = (type - 4) % 3;
    return mode === 0
      ? t ** power
      : mode === 1
        ? 1 - (1 - t) ** power
        : t < 0.5
          ? 2 ** (power - 1) * t ** power
          : 1 - (-2 * t + 2) ** power / 2;
  }
  if (type === 16) return 2 ** (10 * t - 10);
  if (type === 17) return 1 - 2 ** (-10 * t);
  if (type === 18)
    return t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2;
  if (type === 19) return 1 - Math.sqrt(1 - t * t);
  if (type === 20) return Math.sqrt(1 - (t - 1) ** 2);
  if (type === 21)
    return t < 0.5
      ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2
      : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2;
  const back = 1.70158;
  if (type === 25) return (back + 1) * t ** 3 - back * t * t;
  if (type === 26) return 1 + (back + 1) * (t - 1) ** 3 + back * (t - 1) ** 2;
  if (type === 27) {
    const c = back * 1.525;
    return t < 0.5
      ? ((2 * t) ** 2 * ((c + 1) * 2 * t - c)) / 2
      : ((2 * t - 2) ** 2 * ((c + 1) * (t * 2 - 2) + c) + 2) / 2;
  }
  const bounce = (x: number): number => {
    const n = 7.5625,
      d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  };
  if (type === 28) return 1 - bounce(1 - t);
  if (type === 29) return bounce(t);
  if (type === 30)
    return t < 0.5 ? (1 - bounce(1 - 2 * t)) / 2 : (1 + bounce(2 * t - 1)) / 2;
  if (type === 22)
    return (
      -(2 ** (10 * t - 10)) * Math.sin(((t * 10 - 10.75) * 2 * Math.PI) / 3)
    );
  if (type === 23)
    return 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * 2 * Math.PI) / 3) + 1;
  if (type === 24) {
    const c = (2 * Math.PI) / 4.5;
    return t < 0.5
      ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * c)) / 2
      : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * c)) / 2 + 1;
  }
  return t;
}

type BuiltinRow = MoveRow & { roundPosition?: boolean };
const SLOT_X = [-764, -382, 0, 382, 764, 1361.25, -1361.25];
function builtin(
  channel: MoveChannel,
  base: Values,
  channels: readonly MoveChannel[],
  index: number,
  sign: number,
  report: (kind: string, details: Record<string, unknown>) => void,
): BuiltinRow[] | undefined {
  const key = channel.key!;
  const d = (fallback: number) =>
    (channel.duration ?? 0) > 0 ? channel.duration! : fallback;
  const bx = base.x,
    by = base.y * sign;
  const rows: BuiltinRow[] = [];
  let defaultEaseUsed = false;
  const make = (
    type: number,
    values: number[],
    duration: number,
    delay: number,
    easeType?: number,
  ): BuiltinRow => {
    if (easeType === undefined && duration > 0) defaultEaseUsed = true;
    const row: BuiltinRow = {
      Key: key,
      MoveType: type,
      MoveValue: values.map(String),
      Duration: duration,
      Delay: delay,
      EaseType: easeType ?? 5,
    };
    rows.push(row);
    return row;
  };
  const hops = (leg: number) => {
    for (let i = 0; i < 18; i++) make(2, [i % 2 === 0 ? 20 : 0], leg, i * leg);
  };
  const pose = (
    delay: number,
    duration: number,
    x: number,
    y: number,
    sx: number,
    sy: number,
    rotation: number,
  ) => {
    make(3, [x, y], duration, delay);
    make(9, [sx, sy], duration, delay);
    make(6, [rotation], duration, delay);
  };
  if (key === "None") make(0, [], 0, 0);
  else if (key === "PopUp" || key === "Popup") {
    make(9, [0, 0], 0, 0);
    make(9, [1, 1], d(0.8), 0, 26);
  } else if (key === "Bounce1") {
    const h = d(1) / 2;
    make(8, [1.2], h, 0);
    make(8, [1], h, h, 4);
  } else if (key === "Bounce2") {
    const h = d(1) / 2;
    make(2, [50], h, 0);
    make(2, [0], h, h, 4);
  } else if (key === "Flip" || key === "Roll") {
    make(7, [1], 0, 0);
    const h = key === "Flip" ? d(0.5) : d(1) / 2;
    make(7, [-1], h, 0);
    if (key === "Roll") make(7, [1], h, h);
  } else if (key === "Appear" || key === "Disappear") {
    const appear = key === "Appear";
    make(13, [appear ? 0 : 100], 0, 0);
    make(13, [appear ? 100 : 0], d(1), 0);
  } else if (key === "Approach" || key === "BackStep") {
    const small = 0.6666659712791443,
      approach = key === "Approach";
    make(9, approach ? [small, small] : [1, 1], 0, 0);
    make(9, approach ? [1, 1] : [small, small], d(3), 0);
    hops(approach ? 0.15 : (0.15 * d(3)) / 3);
  } else if (key === "TongTong") hops(0.15);
  else if (/^MoveTo[1-7]$/.test(key)) {
    let reference = bx;
    // Last eligible other MoveTo, ordered by source delay with stable source index ties.
    const previous = channels
      .map((c, i) => ({ c, i }))
      .filter(
        ({ c, i }) =>
          i !== index &&
          /^MoveTo[1-7]$/.test(c.key ?? "") &&
          (c.delay ?? 0) <= (channel.delay ?? 0),
      )
      .sort((a, b) => (a.c.delay ?? 0) - (b.c.delay ?? 0) || a.i - b.i)
      .at(-1);
    if (previous) reference = SLOT_X[Number(previous.c.key!.slice(6)) - 1];
    make(1, [SLOT_X[Number(key.slice(6)) - 1] - reference], d(0.5), 0);
  } else if (
    [
      "MoveInLeft",
      "MoveOutLeft",
      "MoveInTop",
      "MoveInBottom",
      "MoveOutTop",
      "MoveOutBottom",
    ].includes(key)
  ) {
    const horizontal = key.endsWith("Left"),
      entering = key.startsWith("MoveIn");
    const target = horizontal
      ? (channel.flip ? 3000 : -3000) - bx
      : (key.endsWith("Top") ? 3000 : -3000) - by;
    const type = horizontal ? 1 : 2;
    if (entering || key === "MoveOutLeft")
      make(type, [entering ? target : 0], 0, 0);
    make(type, [entering ? 0 : target], d(key === "MoveOutLeft" ? 1 : 1.5), 0);
  } else if (key === "FallDown") make(6, [channel.flip ? 90 : -90], d(0.5), 0);
  else if (key === "Find") {
    const f = d(2.7) / 2.7,
      q = channel.flip ? -1 : 1;
    const a = 3000 * q,
      b = 1273 * q,
      g = 1.66666662693;
    pose(0, 0, -a - bx, -3000 - by, 1, 1, 2.75 * q);
    pose(0, 0.2 * f, -b - bx, -1300 - by, -g, g, -20 * q);
    pose(0.8 * f, 0.1 * f, -a - bx, -3000 - by, -1, 1, 0);
    pose(1 * f, 0, a - bx, -3000 - by, 1, 1, -2.75 * q);
    pose(1 * f, 0.2 * f, b - bx, -1300 - by, g, g, 20 * q);
    pose(1.8 * f, 0.1 * f, a - bx, -3000 - by, 1, 1, 0);
    make(3, [0, -3000], 0, 2.5 * f);
    make(3, [0, 0], 0.2 * f, 2.5 * f);
    // CompleteCharacterMove phase2 also explicitly clears its rotation.
    if ((channel.duration ?? 0) < 0) pose(2.7 * f, 0, 0, 0, 1, 1, 0);
  } else if (
    key === "CrazyBounce" ||
    ["ShakeLow", "ShakeMiddle", "ShakeHigh"].includes(key)
  ) {
    const crazy = key === "CrazyBounce",
      duration = d(crazy ? 1 : key === "ShakeHigh" ? 0.5 : 0.3);
    const strength =
      key === "ShakeHigh" ? 100 : key === "ShakeMiddle" ? 50 : 10;
    const count = crazy ? 8 : 15;
    let seed = 2166136261 ^ index;
    for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const random = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    // Reproducible sampled path. Source strength/vibrato/randomness are known;
    // Unity RNG and DOTween waypoint construction are intentionally not claimed.
    for (let i = 1; i <= count; i++) {
      const end = i === count,
        leg = duration / count,
        start = (i - 1) * leg;
      const angle = i * Math.PI + (random() - 0.5) * Math.PI;
      const x = end ? 0 : crazy ? 0 : Math.cos(angle) * strength;
      const y = end
        ? 0
        : crazy
          ? (random() * 2 - 1) * 80
          : Math.sin(angle) * strength;
      make(3, [x, y], leg, start, 0).roundPosition = true;
      if (crazy) {
        make(
          9,
          end
            ? [1, 1]
            : [1 + (random() * 2 - 1) * 0.2, 1 + (random() * 2 - 1) * 0.2],
          leg,
          start,
          0,
        );
        make(6, [end ? 0 : (random() * 2 - 1) * 30], leg, start, 0);
      }
    }
    report("seeded-shake-approximation", {
      key,
      strength: crazy ? [0, 80] : strength,
      vibrato: count,
      randomness: 90,
      fadeOut: false,
    });
  } else return undefined;
  // CN 1.7's shipped DOTweenSettings and native static initializer both use OutQuad (6).
  return rows;
}
