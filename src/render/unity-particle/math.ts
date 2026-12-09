/** Shared Unity ParticleSystem mathematical core used across FilterLayer, EffectLayer,
 * PopupParticles, InteractionEffects, and MindEffects. */
export type JsonRecord = Record<string, unknown>;
export interface Vec3 { x: number; y: number; z: number }
export interface UnityCurveKey {
  time: number; value: number; inSlope: number; outSlope: number;
  weightedMode?: number; inWeight?: number; outWeight?: number;
}
export interface UnityMinMaxCurve {
  minMaxState: number; scalar: number; minScalar?: number;
  maxCurve?: { m_Curve: UnityCurveKey[] };
  minCurve?: { m_Curve: UnityCurveKey[] };
}
export interface UnityColor { r: number; g: number; b: number; a: number }
export interface UnityGradient { [key: string]: unknown; m_NumColorKeys?: number; m_NumAlphaKeys?: number }
export interface UnityMinMaxGradient {
  minMaxState: number;
  maxColor?: UnityColor; minColor?: UnityColor;
  maxGradient?: UnityGradient; minGradient?: UnityGradient;
}

export const asObject = (v: unknown): JsonRecord =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as JsonRecord : {};
export const asArray = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
export const asNumber = (v: unknown, fallback = 0): number => {
  const n = Number(v); return Number.isNaN(n) ? fallback : n;
};
export const asFinite = (v: unknown, fallback = 0): number => {
  const n = Number(v); return Number.isFinite(n) ? n : fallback;
};
export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
export const asVec3 = (v: unknown, defaults: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 => {
  const p = asObject(v);
  return { x: asNumber(p.x, defaults.x), y: asNumber(p.y, defaults.y), z: asNumber(p.z, defaults.z) };
};
export const addVec3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const mulVec3 = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const lenVec3 = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);

