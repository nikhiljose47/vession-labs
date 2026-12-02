import type { CborValue } from '../cbor.js';
import { LIMITS } from '../limits.js';
import { AssetKind, MAX_SOLID_OPTIONS, MAX_TEXT_ROLE, ObjectType as T, Region, SolidOption, VIEWPORT_REGIONS } from '../objects.js';
import { checkExpr } from './expr.js';
import { COORD_LIMIT, type Ctx, isArr, isCoord, isDim, isInt } from './context.js';

/** Path command op -> total array length including the op (spec 02 section 4). */
const PATH_CMD_LENGTH: Readonly<Record<number, number>> = { 0: 3, 1: 3, 2: 5, 3: 7, 4: 1, 5: 8 };

/** Geometry array length per object type (spec 02 section 4, object kinds table). */
export const GEOM_LENGTH: Readonly<Record<number, number>> = {
  [T.CIRCLE]: 3, [T.LINE]: 4, [T.RECT]: 5, [T.ELLIPSE]: 4, [T.PATH]: 1, [T.POLYGON]: 2,
  [T.DIAGRAM_TEXT]: 4, [T.REFLOW_TEXT]: 3, [T.FORMULA]: 3, [T.IMAGE]: 6, [T.GROUP]: 7,
  [T.ARC]: 6, [T.ARROW]: 5, [T.GRAPH]: 11, [T.PRIMITIVE_3D]: 6, [T.NUMERIC_LABEL]: 6,
};

/**
 * Types whose geometry may carry extra optional values after `GEOM_LENGTH` (ADR 0034). A solid
 * may add one render-options integer; reflowable text and a formula may add one semantic text
 * role (ADR 0040). Every other type stays exact-length, and a player built before a slot existed
 * rejects the longer array outright rather than misreading it.
 */
export const GEOM_OPTIONAL: Readonly<Record<number, number>> = {
  [T.PRIMITIVE_3D]: 1, [T.REFLOW_TEXT]: 1, [T.FORMULA]: 1,
};

const MAX_GRAPH_SERIES = 8;
const MAX_SAMPLED_POINTS = 1024;
const MAX_ATOMS = 256;
const MAX_BONDS = 1024;

