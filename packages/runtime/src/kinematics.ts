/**
 * H2 — Bounded kinematic primitives.
 *
 * Closed-form pure functions for joint chains, linkages, gear ratios, crank-slider
 * geometry and bounded two-link IK. All inputs and outputs use the H3 milli unit
 * convention (`length-mm`, `angle-tenths`, `time-ms`) so a lesson parameter in that
 * convention can round-trip through these primitives without rescaling. A singular,
 * degenerate or unreachable configuration raises `KinematicError` with a readable
 * message; the primitives never return NaN.
 *
 * Non-goals, same shape as H1:
 *   - No author-written expressions here. The 14-op AST is untouched.
 *   - No new opcode, section, style flag, palette or golden.
 *   - No runtime wire integration in this slice. Each primitive is callable from
 *     `simulation.ts` once the owner approves the wire shape (new SimTemplate ids,
 *     capability `rig1-mechanism`, ADR 0047). The migration path is documented in
 *     `docs/9plus/H2-joint-chains.md`.
 *
 * Why closed-form: for every linkage the handoff names, a closed-form solution exists.
 *   - Hinge and slider joints are direct 2D isometries.
 *   - A gear train composes ratios (one multiplication per gear, exact over a full
 *     revolution for integer tooth counts).
 *   - Crank-slider has a one-line law-of-cosines answer for the slider's position.
 *   - Two-link IK is a two-line law-of-cosines inverse, with a reachability guard.
 * So the whole module is O(chain length) per sample and bounded by `MAX_LINKS` (a
 * safety cap; a lesson has no business running a 32-link chain).
 *
 * How the renderer uses this: the plan builds a transform for each joint and the
 * renderer composes them the way it already composes group transforms. Drawing and
 * hit-mapping take the same world transform via `getScreenCTM()`, so a dragged
 * handle and the drawn handle agree exactly (ADR 0032 and plan.ts). This module
 * returns transforms; it does not touch the DOM.
 */

/** A rigid 2D frame: rotation (radians) and a translation, no scale. */
export interface RigidFrame { rotRad: number; tx: number; ty: number }

export const IDENTITY_FRAME: RigidFrame = Object.freeze({ rotRad: 0, tx: 0, ty: 0 });

/** Hard cap on the length of any chain this module composes. A longer chain is rejected. */
export const MAX_LINKS = 32;

export class KinematicError extends Error {
  constructor(message: string) { super(message); this.name = 'KinematicError'; }
}

const finite = (v: number, label: string): number => {
  if (!Number.isFinite(v) || Math.abs(v) > 1e9) throw new KinematicError(`${label} must be finite within ±1e9`);
  return v;
};
const positive = (v: number, label: string): number => {
  finite(v, label);
  if (v < 1e-9) throw new KinematicError(`${label} must be positive and at least 1e-9`);
  return v;
};

/* -------------------------------------------------------- transform algebra */

function frameChecked(f: RigidFrame): RigidFrame {
  finite(f.rotRad, 'rotation'); finite(f.tx, 'translation x'); finite(f.ty, 'translation y');
  return f;
}

/** Compose parent ∘ child: parent is the outer frame, child the inner. */
export function compose(parent: RigidFrame, child: RigidFrame): RigidFrame {
  frameChecked(parent); frameChecked(child);
  const c = Math.cos(parent.rotRad), s = Math.sin(parent.rotRad);
  return frameChecked({
    rotRad: parent.rotRad + child.rotRad,
    tx: parent.tx + c * child.tx - s * child.ty,
    ty: parent.ty + s * child.tx + c * child.ty,
  });
}

/** Apply a frame to a point. */
export function apply(frame: RigidFrame, point: { x: number; y: number }): { x: number; y: number } {
  frameChecked(frame); finite(point.x, 'point x'); finite(point.y, 'point y');
  const c = Math.cos(frame.rotRad), s = Math.sin(frame.rotRad);
  return { x: finite(frame.tx + c * point.x - s * point.y, 'result x'), y: finite(frame.ty + s * point.x + c * point.y, 'result y') };
}

/* -------------------------------------------------------------- joints */

/**
 * Revolute (hinge) joint: rotation of `angleTenths` tenths-of-a-degree about a pivot
 * `(pivotXMilli, pivotYMilli)` expressed in the parent frame.
 */
export function hinge(pivotXMilli: number, pivotYMilli: number, angleTenths: number): RigidFrame {
  finite(pivotXMilli, 'pivotX'); finite(pivotYMilli, 'pivotY'); finite(angleTenths, 'angle');
  const rot = (angleTenths / 10) * (Math.PI / 180);
  const c = Math.cos(rot), s = Math.sin(rot);
  // Rotation about (px, py): translate(-px,-py), rotate, translate(+px,+py).
  return frameChecked({
    rotRad: rot,
    tx: pivotXMilli - c * pivotXMilli + s * pivotYMilli,
    ty: pivotYMilli - s * pivotXMilli - c * pivotYMilli,
  });
}

