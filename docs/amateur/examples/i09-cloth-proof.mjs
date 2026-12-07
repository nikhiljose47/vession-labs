// I09 proof for the in-house cloth adapter. Run after `npx tsc -b`:  node docs/amateur/examples/i09-cloth-proof.mjs
// TOLERANCES (fixed BEFORE measuring):
//   pinned nodes follow a moving target:            |node - target| <= 1e-9 m at every step end
//   drape over a moving bar + floor (16x16 cotton, 4 substeps, 4 iterations; 24x24 is reported, not gated):  max structural stretch <= 0.10, max penetration (node centre inside surface) <= 0.005 m, all states finite
//   stress (30 m/s bar through the cloth, 5 s):      all states finite, node speed <= maxSpeed * 1.01
//   snapshot restore / reset replay:                 state residual <= 1e-12 (the solver has no hidden state: lambda is zeroed every substep)
//   cache vs live at lesson ticks:                   |frame - live| <= 1e-6 m (float32 storage)
//   sag: stretch grows monotonically with compliance (qualitative reference; there is no closed form for the sheared strip)
const W = await import(new URL('../../../packages/runtime/dist/world/index.js', import.meta.url).href);
const D = await import(new URL('../../../packages/runtime/dist/deform/index.js', import.meta.url).href);
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const DT = 1 / 60;
const run = (a, n, f = () => ({})) => { for (let s = 0; s < n; s++) a.step(DT, f(s)); };
const make = (cfg) => { const a = W.clothAdapter(cfg); a.prepare(1000); a.initialize({}); return a; };
const maxDiff = (p, q) => { let m = 0; for (let i = 0; i < p.length; i++) m = Math.max(m, Math.abs(p[i] - q[i])); return m; };
const state = (a) => a.snapshot().state;
const resid = (a, b) => { const x = state(a), y = state(b); let m = 0; for (const k of ['x', 'v', 'pinT', 'colC']) for (let i = 0; i < x[k].length; i++) m = Math.max(m, Math.abs(x[k][i] - y[k][i])); return m; };

