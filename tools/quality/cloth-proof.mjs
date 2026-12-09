// PA04 (ADR 0124): cotton must stay at or below 1.10 at every committed step, first frames included. Measures every structural AND shear edge,
// pin error and collider penetration, at the desktop and mobile profiles, then replays from a snapshot.
//   npm run build && node tools/quality/cloth-proof.mjs     Exits non-zero when a capped case exceeds 1.10 or replay differs.
import { performance } from 'node:perf_hooks';
import { CLOTH_PROFILES } from '../../packages/runtime/dist/cloth/index.js';
import { CLOTH_STRETCH_CAPS, clothAdapter } from '../../packages/runtime/dist/world/cloth.js';

const DT = 1 / 60;
const CASES = [
  { name: 'drape-on-ball', width: 0.7, depth: 0.7, origin: [-0.35, 1.3, 0], thickness: 0.01, pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 1, v: 0 }],
    colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'ball', kind: 'sphere', center: [0, 0.95, 0.35], radius: 0.15 }] },
  // a towel over a forearm that swings up and down twice, with the body behind it (the workshop motion, scripted)
  { name: 'moving-forearm', width: 0.18, depth: 0.34, origin: [-0.09, 1.2, 0.25], thickness: 0.012, pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 1, v: 0 }],
    colliders: [{ id: 'chest', kind: 'sphere', center: [0, 1.15, 0.12], radius: 0.13 }],
    inputs: (s) => { const y = 1.2 + 0.1 * (1 - Math.cos((s * DT * 2 * Math.PI) / 5)), z = 0.25 + 0.04 * Math.sin((s * DT * 2 * Math.PI) / 5); return { 'pin.a.py': y, 'pin.b.py': y, 'pin.a.pz': z, 'pin.b.pz': z }; } },
  // a held corner pair is dragged quickly sideways: the hardest case for the cap
  { name: 'fast-drag', width: 0.6, depth: 0.6, origin: [-0.3, 1.4, 0], thickness: 0.01, pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 1, v: 0 }],
    colliders: [{ id: 'floor', kind: 'plane', point: [0, 0.95, 0], normal: [0, 1, 0] }],
    inputs: (s) => { const x = s < 60 ? 0 : s < 90 ? 1.2 : 0; return { 'pin.a.px': -0.3 + x, 'pin.b.px': 0.3 + x }; } },
];

const edges = (n) => { const out = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * n + i; if (i < n - 1) out.push([a, a + 1]); if (j < n - 1) out.push([a, a + n]); if (i < n - 1 && j < n - 1) out.push([a, a + n + 1], [a + 1, a + n]); } return out; };
let failed = false;
const rows = [];
for (const c of CASES) for (const profile of ['desktop', 'standard-mobile']) for (const cap of [CLOTH_STRETCH_CAPS.cotton, undefined]) {
  const p = CLOTH_PROFILES[profile], n = p.resolution;
  const a = clothAdapter({ meshId: 'proof', nx: n, ny: n, width: c.width, depth: c.depth, origin: c.origin, material: 'cotton', thickness: c.thickness, pins: c.pins, colliders: c.colliders, fixedDt: DT, substeps: p.substeps, iterations: p.iterations, ...(cap ? { maxStretch: cap } : {}) });
  a.prepare(1e6); a.initialize({});
  const E = edges(n), rest = Float32Array.from(a.sample().positions);
  const len = (q, [i, j]) => Math.hypot(q[3 * i] - q[3 * j], q[3 * i + 1] - q[3 * j + 1], q[3 * i + 2] - q[3 * j + 2]);
  const L = E.map((e) => len(rest, e));
  let stretch = 0, pen = 0, pinErr = 0, snapshot, at150;
  const started = performance.now();
  for (let s = 0; s < 600; s++) {
    a.step(DT, c.inputs?.(s) ?? {});
    const q = a.sample().positions;
    E.forEach((e, k) => { stretch = Math.max(stretch, len(q, e) / L[k]); });
    pen = Math.max(pen, a.stats().maxPenetration);
    for (const pin of a.pins()) pinErr = Math.max(pinErr, Math.hypot(...pin.position.map((v, i) => v - pin.target[i])));
    if (s === 75) snapshot = a.snapshot();
    if (s === 149) at150 = JSON.stringify(Array.from(q));
  }
  const ms = (performance.now() - started) / 600;
  a.restore(snapshot);
  for (let s = 76; s < 150; s++) a.step(DT, c.inputs?.(s) ?? {});
  const replay = JSON.stringify(Array.from(a.sample().positions)) === at150;
  a.dispose();
  if (!replay || (cap && stretch > cap + 1e-4)) failed = true;
  rows.push({ case: c.name, profile, cap: cap ?? 'none (v1)', maxStretch: +stretch.toFixed(4), penetrationMm: +(pen * 1000).toFixed(2), pinErrorMm: +(pinErr * 1000).toFixed(3), msPerStep: +ms.toFixed(2), replay });
}
console.table(rows);
if (failed) { console.error('FAILED'); process.exit(1); }