/**
 * Prismatic (slider) joint: translation by `distanceMilli` along a direction given in
 * `directionTenths` tenths of a degree, parent frame.
 */
export function slider(distanceMilli: number, directionTenths: number): RigidFrame {
  finite(distanceMilli, 'distance'); finite(directionTenths, 'direction');
  const theta = (directionTenths / 10) * (Math.PI / 180);
  return { rotRad: 0, tx: Math.cos(theta) * distanceMilli, ty: Math.sin(theta) * distanceMilli };
}

/**
 * Rigid link: a fixed-length segment from the joint origin to the next joint's origin,
 * oriented along +x of the current frame. Composing `hinge(...) ∘ rigidLink(L)` places
 * the next joint at the tip of a swinging arm.
 */
export function rigidLink(lengthMilli: number): RigidFrame {
  positive(lengthMilli, 'length');
  return { rotRad: 0, tx: lengthMilli, ty: 0 };
}

/**
 * Compose a chain of frames. Returns the single frame that maps a point in the last
 * link's local coordinates into the root (world) frame.
 */
export function composeChain(frames: readonly RigidFrame[]): RigidFrame {
  if (frames.length > MAX_LINKS) throw new KinematicError(`chain of ${frames.length} exceeds MAX_LINKS (${MAX_LINKS})`);
  let out = IDENTITY_FRAME;
  for (const f of frames) out = compose(out, f);
  return out;
}

/* --------------------------------------------------------------- gear train */

/**
 * The output angle of a gear train in tenths of a degree, given the driving gear's
 * angle and a list of alternating tooth counts. A gear ratio `n_in / n_out` relates
 * angular velocities; successive external gears alternate sign (an external pair
 * meshes with opposite senses of rotation). Internal gears preserve sign.
 *
 * The sign convention: `signs[i]` is +1 for an internal mesh and -1 for the external
 * default; if omitted the default is all external (common case for a spur gear train).
 *
 * Exactness: for integer tooth counts the product of ratios is a ratio of integers,
 * so the output phase per full driving revolution is exact in rational arithmetic.
 * In floating point it is exact to IEEE-754 roundoff (one ulp per ratio).
 */
export function gearTrain(
  driverAngleTenths: number,
  teeth: readonly number[],
  signs?: readonly (1 | -1)[],
): number {
  finite(driverAngleTenths, 'driverAngle');
  if (teeth.length < 2 || teeth.length % 2 !== 0) throw new KinematicError('teeth list must be an even number of counts (driver, driven, driver, driven, …)');
  if (teeth.length / 2 > MAX_LINKS) throw new KinematicError(`${teeth.length / 2} gear pairs exceeds MAX_LINKS`);
  if (signs && signs.length !== teeth.length / 2) throw new KinematicError('signs must have one entry per gear pair');
  let ratio = 1;
  let sign = 1;
  for (let i = 0; i < teeth.length; i += 2) {
    const driver = teeth[i]!;
    const driven = teeth[i + 1]!;
    if (!Number.isSafeInteger(driver) || !Number.isSafeInteger(driven) || driver <= 0 || driven <= 0 || driver > 1e6 || driven > 1e6) {
      throw new KinematicError('tooth counts must be positive integers');
    }
    ratio = finite(ratio * (driver / driven), 'gear ratio');
    const meshSign = signs?.[i / 2] ?? -1;
    if (meshSign !== 1 && meshSign !== -1) throw new KinematicError('mesh sign must be +1 or -1');
    sign *= meshSign;
  }
  return finite(sign * ratio * driverAngleTenths, 'gear output angle');
}

/* ----------------------------------------------------------- crank-slider */

/**
 * Crank-slider: a crank of length `crankMilli` turns at `crankAngleTenths`; its tip
 * drives one end of a connecting rod of length `rodMilli`. The other end of the rod
 * is a slider constrained to the x axis. Return the slider's x position in milli
 * units.
 *
 * Geometry (ADR 0005 milli convention, screen y down):
 *   crank_tip = (crank * cos θ, crank * sin θ)
 *   slider_x  = crank * cos θ + sqrt(rod² − (crank * sin θ)²)
 *
 * The invariant `|slider_x - crank_tip_x|² + crank_tip_y² = rod²` must hold within
 * floating-point epsilon for any θ. Enforced by the acceptance test to 1e-6.
 *
 * The chosen full-rotation branch requires rod > crank. Equality has toggle
 * singularities; rod < crank admits only some angles and is outside this model.
 */