// ---- drape over a moving bar (the demo scene) ----
const drape = () => ({
  meshId: 'cloth.flag', nx: 16, ny: 16, width: 1.2, depth: 1.2, origin: [-0.6, 1.0, -0.6], material: 'cotton', substeps: 4, iterations: 4,
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }, { id: 'bar', kind: 'capsule', a: [-0.9, 0.7, 0], b: [0.9, 0.7, 0], radius: 0.05 }],
});
{
  const a = make(drape()); let worstPen = 0, worstStretch = 0, finite = true; const t0 = performance.now(); let worstMs = 0;
  for (let s = 0; s < 300; s++) {
    const z = 0.15 * Math.sin((s / 60) * 1.2); const u = performance.now(); a.step(DT, { 'col.bar.px': 0, 'col.bar.py': 0.7, 'col.bar.pz': z }); worstMs = Math.max(worstMs, performance.now() - u);
    const st = a.stats(); worstPen = Math.max(worstPen, st.maxPenetration); worstStretch = Math.max(worstStretch, st.maxStretch);
    if (!a.sample().positions.every(Number.isFinite)) finite = false;
  }
  const total = performance.now() - t0; const lowest = Math.min(...Array.from(a.sample().positions).filter((_, i) => i % 3 === 1));
  check('drape: finite', finite);
  check('drape: bounded stretch', worstStretch <= 0.1, `max ${worstStretch.toFixed(4)}`);
  check('drape: bounded penetration', worstPen <= 0.005, `max ${worstPen.toExponential(2)} m`);
  check('drape: rests above the floor', lowest >= 0.0099, `lowest node y ${lowest.toFixed(4)} m (thickness 0.01)`);
  check('drape: sags below the rest height', a.sample().positions[1 + 3 * (8 * 16 + 8)] < 0.95, `centre y ${a.sample().positions[1 + 3 * (8 * 16 + 8)].toFixed(3)} m`);
  console.log(`INFO  16x16 (256 nodes, 4 substeps, 4 iterations, 2 colliders): mean ${(total / 300).toFixed(3)} ms/step, worst ${worstMs.toFixed(3)} ms (Node ${process.version}, this machine; not a device figure)`);
}
{
  const a = make({ ...drape(), nx: 24, ny: 24 }); let w = 0; const t0 = performance.now();
  for (let s = 0; s < 300; s++) { a.step(DT, { 'col.bar.px': 0, 'col.bar.py': 0.7, 'col.bar.pz': 0.15 * Math.sin((s / 60) * 1.2) }); w = Math.max(w, a.stats().maxStretch); }
  console.log(`INFO  24x24 (576 nodes) same settings: worst transient stretch ${w.toFixed(3)} (over the 0.10 gate that applies to 16x16), mean ${((performance.now() - t0) / 300).toFixed(2)} ms/step`);
}
// ---- pins follow target, pin/unpin ----
{
  const a = make({ meshId: 'cloth.p', nx: 12, ny: 12, width: 1, depth: 1, origin: [0, 1, 0], pins: [{ id: 'l', u: 0, v: 0, follow: 'hand.l' }, { id: 'r', u: 1, v: 0, follow: 'hand.r' }], substeps: 4, iterations: 4 });
  let err = 0; const tgt = (s) => 0.5 * Math.sin(s / 30);
  for (let s = 0; s < 240; s++) { a.step(DT, { 'pin.l.px': tgt(s), 'pin.l.py': 1.2, 'pin.l.pz': 0, 'pin.r.px': 1 + tgt(s), 'pin.r.py': 1.2, 'pin.r.pz': 0 }); for (const p of a.pins()) err = Math.max(err, Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2])); }
  check('pins follow a moving target', err <= 1e-9, `max error ${err.toExponential(2)} m`);
  const out = a.step(DT, {}); check('anchor intents name the follow entity', out.intents.length === 2 && out.intents[0].b === 'hand.l' && out.intents[0].a === 'cloth.p:l', JSON.stringify(out.intents[0]));
  a.step(DT, { 'pin.l.on': 0 }); run(a, 60);
  const l = a.pins().find((p) => p.id === 'l'); check('unpin releases the node', !l.pinned && l.position[1] < 1.15, `y ${l.position[1].toFixed(3)} (was 1.2)`);
  a.step(DT, { 'pin.l.on': 1 }); const l2 = a.pins().find((p) => p.id === 'l');
  check('re-pin does not teleport', Math.hypot(l2.position[0] - l.position[0], l2.position[1] - l.position[1]) < 0.05, 'moved less than 5 cm in one step');
  let threw = false; try { a.step(DT, { 'pin.zz.on': 1 }); } catch { threw = true; } check('unknown pin input rejected', threw);
}
// ---- stress: fast bar through the cloth ----
{
  const a = make({ ...drape(), maxSpeed: 20 }); let finite = true, vmax = 0;
  for (let s = 0; s < 300; s++) { a.step(DT, { 'col.bar.px': 0, 'col.bar.py': 0.7, 'col.bar.pz': -2 + s * 0.5 }); finite &&= a.sample().positions.every(Number.isFinite); vmax = Math.max(vmax, a.stats().maxSpeed); }
  check('stress: finite and speed-limited', finite && vmax <= 20 * 1.01, `max node speed ${vmax.toFixed(2)} m/s (limit 20)`);
}
// ---- determinism: seek / restore / restart ----
{
  const inp = (s) => ({ 'col.bar.px': 0, 'col.bar.py': 0.7, 'col.bar.pz': 0.15 * Math.sin(s / 30) });
  const a = make(drape()); run(a, 60, inp); const snap = structuredClone(a.snapshot()); run(a, 60, (s) => inp(s + 60));
  const b = make(drape()); b.restore(JSON.parse(JSON.stringify(snap))); run(b, 60, (s) => inp(s + 60));
  check('snapshot -> restore -> continue is identical', resid(a, b) <= 1e-12, `residual ${resid(a, b).toExponential(2)}`);
  const c = make(drape()); run(c, 120, inp); check('fresh replay is identical', resid(a, c) <= 1e-12, `residual ${resid(a, c).toExponential(2)}`);
  a.reset(); run(a, 120, inp); check('reset + replay is identical', resid(a, c) <= 1e-12, `residual ${resid(a, c).toExponential(2)}`);
  check('snapshot holds positions, velocities, pin and collider state', ['x', 'v', 'pinOn', 'pinT', 'colC'].every((k) => k in snap.state), Object.keys(snap.state).join(','));
  let threw = false; try { const w = make({ ...drape(), nx: 20 }); w.restore(snap); } catch { threw = true; } check('snapshot from a different topology rejected', threw);
}
// ---- sag reference: stretch vs compliance (hanging strip, gravity along +z so the strip hangs from the pinned row) ----
{
  const strip = (c) => make({ meshId: 'cloth.s', nx: 2, ny: 13, width: 0.1, depth: 1.2, origin: [0, 1, 0], gravity: [0, 0, 9.81], material: { density: 1, stretchCompliance: c, bendCompliance: 1e-3, damping: 2, friction: 0.5 }, pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 1, v: 0 }], substeps: 8, iterations: 8 });
  const ext = []; for (const c of [1e-4, 1e-3, 1e-2]) { const a = strip(c); run(a, 600); const p = a.sample().positions; ext.push((p[3 * (12 * 2) + 2] - 1.2) / 1.2); }
  check('sag grows with compliance', ext[0] < ext[1] && ext[1] < ext[2] && ext[2] > 2 * ext[0], `relative extension at 1e-4, 1e-3, 1e-2 m/N: ${ext.map((e) => e.toExponential(2)).join(', ')} (iteration-limited, 600 steps)`);
}
// ---- cached alternative ----
{
  const cfg = drape(); const inp = (s) => ({ 'col.bar.px': 0, 'col.bar.py': 0.7, 'col.bar.pz': 0.15 * Math.sin(s / 60) });
  const t0 = performance.now(); const bytes = W.bakeClothCache(cfg, { seconds: 2, inputsAt: inp }); const bakeMs = performance.now() - t0;
  const cache = D.parseDeformCache(bytes); const a = make(cfg);
  check('cache header is flagged approximate with topology digest', cache.header.physical.approximate === true && cache.header.recipe.includes(`topo=${a.topologyDigest()}`), cache.header.recipe);
  check('cache matches the live topology', W.clothCacheMismatch(a, cache) === undefined);
  const bad = W.clothCacheMismatch(make({ ...cfg, nx: 20 }), cache); check('cache rejected for a different topology', typeof bad === 'string', bad);
  const sampler = new D.DeformSampler(cache); let d = 0;
  for (const tick of [0, 5, 10, 20]) { const live = make(cfg); run(live, tick * 6, inp); d = Math.max(d, maxDiff(live.sample().positions, sampler.sample(tick).positions)); }
  check('cache equals live at lesson ticks', d <= 1e-6, `max ${d.toExponential(2)} m`);
  const cad = D.deformCacheAdapter('cloth.cache', cache); const cov = W.cacheCovers(cad.descriptor, { 'pin.l.on': 0 });
  check('cached mode rejects live pin interaction visibly', !cov.ok && cov.outside.includes('pin.l.on'), `outside: ${cov.outside}`);
  console.log(`INFO  bake 2 s @30 Hz: ${bytes.byteLength} bytes in ${bakeMs.toFixed(0)} ms`);
}
// ---- validation ----
{
  const bad = (cfg, frag) => { try { W.clothAdapter(cfg); return false; } catch (e) { return String(e.message).includes(frag); } };
  const b = drape();
  check('rejects grid over the limit', bad({ ...b, nx: 33 }, 'nx and ny'));
  check('rejects non-finite size', bad({ ...b, width: NaN }, 'width'));
  check('rejects duplicate pin nodes', bad({ ...b, pins: [{ id: 'a', u: 0, v: 0 }, { id: 'b', u: 0.01, v: 0 }] }, 'same node'));
  check('rejects too many substeps', bad({ ...b, substeps: 99 }, 'substeps'));
  check('rejects unknown material', bad({ ...b, material: 'lava' }, 'material'));
}
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
