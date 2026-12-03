/**
 * C02 teaching helpers for 3D lessons: smooth speed curves, bounds-based camera framing, a responsive split layout,
 * focus outlines, gentle transitions and a narration-beat timeline. All lower to ordinary schemaVersion 1 events
 * (mechanism speed stages, CAMERA_MOVE, SPATIAL_OBJECT + SHOW/HIDE, ADD rect + ANIMATE opacity), so nothing here adds
 * an opcode, a clock or a runtime behaviour. Every value is a pure function of its inputs and of scene time.
 */

import { SPATIAL_GENERATORS, SPATIAL_GENERATOR_NAMES } from '@vession/protocol';
import { showDuring } from './behaviour3d.js';
import { outlineBox } from './detail3d.js';
import { MECHANISM_LIMITS, type SpeedStage } from './mechanism3d.js';
import { Assembly, type MaterialRecipe, type Recipe3dEvent, type Vec3m } from './recipes3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);
const TICK_SECONDS = 0.1;

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${String(v)}`);
  return v;
}

/* ------------------------------------------------------------------ smooth motion */

export interface SpeedKey { tick: number; rpm: number }

export interface SmoothSpeed {
  /** Mechanism speed stages (rpm 0 stretches are left out: the mechanism holds there). */
  stages: SpeedStage[];
  /** The ideal smooth speed at a tick (the stages hold its exact mean over each step). */
  rpmAt(tick: number): number;
  /** Driver turns since tick 0 from the stages actually emitted, so it matches the played motion. */
  turnsAt(tick: number): number;
  /**
   * Presentation time against machine time: seconds the machine has run at `nominalRpm` to reach this pose. Slow motion
   * shows as machine seconds growing slower than scene seconds; a hold keeps them still.
   */
  machineSeconds(tick: number, nominalRpm: number): number;
}

/** The cosine ease 0 -> 1 and its integral, for exact step means. */
const ease = (u: number): number => (1 - Math.cos(Math.PI * u)) / 2;
const easeIntegral = (u: number): number => u / 2 - Math.sin(Math.PI * u) / (2 * Math.PI);

/**
 * A smooth driver speed through key speeds: between two keys with different speeds the speed follows a cosine ease
 * (no jump at either end), equal keys hold a plateau, and the last key's speed holds to `endTick`. Ramps are split into
 * short steps, each running at the exact mean speed of the curve over that step, so the angle at every step boundary
 * is the integral of the curve: continuous, monotonic and seekable by construction (the mechanism lowers each step to a
 * linear track). Steps are as short as `stepTicks` while the stages stay within the mechanism's stage limit.
 */
export function smoothSpeed(keys: readonly SpeedKey[], endTick: number, o: { stepTicks?: number; maxStages?: number } = {}): SmoothSpeed {
  if (keys.length < 1 || keys.length > 16) throw new RangeError('give 1..16 speed keys');
  const sorted = keys.map((k, i) => {
    if (!Number.isInteger(k.tick) || k.tick < 0) throw new RangeError(`keys[${i}].tick must be a whole tick`);
    bounded(`keys[${i}].rpm`, k.rpm, -600, 600);
    if (i > 0 && k.tick <= keys[i - 1]!.tick) throw new RangeError('speed keys must be in increasing tick order');
    return k;
  });
  if (!Number.isInteger(endTick) || endTick < sorted[sorted.length - 1]!.tick) throw new RangeError('endTick must be a whole tick at or after the last key');
  const limit = Math.round(bounded('maxStages', o.maxStages ?? MECHANISM_LIMITS.stages, 1, MECHANISM_LIMITS.stages));
  const rpmAt = (t: number): number => {
    if (t < sorted[0]!.tick) return 0;
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i]!, b = sorted[i + 1]!;
      if (t < b.tick) return a.rpm === b.rpm ? a.rpm : a.rpm + (b.rpm - a.rpm) * ease((t - a.tick) / (b.tick - a.tick));
    }
    return t < endTick ? sorted[sorted.length - 1]!.rpm : 0;
  };
  const build = (step: number): SpeedStage[] => {
    const out: SpeedStage[] = [];
    const push = (from: number, to: number, rpm: number): void => {
      const r = Math.round(rpm * 1000) / 1000;
      if (to <= from || r === 0) return;
      const prev = out[out.length - 1];
      if (prev && prev.toTick === from && prev.rpm === r) prev.toTick = to; else out.push({ fromTick: from, toTick: to, rpm: r });
    };
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!, b = sorted[i + 1];
      const to = b ? b.tick : endTick;
      if (!b || a.rpm === b.rpm) { push(a.tick, to, a.rpm); continue; }
      const len = to - a.tick, n = Math.max(1, Math.min(len, Math.round(len / step)));
      for (let k = 0; k < n; k++) {
        const t0 = a.tick + Math.round((len * k) / n), t1 = a.tick + Math.round((len * (k + 1)) / n);
        if (t1 <= t0) continue;
        const u0 = (t0 - a.tick) / len, u1 = (t1 - a.tick) / len;
        const mean = a.rpm + (b.rpm - a.rpm) * ((easeIntegral(u1) - easeIntegral(u0)) / (u1 - u0));
        push(t0, t1, mean);
      }
    }
    return out;
  };
  let step = Math.round(bounded('stepTicks', o.stepTicks ?? 2, 1, 50));
  let stages = build(step);
  while (stages.length > limit && step < 200) stages = build(++step);
  if (stages.length > limit) throw new RangeError(`the speed curve needs ${stages.length} stages, over ${limit}; use fewer keys`);
  if (stages.length === 0) throw new RangeError('the speed curve never moves');
  const turnsAt = (tick: number): number => stages.reduce((sum, s) => sum + (s.rpm / 60) * Math.min(Math.max(tick - s.fromTick, 0), s.toTick - s.fromTick) * TICK_SECONDS, 0);
  return {
    stages, rpmAt, turnsAt,
    machineSeconds: (tick, nominalRpm) => (turnsAt(tick) * 60) / bounded('nominalRpm', Math.abs(nominalRpm), 1e-6, 600),
  };
}

/* ------------------------------------------------------------------ bounds and camera framing */

export interface Bounds3 { min: Vec3m; max: Vec3m }
type Quat = [number, number, number, number];
const qMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qAxis = (axis: 0 | 1 | 2, rad: number): Quat => { const q: Quat = [0, 0, 0, Math.cos(rad / 2)]; q[axis] = Math.sin(rad / 2); return q; };
// The runtime's order: x first, then y, then z.
const qEuler = (t: readonly number[]): Quat => qMul(qAxis(2, (t[2]! * Math.PI) / 1800), qMul(qAxis(1, (t[1]! * Math.PI) / 1800), qAxis(0, (t[0]! * Math.PI) / 1800)));
const qRot = (q: Quat, v: Vec3m): Vec3m => {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};

/**
 * World bounds (metres) of the named objects and everything parented under them, from their declared rest poses at
 * tick 0: each object's own box from its generator (a sphere of its reach for rings and models), with its corners posed
 * into the world. Turning parts are boxed at their tick-0 angle. Objects whose ids are not found are ignored; an empty
 * result throws.
 */
export function boundsOf(events: readonly Recipe3dEvent[], ids: readonly string[]): Bounds3 {
  const objects = new Map<string, Recipe3dEvent>();
  for (const e of events) if (e.op === 'SPATIAL_OBJECT' && typeof e['id'] === 'string') objects.set(e['id'], e);
  const pose = new Map<string, { at: Vec3m; q: Quat; s: Vec3m }>();
  const worldOf = (id: string, depth = 0): { at: Vec3m; q: Quat; s: Vec3m } => {
    const known = pose.get(id);
    if (known) return known;
    const e = objects.get(id)!;
    const t = (e['transform'] as number[] | undefined) ?? [0, 0, 0, 0, 0, 0, 1000, 1000, 1000];
    const local = { at: [t[0]! / 1e6, t[1]! / 1e6, t[2]! / 1e6] as Vec3m, q: qEuler(t.slice(3, 6)), s: [t[6]! / 1000, t[7]! / 1000, t[8]! / 1000] as Vec3m };
    const parent = typeof e['parent'] === 'string' && objects.has(e['parent']) && depth < 16 ? worldOf(e['parent'], depth + 1) : null;
    const out = parent ? {
      at: ((): Vec3m => { const r = qRot(parent.q, [local.at[0] * parent.s[0], local.at[1] * parent.s[1], local.at[2] * parent.s[2]]); return [parent.at[0] + r[0], parent.at[1] + r[1], parent.at[2] + r[2]]; })(),
      q: qMul(parent.q, local.q), s: [parent.s[0] * local.s[0], parent.s[1] * local.s[1], parent.s[2] * local.s[2]] as Vec3m,
    } : local;
    pose.set(id, out);
    return out;
  };
  const wanted = new Set(ids);
  const under = (id: string, depth = 0): boolean => {
    if (wanted.has(id)) return true;
    const p = objects.get(id)?.['parent'];
    return typeof p === 'string' && depth < 16 && under(p, depth + 1);
  };
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const [id, e] of objects) {
    if (!under(id)) continue;
    const gen = SPATIAL_GENERATOR_NAMES.indexOf(e['generator'] as (typeof SPATIAL_GENERATOR_NAMES)[number]) + 1;
    const spec = SPATIAL_GENERATORS[gen];
    const params = e['params'] as number[];
    if (!spec || e['generator'] === 'GROUP' || e['generator'] === 'INSTANCE' || spec.check(params) !== null) continue;
    const w = worldOf(id);
    const local = localBox(e['generator'] as string, params) ?? ((): [Vec3m, Vec3m] => { const r = spec.radius(params) / 1e6; return [[-r, -r, -r], [r, r, r]]; })();
    // The eight corners of the object's own box, posed into the world.
    for (let c = 0; c < 8; c++) {
      const p: Vec3m = [(c & 1 ? local[1] : local[0])[0] * w.s[0], (c & 2 ? local[1] : local[0])[1] * w.s[1], (c & 4 ? local[1] : local[0])[2] * w.s[2]];
      const r = qRot(w.q, p);
      for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i]!, w.at[i]! + r[i]!); max[i] = Math.max(max[i]!, w.at[i]! + r[i]!); }
    }
  }
  if (!Number.isFinite(min[0]!)) throw new RangeError(`boundsOf: none of ${ids.slice(0, 4).join(', ')} draws anything`);
  return { min: min as unknown as Vec3m, max: max as unknown as Vec3m };
}

/** An object's own bounding box in metres from its generator parameters, or null to fall back to its reach. */
function localBox(generator: string, p: readonly number[]): [Vec3m, Vec3m] | null {
  const m = (v: number): number => v / 1e6;
  switch (generator) {
    case 'BOX': return [[-m(p[0]!) / 2, -m(p[1]!) / 2, -m(p[2]!) / 2], [m(p[0]!) / 2, m(p[1]!) / 2, m(p[2]!) / 2]];
    case 'CYLINDER': return [[-m(p[0]!), -m(p[1]!) / 2, -m(p[0]!)], [m(p[0]!), m(p[1]!) / 2, m(p[0]!)]];
    case 'SPHERE': return [[-m(p[0]!), -m(p[0]!), -m(p[0]!)], [m(p[0]!), m(p[0]!), m(p[0]!)]];
    case 'GEAR': { const r = (m(p[1]!) * (p[0]! + 2)) / 2; return [[-r, -r, -m(p[2]!) / 2], [r, r, m(p[2]!) / 2]]; }
    case 'EXTRUDE': {
      const xs: number[] = [], ys: number[] = [];
      for (let i = 0; i < p[1]!; i++) { xs.push(m(p[2 + 2 * i]!)); ys.push(m(p[3 + 2 * i]!)); }
      return [[Math.min(...xs), Math.min(...ys), -m(p[0]!) / 2], [Math.max(...xs), Math.max(...ys), m(p[0]!) / 2]];
    }
    case 'TUBE': {
      const r = m(p[0]!), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p[2]!; i++) for (let k = 0; k < 3; k++) { const v = m(p[3 + 3 * i + k]!); lo[k] = Math.min(lo[k]!, v - r); hi[k] = Math.max(hi[k]!, v + r); }
      return [lo as unknown as Vec3m, hi as unknown as Vec3m];
    }
    case 'RADIAL': {
      // Copies spaced round axis p[3] at radius p[2]: the ring's plane spans radius + a copy's reach, the axis only the reach.
      const proto = localBox(p[0] === 2 ? 'BOX' : p[0] === 3 ? 'SPHERE' : 'CYLINDER', p.slice(4));
      if (!proto) return null;
      const reach = Math.max(...proto[0].map(Math.abs), ...proto[1].map(Math.abs));
      const ring = m(p[2]!) + reach;
      const hi = [ring, ring, ring];
      hi[p[3]!] = reach;
      return [hi.map((v) => -v) as unknown as Vec3m, hi as unknown as Vec3m];
    }
    default: return null;
  }
}

/** Join boxes. */
export function unionBounds(...boxes: readonly Bounds3[]): Bounds3 {
  return {
    min: [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]!))) as unknown as Vec3m,
    max: [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i]!))) as unknown as Vec3m,
  };
}

/** A part of the board, as fractions 0..1 of its width and height (y down). */
export interface BoardRegion { x: number; y: number; w: number; h: number }
export const FULL_BOARD: BoardRegion = { x: 0, y: 0, w: 1, h: 1 };

export interface Shot { eye: Vec3m; target: Vec3m; fovDeg: number }

/**
 * A perspective shot that fits a box inside one region of the board, looking along `direction` (from the eye towards
 * the subject; the camera keeps that direction and only moves). `padding` is the fraction of empty margin round the
 * subject. The subject's centre lands in the middle of the region, so a split screen frames the object in its own
 * half without distorting it. Elevation is clamped below 80 degrees so the view never flips.
 */
export function frameBounds(box: Bounds3, o: { direction: Vec3m; fovDeg?: number; aspect: number; region?: BoardRegion; padding?: number }): Shot {
  const fov = bounded('fovDeg', o.fovDeg ?? 36, 15, 90);
  const aspect = bounded('aspect', o.aspect, 0.2, 5);
  const region = o.region ?? FULL_BOARD;
  for (const k of ['x', 'y', 'w', 'h'] as const) bounded(`region.${k}`, region[k], 0, 1);
  if (region.w < 0.1 || region.h < 0.1 || region.x + region.w > 1.0001 || region.y + region.h > 1.0001) throw new RangeError('region must be inside the board and at least a tenth of it');
  const pad = bounded('padding', o.padding ?? 0.12, 0, 0.6);
  let f = o.direction.map((v) => v) as number[];
  const n = Math.hypot(f[0]!, f[1]!, f[2]!);
  if (n < 1e-9) throw new RangeError('direction must not be zero');
  f = f.map((v) => v / n);
  const horiz = Math.hypot(f[0]!, f[2]!);
  const maxDown = Math.sin((80 * Math.PI) / 180);
  if (Math.abs(f[1]!) > maxDown || horiz < 1e-6) {
    const h = horiz > 1e-6 ? [f[0]! / horiz, f[2]! / horiz] : [0, -1];
    const y = Math.sign(f[1]!) * maxDown, k = Math.sqrt(1 - y * y);
    f = [h[0]! * k, y, h[1]! * k];
  }
  const right = ((): number[] => { const r = [-f[2]!, 0, f[0]!]; const l = Math.hypot(r[0]!, r[2]!); return r.map((v) => v / l); })();
  const up = [right[1]! * f[2]! - right[2]! * f[1]!, right[2]! * f[0]! - right[0]! * f[2]!, right[0]! * f[1]! - right[1]! * f[0]!];
  const centre = [0, 1, 2].map((i) => (box.min[i]! + box.max[i]!) / 2);
  const radius = Math.max(0.02, Math.hypot(...[0, 1, 2].map((i) => (box.max[i]! - box.min[i]!) / 2)));
  const tanV = Math.tan((fov * Math.PI) / 360), tanH = tanV * aspect;
  // The nearest distance at which all eight corners of the box, seen along the camera's axes from the subject's centre,
  // fit inside the region with the margin. Bounded search between a touching distance and the sphere's safe distance.
  const half = Math.min(Math.atan(tanV * region.h), Math.atan(tanH * region.w));
  const corners = Array.from({ length: 8 }, (_, c) => [0, 1, 2].map((i) => ((c >> i) & 1 ? box.max[i]! : box.min[i]!) - centre[i]!));
  const fits = (d: number): boolean => corners.every((q) => {
    const depth = d + q[0]! * f[0]! + q[1]! * f[1]! + q[2]! * f[2]!;
    if (depth <= 0.05) return false;
    const a = q[0]! * right[0]! + q[2]! * right[2]!, b = q[0]! * up[0]! + q[1]! * up[1]! + q[2]! * up[2]!;
    return Math.abs(a) / (depth * tanH) <= region.w / (1 + pad) && Math.abs(b) / (depth * tanV) <= region.h / (1 + pad);
  });
  let hi = Math.min(60, Math.max(0.2, (radius * (1 + pad)) / Math.sin(half))), lo = 0.2;
  if (!fits(hi)) lo = hi;
  for (let i = 0; i < 40 && hi - lo > 1e-4; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
  const distance = hi;
  const ox = (region.x + region.w / 2) * 2 - 1, oy = 1 - (region.y + region.h / 2) * 2;
  const target = centre.map((c, i) => c - right[i]! * ox * distance * tanH - up[i]! * oy * distance * tanV);
  const eye = target.map((t, i) => t - f[i]! * distance);
  return { eye: eye as unknown as Vec3m, target: target as unknown as Vec3m, fovDeg: fov };
}

/** The scene's starting camera for a shot. */
export function shotCamera(s: Shot): Recipe3dEvent {
  return { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: s.eye.map(um), lookAt: s.target.map(um), lens: Math.round(s.fovDeg * 10) };
}

/** A smooth (eased) camera move to a shot, starting at `tick` and taking `duration` ticks. */
export function moveToShot(tick: number, duration: number, s: Shot): Recipe3dEvent {
  return { tick, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: Math.round(bounded('duration', duration, 1, 600)), params: [...s.eye.map(um), ...s.target.map(um), Math.round(s.fovDeg * 10)] };
}

/* ------------------------------------------------------------------ responsive split layout */

export interface SplitLayout {
  /** The text panel and the picture area, in board units. */
  panel: { x: number; y: number; w: number; h: number };
  picture: { x: number; y: number; w: number; h: number };
  /** The picture area as a board region, for `frameBounds`. */
  pictureRegion: BoardRegion;
  /** Which side the panel takes. Landscape boards put it right (or left); portrait boards put it on top. */
  side: 'left' | 'right' | 'top';
}

/**
 * Split any board into a picture area and a text panel, from the board's own size: no fixed resolution is assumed.
 * Landscape boards (wider than 1.2:1) split side by side; narrower boards stack, panel on top, so text never sits at
 * the bottom. `ratio` is the panel's share of the split dimension.
 */
export function splitLayout(view: readonly [number, number], o: { side?: 'auto' | 'left' | 'right' | 'top'; ratio?: number } = {}): SplitLayout {
  const [w, h] = [bounded('view width', view[0], 200, 8000), bounded('view height', view[1], 200, 8000)];
  const ratio = bounded('ratio', o.ratio ?? 0.5, 0.3, 0.6);
  const side = o.side && o.side !== 'auto' ? o.side : w / h >= 1.2 ? 'right' : 'top';
  if (side === 'top') {
    const ph = Math.round(h * ratio);
    return { side, panel: { x: 0, y: 0, w, h: ph }, picture: { x: 0, y: ph, w, h: h - ph }, pictureRegion: { x: 0, y: ph / h, w: 1, h: 1 - ph / h } };
  }
  const pw = Math.round(w * ratio);
  const px = side === 'right' ? w - pw : 0;
  const picture = side === 'right' ? { x: 0, y: 0, w: w - pw, h } : { x: pw, y: 0, w: w - pw, h };
  return { side, panel: { x: px, y: 0, w: pw, h }, picture, pictureRegion: { x: picture.x / w, y: 0, w: picture.w / w, h: 1 } };
}

/* ------------------------------------------------------------------ focus outline */

export interface FocusOutline { events: Recipe3dEvent[]; ids: string[] }

/**
 * Outline one component while it is discussed: a thin accent wire box round its bounds, shown only in the given
 * windows (one SHOW and one HIDE per window, so it never flickers), and gone otherwise. The geometry it frames is never
 * hidden or recoloured. `material` defaults to a warm accent; pass a style's accent to match a presentation profile.
 */
export function focusOutline(id: string, box: Bounds3, windows: readonly { tick: number; duration: number }[], sceneTicks: number, o: { pad?: number; thickness?: number; material?: MaterialRecipe } = {}): FocusOutline {
  const a = new Assembly(id);
  const wire = outlineBox(a, 'outline', 'box', box.min, box.max, { pad: o.pad ?? 0.03, thickness: o.thickness ?? 0.006, ...(o.material ? { material: o.material } : {}) });
  return { events: [...a.events, ...showDuring(wire, windows, sceneTicks)], ids: [wire] };
}

/* ------------------------------------------------------------------ transitions */

/**
 * A short dip through white over the whole board: `out` fades a white veil in (ending a scene on a clean board), `in`
 * starts on white and fades to the picture. It is a 2D rect above the 3D view, so it works the same on both renderers;
 * with reduced motion the fade jumps to its end and nothing is lost.
 */
export function dipToWhite(id: string, tick: number, duration: number, view: readonly [number, number], direction: 'in' | 'out'): Recipe3dEvent[] {
  const d = Math.round(bounded('duration', duration, 1, 50));
  const start = direction === 'in' ? 1000 : 0, end = direction === 'in' ? 0 : 1000;
  const events: Recipe3dEvent[] = [
    // It reaches well past the board, so a letterboxed board on a wide or tall screen dips to white edge to edge.
    { tick, op: 'ADD', id, kind: 'rect', geom: [-2000, -2000, Math.round(view[0]) + 4000, Math.round(view[1]) + 4000, 0], layer: 7, style: { fill: 'white', color: 'white', width: 1, opacity: start } },
    { tick, op: 'ANIMATE', id, property: 4, to: end, duration: d, easing: 3 },
  ];
  if (direction === 'in') events.push({ tick: tick + d, op: 'DELETE', id });
  return events;
}

/* ------------------------------------------------------------------ narration beats */

export type BeatMode = 'VISUAL' | 'LABELS' | 'THEORY' | 'SPLIT' | 'TRANSITION' | 'FOCUS';

export interface BeatSpec {
  id: string;
  mode: BeatMode;
  /** Spoken text for this beat (plain words; no symbols a voice would misread). */
  narration?: string;
  /** Shortest time the beat needs on screen for its picture alone, seconds. */
  minSec?: number;
  /** Measured length of this beat's recorded audio, seconds, when a file exists. */
  audioSec?: number;
}

export interface TimedBeat extends BeatSpec {
  fromTick: number; toTick: number;
  /** What set the length: recorded audio, a words-per-second estimate, or the picture alone (silent mode). */
  timing: 'measured' | 'estimated' | 'picture';
  /** Estimated spoken length of the narration text, seconds (an estimate, never a measurement). */
  estimatedSpokenSec: number;
}

/** Words a teacher speaks per second when explaining slowly (an estimate for silent drafts, never a measurement). */
export const SPEAKING_RATE_WPS = 2.4;

/**
 * Lay beats end to end on one scene clock. A beat lasts the longest of its picture time, its measured audio (when
 * given) or, without audio, an estimate from its words; a short lead-in and tail keep spoken lines from overlapping
 * or being clipped. With `silent` the narration text is kept (and its spoken length estimated) but only the picture
 * and any measured audio set the timing. The result is the cue table that drives section changes, camera moves,
 * highlights and slow-downs.
 */
export function beatTimeline(beats: readonly BeatSpec[], o: { startTick?: number; leadSec?: number; tailSec?: number; silent?: boolean } = {}): TimedBeat[] {
  if (beats.length < 1 || beats.length > 64) throw new RangeError('give 1..64 beats');
  const lead = bounded('leadSec', o.leadSec ?? 0.3, 0, 3), tail = bounded('tailSec', o.tailSec ?? 0.4, 0, 3);
  let t = Math.round(o.startTick ?? 0);
  const seen = new Set<string>();
  return beats.map((b) => {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(b.id) || seen.has(b.id)) throw new RangeError(`beat id "${b.id}" must be a unique slug`);
    seen.add(b.id);
    const picture = bounded(`${b.id} minSec`, b.minSec ?? 2, 0.5, 120);
    const words = (b.narration ?? '').trim().split(/\s+/).filter(Boolean).length;
    const estimate = Math.round((words / SPEAKING_RATE_WPS) * 10) / 10;
    const spoken = b.audioSec !== undefined ? bounded(`${b.id} audioSec`, b.audioSec, 0.1, 120) : estimate;
    // Silent mode times the picture only; measured audio always counts, because it will be heard.
    const need = (words && !o.silent) || b.audioSec !== undefined ? lead + spoken + tail : 0;
    const sec = Math.max(picture, need);
    const timing: TimedBeat['timing'] = need > picture ? (b.audioSec !== undefined ? 'measured' : 'estimated') : 'picture';
    const from = t, to = t + Math.round(sec * 10);
    t = to;
    return { ...b, fromTick: from, toTick: to, timing, estimatedSpokenSec: estimate };
  });
}