export function crankSliderX(crankMilli: number, rodMilli: number, crankAngleTenths: number): number {
  positive(crankMilli, 'crank length'); positive(rodMilli, 'rod length'); finite(crankAngleTenths, 'crank angle');
  if (rodMilli <= crankMilli) throw new KinematicError('rod length must be strictly greater than crank length');
  const theta = (crankAngleTenths / 10) * (Math.PI / 180);
  const cx = crankMilli * Math.cos(theta);
  const cy = crankMilli * Math.sin(theta);
  const inside = (rodMilli - Math.abs(cy)) * (rodMilli + Math.abs(cy));
  if (inside < 0) throw new KinematicError('crank-slider geometry is unreachable (should not happen with rod > crank)');
  return finite(cx + Math.sqrt(inside), 'slider position');
}

/** Position of the crank tip in world space, for drawing the rod line. */
export function crankTip(crankMilli: number, crankAngleTenths: number): { x: number; y: number } {
  positive(crankMilli, 'crank length'); finite(crankAngleTenths, 'crank angle');
  const theta = (crankAngleTenths / 10) * (Math.PI / 180);
  return { x: crankMilli * Math.cos(theta), y: crankMilli * Math.sin(theta) };
}

/* ------------------------------------------------------------------ 2-link IK */

export interface TwoLinkSolution {
  /** Angle of the first (shoulder) link in tenths of a degree, from +x of the base frame. */
  thetaATenths: number;
  /** Angle of the second (elbow) link in tenths of a degree, relative to the first link. */
  thetaBTenths: number;
}

/**
 * Two-link inverse kinematics in the plane. Given target `(xMilli, yMilli)` relative
 * to the shoulder joint and the two link lengths, return the joint angles that place
 * the elbow-to-end tip at the target. `branch` selects elbow-up (−1) or elbow-down
 * (+1); the other sign is the mirror solution.
 *
 * Reachability: `distance` between the shoulder and the target must satisfy
 * `|L1 − L2| ≤ distance ≤ L1 + L2`. Outside that range the mechanism cannot reach the
 * point and we raise a readable `KinematicError`. At the boundary (singular) we
 * return the folded or fully extended solution; we never return NaN.
 */
export function twoLinkIK(
  xMilli: number, yMilli: number,
  l1Milli: number, l2Milli: number,
  branch: 1 | -1 = -1,
): TwoLinkSolution {
  finite(xMilli, 'x'); finite(yMilli, 'y');
  positive(l1Milli, 'l1'); positive(l2Milli, 'l2');
  if (branch !== 1 && branch !== -1) throw new KinematicError('branch must be +1 or -1');
  if (Math.min(l1Milli, l2Milli) < 1e-9 * Math.max(l1Milli, l2Milli)) throw new KinematicError('link length ratio exceeds numerical precision budget');
  const distance = Math.hypot(xMilli, yMilli);
  const outerReach = l1Milli + l2Milli;
  const innerReach = Math.abs(l1Milli - l2Milli);
  const epsilon = 64 * Number.EPSILON * outerReach;
  if (distance > outerReach + epsilon) throw new KinematicError(`target out of reach: distance ${distance.toFixed(3)} > arm max ${outerReach}`);
  if (distance < innerReach - epsilon) throw new KinematicError(`target inside the dead zone: distance ${distance.toFixed(3)} < arm min ${innerReach}`);
  // Law of cosines for the elbow angle; clamp to [-1, 1] so a near-singular distance
  // does not slip past ±1 through rounding and acos never returns NaN.
  const cosB = (distance * distance - l1Milli * l1Milli - l2Milli * l2Milli) / (2 * l1Milli * l2Milli);
  const clampedB = Math.max(-1, Math.min(1, cosB));
  const b = Math.acos(clampedB) * branch;
  const a = distance === 0 ? 0 : Math.atan2(yMilli, xMilli) - Math.atan2(l2Milli * Math.sin(b), l1Milli + l2Milli * Math.cos(b));
  // Keep continuous tenths-of-degree values. Quantizing each joint by 0.1° can
  // introduce millimetres of end-effector error on long links; quantize only in an adapter.
  const toTenths = (r: number) => finite(r * (180 / Math.PI) * 10, 'joint angle');
  return { thetaATenths: toTenths(a), thetaBTenths: toTenths(b) };
}

/* ---------------------------------------------- template id reservations */

/** Candidate SimTemplate ids for the mechanism templates; held for the H2 wire ADR. */
export const MECHANISM_TEMPLATE_IDS = Object.freeze({
  JOINT_CHAIN: 11,
  GEAR_TRAIN: 12,
  CRANK_SLIDER: 13,
  TWO_LINK_IK: 14,
});