/** Deterministic Mulberry32 stream; explicit web seed (not Unity's internal auto-seed stream). */
export function particleRng(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let v = Math.imul(x ^ (x >>> 15), x | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}
/** FNV-1a 32-bit string hash for stable per-emitter / per-burst sub-seeds. */
export function hashString(value: string): number {
  let n = 2166136261;
  for (const c of value) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}

export function hermiteCurve(keys: UnityCurveKey[], time: number): number {
  if (!keys.length) throw new Error('Enabled Unity curve has no keys');
  if (time <= keys[0].time) return keys[0].value;
  if (time >= keys.at(-1)!.time) return keys.at(-1)!.value;
  const end = keys.findIndex(key => key.time > time), a = keys[end - 1], b = keys[end];
  if (!Number.isFinite(a.outSlope) || !Number.isFinite(b.inSlope)) return a.value;
  if (((a.weightedMode ?? 0) & 2) || ((b.weightedMode ?? 0) & 1)) {
    const delta = b.time - a.time;
    const out = ((a.weightedMode ?? 0) & 2) ? a.outWeight ?? 1 / 3 : 1 / 3;
    const inside = ((b.weightedMode ?? 0) & 1) ? b.inWeight ?? 1 / 3 : 1 / 3;
    const cubic = (u: number, p0: number, p1: number, p2: number, p3: number) => {
      const v = 1 - u;
      return v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3;
    };
    let low = 0, high = 1;
    for (let i = 0; i < 48; i++) {
      const mid = (low + high) / 2;
      if (cubic(mid, a.time, a.time + delta * out, b.time - delta * inside, b.time) < time) low = mid;
      else high = mid;
    }
    return cubic((low + high) / 2, a.value, a.value + a.outSlope * delta * out, b.value - b.inSlope * delta * inside, b.value);
  }
  const delta = b.time - a.time, t = (time - a.time) / delta, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a.value + (t3 - 2 * t2 + t) * delta * a.outSlope + (-2 * t3 + 3 * t2) * b.value + (t3 - t2) * delta * b.inSlope;
}

/** Unity MinMaxCurve modes: constant (0), curve (1), two curves (2), two constants (3). */
export function evaluateUnityCurve(curve: UnityMinMaxCurve, time: number, random = 0.5): number {
  const r = clamp01(random);
  if (curve.minMaxState === 0) return curve.scalar;
  if (curve.minMaxState === 1) return hermiteCurve(curve.maxCurve?.m_Curve ?? [], time) * curve.scalar;
  if (curve.minMaxState === 2) {
    const low = hermiteCurve(curve.minCurve?.m_Curve ?? [], time);
    const high = hermiteCurve(curve.maxCurve?.m_Curve ?? [], time);
    return (low + (high - low) * r) * curve.scalar;
  }
  if (curve.minMaxState === 3) return (curve.minScalar ?? 0) + (curve.scalar - (curve.minScalar ?? 0)) * r;
  throw new Error('Unknown Unity curve mode ' + curve.minMaxState);
}

export function evalCurveJson(v: unknown, time = 0, random = 0.5, fallback = 0): number {
  if (!v || typeof v !== 'object') return fallback;
  const data = v as JsonRecord;
  return evaluateUnityCurve(
    { ...data, scalar: asNumber(data.scalar), minScalar: asNumber(data.minScalar) } as unknown as UnityMinMaxCurve,
    time,
    random,
  );
}

/** Bezier control bounds cover Hermite overshoot so live particle birth windows never miss births. */
export function maximumUnityCurve(value: unknown): number {
  const c = asObject(value), mode = asNumber(c.minMaxState);
  if (mode === 0) return asNumber(c.scalar);
  if (mode === 3) return Math.max(asNumber(c.minScalar), asNumber(c.scalar));
  const bounds = (v: unknown) => {
    const keys = asArray(asObject(v).m_Curve).map(asObject);
    return keys.flatMap((k, i) => {
      const next = keys[i + 1], previous = keys[i - 1];
      const out = asNumber(k.weightedMode) & 2 ? asNumber(k.outWeight, 1 / 3) : 1 / 3;
      const inside = asNumber(k.weightedMode) & 1 ? asNumber(k.inWeight, 1 / 3) : 1 / 3;
      const val = asNumber(k.value);
      return [
        val,
        next && Number.isFinite(asNumber(k.outSlope)) ? val + asNumber(k.outSlope) * (asNumber(next.time) - asNumber(k.time)) * out : val,
        previous && Number.isFinite(asNumber(k.inSlope)) ? val - asNumber(k.inSlope) * (asNumber(k.time) - asNumber(previous.time)) * inside : val,
      ];
    });
  };
  return Math.max(0, ...bounds(c.maxCurve), ...(mode === 2 ? bounds(c.minCurve) : [])) * asNumber(c.scalar, 1);
}

/** Composite Simpson integration over normalized curve interval [0, end]. */
export function integrateUnityCurve(value: unknown, end: number, random: number): number {
  const c = asObject(value);
  if (asNumber(c.minMaxState) === 0 || asNumber(c.minMaxState) === 3) return evalCurveJson(c, 0, random) * end;
  const n = 64, h = end / n;
  let sum = evalCurveJson(c, 0, random) + evalCurveJson(c, end, random);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * evalCurveJson(c, i * h, random);
  return sum * h / 3;
}

/** Double integral \int_0^end \int_0^s f(u) du ds = \int_0^end f(u) (end - u) du for acceleration. */
export function doubleIntegrateUnityCurve(value: unknown, end: number, random: number): number {
  const c = asObject(value);
  if (asNumber(c.minMaxState) === 0 || asNumber(c.minMaxState) === 3) return 0.5 * evalCurveJson(c, 0, random) * end * end;
  const n = 64, h = end / n;
  let sum = evalCurveJson(c, 0, random) * end;
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * evalCurveJson(c, i * h, random) * (end - i * h);
  return sum * h / 3;
}

const readColor = (v: unknown): UnityColor => {
  const c = asObject(v);
  return { r: asNumber(c.r, 1), g: asNumber(c.g, 1), b: asNumber(c.b, 1), a: asNumber(c.a, 1) };
};

export function evaluateUnityGradient(value: unknown, time: number): UnityColor {
  const g = asObject(value);
  const t = clamp01(time);
  const channel = (alpha: boolean): UnityColor => {
    const count = asNumber(alpha ? g.m_NumAlphaKeys : g.m_NumColorKeys);
    const prefix = alpha ? 'atime' : 'ctime';
    const keys = Array.from({ length: count }, (_, i) => ({
      t: asNumber(g[prefix + i]) / 65535,
      c: readColor(g['key' + i]),
    })).sort((a, b) => a.t - b.t);
    if (!keys.length) return { r: 1, g: 1, b: 1, a: 1 };
    if (t <= keys[0].t) return keys[0].c;
    if (t >= keys.at(-1)!.t) return keys.at(-1)!.c;
    const index = keys.findIndex(k => k.t > t), a = keys[index - 1], b = keys[index];
    const f = g.m_Mode === 1 ? 0 : (t - a.t) / (b.t - a.t);
    return {
      r: a.c.r + (b.c.r - a.c.r) * f,
      g: a.c.g + (b.c.g - a.c.g) * f,
      b: a.c.b + (b.c.b - a.c.b) * f,
      a: a.c.a + (b.c.a - a.c.a) * f,
    };
  };
  const rgb = channel(false);
  return { ...rgb, a: channel(true).a };
}

/** Unity MinMaxGradient: Color (0), Gradient (1), TwoColors (2), TwoGradients (3), RandomColor (4). */
export function evaluateUnityMinMaxGradient(value: unknown, t: number, random = 0.5): UnityColor {
  if (!value || typeof value !== 'object') return { r: 1, g: 1, b: 1, a: 1 };
  const gradient = asObject(value), mode = asNumber(gradient.minMaxState);
  if (mode === 0) return readColor(gradient.maxColor);
  if (mode === 1) return evaluateUnityGradient(gradient.maxGradient, t);
  if (mode === 4) return evaluateUnityGradient(gradient.maxGradient, random);
  const a = mode === 2 ? readColor(gradient.minColor) : evaluateUnityGradient(gradient.minGradient, t);
  const b = mode === 2 ? readColor(gradient.maxColor) : evaluateUnityGradient(gradient.maxGradient, t);
  return {
    r: a.r + (b.r - a.r) * random,
    g: a.g + (b.g - a.g) * random,
    b: a.b + (b.b - a.b) * random,
    a: a.a + (b.a - a.a) * random,
  };
}

export function rotateEulerRad(v: Vec3, radians: Vec3): Vec3 {
  const cz = Math.cos(radians.z), sz = Math.sin(radians.z);
  const a = { x: v.x * cz - v.y * sz, y: v.x * sz + v.y * cz, z: v.z };
  const cx = Math.cos(radians.x), sx = Math.sin(radians.x);
  const b = { x: a.x, y: a.y * cx - a.z * sx, z: a.y * sx + a.z * cx };
  const cy = Math.cos(radians.y), sy = Math.sin(radians.y);
  return { x: b.x * cy + b.z * sy, y: b.y, z: -b.x * sy + b.z * cy };
}
export function rotateEulerDeg(v: Vec3, degrees: Vec3): Vec3 {
  const k = Math.PI / 180;
  return rotateEulerRad(v, { x: degrees.x * k, y: degrees.y * k, z: degrees.z * k });
}
export function rotateQuaternion(v: Vec3, value: unknown): Vec3 {
  const q = asObject(value), x = asFinite(q.x), y = asFinite(q.y), z = asFinite(q.z), w = asNumber(q.w, 1);
  const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + y * tz - z * ty, y: v.y + w * ty + z * tx - x * tz, z: v.z + w * tz + x * ty - y * tx };
}

