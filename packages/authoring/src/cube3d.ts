/**
 * AM02 — original generic 3x3x3 twisty-cube family (no branded media). Authoring-only: lowers to ordinary
 * `schemaVersion: 1` SPATIAL_OBJECT / SPATIAL_MATERIAL events, so it adds no opcode, generator or capability.
 *
 * Two separate things, on purpose:
 *  - `CubeState` is the puzzle: integer grid positions and sticker normals, moved by exact integer quarter turns. It knows
 *    nothing about meshes.
 *  - `cubeRecipe(state, ...)` is the picture of a state. Cubie and sticker ids are derived from the home position and home
 *    face, so they are stable across moves and across the `schematic` and `rich` variants.
 * Coordinates: right-handed, +y up. Faces: R +x, L -x, U +y, D -y, F +z, B -z. Units: metres in, micrometres out.
 */
import { Assembly, MATERIALS_3D, type MaterialRecipe, type Recipe3d, type Vec3m } from './recipes3d.js';

export type CubeFace = 'U' | 'D' | 'L' | 'R' | 'F' | 'B';
export type Axis3 = readonly [number, number, number];
export const CUBE_FACES: readonly CubeFace[] = ['U', 'D', 'L', 'R', 'F', 'B'];
export const FACE_NORMAL: Readonly<Record<CubeFace, Axis3>> = { R: [1, 0, 0], L: [-1, 0, 0], U: [0, 1, 0], D: [0, -1, 0], F: [0, 0, 1], B: [0, 0, -1] };
/** Illustrative sticker colours (an original palette, not a trademark scheme claim). */
export const FACE_RGB: Readonly<Record<CubeFace, number>> = { U: 0xf2f2f2, D: 0xf2c200, F: 0x1e9e4a, B: 0x1f5fb0, L: 0xe8731a, R: 0xc4241f };
export const CUBE_LIMITS = { sizeMin: 0.02, sizeMax: 2, cubies: 26, stickers: 54 } as const;

export interface Sticker { id: string; homeFace: CubeFace; /** current outward unit normal */ normal: [number, number, number] }
export interface Cubie { id: string; kind: 'corner' | 'edge' | 'centre'; home: [number, number, number]; pos: [number, number, number]; stickers: Sticker[] }
export interface CubeState { cubies: Cubie[] }

const idOf = (p: readonly number[]): string => `c${p.map((v) => (v < 0 ? 'm' : v > 0 ? 'p' : 'z')).join('')}`;
const sameNormal = (a: readonly number[], b: readonly number[]): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const faceOfNormal = (n: readonly number[]): CubeFace => CUBE_FACES.find((f) => sameNormal(FACE_NORMAL[f], n))!;

/** The solved cube: 26 cubies (the hidden core is not modelled), 54 stickers. */
export function solvedCube(): CubeState {
  const cubies: Cubie[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (x === 0 && y === 0 && z === 0) continue;
    const home: [number, number, number] = [x, y, z];
    const n = home.filter((v) => v !== 0).length;
    const stickers: Sticker[] = CUBE_FACES.filter((f) => { const v = FACE_NORMAL[f]; return v[0] * x + v[1] * y + v[2] * z === 1; })
      .map((f) => ({ id: `${idOf(home)}_${f}`, homeFace: f, normal: [...FACE_NORMAL[f]] as [number, number, number] }));
    cubies.push({ id: idOf(home), kind: n === 3 ? 'corner' : n === 2 ? 'edge' : 'centre', home, pos: [x, y, z], stickers });
  }
  return { cubies };
}

/** Exact integer 90-degree rotation about +x/+y/+z, right-hand rule (counter-clockwise looking down the axis towards the origin). */
const AX = { x: 0, y: 1, z: 2 } as const;
function rot90(v: readonly number[], axis: 0 | 1 | 2, quarter: number): [number, number, number] {
  let [x, y, z] = v as [number, number, number];
  for (let i = ((quarter % 4) + 4) % 4; i > 0; i--) {
    if (axis === 0) [y, z] = [-z, y]; else if (axis === 1) [x, z] = [z, -x]; else [x, y] = [-y, x];
  }
  return [x, y, z];
}

