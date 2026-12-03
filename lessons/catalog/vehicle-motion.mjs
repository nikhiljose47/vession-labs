// Reusable authoring helper: turn a speed profile along a path into Pure 3D tracks. Position, heading, wheel angle
// (distance / radius), steering and body pitch/roll all come from the one profile, so they cannot disagree.
// This is an illustrative kinematic model (no tyre slip, spring or load simulation).
const UM = 1_000_000;
const TENTHS = 1800 / Math.PI;

/** Piecewise-linear speed profile [[seconds, m/s], ...] -> { speed(t), accel(t), distance(t) }. */
export function speedProfile(points) {
  const segment = (t) => {
    let i = 0;
    while (i < points.length - 2 && t >= points[i + 1][0]) i++;
    return [points[i], points[i + 1]];
  };
  const speed = (t) => {
    const [[t0, v0], [t1, v1]] = segment(t);
    return v0 + (v1 - v0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  };
  const accel = (t) => { const [[t0, v0], [t1, v1]] = segment(t); return t < t0 || t > t1 ? 0 : (v1 - v0) / (t1 - t0); };
  const distance = (t) => { let s = 0; const h = 0.02; for (let u = 0; u < t - 1e-9; u += h) s += speed(u + h / 2) * Math.min(h, t - u); return s; };
  return { speed, accel, distance };
}

/** Walk a path z -> {x, heading} by arc length, starting at z0 in the lane `offset` metres left of the centre line. */
export function pathByDistance(point, z0, offset = 0) {
  return (s) => {
    let z = z0;
    for (let d = 0; d < s; d += 0.05) z += 0.05 * Math.cos(point(z).heading);
    const { x, heading } = point(z);
    return { x: x + Math.cos(heading) * offset, z: z - Math.sin(heading) * offset, heading };
  };
}

/**
 * Tracks for a car whose objects are: `car` (root), `chassis` (sprung parts), `spins` (wheel spin groups) and `steers`
 * (front hub groups). Keys every `step` ticks; values between keys are linear.
 */
export function driveTracks({ ids, path, profile, wheelRadius, wheelbase, endTick, step = 5 }) {
  const events = [];
  const track = (tick, id, kind, duration, params) => events.push({ tick, op: 'SPATIAL_TRACK', id, track: kind, duration, params });
  for (let tick = 0; tick < endTick; tick += step) {
    const duration = Math.min(step, endTick - tick);
    const t = (tick + duration) / 10;
    const s = profile.distance(t), at = path(s);
    const ahead = path(s + wheelbase);
    const turn = (ahead.heading - at.heading) / wheelbase; // curvature, 1/m
    track(tick, ids.car, 'MOVE', duration, [Math.round(at.x * UM), 0, Math.round(at.z * UM)]);
    track(tick, ids.car, 'ROTATE', duration, [0, Math.round(at.heading * TENTHS), 0]);
    for (const spin of ids.spins) track(tick, spin, 'ROTATE', duration, [Math.round((s / wheelRadius) * TENTHS), 0, 0]);
    for (const steer of ids.steers) track(tick, steer, 'ROTATE', duration, [0, Math.round(Math.atan(turn * wheelbase) * TENTHS), 0]);
    // Nose rises under acceleration and dips under braking; the body leans out of a bend. Gains are illustrative.
    const pitch = -profile.accel(t - 0.05) * 0.0045;
    const roll = Math.max(-0.035, Math.min(0.035, profile.speed(t) ** 2 * turn * 0.006));
    track(tick, ids.chassis, 'ROTATE', duration, [Math.round(pitch * TENTHS), 0, Math.round(roll * TENTHS)]);
  }
  return events;
}