/** Seeded smooth lattice noise; source module controls are retained, Unity's kernel is not claimed. */
export function latticeNoise(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  let sum = 0;
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) {
    let h = seed ^ Math.imul(ix + a, 73856093) ^ Math.imul(iy + b, 19349663) ^ Math.imul(iz + c, 83492791);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    sum += (((h ^ (h >>> 16)) >>> 0) / 4294967296 * 2 - 1) * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
  }
  return sum;
}

export function sampleNoiseOffset(position: Vec3, module: JsonRecord, age: number, life: number, mix: number, seed: number): Vec3 {
  const t = life > 0 && Number.isFinite(life) ? clamp01(age / life) : 0;
  const f = asNumber(module.frequency, 1);
  const scroll = (module.scrollSpeed === undefined ? 0 : evalCurveJson(module.scrollSpeed, t, mix)) * age;
  const octaves = Math.max(1, Math.min(4, asNumber(module.octaves, 1)));
  const out: Vec3 = { x: 0, y: 0, z: 0 };
  for (const axis of ['x', 'y', 'z'] as const) {
    let value = 0, amp = 1, scale = 1;
    for (let i = 0; i < octaves; i++) {
      value += amp * latticeNoise(position.x * f * scale + scroll, position.y * f * scale, position.z * f * scale, seed ^ hashString(axis));
      amp *= asNumber(module.octaveMultiplier, 0.5);
      scale *= asNumber(module.octaveScale, 2);
    }
    if (module.remapEnabled) {
      value = evalCurveJson(axis === 'x' ? module.remap : module['remap' + axis.toUpperCase()], clamp01((value + 1) / 2), mix);
    }
    const strength = evalCurveJson(module.separateAxes && axis !== 'x' ? module['strength' + axis.toUpperCase()] : module.strength, t, mix);
    const amount = module.positionAmount === undefined ? 1 : evalCurveJson(module.positionAmount, t, mix);
    out[axis] = value * strength * amount / (module.damping && f ? f : 1);
  }
  return out;
}

