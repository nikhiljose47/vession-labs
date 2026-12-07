// I09 live-cloth integration proof (ADR 0090). Run after `npx tsc -b` and `node docs/amateur/examples/build-cloth-lesson.mjs`:
//   node docs/amateur/examples/i09-cloth-live-proof.mjs
// TOLERANCES (fixed BEFORE measuring), for the demo spec over its full 10 s on each provisional profile:
//   all vertices finite; node centre penetration <= 0.005 m at every tick (all profiles);
//   max structural stretch <= 0.15 on standard-mobile and desktop (reported, NOT gated, on low-mobile 8x8 / 2 substeps);
//   seek / restart / replay: vertex residual <= 1e-12; scripted pins follow their tracks <= 1e-6 m (float32 output), except for 1 s after a re-pin
//   (a pin flies toward its target at <= 4 m/s and never teleports).
import { readFile } from 'node:fs/promises';
const R = (p) => import(new URL(`../../../packages/${p}`, import.meta.url).href);
const { decodeLessonStrict } = await R('codec/dist/index.js'); const { deriveCapabilities } = await R('protocol/dist/index.js');
const { planRuntime, planScenes } = await R('runtime/dist/index.js'); const C = await R('runtime/dist/cloth/index.js'); const D = await R('runtime/dist/deform/index.js');
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const specBytes = new Uint8Array(await readFile('local/cloth-live-demo.spec.json')); const spec = C.parseClothSpec(specBytes);
const lesson = decodeLessonStrict(new Uint8Array(await readFile('local/cloth-live-demo.ves')));

// ---- capability isolation ----
const caps = deriveCapabilities(lesson); const plan = planRuntime(lesson);
check('lesson derives cloth1 and not deformcache1', caps.includes('cloth1') && !caps.includes('deformcache1'), caps.join(','));
check('plan loads the cloth module and not the deformation module', plan.modules.includes('cloth') && !plan.modules.includes('deformation'), plan.modules.join(','));
try { const flag = decodeLessonStrict(new Uint8Array(await readFile('local/deform-flag-demo.ves'))); const fc = deriveCapabilities(flag); const fp = planRuntime(flag);
  check('cached-cloth lesson derives deformcache1, never cloth1; plan has no cloth module', fc.includes('deformcache1') && !fc.includes('cloth1') && !fp.modules.includes('cloth'), `${fc.filter((c) => /cloth|deform/.test(c))} / ${fp.modules}`);
} catch { console.log('SKIP  cached-flag isolation (run build-flag-lesson.mjs first)'); }

// ---- profiles: bounded and finite over the whole timeline ----
const sampleAll = (reg, asset = 1) => { let finite = true, pen = 0, st = 0; for (let t = 0; t <= 100; t++) { const s = reg.sample(asset, t); finite &&= s.positions.every(Number.isFinite) && s.normals.every(Number.isFinite); const k = reg.stats(asset); pen = Math.max(pen, k.maxPenetration); st = Math.max(st, k.maxStretch); } return { finite, pen, st }; };
for (const id of ['low-mobile', 'standard-mobile', 'desktop']) {
  const reg = new C.LiveClothRegistry(id); reg.bind(1, spec, 0); const t0 = performance.now(); const r = sampleAll(reg); const ms = performance.now() - t0; const p = C.CLOTH_PROFILES[id];
  check(`${id} (${p.resolution}x${p.resolution}, ${p.substeps} substeps, ${p.iterations} iterations): finite and penetration bounded`, r.finite && r.pen <= 0.005, `pen ${r.pen.toExponential(2)} m`);
  if (id !== 'low-mobile') check(`${id}: stretch bounded`, r.st <= 0.15, `max ${r.st.toFixed(3)}`); else console.log(`INFO  ${id}: max stretch ${r.st.toFixed(3)} (reported, not gated)`);
  console.log(`INFO  ${id}: 600 steps in ${ms.toFixed(0)} ms (${(ms / 600).toFixed(2)} ms/step on this machine; not a device figure); triangles ${reg.triangles}`);
  reg.dispose();
}
// ---- collision actually happens (not just "no penetration"): nodes rest on the bar and on the floor ----
{ const reg = new C.LiveClothRegistry('desktop'); reg.bind(1, spec, 0); let nearBar = 1e9, floorY = 1e9; const barTrack = spec.tracks.find((t) => t.key === 'col.bar.pz').keys;
  for (let t = 0; t <= 100; t++) { const p = reg.sample(1, t).positions; const bz = reg.colliderProxies(1).find((c) => c.id === 'bar').a[2];
    for (let i = 0; i < p.length; i += 3) { nearBar = Math.min(nearBar, Math.hypot(p[i + 1] - 0.7, p[i + 2] - bz)); floorY = Math.min(floorY, p[i + 1]); } }
  check('cloth reaches the moving bar (contact distance = radius + thickness)', nearBar <= 0.06 + 2e-3 && nearBar >= 0.05, `closest node to the bar axis ${nearBar.toFixed(4)} m (radius 0.05 + thickness 0.01)`);
  check('cloth reaches the floor and stays above it', floorY >= 0.0099 && floorY <= 0.02, `lowest node y ${floorY.toFixed(4)} m`); void barTrack; }