export const CUBE_MOVES = [...CUBE_FACES.flatMap((f) => [f, `${f}'`, `${f}2`])] as const;
/** Apply one face move ("R", "R'", "R2"). A clockwise turn is as seen looking at that face from outside. Pure: returns a new state. */
export function applyMove(state: CubeState, move: string): CubeState {
  const m = /^([UDLRFB])(['2]?)$/.exec(move);
  if (!m) throw new RangeError(`unknown move "${move}"`);
  const face = m[1] as CubeFace; const n = FACE_NORMAL[face];
  const axis = (n[0] !== 0 ? 0 : n[1] !== 0 ? 1 : 2) as 0 | 1 | 2; const sign = n[axis]!;
  // Clockwise seen from outside = -90 degrees about the outward normal = -sign * 90 degrees about +axis.
  const quarter = (m[2] === '2' ? 2 : m[2] === "'" ? 1 : -1) * sign;
  return {
    cubies: state.cubies.map((c) => c.pos[axis] !== sign ? c : {
      ...c, pos: rot90(c.pos, axis, quarter), stickers: c.stickers.map((s) => ({ ...s, normal: rot90(s.normal, axis, quarter) })),
    }),
  };
}
export const applyMoves = (state: CubeState, moves: string | readonly string[]): CubeState =>
  (typeof moves === 'string' ? moves.split(/\s+/).filter(Boolean) : moves).reduce(applyMove, state);

/** Structural invariants of any reachable state; returns a list of problems (empty = valid). */
export function cubeProblems(state: CubeState): string[] {
  const p: string[] = []; const cells = new Set<string>(); const ids = new Set<string>(); let stickers = 0;
  if (state.cubies.length !== CUBE_LIMITS.cubies) p.push(`expected ${CUBE_LIMITS.cubies} cubies, got ${state.cubies.length}`);
  for (const c of state.cubies) {
    if (ids.has(c.id)) p.push(`duplicate cubie ${c.id}`); ids.add(c.id);
    const key = c.pos.join(','); if (cells.has(key)) p.push(`two cubies at ${key}`); cells.add(key);
    if (!c.pos.every((v) => v === -1 || v === 0 || v === 1) || c.pos.every((v) => v === 0)) p.push(`cubie ${c.id}: bad cell ${key}`);
    for (const s of c.stickers) {
      stickers++;
      if (s.normal.filter((v) => v !== 0).length !== 1 || s.normal.some((v) => Math.abs(v) > 1)) p.push(`sticker ${s.id}: not a unit axis`);
      else if (c.pos[s.normal.findIndex((v) => v !== 0)] !== s.normal.find((v) => v !== 0)) p.push(`sticker ${s.id}: faces inward`);
    }
  }
  if (stickers !== CUBE_LIMITS.stickers) p.push(`expected ${CUBE_LIMITS.stickers} stickers, got ${stickers}`);
  return p;
}
export const isSolved = (s: CubeState): boolean => s.cubies.every((c) => c.pos.every((v, i) => v === c.home[i]) && c.stickers.every((k) => k.normal.every((v, i) => v === FACE_NORMAL[k.homeFace][i])));

/* ------------------------------------------------------------------------------------------------ the picture */

export type CubeVariant = 'schematic' | 'rich';
export interface CubeOptions { id?: string; /** edge length of the whole cube in metres, 0.02..2 */ size?: number; at?: Vec3m; variant?: CubeVariant; state?: CubeState;
  /** AM03: animate one face turn from `state`. The layer's cubies sit under a turn group spun by an analytic SPIN track; the committed discrete state is `turnedState`. */
  turn?: CubeTurn;
  /** AD07: animate several face turns of any faces, in order. Not with `turn`. */
  turns?: readonly CubeTurn[] }
export interface CubeTurn { move: string; /** start tick */ tick: number; /** ticks (10 per second) */ duration: number }
export interface CubeRecipe extends Recipe3d {
  /** Variant-independent semantic surface: ids, part roles and anchors. Two variants are interchangeable iff these are equal. */
  semantics: { cubies: string[]; stickers: string[]; anchors: string[] };
  physical: { edgeM: number; cubieM: number };
  triangles: number;
  /** Present when `turn` was given: the exact discrete state at the end of the turn, the turning layer's cubie ids and the turn group id. */
  turned?: { state: CubeState; layer: string[]; group: string; angleDeg: number };
  /** Present when `turns` was given: the exact discrete state after the last turn. */
  finalState?: CubeState;
}
/** Layer, rotation axis and signed angle (right-handed, degrees) of a move; rejects bad moves and non-exact timing. */
function planTurn(state: CubeState, t: CubeTurn): { layer: Set<string>; axisVec: [number, number, number]; signedAngle: number } {
  const m = /^([UDLRFB])(['2]?)$/.exec(t.move); if (!m) throw new RangeError(`unknown move "${t.move}"`);
  if (!Number.isInteger(t.tick) || t.tick < 0 || !Number.isInteger(t.duration) || t.duration < 1) throw new RangeError('turn tick must be >= 0 and duration a whole number of ticks >= 1');
  const n = FACE_NORMAL[m[1] as CubeFace]; const axis = n[0] !== 0 ? 0 : n[1] !== 0 ? 1 : 2; const sign = n[axis]!;
  const signedAngle = (m[2] === '2' ? 180 : m[2] === "'" ? 90 : -90) * (m[2] === '2' ? 1 : sign);
  if ((Math.abs(signedAngle) * 5000) % (3 * t.duration) !== 0) throw new RangeError(`duration ${t.duration} ticks does not give an exact SPIN speed for ${Math.abs(signedAngle)} degrees; use a divisor of ${Math.abs(signedAngle) * 5000 / 3}`);
  const axisVec: [number, number, number] = [0, 0, 0]; axisVec[axis] = 1;
  return { layer: new Set(state.cubies.filter((c) => c.pos[axis] === sign).map((c) => c.id)), axisVec, signedAngle };
}
/** Expand a legal move list into back-to-back turns; each carries its start state and exact end state. Conflicting overlaps cannot occur by construction. */
export function cubeTurnSchedule(moves: string | readonly string[], from: CubeState = solvedCube(), ticksPerTurn = 20, startTick = 0): { move: string; tick: number; duration: number; before: CubeState; after: CubeState }[] {
  const list = typeof moves === 'string' ? moves.split(/\s+/).filter(Boolean) : moves; let s = from; let tick = startTick;
  return list.map((move) => { const before = s; s = applyMove(s, move); const r = { move, tick, duration: ticksPerTurn, before, after: s }; tick += ticksPerTurn; return r; });
}
/** Reject a supplied schedule whose turns overlap in time (two layers cannot turn at once in this family). */
export function assertTurnsDoNotOverlap(turns: readonly { move: string; tick: number; duration: number }[]): void {
  const t = [...turns].sort((x, y) => x.tick - y.tick);
  for (let i = 1; i < t.length; i++) if (t[i]!.tick < t[i - 1]!.tick + t[i - 1]!.duration) throw new RangeError(`turns ${t[i - 1]!.move}@${t[i - 1]!.tick} and ${t[i]!.move}@${t[i]!.tick} overlap`);
}
const um = (m: number): number => Math.round(m * 1_000_000);
const BODY: MaterialRecipe = MATERIALS_3D.rubber;
const stickerMaterial = (f: CubeFace): MaterialRecipe => ({ preset: 'PAINT', rgb: FACE_RGB[f], finish: [350, 0, 1000] });

/** Build the picture of a cube state. Cubie bodies are plain boxes at integer grid positions; stickers are thin plates on their current face. */
export function cubeRecipe(o: CubeOptions = {}): CubeRecipe {
  const size = o.size ?? 0.3;
  if (!Number.isFinite(size) || size < CUBE_LIMITS.sizeMin || size > CUBE_LIMITS.sizeMax) throw new RangeError(`size must be ${CUBE_LIMITS.sizeMin}..${CUBE_LIMITS.sizeMax} m, got ${size}`);
  const variant = o.variant ?? 'schematic';
  if (variant !== 'schematic' && variant !== 'rich') throw new RangeError(`unknown variant "${String(variant)}"`);
  const state = o.state ?? solvedCube();
  const bad = cubeProblems(state); if (bad.length) throw new RangeError(`invalid cube state: ${bad[0]}`);
  const pitch = size / 3;
  const body = variant === 'rich' ? pitch * 0.96 : pitch;             // rich: a visible seam between cubies
  const plate = variant === 'rich' ? pitch * 0.78 : pitch * 0.94;     // sticker edge length
  const thick = Math.max(pitch * 0.02, 1e-6) * (variant === 'rich' ? 1 : 1.5);
  const a = new Assembly(o.id ?? 'cube');
  const root = a.add('cube', 'root', 'GROUP', [], null, { at: o.at ?? [0, 0, 0] });
  const anchors: string[] = [root];
  const plan = o.turn ? planTurn(state, o.turn) : undefined;
  const group = plan ? a.add('turn', 'turn', 'GROUP', [], root, {}) : undefined;
  // AD07 multi-face turns: a SPIN is once per object, so each cubie gets one pivot group per turn it takes part in, first turn innermost.
  const chains = new Map<string, string[]>(); let after = state;
  if (o.turns) {
    if (o.turn) throw new RangeError('give `turn` or `turns`, not both');
    assertTurnsDoNotOverlap(o.turns);
    const parts = o.turns.map((t) => { const p = planTurn(after, t); after = applyMove(after, t.move); return p; });
    for (const c of state.cubies) {
      const mine = parts.flatMap((p, i) => (p.layer.has(c.id) ? [i] : []));
      if (mine.length > 5) throw new RangeError(`cubie ${c.id} takes part in ${mine.length} turns; the hierarchy limit allows 5`);
      let parent = root; const chain: string[] = [];
      for (const i of [...mine].reverse()) { parent = a.add('turn', `turn${i}_${c.id}`, 'GROUP', [], parent, {}); chain.unshift(parent); }
      chains.set(c.id, chain);
      mine.forEach((i, k) => { const t = o.turns![i]!, p = parts[i]!; a.events.push({ tick: t.tick, op: 'SPATIAL_TRACK', id: chain[k]!, track: 'SPIN', duration: t.duration, params: [...p.axisVec.map((v) => v * 1000), p.signedAngle * 5000 / (3 * t.duration)] }); });
    }
  }
  for (const c of state.cubies) {
    const id = a.add(`${c.kind}:${c.id}`, c.id, 'BOX', [um(body), um(body), um(body)], chains.get(c.id)?.[0] ?? (plan?.layer.has(c.id) ? group! : root), { at: [c.pos[0] * pitch, c.pos[1] * pitch, c.pos[2] * pitch] }, BODY);
    for (const s of c.stickers) {
      const axis = s.normal.findIndex((v) => v !== 0); const sgn = s.normal[axis]!;
      const dims: [number, number, number] = [plate, plate, plate]; dims[axis] = thick;
      const at: [number, number, number] = [0, 0, 0]; at[axis] = sgn * (body / 2 + thick / 2);
      a.add(`sticker:${s.id}`, s.id, 'BOX', dims.map(um), id, { at }, stickerMaterial(s.homeFace));
    }
  }
  const prefix = `${o.id ?? 'cube'}_`;
  const turned = plan && o.turn ? (() => {
    const rpmMilli = plan.signedAngle * 5000 / (3 * o.turn.duration);
    a.events.push({ tick: o.turn.tick, op: 'SPATIAL_TRACK', id: group!, track: 'SPIN', duration: o.turn.duration, params: [...plan.axisVec.map((v) => v * 1000), rpmMilli] });
    return { state: applyMove(state, o.turn.move), layer: [...plan.layer].map((i) => prefix + i).sort(), group: group!, angleDeg: plan.signedAngle };
  })() : undefined;
  const cubieIds = state.cubies.map((c) => prefix + c.id).sort();
  const stickerIds = state.cubies.flatMap((c) => c.stickers.map((s) => prefix + s.id)).sort();
  const triangles = (1 + cubieIds.length + stickerIds.length) * 12 - 12; // GROUP draws nothing; every other object is a 12-triangle BOX
  return { ...a.done(), semantics: { cubies: cubieIds, stickers: stickerIds, anchors: [...anchors, ...cubieIds].sort() }, triangles,
    physical: { edgeM: size, cubieM: pitch }, ...(turned ? { turned } : {}), ...(o.turns ? { finalState: after } : {}) };
}

/** Variant replacement is allowed only when ids and anchors are identical; otherwise rejected (never silently remapped). */
export function assertVariantCompatible(a: CubeRecipe, b: CubeRecipe): void {
  for (const k of ['cubies', 'stickers', 'anchors'] as const) {
    const x = a.semantics[k], y = b.semantics[k];
    if (x.length !== y.length || x.some((v, i) => v !== y[i])) throw new RangeError(`variants are not interchangeable: ${k} differ`);
  }
}
export { faceOfNormal as faceOfCubeNormal, AX as CUBE_AXIS_INDEX };

/* ------------------------------------------------------------------------------------------------ I05 additions (ADR 0088) */
/** The move that undoes `move` (R -> R', R' -> R, R2 -> R2). */
export function invertMove(move: string): string {
  const m = /^([UDLRFB])(['2]?)$/.exec(move); if (!m) throw new RangeError(`unknown move "${move}"`);
  return m[2] === '2' ? move : m[2] === "'" ? m[1]! : `${m[1]}'`;
}
/** Inverse sequence: reversed order, each move inverted. */
export const invertMoves = (moves: string | readonly string[]): string[] =>
  (typeof moves === 'string' ? moves.split(/\s+/).filter(Boolean) : [...moves]).reverse().map(invertMove);
/**
 * Verified solve of a KNOWN scramble: applies `scramble` to the solved cube, then the inverse sequence, and requires the solved state.
 * This is not a solver; it proves a supplied move sequence and its inverse, which is all the family claims.
 */
export function verifyScrambleInverse(scramble: string | readonly string[]): { scrambled: CubeState; solved: boolean; solution: string[] } {
  const scrambled = applyMoves(solvedCube(), scramble); const solution = invertMoves(scramble);
  return { scrambled, solved: isSolved(applyMoves(scrambled, solution)), solution };
}
/**
 * Grasp anchors and action preconditions for a turn, for the articulated team (B) and the coordinator (I11). `rotating` is the layer that
 * turns (move the grasp WITH it between `tick` and `tick + duration`), `stationary` is everything else (never grasp it during the turn).
 * Face-centre anchors are the cubies at +-1 on one axis and 0 on the others. Ids follow the recipe: `<prefix>_<cubie>`.
 */
export function cubeGraspAnchors(state: CubeState, move: string, prefix = 'cube'): {
  move: string; faceCentre: string; rotating: string[]; stationary: string[]; axis: Axis3; signedAngleDeg: number;
  preconditions: { kind: 'has-part'; partId: string }[]; boundaryState: { before: CubeState; after: CubeState };
} {
  const p = planTurn(state, { move, tick: 0, duration: 20 });
  const rotating = state.cubies.filter((c) => p.layer.has(c.id)).map((c) => `${prefix}_${c.id}`).sort();
  const stationary = state.cubies.filter((c) => !p.layer.has(c.id)).map((c) => `${prefix}_${c.id}`).sort();
  const f = FACE_NORMAL[move[0] as CubeFace]; const centre = state.cubies.find((c) => c.kind === 'centre' && c.pos.every((v, i) => v === f[i]!));
  if (!centre) throw new RangeError('cube state has no centre cubie on that face');
  return { move, faceCentre: `${prefix}_${centre.id}`, rotating, stationary, axis: p.axisVec, signedAngleDeg: p.signedAngle,
    preconditions: [{ kind: 'has-part', partId: `${prefix}_${centre.id}` }], boundaryState: { before: state, after: applyMove(state, move) } };
}