/** Shared Unity ShapeModule sampler (Sphere 0, Hemisphere 2, Cone 4/8, Box 5, Circle 10/11, Edge 12, Rectangle 18). */
export function sampleShapeModule(
  source: JsonRecord,
  random: () => number,
  disabledDirection: Vec3 = { x: 0, y: 1, z: 0 },
): { position: Vec3; direction: Vec3 } {
  if (!source.enabled) return { position: { x: 0, y: 0, z: 0 }, direction: { ...disabledDirection } };
  const radius = asNumber(asObject(source.radius).value, 1);
  const arc = asNumber(asObject(source.arc).value, 360) * Math.PI / 180;
  const theta = random() * arc;
  const thickness = asNumber(source.radiusThickness, 1);
  const scale = asVec3(source.m_Scale, { x: 1, y: 1, z: 1 });
  let p: Vec3, d: Vec3;
  if (source.type === 0 || source.type === 2) {
    // Sphere (0) / Hemisphere (2)
    const cosPhi = source.type === 2 ? random() : random() * 2 - 1;
    const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
    const inner = radius * (1 - thickness);
    const r = Math.cbrt(inner ** 3 + random() * (radius ** 3 - inner ** 3));
    d = { x: sinPhi * Math.cos(theta), y: sinPhi * Math.sin(theta), z: cosPhi };
    p = mulVec3(d, r);
  } else if (source.type === 10 || source.type === 11) {
    const inner = radius * (1 - thickness);
    const r = Math.sqrt(inner * inner + random() * (radius * radius - inner * inner));
    p = { x: Math.cos(theta) * r, y: Math.sin(theta) * r, z: 0 };
    d = { x: Math.cos(theta), y: Math.sin(theta), z: 0 };
  } else if (source.type === 12) {
    p = { x: (random() * 2 - 1) * radius, y: 0, z: 0 };
    d = { x: 0, y: 1, z: 0 };
  } else if (source.type === 18 || source.type === 5) {
    p = { x: random() - 0.5, y: random() - 0.5, z: source.type === 5 ? random() - 0.5 : 0 };
    d = { x: 0, y: 0, z: 1 };
  } else if (source.type === 4 || source.type === 8) {
    const angleRad = asNumber(source.angle) * Math.PI / 180;
    const tan = Math.tan(angleRad);
    const length = source.type === 8 ? asNumber(source.length) : 0;
    const far = radius + length * tan;
    const z = source.type === 8 ? (tan ? ((radius ** 3 + random() * (far ** 3 - radius ** 3)) ** (1 / 3) - radius) / tan : random() * length) : 0;
    const outer = radius + z * tan, inner = outer * (1 - thickness);
    const r = Math.sqrt(inner * inner + random() * (outer * outer - inner * inner));
    p = { x: Math.cos(theta) * r, y: Math.sin(theta) * r, z };
    d = { x: Math.cos(theta) * Math.sin(angleRad), y: Math.sin(theta) * Math.sin(angleRad), z: Math.cos(angleRad) };
  } else {
    throw new Error('Unsupported source particle shape ' + source.type);
  }
  const euler = asVec3(source.m_Rotation);
  p = rotateEulerDeg({ x: p.x * scale.x, y: p.y * scale.y, z: p.z * scale.z }, euler);
  if (source.type === 10 || source.type === 11) {
    const dx = d.x * scale.x, dy = d.y * scale.y, dz = d.z * scale.z, len = Math.hypot(dx, dy, dz);
    if (len > 1e-8) d = { x: dx / len, y: dy / len, z: dz / len };
  }
  d = rotateEulerDeg(d, euler);
  const offset = asVec3(source.m_Position);
  return { position: addVec3(p, offset), direction: d };
}

export const packRgb = (r: number, g: number, b: number): number =>
  (Math.round(clamp01(r) * 255) << 16) | (Math.round(clamp01(g) * 255) << 8) | Math.round(clamp01(b) * 255);