// ---- determinism: seek / restart / replay (desktop) ----
const run = (ticks) => { const reg = new C.LiveClothRegistry('desktop'); reg.bind(1, spec, 0); let last; for (const t of ticks) last = Float32Array.from(reg.sample(1, t).positions); return { reg, last }; };
const diff = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
const straight = run([0, 25, 50, 75]).last; const seeked = run([0, 90, 20, 75, 3, 75]).last; const restarted = run([0, 80, 0, 40, 75]).last;
check('seek back and forward reaches the same vertices', diff(straight, seeked) <= 1e-12, `residual ${diff(straight, seeked).toExponential(2)}`);
check('restart then play reaches the same vertices', diff(straight, restarted) <= 1e-12, `residual ${diff(straight, restarted).toExponential(2)}`);
{ const a = run([60]).last, b = run([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60]).last; check('one jump equals frame-by-frame play', diff(a, b) <= 1e-12, `residual ${diff(a, b).toExponential(2)}`); }
// ---- scripted pins follow their tracks ----
{ const reg = new C.LiveClothRegistry('desktop'); reg.bind(1, spec, 0); let err = 0;
  const lin = (keys, t) => { let i = 0; while (i + 1 < keys.length && keys[i + 1][0] <= t) i++; const a = keys[i], b = keys[i + 1]; return !b ? a[1] : a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]); };
  const trk = (k) => spec.tracks.find((x) => x.key === k).keys;
  reg.sample(1, 0); const x0 = Object.fromEntries(reg.pins(1).map((p) => [p.id, p.position[0]]));
  for (let t = 0; t <= 100; t += 5) { reg.sample(1, t); const on = (t >= 60 && t < 80) ? false : true; if (t >= 80 && t < 90) continue; /* catch-up after a re-pin: the pin flies at <= 4 m/s */ for (const p of reg.pins(1)) { if (p.id === 'l' && !on) continue; const px = x0[p.id]; /* pins snap to the nearest node, x is not scripted */ err = Math.max(err, Math.hypot(p.position[0] - px, p.position[1] - lin(trk('pin.l.py'), t), p.position[2] - lin(trk('pin.l.pz'), t))); } }
  check('scripted pins follow their tracks', err <= 1e-6, `max error ${err.toExponential(2)} m`);
  reg.sample(1, 70); const l = reg.pins(1).find((p) => p.id === 'l'); const r = reg.pins(1).find((p) => p.id === 'r');
  check('scripted unpin releases one hand only', !l.pinned && r.pinned, `l.pinned=${l.pinned} r.pinned=${r.pinned}; l y ${l.position[1].toFixed(2)} vs hand 1.2`);
  reg.sample(1, 90); check('scripted re-pin holds the hand again', reg.pins(1).find((p) => p.id === 'l').pinned);
}
// ---- student input: validated, transient, discarded by seek/restart ----
{ const reg = new C.LiveClothRegistry('desktop'); reg.bind(1, spec, 0); reg.sample(1, 10);
  check('listed input accepted', reg.setInput(1, 'pin.r.on', 0).ok);
  check('unlisted input refused', !reg.setInput(1, 'pin.l.pz', 0.5).ok && !reg.setInput(1, 'col.floor.px', 1).ok);
  check('out-of-range input refused', !reg.setInput(1, 'col.bar.pz', 5).ok && !reg.setInput(1, 'pin.r.on', NaN).ok);
  reg.sample(1, 30); const pinnedAfter = reg.pins(1).find((p) => p.id === 'r').pinned; check('student release takes effect as time advances', pinnedAfter === false);
  const info = reg.info(1); check('override is reported', info.overrides.includes('pin.r.on'), JSON.stringify(info.overrides));
  const baseline = run([30]).last; check('(setup) differs from script while overridden', diff(Float32Array.from(reg.sample(1, 30).positions), baseline) > 1e-3);
  reg.sample(1, 5); check('backward seek discards student input', reg.info(1).overrides.length === 0);
  reg.sample(1, 30); check('replay after discarding equals the script', diff(Float32Array.from(reg.sample(1, 30).positions), baseline) <= 1e-12);
  reg.setInput(1, 'pin.r.on', 0); reg.setInput(1, 'pin.r.on', null); check('null returns a key to the script', reg.info(1).overrides.length === 0);
}
// ---- pinned profile and budgets ----
{ const a = new C.LiveClothRegistry('desktop'), b = new C.LiveClothRegistry('low-mobile'); a.bind(1, spec, 0); b.bind(1, spec, 0);
  const ia = a.info(1), ib = b.info(1); check('info pins profile, resolution, solver version and spec digest', ia.profile === 'desktop' && ia.resolution === 16 && ib.resolution === 8 && ia.specDigest === ib.specDigest && ia.solverVersion === 1, JSON.stringify(ib));
  check('same pin ids across quality variants', JSON.stringify(a.pins(1).map((p) => p.id)) === JSON.stringify(b.pins(1).map((p) => p.id)));
  let threw = false; try { b.bind(2, spec, 0); } catch (e) { threw = /active cloth/.test(String(e.message)); } check('low-mobile refuses a second active cloth', threw);
  const d = new C.LiveClothRegistry('desktop'); d.bind(1, spec, 0); d.bind(2, spec, 0); let t3 = false; try { d.bind(3, spec, 0); } catch { t3 = true; } check('desktop allows two and refuses a third', t3);
  check('triangle budget per profile', new C.LiveClothRegistry('low-mobile').triangles === 98 && new C.LiveClothRegistry('standard-mobile').triangles === 242 && a.triangles === 450, 'low 98, standard 242, desktop 450');
  a.dispose(); b.dispose(); d.dispose(); }
