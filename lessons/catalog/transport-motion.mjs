// Reusable authoring recipes for trains and aircraft (CF02.5 F025H). Both turn one speed profile along one continuous path
// into ordinary Pure 3D MOVE/ROTATE tracks, so seek and replay need no state. Road vehicles use `vehicle-motion.mjs`.
// Illustrative kinematics only: no rail dynamics, aerodynamics or validated flight model. Metres, seconds, +Y up, +Z forward.
//
// Rig expected from the caller (all `GROUP`s; models hang under them):
//   train:    per car `body`, `bogies` [front, rear] at root, and `spins` (wheel-set groups) as children of their bogie.
//   aircraft: `root` > `pitch` > `roll` (the airframe), and `spins` (wheel groups) under `roll`.
import { speedProfile } from './vehicle-motion.mjs';

export { speedProfile };

const UM = 1_000_000;
const TENTHS = 1800 / Math.PI;
const um = (v) => v.map((c) => Math.round(c * UM));

/** Arc-length lookup over any continuous curve u in [0, 1] -> [x, y, z]. Outside the ends it continues straight. */
export function arcPath(curve, samples = 4000) {
  const points = [curve(0)], lengths = [0];
  for (let i = 1; i <= samples; i++) {
    points.push(curve(i / samples));
    lengths.push(lengths[i - 1] + Math.hypot(...points[i].map((v, k) => v - points[i - 1][k])));
  }
  const length = lengths[samples];
  const at = (s) => {
    let lo = 0, hi = samples - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lengths[mid] <= s) lo = mid; else hi = mid - 1; }
    const u = (s - lengths[lo]) / (lengths[lo + 1] - lengths[lo] || 1);
    return points[lo].map((v, k) => v + (points[lo + 1][k] - v) * u);
  };
  return { length, at };
}

/** The demo line: straight along +Z past a station, then a 75 m radius curve towards +X. Shared by scenery and motion. */
export const stationTrack = () => arcPath((u) => {
  const s = u * 200 - 10; // z is -95 at s = 0
  if (s < 105) return [0, 0, s - 95];
  const a = (s - 105) / 75;
  return [75 - 75 * Math.cos(a), 0, 10 + 75 * Math.sin(a)];
});

/** Height of the demo road at z metres: up a gentle crest (about 8 % at most) and down again. Shared by scenery and motion. */
export const hillHeight = (z) => {
  const ease = (a, b) => { const t = Math.min(1, Math.max(0, (z - a) / (b - a))); return t * t * (3 - 2 * t); };
  return 1.8 * (ease(-55, -20, z) - ease(15, 60, z));
};

/** Heading from +Z towards +X, kept continuous with `last` so a linear key never spins the long way round. */
const heading = (dx, dz, last) => {
  const a = Math.atan2(dx, dz);
  return last === undefined ? a : a + Math.round((last - a) / (2 * Math.PI)) * 2 * Math.PI;
};

/**
 * Fewest linear keys that stay within `tolerance` (wire units) of the per-tick samples, so a long run fits the 512-track
 * scene budget. `samples[i]` is the value at tick `i`; each track ends on a sample.
 */
function keys(events, id, track, samples, tolerance) {
  const fits = (a, b) => {
    for (let i = a + 1; i < b; i++) {
      const u = (i - a) / (b - a);
      if (samples[i].some((v, k) => Math.abs(v - (samples[a][k] + (samples[b][k] - samples[a][k]) * u)) > tolerance)) return false;
    }
    return true;
  };
  for (let a = 0, b; a < samples.length - 1; a = b) {
    b = a + 1;
    while (b + 1 < samples.length && fits(a, b + 1)) b++;
    if (samples[b].some((v, k) => v !== samples[a][k])) events.push({ tick: a, op: 'SPATIAL_TRACK', id, track, duration: b - a, params: samples[b] });
  }
}

/**
 * A coupled train on a track. `cars` is front to back: { body, bogies: [front, rear], spins: [[...], [...]], length, spacing };
 * `length` is over the couplers' faces and `spacing` is between bogie centres.
 * Each bogie sits on the track by arc length; a car body spans the chord between its two bogies, so it stays tangent to
 * curves and cars keep their spacing. `startMetres` is where the leading bogie begins.
 */
