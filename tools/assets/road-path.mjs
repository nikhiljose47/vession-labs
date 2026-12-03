// The road's centre line, shared by the scenery generator and the lesson that drives along it.
// Straight to z = -15 m, then an S: out to +14 m and back towards +6 m.
const smooth = (a, b, z) => { const t = Math.min(1, Math.max(0, (z - a) / (b - a))); return t * t * (3 - 2 * t); };
const xAt = (z) => 14 * smooth(-15, 35, z) - 8 * smooth(35, 85, z);

/** Position across (x) and heading (radians, from +Z towards +X) of the centre line at z metres. */
export function roadPoint(z) {
  const h = 0.05;
  return { x: xAt(z), heading: Math.atan2(xAt(z + h) - xAt(z - h), 2 * h) };
}