// ---- spec validation (untrusted data) ----
{ const bad = (mut, frag) => { const s = JSON.parse(JSON.stringify(JSON.parse(new TextDecoder().decode(specBytes)))); mut(s); try { C.parseClothSpec(new TextEncoder().encode(JSON.stringify(s))); return false; } catch (e) { return String(e.message).includes(frag); } };
  check('rejects unknown field', bad((s) => { s.script = 'x'; }, 'unknown field'));
  check('rejects track on an unknown pin', bad((s) => { s.tracks.push({ key: 'pin.zz.px', mode: 'linear', keys: [[0, 0]] }); }, 'not a pin'));
  check('rejects non-finite value', bad((s) => { s.tracks.find((t) => t.key === 'pin.l.pz').keys[1][1] = 1e9; }, 'outside'));
  check('rejects a non-increasing key', bad((s) => { s.tracks.find((t) => t.key === 'pin.l.pz').keys[1][0] = 0; }, 'increase'));
  check('rejects an on/off track that is not hold', bad((s) => { s.tracks.find((t) => t.key === 'pin.l.on').mode = 'linear'; }, 'hold'));
  check('rejects interactive input outside its allowed range', bad((s) => { s.interactive[2].max = 99999; }, 'range'));
  let big = false; try { C.parseClothSpec(new Uint8Array(70000)); } catch { big = true; } check('rejects an oversize spec', big);
}
// ---- cached cloth rejects live manipulation (registry level; the player check is in the browser script) ----
{ const cache = D.parseDeformCache(C.bakeClothCache({ meshId: 'cloth.demo', nx: 8, ny: 8, width: 1.2, depth: 1.2, origin: [-0.6, 1.2, -0.6], pins: [{ id: 'l', u: 0, v: 0 }] }, { seconds: 1 }));
  const reg = new C.LiveClothRegistry('desktop'); check('a cached bake is not bound to the live registry and cannot be driven', reg.setInput(5, 'pin.l.on', 0).ok === false && !reg.has(5));
  check('cache cover check rejects live input', !(await R('runtime/dist/world/index.js')).cacheCovers(D.deformCacheAdapter('c', cache).descriptor, { 'pin.l.on': 0 }).ok); }
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
