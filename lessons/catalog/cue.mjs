// Authoring-time teaching pointer. Emits only existing native events; no new opcode, no runtime matching
// (the author names the exact object id). Never shipped.
//
//   mode 'arrow' (default): an arrow whose END is ANCHORed to the part. The runtime solves anchors against
//                animated geometry, so the arrow follows a moving or rotating part.
//   mode 'hand': a small vector hand whose fingertip rests just below the part, ANCHORed so it follows it.
//                The hand always points up (it is not rotated).
//   route 'elbow' (arrow only): an L-shaped leader, horizontal then vertical, for a STATIONARY target. Pass
//                `staticPoint: [x, y]`; the bend is computed here, so it does not follow a moving part.
// Each cue fades in, optionally HIGHLIGHTs the part, and is hidden with SET_VISIBLE when the explanation ends.
//   import { teachingCue } from './cue.mjs';
//   events.push(...teachingCue({ id: 'c1', target: 'wheel-front-hub', from: [420, 260], tick: 20 }));
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const int = (n, lo, hi, name) => {
  if (!Number.isInteger(n) || n < lo || n > hi) throw new RangeError(`${name} must be an integer ${lo}..${hi}`);
};

// Hand outline, fingertip at (0,0); commands as [op, ...coords].
const HAND = [[0, -4, 4], [2, -4, 0, 0, 0], [2, 4, 0, 4, 4], [1, 4, 16], [1, 10, 16], [2, 14, 16, 14, 20], [1, 14, 34], [2, 14, 40, 8, 40],
  [1, -6, 40], [2, -12, 40, -12, 34], [1, -12, 22], [2, -12, 18, -8, 18], [1, -4, 18], [4]];
/** Mean of the command end points: the same point the runtime uses to place an anchored path (its centroid). Checked visually. */
function handCentroid() {
  const pts = HAND.filter((c) => c.length >= 3).map((c) => [c.at(-2), c.at(-1)]);
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

export function teachingCue({ id, target, from, tick, mode = 'arrow', route = 'straight', staticPoint, revealTicks = 5, holdTicks = 24,
  highlightTarget = true, highlightColor = 'black', headSize = 14, width = 3, layer = 20, offset = [0, 0], gap = [0, 14] }) {
  if (!SLUG.test(id) || !SLUG.test(target)) throw new RangeError('id and target must be slugs');
  int(tick, 0, 8999, 'tick'); int(revealTicks, 1, 20, 'revealTicks'); int(holdTicks, 1, 600, 'holdTicks');
  const end = tick + revealTicks + holdTicks;
  const ev = [];
  const ids = [];
  if (mode === 'hand') {
    const [cx, cy] = handCentroid();
    ids.push(id);
    ev.push({ tick, op: 'ADD', id, kind: 'path', geom: [HAND], layer, style: { fill: 'white', width: 2 } },
      { tick, op: 'ANCHOR', id, property: 1, anchor: [target, 1, 0, Math.round(gap[0] + cx), Math.round(gap[1] + cy)] });
  } else if (route === 'elbow') {
    if (!Array.isArray(staticPoint) || staticPoint.length !== 2 || !staticPoint.every(Number.isFinite)) throw new RangeError('elbow needs staticPoint [x, y]');
    if (!Array.isArray(from) || from.length !== 2 || !from.every(Number.isFinite)) throw new RangeError('from must be [x, y]');
    const [fx, fy] = from.map(Math.round);
    const [tx, ty] = staticPoint.map(Math.round);
    ids.push(id, `${id}-b`);
    ev.push({ tick, op: 'ADD', id, kind: 'line', geom: [fx, fy, tx, fy], layer, style: { width } },
      { tick, op: 'ADD', id: `${id}-b`, kind: 'arrow', geom: [tx, fy, tx, ty, headSize], layer, style: { width } });
  } else {
    if (!Array.isArray(from) || from.length !== 2 || !from.every(Number.isFinite)) throw new RangeError('from must be [x, y]');
    const [fx, fy] = from.map(Math.round);
    ids.push(id);
    ev.push({ tick, op: 'ADD', id, kind: 'arrow', geom: [fx, fy, fx, fy, headSize], layer, style: { width } },
      // The end is pinned to the target's centre (kind 1); the offset keeps the head just off the part.
      { tick, op: 'ANCHOR', id, property: 3, anchor: [target, 1, 0, offset[0], offset[1]] });
  }
  for (const i of ids) ev.push({ tick, op: 'REVEAL', id: i, duration: revealTicks, mode: 2 });
  if (highlightTarget) ev.push({ tick: tick + revealTicks, op: 'HIGHLIGHT', id: target, color: highlightColor, width: 6, duration: holdTicks });
  // Hide (not delete) so the id stays valid; a scene change clears the board and removes the cue.
  for (const i of ids) ev.push({ tick: end, op: 'SET_VISIBLE', id: i, visible: false });
  return ev;
}