/** Validate a typed geometry array for `type`, reporting every independent problem. */
export function checkGeom(ctx: Ctx, type: number, g: CborValue, p: string): void {
  if (!isArr(g)) return ctx.err('SCHEMA_INVALID', p, 'geometry must be an array');
  const expected = GEOM_LENGTH[type];
  if (expected === undefined) return ctx.err('SCHEMA_INVALID', p, `unknown object type ${type}`);
  const optional = GEOM_OPTIONAL[type] ?? 0;
  if (g.length < expected || g.length > expected + optional) {
    return ctx.err('SCHEMA_INVALID', p, optional === 0
      ? `type ${type} geometry needs ${expected} values`
      : `type ${type} geometry needs ${expected} to ${expected + optional} values`);
  }

  const at = (i: number) => `${p}/${i}`;
  const coord = (...idx: number[]) => idx.forEach((i) => {
    if (!isCoord(g[i])) ctx.err('SCHEMA_INVALID', at(i), `coordinate must be integer within +/-${COORD_LIMIT}`);
  });
  const dim = (...idx: number[]) => idx.forEach((i) => {
    if (!isDim(g[i])) ctx.err('SCHEMA_INVALID', at(i), 'size must be a positive integer');
  });
  const range = (i: number, lo: number, hi: number, what: string) => {
    const v = g[i];
    if (!isInt(v) || v < lo || v > hi) ctx.err('SCHEMA_INVALID', at(i), `${what} must be ${lo}..${hi}`);
  };
  const int = (...idx: number[]) => idx.forEach((i) => {
    if (!isInt(g[i])) ctx.err('SCHEMA_INVALID', at(i), 'integer expected');
  });
  const bool = (i: number, what: string) => {
    if (typeof g[i] !== 'boolean') ctx.err('SCHEMA_INVALID', at(i), `${what} must be boolean`);
  };

  switch (type) {
    case T.CIRCLE: coord(0, 1); dim(2); break;
    case T.LINE: coord(0, 1, 2, 3); break;
    case T.RECT: coord(0, 1); dim(2, 3); range(4, 0, 2 * COORD_LIMIT, 'cornerRadius'); break;
    case T.ELLIPSE: coord(0, 1); dim(2, 3); break;
    case T.PATH: checkPath(ctx, g[0]!, at(0)); break;
    case T.POLYGON: checkPoints(ctx, g[0]!, at(0)); bool(1, 'closed flag'); break;
    case T.DIAGRAM_TEXT: coord(0, 1); ctx.strRef(g[2], at(2)); range(3, 0, 2, 'anchor'); break;
    case T.REFLOW_TEXT:
    case T.FORMULA:
      range(0, Region.TITLE, Region.COMPARE_RIGHT, 'region'); range(1, 0, 0xffffffff, 'order'); ctx.strRef(g[2], at(2));
      // The role slot is optional (ADR 0040); omitted means TextRole.NONE and renders as before.
      if (g.length > 3) range(3, 0, MAX_TEXT_ROLE, 'text role');
      break;
    case T.IMAGE: {
      const a = ctx.asset(g[0]);
      if (!a || a.kind !== AssetKind.IMAGE) ctx.err('REFERENCE_INVALID', at(0), 'image asset not found');
      coord(1, 2); dim(3, 4); range(5, 0, 0, 'fit');
      break;
    }
    case T.GROUP:
      coord(0, 1); dim(2, 3);
      if (!VIEWPORT_REGIONS.includes(g[4] as number)) ctx.err('SCHEMA_INVALID', at(4), 'group region must be 0, 5 or 6');
      range(5, 1, 8192, 'viewW'); range(6, 1, 8192, 'viewH');
      break;
    case T.ARC: coord(0, 1); dim(2); int(3, 4); bool(5, 'sector flag'); break;
    case T.ARROW: coord(0, 1, 2, 3); dim(4); break;
    case T.GRAPH:
      coord(0, 1); dim(2, 3); int(4, 5, 6, 7);
      if (isInt(g[4]) && isInt(g[5]) && isInt(g[6]) && isInt(g[7]) && (g[4] >= g[5] || g[6] >= g[7])) {
        ctx.err('SCHEMA_INVALID', p, 'graph ranges must be ordered');
      }
      for (const i of [8, 9]) if (!isInt(g[i]) || (g[i] as number) <= 0) ctx.err('SCHEMA_INVALID', at(i), 'graph step must be positive');
      checkSeries(ctx, g[10]!, at(10));
      break;
    case T.PRIMITIVE_3D:
      coord(0, 1); dim(2, 3); checkShape3d(ctx, g[4]!, g[5]!, p);
      if (g.length > 6) {
        range(6, 0, MAX_SOLID_OPTIONS, 'solid render options');
        // Bit 2 is reserved. Rejecting it now keeps the bit free for a later meaning instead of
        // letting lessons set it and then depend on it having been ignored.
        if (isInt(g[6]) && (g[6] & SolidOption.RESERVED) !== 0) ctx.err('SCHEMA_INVALID', at(6), 'solid render options bit 2 is reserved and must be zero');
      }
      break;
    case T.NUMERIC_LABEL: coord(0, 1); int(2); range(3, 0, 6, 'decimals'); ctx.strRef(g[4], at(4)); ctx.strRef(g[5], at(5)); break;
  }
}

function checkPath(ctx: Ctx, cmds: CborValue, p: string): void {
  if (!isArr(cmds) || cmds.length === 0) return ctx.err('SCHEMA_INVALID', p, 'path needs commands');
  if (cmds.length > LIMITS.maxPathCommands) return ctx.err('LIMIT_EXCEEDED', p, 'too many path commands');
  cmds.forEach((c, i) => {
    const cp = `${p}/${i}`;
    if (!isArr(c) || !isInt(c[0]) || PATH_CMD_LENGTH[c[0]] === undefined) return ctx.err('SCHEMA_INVALID', cp, 'invalid path command');
    if (c.length !== PATH_CMD_LENGTH[c[0]]) return ctx.err('SCHEMA_INVALID', cp, 'wrong path command length');
    // Count points, not commands: a cubic carries three coordinate pairs, close carries none.
    ctx.totalPoints += c[0] === 5 ? 1 : (c.length - 1) / 2;
    if (i === 0 && c[0] !== 0) ctx.err('SCHEMA_INVALID', `${p}/0`, 'first path command must be move');
    if (c[0] === 5) {
      // Elliptical arc (capability path2): [5, rx, ry, xAxisRotationDegrees, largeArc, sweep, x, y].
      if (!isInt(c[1]) || c[1] < 1 || !isInt(c[2]) || c[2] < 1) ctx.err('SCHEMA_INVALID', cp, 'arc radii must be positive integers');
      if (!isInt(c[3]) || c[3] < -360 || c[3] > 360) ctx.err('SCHEMA_INVALID', `${cp}/3`, 'arc axis rotation must be -360..360 degrees');
      if ((c[4] !== 0 && c[4] !== 1) || (c[5] !== 0 && c[5] !== 1)) ctx.err('SCHEMA_INVALID', cp, 'arc large-arc and sweep flags must be 0 or 1');
      for (const k of [1, 2, 6, 7]) if (!isCoord(c[k])) ctx.err('SCHEMA_INVALID', `${cp}/${k}`, 'coordinate out of range');
      return;
    }
    for (let k = 1; k < c.length; k++) if (!isCoord(c[k])) ctx.err('SCHEMA_INVALID', `${cp}/${k}`, 'coordinate out of range');
  });
}

