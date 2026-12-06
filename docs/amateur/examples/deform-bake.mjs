/** AM06 offline analytic bakers (development example, not shipped; kept out of tools/build so the boundary rule is not widened, ADR 0080). Original deformation, deterministic, a visual approximation (not material physics). */
import { encodeDeformCache } from '../../../packages/runtime/dist/deform/index.js';
function finish(header, idx, frames, nV) {
  const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
  for (const f of frames) for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], f[i + k]); hi[k] = Math.max(hi[k], f[i + k]); }
  const all = new Float32Array(frames.length * nV * 3); frames.forEach((f, i) => all.set(f, i * nV * 3));
  const h = { ...header, vertexCount: nV, indexCount: idx.length, frameCount: frames.length, bounds: [lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]] };
  return { bytes: encodeDeformCache(h, Uint16Array.from(idx), all), vertices: nV, frames: frames.length };
}
/** A flag: 1.2 x 0.8 m cloth pinned at x = 0, a travelling wave growing with distance from the pole. 25 x 17 = 425 vertices, 5 s at 24 Hz. */
export function bakeFlag(rev = 'flag-1') {
  const NX = 25, NY = 17, W = 1.2, H = 0.8, RATE = 24, SECONDS = 5; const idx = [];
  for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1; idx.push(a, c, b, b, c, d); }
  const frames = [];
  for (let f = 0; f <= RATE * SECONDS; f++) {
    const t = f / RATE, p = new Float32Array(NX * NY * 3);
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const u = i / (NX - 1), v = j / (NY - 1), amp = 0.12 * u * u; // pinned edge does not move
      const z = amp * Math.sin(2 * Math.PI * (1.5 * u - 0.8 * t)) * (1 + 0.15 * Math.sin(3 * v + t));
      const o = (j * NX + i) * 3; p[o] = u * W - 0.02 * u * Math.abs(z) * 10; p[o + 1] = (v - 0.5) * H - 0.03 * u * Math.abs(z) * 4; p[o + 2] = z;
    }
    frames.push(p);
  }
  return finish({ version: 1, meshId: 'flag', assetRevision: rev, sampleRateHz: RATE, units: 'm', coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear', params: { wind: [0, 1] }, appearance: { material: 'cloth, red' }, physical: { approximate: true, note: 'Travelling-wave visual approximation; not a cloth simulation and not measured.' }, recipe: 'analytic-flag-wave' }, idx, frames, NX * NY);
}
/** A foam block, 0.2 m cube compressed along y by up to 40 % and released; sides bulge to keep the look of constant volume. 6 faces x 9 x 9 = 486 vertices, 4 s at 20 Hz. */
export function bakeFoam(rev = 'foam-1') {
  const N = 9, S = 0.2, RATE = 20, SECONDS = 4; const idx = []; const base = [];
    const add = (fn, flip) => {
    const o = base.length; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) base.push(fn(i / (N - 1) - 0.5, j / (N - 1) - 0.5));
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = o + j * N + i, b = a + 1, c = a + N, d = c + 1; if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  };
  add((a, b) => [a, b, 0.5], false); add((a, b) => [a, b, -0.5], true); add((a, b) => [0.5, a, b], false); add((a, b) => [-0.5, a, b], true); add((a, b) => [a, 0.5, b], true); add((a, b) => [a, -0.5, b], false);
  const frames = [];
  for (let f = 0; f <= RATE * SECONDS; f++) {
    const t = f / RATE, s = 1 - 0.4 * (0.5 - 0.5 * Math.cos(2 * Math.PI * t / SECONDS)), g = Math.sqrt(1 / s); // y squash s; x,z widen by g
    const p = new Float32Array(base.length * 3);
    base.forEach((q, n) => { const bulge = 1 + (g - 1) * (1 - 0.6 * (2 * q[1]) ** 2); p[n * 3] = q[0] * S * bulge; p[n * 3 + 1] = (q[1] + 0.5) * S * s; p[n * 3 + 2] = q[2] * S * bulge; });
    frames.push(p);
  }
  return finish({ version: 1, meshId: 'foam', assetRevision: rev, sampleRateHz: RATE, units: 'm', coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear', params: { press: [0, 0.4] }, appearance: { material: 'foam, yellow' }, physical: { approximate: true, note: 'Schematic compression and bulge; not measured foam behaviour.' }, recipe: 'analytic-foam-compress' }, idx, frames, base.length);
}
