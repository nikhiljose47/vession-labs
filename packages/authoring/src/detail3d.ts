/**
 * Reusable technical detail for 3D machines (C02). Every helper lowers to the existing generators (BOX, CYLINDER,
 * EXTRUDE, RADIAL, TUBE) through an `Assembly`, so it adds no opcode, generator or capability and plays on both
 * renderers. The GPU adapter shows the materials physically; the vector fallback draws the same shapes with its plain
 * tints (glass stays see-through), so meaning never depends on colour or finish.
 *
 * The shapes are plausible proportions for teaching drawings: rounded and chamfered housings, rolled-steel sections,
 * hex bolts, pillow-block bearings, flanged pulleys, ribbed motor frames and see-through guards. They are not
 * engineering geometry, and nothing here is decorative only: every piece stands for a real part of the machine.
 */

import { type Assembly, type MaterialRecipe, type Vec3m } from './recipes3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);
const um3 = (v: Vec3m): number[] => v.map(um);
/** A CYLINDER is built about Y; this turns its axis onto Z. */
export const AXIS_Z: Vec3m = [90, 0, 0];
/** Turns a CYLINDER's axis (or an EXTRUDE's depth) onto X. */
const AXIS_X_CYL: Vec3m = [0, 0, 90];
const EXTRUDE_ALONG_X: Vec3m = [0, 90, 0];
const EXTRUDE_ALONG_Y: Vec3m = [90, 0, 0];

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${String(v)}`);
  return v;
}

/**
 * Technical surface presets with physically plausible roughness and metalness (permille), additive to `TECH_MATERIALS`.
 * Semi-gloss paint rather than a mirror clear coat, bright but not chrome steel, dark rubber, and a faint see-through
 * guard that keeps the parts behind it readable.
 */
export const DETAIL_MATERIALS = {
  motorPaint: { preset: 'PAINT', rgb: 0x2b5c8a, finish: [460, 250, 1000] },
  housingPaint: { preset: 'PAINT', rgb: 0x3c6e5c, finish: [500, 200, 1000] },
  frameGrey: { preset: 'PAINT', rgb: 0x66717c, finish: [520, 300, 1000] },
  castIron: { preset: 'METAL', rgb: 0x5d6268, finish: [620, 850, 1000] },
  brushedSteel: { preset: 'METAL', rgb: 0xc3c9cf, finish: [300, 1000, 1000] },
  bearingSteel: { preset: 'METAL', rgb: 0xdfe3e7, finish: [180, 1000, 1000] },
  zincBolt: { preset: 'METAL', rgb: 0xb4bac0, finish: [360, 950, 1000] },
  blackOxide: { preset: 'METAL', rgb: 0x2c2f33, finish: [480, 900, 1000] },
  anodised: { preset: 'METAL', rgb: 0x9fb1c4, finish: [420, 850, 1000] },
  beltRubber: { preset: 'MATTE', rgb: 0x232528, finish: [880, 0, 1000] },
  guardClear: { preset: 'GLASS', rgb: 0xe4f1fb, finish: [40, 0, 170] },
  safetyYellow: { preset: 'PAINT', rgb: 0xe2b007, finish: [480, 100, 1000] },
  toolRed: { preset: 'PAINT', rgb: 0xb8312a, finish: [420, 200, 1000] },
} as const satisfies Record<string, MaterialRecipe>;
const D = DETAIL_MATERIALS;

/** Triangle counts of the shapes below, so fragments can declare their budget honestly. */
export const DETAIL_TRIANGLES = {
  extrude: (points: number): number => 2 * (points - 2) + 2 * points,
  cylinder: (sides: number): number => 4 * sides - 4,
  roundedBox: (segments = 3): number => DETAIL_TRIANGLES.extrude(4 * (segments + 1)),
  hexBolt: 20,
} as const;

/** Points of a rounded rectangle centred on the origin, anticlockwise; `r` is clamped so the arcs never touch. */
export function roundedRectProfile(w: number, h: number, r: number, segments = 3): [number, number][] {
  const rr = Math.min(Math.max(r, 0), Math.min(w, h) * 0.45);
  const n = Math.round(bounded('segments', segments, 1, 8));
  const corners: [number, number, number][] = [[w / 2 - rr, -h / 2 + rr, -90], [w / 2 - rr, h / 2 - rr, 0], [-w / 2 + rr, h / 2 - rr, 90], [-w / 2 + rr, -h / 2 + rr, 180]];
  const out: [number, number][] = [];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = ((start + (90 * i) / n) * Math.PI) / 180;
      out.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
    }
  }
  return out;
}

/** Wire points for an EXTRUDE: integers, with neighbours that rounded to the same micrometre merged. */
function extrudeParams(depth: number, points: readonly (readonly [number, number])[]): number[] {
  const flat: [number, number][] = [];
  for (const [x, y] of points) {
    const p: [number, number] = [um(x), um(y)];
    const last = flat[flat.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) flat.push(p);
  }
  const first = flat[0]!, end = flat[flat.length - 1]!;
  if (flat.length > 1 && first[0] === end[0] && first[1] === end[1]) flat.pop();
  if (flat.length < 3 || flat.length > 128) throw new RangeError(`a profile needs 3..128 distinct points, got ${flat.length}`);
  return [um(depth), flat.length, ...flat.flat()];
}

export type DetailAxis = 'x' | 'y' | 'z';

/**
 * A box whose four edges along `axis` are rounded (a cast or folded housing). `size` is [x, y, z] in metres, like a BOX.
 * About 60 triangles with the default three segments a corner.
 */
export function roundedBox(a: Assembly, part: string, name: string, size: Vec3m, parent: string | null, at: Vec3m, material: MaterialRecipe, o: { radius?: number; axis?: DetailAxis; segments?: number } = {}): string {
  const axis = o.axis ?? 'z';
  const r = bounded('radius', o.radius ?? Math.min(...size) * 0.18, 0, 1);
  // The profile lies across the axis; the depth runs along it.
  const [w, h, depth, rotate] = axis === 'z' ? [size[0], size[1], size[2], [0, 0, 0] as Vec3m]
    : axis === 'x' ? [size[2], size[1], size[0], EXTRUDE_ALONG_X] : [size[0], size[2], size[1], EXTRUDE_ALONG_Y];
  return a.add(part, name, 'EXTRUDE', extrudeParams(depth, roundedRectProfile(w, h, r, o.segments ?? 3)), parent, { at, rotate }, material);
}

/** A box with its edges along `axis` chamfered at 45 degrees (an octagonal section): 28 triangles. */
export function chamferedBox(a: Assembly, part: string, name: string, size: Vec3m, parent: string | null, at: Vec3m, material: MaterialRecipe, o: { chamfer?: number; axis?: DetailAxis } = {}): string {
  const axis = o.axis ?? 'z';
  const [w, h, depth, rotate] = axis === 'z' ? [size[0], size[1], size[2], [0, 0, 0] as Vec3m]
    : axis === 'x' ? [size[2], size[1], size[0], EXTRUDE_ALONG_X] : [size[0], size[2], size[1], EXTRUDE_ALONG_Y];
  const c = Math.min(o.chamfer ?? Math.min(w, h) * 0.15, Math.min(w, h) * 0.45);
  const x = w / 2, y = h / 2;
  const pts: [number, number][] = [[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]];
  return a.add(part, name, 'EXTRUDE', extrudeParams(depth, pts), parent, { at, rotate }, material);
}

export type SectionKind = 'I' | 'C' | 'angle' | 'box';

/**
 * A rolled-steel member of `length` metres along `axis`: an I-beam, a channel (opening towards `+` or `-` across the
 * section's width), an angle or a hollow box section drawn as an outer tube. `width` x `height` is the section.
 */
export function steelSection(a: Assembly, part: string, name: string, kind: SectionKind, length: number, width: number, height: number, parent: string | null, at: Vec3m, material: MaterialRecipe, o: { axis?: DetailAxis; thickness?: number; open?: 1 | -1 } = {}): string {
  const t = bounded('thickness', o.thickness ?? Math.min(width, height) * 0.12, 0.001, Math.min(width, height) / 3);
  const x = width / 2, y = height / 2, s = o.open ?? 1;
  let pts: [number, number][];
  if (kind === 'I') {
    const web = t * 0.7;
    pts = [[-x, -y], [x, -y], [x, -y + t], [web / 2, -y + t], [web / 2, y - t], [x, y - t], [x, y], [-x, y], [-x, y - t], [-web / 2, y - t], [-web / 2, -y + t], [-x, -y + t]];
  } else if (kind === 'C') {
    // Web on the -s side, flanges reaching towards +s.
    const w0 = -s * x, w1 = -s * (x - t), f = s * x;
    pts = [[w0, -y], [f, -y], [f, -y + t], [w1, -y + t], [w1, y - t], [f, y - t], [f, y], [w0, y]];
    if (s < 0) pts.reverse();
  } else if (kind === 'angle') {
    pts = [[-x, -y], [x, -y], [x, -y + t], [-x + t, -y + t], [-x + t, y], [-x, y]];
  } else {
    pts = roundedRectProfile(width, height, t, 2);
  }
  const rotate = (o.axis ?? 'z') === 'z' ? ([0, 0, 0] as Vec3m) : o.axis === 'x' ? EXTRUDE_ALONG_X : EXTRUDE_ALONG_Y;
  return a.add(part, name, 'EXTRUDE', extrudeParams(length, pts), parent, { at, rotate }, material);
}

/** One hex bolt head (with its washer face) standing out of a face whose normal is `axis`: 20 triangles. */
export function hexBolt(a: Assembly, part: string, name: string, parent: string | null, at: Vec3m, o: { size?: number; axis?: DetailAxis; material?: MaterialRecipe } = {}): string {
  const s = bounded('size', o.size ?? 0.012, 0.002, 0.2);
  const rotate = (o.axis ?? 'y') === 'y' ? ([0, 30, 0] as Vec3m) : o.axis === 'z' ? AXIS_Z : AXIS_X_CYL;
  return a.add(part, name, 'CYLINDER', [um(s), um(s * 0.75), 6], parent, { at, rotate }, o.material ?? D.zincBolt);
}

/**
 * A circle of `count` hex bolt heads round `axis` in ONE object (a RADIAL ring), for flanges, bearing caps and covers.
 * `startDeg` turns the pattern about its axis (45 puts four bolts on the corners of a square plate).
 */
export function boltCircle(a: Assembly, part: string, name: string, parent: string | null, at: Vec3m, o: { count: number; radius: number; size?: number; axis?: DetailAxis; startDeg?: number; material?: MaterialRecipe }): string {
  const n = Math.round(bounded('count', o.count, 1, 24));
  const s = bounded('size', o.size ?? 0.01, 0.002, 0.2);
  const start = o.startDeg ?? 0;
  // The ring is built about Y with each head's axis along Y; turning it puts both onto the wanted axis.
  // Euler order is x, then y, then z: spin about the ring's own Y first where possible, else about the final axis.
  const rotate: Vec3m = (o.axis ?? 'z') === 'y' ? [0, start, 0] : o.axis === 'x' ? [0, start, 90] : [90, 0, start];
  // A RADIAL ring about Y turns copies about Y: a hexagon there turns about its own axis, so the heads read as hexes.
  return a.add(part, name, 'RADIAL', [4 /* CYLINDER */, n, um(o.radius), 1 /* about y */, um(s), um(s * 0.75), 6], parent, { at, rotate }, o.material ?? D.zincBolt);
}

/**
 * Four hex bolt heads on the corners of a `2dx` x `2dz` rectangle in a horizontal face (two RADIAL pairs: two objects).
 */
export function boltRect(a: Assembly, part: string, name: string, parent: string | null, at: Vec3m, dx: number, dz: number, o: { size?: number; material?: MaterialRecipe } = {}): string[] {
  const s = bounded('size', o.size ?? 0.01, 0.002, 0.2);
  return [-1, 1].map((side, i) => a.add(part, `${name}_${i + 1}`, 'RADIAL', [4, 2, um(dx), 1, um(s), um(s * 0.75), 6], parent, { at: [at[0], at[1], at[2] + side * dz] }, o.material ?? D.zincBolt));
}

/**
 * A pillow-block bearing: a cast base with two bolts and a housing round a shaft along `axis` ('z' or 'x'). Three
 * objects, about 200 triangles. `at` is the shaft centre; the base sits `drop` below it.
 */
export function pillowBlock(a: Assembly, part: string, name: string, parent: string | null, at: Vec3m, o: { bore: number; axis?: 'z' | 'x'; drop?: number; material?: MaterialRecipe } ): string[] {
  const bore = bounded('bore', o.bore, 0.004, 0.3);
  const axis = o.axis ?? 'z';
  const housingR = bore * 2.2, width = bore * 2.6, drop = o.drop ?? housingR;
  const baseLen = housingR * 3.4, baseH = Math.max(0.012, bore * 0.8);
  const mat = o.material ?? D.castIron;
  const baseAt: Vec3m = [at[0], at[1] - drop + baseH / 2, at[2]];
  const base = roundedBox(a, part, `${name}_base`, axis === 'z' ? [baseLen, baseH, width] : [width, baseH, baseLen], parent, baseAt, mat, { axis: axis === 'z' ? 'z' : 'x', radius: baseH * 0.4 });
  const housing = a.add(part, `${name}_housing`, 'CYLINDER', [um(housingR), um(width * 0.92), 24], parent, { at, rotate: axis === 'z' ? AXIS_Z : AXIS_X_CYL }, mat);
  const bolts = a.add(part, `${name}_bolts`, 'RADIAL', [4, 2, um(baseLen * 0.36), 1, um(bore * 0.45), um(bore * 0.35), 6], parent, { at: [baseAt[0], baseAt[1] + baseH / 2 + bore * 0.17, baseAt[2]], rotate: axis === 'z' ? [0, 0, 0] : [0, 90, 0] }, D.zincBolt);
  return [base, housing, bolts];
}

/**
 * A flanged V-pulley (or flat pulley) on a turning body, its axis along Z at `dz` from the body origin: a grooved core,
 * two rim flanges, a hub and lightening holes that make the turning readable. Five objects, about 500 triangles.
 */
export function flangedPulley(a: Assembly, part: string, name: string, body: string, diameter: number, dz: number, o: { width?: number; holes?: number; material?: MaterialRecipe } = {}): string[] {
  const d = bounded('diameter', diameter, 0.02, 2);
  const w = o.width ?? 0.032;
  const mat = o.material ?? D.castIron;
  const ids = [
    a.add(part, `${name}_core`, 'CYLINDER', [um(d / 2), um(w), 24], body, { at: [0, 0, dz], rotate: AXIS_Z }, mat),
    a.add(part, `${name}_flange_a`, 'CYLINDER', [um(d / 2 + 0.012), um(0.005), 24], body, { at: [0, 0, dz - w / 2], rotate: AXIS_Z }, D.brushedSteel),
    a.add(part, `${name}_flange_b`, 'CYLINDER', [um(d / 2 + 0.012), um(0.005), 24], body, { at: [0, 0, dz + w / 2], rotate: AXIS_Z }, D.brushedSteel),
    a.add(part, `${name}_hub`, 'CYLINDER', [um(Math.max(0.016, d * 0.17)), um(w + 0.022), 20], body, { at: [0, 0, dz], rotate: AXIS_Z }, D.blackOxide),
  ];
  const holes = Math.round(bounded('holes', o.holes ?? 4, 0, 8));
  // Dark discs proud of both faces stand for the lightening holes; they turn with the pulley.
  if (holes > 0) ids.push(a.add(part, `${name}_holes`, 'RADIAL', [4, holes, um(d * 0.3), 1, um(d * 0.085), um(w + 0.004), 8], body, { at: [0, 0, dz], rotate: AXIS_Z }, D.blackOxide));
  return ids;
}

/**
 * A totally enclosed fan-cooled motor frame round an axis along Z, centred at `at` with its length along Z: ribbed
 * can, end bells, terminal box, fan cowl (see-through, so the fan stays visible) and a foot plate with four bolts.
 * The rotor, shaft and fan belong to the turning body and are drawn by the caller.
 */
export function motorFrame(a: Assembly, part: string, name: string, parent: string, at: Vec3m, o: { radius: number; length: number; footDrop: number; fanAt?: number }): string[] {
  const r = bounded('radius', o.radius, 0.03, 1), len = bounded('length', o.length, 0.05, 3);
  const [x, y, z] = at;
  const ids = [
    a.add(part, `${name}_can`, 'CYLINDER', [um(r), um(len), 32], parent, { at, rotate: AXIS_Z }, D.motorPaint),
    // Cooling ribs: one ring of thin plates along the frame.
    a.add(part, `${name}_ribs`, 'RADIAL', [2 /* BOX */, 18, um(r + 0.006), 1, um(0.014), um(len * 0.86), um(0.005)], parent, { at, rotate: AXIS_Z }, D.motorPaint),
    a.add(part, `${name}_bell_front`, 'CYLINDER', [um(r * 1.04), um(0.026), 24], parent, { at: [x, y, z + len / 2], rotate: AXIS_Z }, D.castIron),
    a.add(part, `${name}_bell_rear`, 'CYLINDER', [um(r * 1.04), um(0.026), 24], parent, { at: [x, y, z - len / 2], rotate: AXIS_Z }, D.castIron),
    roundedBox(a, part, `${name}_terminal_box`, [r * 0.85, r * 0.5, r * 0.95], parent, [x, y + r + r * 0.22, z + len * 0.12], D.motorPaint, { radius: r * 0.12 }),
  ];
  if (o.fanAt !== undefined) ids.push(a.add(part, `${name}_cowl`, 'CYLINDER', [um(r * 0.98), um(0.1), 24], parent, { at: [x, y, o.fanAt], rotate: AXIS_Z }, D.guardClear));
  const plateY = y - o.footDrop;
  ids.push(
    roundedBox(a, part, `${name}_foot_plate`, [r * 2.6, 0.018, len * 0.95], parent, [x, plateY, z], D.castIron, { axis: 'x', radius: 0.006 }),
    ...boltRect(a, part, `${name}_foot_bolts`, parent, [x, plateY + 0.012, z], r * 1.05, len * 0.36, { size: 0.011 }),
  );
  return ids;
}

/** Triangles `motorFrame` draws (with a cowl). */
export const MOTOR_FRAME_TRIANGLES = DETAIL_TRIANGLES.cylinder(32) + 2 * DETAIL_TRIANGLES.cylinder(24) + 18 * 12 + DETAIL_TRIANGLES.roundedBox() * 2 + DETAIL_TRIANGLES.cylinder(24) + 4 * 20; // two bolt pairs

/**
 * A wire box (twelve edges as one swept tube) round a world-space box, for a focus outline that reads on both
 * renderers. `pad` grows the box on every side. Use with `showDuring` to show it only while the part is discussed.
 */
export function outlineBox(a: Assembly, part: string, name: string, min: Vec3m, max: Vec3m, o: { pad?: number; thickness?: number; material?: MaterialRecipe; parent?: string | null } = {}): string {
  const p = o.pad ?? 0.03;
  const [x0, y0, z0] = [min[0] - p, min[1] - p, min[2] - p], [x1, y1, z1] = [max[0] + p, max[1] + p, max[2] + p];
  const b = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] as const, t = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]] as const;
  // Bottom loop, up, top loop, then the three remaining uprights (re-tracing a top or bottom edge between them).
  const path = [b[0], b[1], b[2], b[3], b[0], t[0], t[1], t[2], t[3], t[0], t[1], b[1], b[2], t[2], t[3], b[3]];
  const r = o.thickness ?? 0.006;
  return a.add(part, name, 'TUBE', [um(r), 4, path.length, ...path.flatMap((q) => um3(q as unknown as Vec3m))], o.parent ?? null, {}, o.material ?? { preset: 'EMISSIVE', rgb: 0xff8a00, finish: [500, 0, 1000] });
}