function checkPoints(ctx: Ctx, pts: CborValue, p: string): void {
  if (!isArr(pts) || pts.length < 2) return ctx.err('SCHEMA_INVALID', p, 'needs at least 2 points');
  if (pts.length > LIMITS.maxPathCommands) return ctx.err('LIMIT_EXCEEDED', p, 'too many points');
  ctx.totalPoints += pts.length;
  pts.forEach((pt, k) => {
    if (!isArr(pt) || pt.length !== 2 || !isCoord(pt[0]) || !isCoord(pt[1])) ctx.err('SCHEMA_INVALID', `${p}/${k}`, 'point must be [x,y]');
  });
}

function checkSeries(ctx: Ctx, s: CborValue, p: string): void {
  if (!isArr(s) || s.length > MAX_GRAPH_SERIES) return ctx.err('SCHEMA_INVALID', p, `series must be an array of at most ${MAX_GRAPH_SERIES}`);
  s.forEach((it, i) => {
    const ip = `${p}/${i}`;
    if (!isArr(it) || it.length !== 2) return ctx.err('SCHEMA_INVALID', ip, 'series item must be [kind,data]');
    if (it[0] === 1) {
      const d = it[1];
      if (!isArr(d) || d.length > MAX_SAMPLED_POINTS) return ctx.err('SCHEMA_INVALID', ip, `sampled series needs <=${MAX_SAMPLED_POINTS} points`);
      ctx.totalPoints += d.length;
      d.forEach((pt, k) => {
        if (!isArr(pt) || pt.length !== 2 || !isInt(pt[0]) || !isInt(pt[1])) ctx.err('SCHEMA_INVALID', `${ip}/1/${k}`, 'point must be [xMilli,yMilli]');
      });
    } else if (it[0] === 2) {
      // Graph function ASTs may reference only variable 0, the x coordinate.
      checkExpr(ctx, it[1]!, new Set([0]), `${ip}/1`);
    } else {
      ctx.err('SCHEMA_INVALID', ip, 'unknown series kind');
    }
  });
}