export function trainTracks({ cars, path, profile, startMetres, coupling, wheelRadius, railHeight = 0, endTick, tolerance = { move: 60_000, turn: 10, spin: 80 } }) {
  // Distance of each car's centre behind the leading bogie.
  const behind = [cars[0].spacing / 2];
  for (let i = 1; i < cars.length; i++) behind.push(behind[i - 1] + (cars[i - 1].length + cars[i].length) / 2 + coupling);
  const need = behind[cars.length - 1] + cars[cars.length - 1].spacing / 2;
  if (startMetres < need) throw new Error(`startMetres must be at least ${need.toFixed(1)} so the whole train is on the track`);
  const events = [], initial = {}, series = new Map();
  const add = (id, track, value) => { const k = `${id}\0${track}`; if (!series.has(k)) series.set(k, { id, track, values: [] }); series.get(k).values.push(value); };
  const last = {}, gaps = [];
  const spinIds = new Set(cars.flatMap((c) => c.spins.flat()));
  const pose = (id, position, a) => {
    add(id, 'MOVE', um(position)); add(id, 'ROTATE', [0, Math.round(a * TENTHS), 0]);
    initial[id] ??= { position, headingDegrees: (a * 180) / Math.PI };
  };
  for (let tick = 0; tick <= endTick; tick++) {
    const travelled = profile.distance(tick / 10), head = startMetres + travelled;
    const ends = [];
    cars.forEach((car, i) => {
      const s = [head - behind[i] + car.spacing / 2, head - behind[i] - car.spacing / 2];
      const p = s.map((v) => path.at(v));
      p.forEach((q, b) => {
        const t = path.at(s[b] + 0.5), u = path.at(s[b] - 0.5);
        const a = (last[car.bogies[b]] = heading(t[0] - u[0], t[2] - u[2], last[car.bogies[b]]));
        pose(car.bogies[b], [q[0], q[1] + railHeight, q[2]], a);
        for (const spin of car.spins[b]) add(spin, 'ROTATE', [Math.round((travelled / wheelRadius) * TENTHS), 0, 0]);
      });
      const a = (last[car.body] = heading(p[0][0] - p[1][0], p[0][2] - p[1][2], last[car.body]));
      const centre = p[0].map((v, k) => (v + p[1][k]) / 2);
      pose(car.body, [centre[0], centre[1] + railHeight, centre[2]], a);
      const half = car.length / 2;
      ends.push([[centre[0] + Math.sin(a) * half, centre[2] + Math.cos(a) * half], [centre[0] - Math.sin(a) * half, centre[2] - Math.cos(a) * half]]);
    });
    for (let i = 1; i < ends.length; i++) gaps.push(Math.hypot(ends[i - 1][1][0] - ends[i][0][0], ends[i - 1][1][1] - ends[i][0][1]));
  }
  for (const { id, track, values } of series.values()) keys(events, id, track, values, track === 'MOVE' ? tolerance.move : spinIds.has(id) ? tolerance.spin : tolerance.turn);
  return { events, initial, metrics: { tracks: events.length, metres: profile.distance(endTick / 10), couplingGapMin: Math.min(...gaps), couplingGapMax: Math.max(...gaps) } };
}

/**
 * An aircraft along a flown path whose y is height above the runway (0 on the ground). Pitch follows the climb angle plus a
 * flare near the ground, bank follows the turn at the current speed (coordinated turn), and the wheels turn only while on
 * the runway. Angles are limited and smoothed over `smoothSeconds`, so phase changes have no jumps.
 */
export function flightTracks({ root, pitch, roll, spins = [], path, profile, startMetres = 0, wheelRadius, gearHeight, endTick, smoothSeconds = 1.5, tolerance = { move: 60_000, turn: 10, spin: 80 } }) {
  const g = 9.81, limit = (v, m) => Math.max(-m, Math.min(m, v));
  const moves = [], headings = [], rawPitch = [], rawRoll = [], wheels = [];
  let last, ground = 0, travelled = 0;
  for (let tick = 0; tick <= endTick; tick++) {
    const t = tick / 10, d = profile.distance(t), s = startMetres + d, v = profile.speed(t);
    const p = path.at(s), ahead = path.at(s + 2), behind = path.at(s - 2);
    const a = (last = heading(ahead[0] - behind[0], ahead[2] - behind[2], last));
    const next = heading(path.at(s + 12)[0] - path.at(s + 8)[0], path.at(s + 12)[2] - path.at(s + 8)[2], a);
    const climb = Math.atan2(ahead[1] - behind[1], Math.hypot(ahead[0] - behind[0], ahead[2] - behind[2]));
    const onGround = p[1] < 0.05;
    // Nose up is a negative turn about X; a left turn (heading increasing) banks with a negative turn about Z.
    // On a final approach close to the runway the nose is held a little up (the flare).
    const flare = !onGround && climb < 0 && p[1] < 12 ? (1 - p[1] / 12) * 0.09 : 0;
    rawPitch.push(-limit(climb + flare, 0.26));
    rawRoll.push(onGround ? 0 : -limit(Math.atan((v * v * ((next - a) / 10)) / g), 0.52));
    if (onGround) ground += d - travelled;
    travelled = d;
    wheels.push([Math.round((ground / wheelRadius) * TENTHS), 0, 0]);
    moves.push(um([p[0], p[1] + gearHeight, p[2]]));
    headings.push([0, Math.round(a * TENTHS), 0]);
  }
  const half = Math.round(smoothSeconds * 5);
  const smooth = (values) => values.map((_, i) => {
    const part = values.slice(Math.max(0, i - half), i + half + 1);
    return part.reduce((a, b) => a + b, 0) / part.length;
  });
  const pitches = smooth(rawPitch).map((a) => [Math.round(a * TENTHS), 0, 0]);
  const rolls = smooth(rawRoll).map((a) => [0, 0, Math.round(a * TENTHS)]);
  const events = [];
  keys(events, root, 'MOVE', moves, tolerance.move);
  keys(events, root, 'ROTATE', headings, tolerance.turn);
  keys(events, pitch, 'ROTATE', pitches, tolerance.turn);
  keys(events, roll, 'ROTATE', rolls, tolerance.turn);
  for (const spin of spins) keys(events, spin, 'ROTATE', wheels, tolerance.spin);
  const airborne = moves.map((m) => m[1] / UM - gearHeight >= 0.05);
  const step = (list, k) => Math.max(...list.slice(1).map((v, i) => Math.abs(v[k] - list[i][k]))) / 10;
  return {
    events,
    initial: { position: moves[0].map((c) => c / UM), headingDegrees: headings[0][1] / 10 },
    metrics: {
      tracks: events.length, metres: travelled,
      liftOffSeconds: airborne.indexOf(true) < 0 ? null : airborne.indexOf(true) / 10,
      touchDownSeconds: airborne.lastIndexOf(true) < 0 ? null : (airborne.lastIndexOf(true) + 1) / 10,
      maxPitchDegreesPerTick: step(pitches, 0), maxRollDegreesPerTick: step(rolls, 2),
    },
  };
}