function checkShape3d(ctx: Ctx, shape: CborValue, params: CborValue, p: string): void {
  const pp = `${p}/5`;
  if (!isInt(shape) || shape < 1 || shape > 8) return ctx.err('SCHEMA_INVALID', `${p}/4`, 'shape must be 1..8');
  if (!isArr(params)) return ctx.err('SCHEMA_INVALID', pp, 'params must be an array');
  const positive = (i: number) => { if (!isDim(params[i])) ctx.err('SCHEMA_INVALID', `${pp}/${i}`, 'must be positive'); };

  switch (shape) {
    case 8: {
      const [parts, explode, extent] = params;
      if (params.length !== 3 || !isArr(parts) || parts.length < 1 || parts.length > 64
        || !isInt(explode) || explode < 0 || explode > 1000 || !isDim(extent)) {
        ctx.err('SCHEMA_INVALID', pp, 'assembly requires [1..64 parts, explode 0..1000, positive extent]'); break;
      }
      const names = new Set<string>();
      parts.forEach((part, i) => {
        if (!isArr(part) || part.length !== 7) { ctx.err('SCHEMA_INVALID', pp, 'invalid assembly part'); return; }
        const [name, parent, kind, dims, pos, angles, offset] = part;
        if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(name) || names.has(name)
          || !isInt(parent) || parent < -1 || parent >= i || (kind !== 1 && kind !== 7)
          || !isArr(dims) || dims.length !== (kind === 1 ? 3 : 2) || !dims.every(isDim)
          || ![pos, angles, offset].every(v => isArr(v) && v.length === 3 && v.every(isCoord))) {
          ctx.err('SCHEMA_INVALID', pp, 'invalid bounded assembly hierarchy or dimensions'); return;
        }
        names.add(name);
      });
      break;
    }
    // A cuboid is shape 1 with three dimensions, and shape 7 is the square pyramid. The renderer
    // and the capability registry have described both since ADR 0031, but this validator only
    // ever accepted a one-parameter cube, so neither could be compiled. R2-02 needs them.
    case 1:
      if (params.length !== 1 && params.length !== 3) ctx.err('SCHEMA_INVALID', pp, 'cube needs 1 param, cuboid needs 3');
      else params.forEach((_, i) => positive(i));
      break;
    case 2: // sphere [radius]
      if (params.length !== 1) ctx.err('SCHEMA_INVALID', pp, 'needs 1 param'); else positive(0);
      break;
    case 3: case 4: // cylinder, cone [radius,height]
    case 7: // square pyramid [baseEdge,height]
      if (params.length !== 2) ctx.err('SCHEMA_INVALID', pp, 'needs 2 params'); else { positive(0); positive(1); }
      break;
    case 5: { // molecule [atoms,bonds]
      const [atoms, bonds] = params;
      if (params.length !== 2 || !isArr(atoms) || !isArr(bonds)) return ctx.err('SCHEMA_INVALID', pp, 'molecule needs [atoms,bonds]');
      if (atoms.length === 0 || atoms.length > MAX_ATOMS || bonds.length > MAX_BONDS) return ctx.err('LIMIT_EXCEEDED', pp, 'molecule too large');
      atoms.forEach((a, i) => {
        const ok = isArr(a) && a.length === 5 && a.slice(0, 3).every(isCoord) && isDim(a[3]) && isInt(a[4]) && a[4] >= 0 && a[4] <= 7;
        if (!ok) ctx.err('SCHEMA_INVALID', `${pp}/0/${i}`, 'atom must be [x,y,z,radius,palette]');
      });
      bonds.forEach((b, i) => {
        const ok = isArr(b) && b.length === 2 && isInt(b[0]) && isInt(b[1]) && b[0] >= 0 && b[1] >= 0
          && b[0] < atoms.length && b[1] < atoms.length && b[0] !== b[1];
        if (!ok) ctx.err('REFERENCE_INVALID', `${pp}/1/${i}`, 'bond must reference two distinct atoms');
      });
      break;
    }
    case 6: { // approved model asset [assetId]
      const a = params.length === 1 ? ctx.asset(params[0]) : undefined;
      if (!a || a.kind !== AssetKind.MODEL) ctx.err('REFERENCE_INVALID', pp, 'model asset not found');
      break;
    }
  }
}

/**
 * A topology signature: two geometries of the same type can `MORPH` only if their signatures
 * match (same path command kinds, same point count and closure, same arc sector flag).
 */
export function topology(type: number, g: CborValue): string {
  if (!isArr(g)) return '?';
  if (type === T.PRIMITIVE_3D) {
    const params = isArr(g[5]) ? g[5] : [];
    const parts = isArr(params[0]) ? params[0] : [];
    return JSON.stringify([g[4], parts.map(p => isArr(p) ? [p[0], p[1], p[2], isArr(p[3]) ? p[3].length : 0] : null)]);
  }
  if (type === T.PATH && isArr(g[0])) return g[0].map((c) => (isArr(c) ? String(c[0]) : '?')).join(',');
  if (type === T.POLYGON && isArr(g[0])) return `${g[0].length}:${String(g[1])}`;
  if (type === T.ARC) return String(g[5]);
  return '';
}

/** The layout region a root object occupies, which decides what each `CLEAR` scope removes. */
export function rootRegion(type: number, g: CborValue): number {
  if (!isArr(g)) return Region.DIAGRAM;
  if ((type === T.REFLOW_TEXT || type === T.FORMULA) && isInt(g[0])) return g[0];
  if (type === T.GROUP && isInt(g[4])) return g[4];
  return Region.DIAGRAM;
}
