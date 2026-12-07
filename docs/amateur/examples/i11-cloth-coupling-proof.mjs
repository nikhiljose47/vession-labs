// I11 (cloth part) proof: articulated hands + rigid ball + cloth under one world coordinator. Run after `npm run build` and build-i11-lesson.mjs.
// TOLERANCES (fixed BEFORE measuring):
//   pins at the committed hand pose after each tick                      <= 1e-6 m
//   cloth collider reference point at the committed ball position         <= 1e-9 m
//   ball trajectory with the cloth present vs without (one-way coupling)  <= 1e-12 m
//   cloth reaches the ball; node-centre penetration                        <= 0.005 m; structural stretch <= 0.15 (desktop profile)
//   seek / restart / jump: vertex residual                                 <= 1e-12
//   visible baked tracks vs a fresh runtime world                          <= 1e-12 m
import { readFile } from 'node:fs/promises';
import * as W from '../../../packages/runtime/dist/world/index.js';
import * as C from '../../../packages/runtime/dist/cloth/index.js';
import * as rigs from '../../../tools/build/dist/character/rigs.js';
import { decodeLessonStrict } from '../../../packages/codec/dist/index.js';
import { planRuntime } from '../../../packages/runtime/dist/index.js';
import { I11_TICKS, i11World, i11Writers } from '../../../apps/demo/i11-scene.mjs';
const results = []; const check = (n, ok, d) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${d ?? ''}`); };
const thrown = (f) => { try { f(); return ''; } catch (e) { return String(e.message); } };
const spec = C.parseClothSpec(new Uint8Array(await readFile('local/cloth-coupled-demo.spec.json')));
const make = (s = spec) => i11World(W, C, rigs, s, 'desktop', 1);
const verts = (d, t) => Float32Array.from(d.deformation.sample(1, t).positions);
const diff = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

{ const { driver } = make(); const deps = driver.dependencies.map((d) => `${d.from} -> ${d.to} [${d.reads}]`);
  check('dependencies derived from follow ids and ownership', deps.length === 2 && deps.some((d) => d.startsWith('articulated.h -> cloth.inhouse')) && deps.some((d) => d.startsWith('rigid.inhouse -> cloth.inhouse [ball]')), deps.join(' | ')); driver.dispose(); }
{ const { driver, cloth } = make(); let pinErr = 0, colErr = 0, minBall = 1e9, pen = 0, stretch = 0;
  for (let t = 0; t <= I11_TICKS; t++) {
    const s = driver.sync(t); const st = cloth.stats(); pen = Math.max(pen, st.maxPenetration); stretch = Math.max(stretch, st.maxStretch);
    for (const p of cloth.pins()) { const g = s[p.follow]; pinErr = Math.max(pinErr, Math.hypot(p.position[0] - g.px, p.position[1] - g.py, p.position[2] - g.pz)); }
    const c = cloth.colliderProxies().find((x) => x.id === 'ball'); colErr = Math.max(colErr, Math.hypot(c.center[0] - s.ball.px, c.center[1] - s.ball.py, c.center[2] - s.ball.pz));
    const v = cloth.sample().positions; for (let i = 0; i < v.length; i += 3) minBall = Math.min(minBall, Math.hypot(v[i] - s.ball.px, v[i + 1] - s.ball.py, v[i + 2] - s.ball.pz));
  }
  check('pins sit at the committed hand anchors', pinErr <= 1e-6, `max ${pinErr.toExponential(2)} m`);
  check('collider follows the committed rigid ball', colErr <= 1e-9, `max ${colErr.toExponential(2)} m`);
  check('cloth reaches the ball and is not penetrated beyond tolerance', minBall <= 0.162 && pen <= 0.005, `closest node ${minBall.toFixed(4)} m from centre (radius 0.15 + 0.01); penetration ${pen.toExponential(2)} m`);
  check('stretch bounded', stretch <= 0.15, `max ${stretch.toFixed(3)}`);
  const snap = driver.coordinator.exportState(); console.log(`INFO  world snapshot ${JSON.stringify(snap).length} bytes; ${driver.coordinator.checkpointCount} checkpoints`);
  driver.dispose(); }
{ const a = i11Writers(W, rigs).rigid; a.prepare(10); a.initialize({}); const solo = []; for (let t = 1; t <= I11_TICKS; t++) { for (let k = 0; k < 6; k++) a.step(1 / 60, {}); solo.push(a.evaluateAt(0).ball.pz); }
  const { driver } = make(); driver.sync(0); let d = 0; // tick 0 of the world has already run its six steps
  const withCloth = []; for (let t = 0; t < I11_TICKS; t++) withCloth.push(driver.sync(t).ball.pz);
  for (let i = 0; i < I11_TICKS; i++) d = Math.max(d, Math.abs(withCloth[i] - solo[i]));
  check('one-way: the ball moves exactly as without the cloth', d <= 1e-12, `max ${d.toExponential(2)} m; ball z ${solo[0].toFixed(2)} -> ${solo.at(-1).toFixed(2)}`); driver.dispose(); }
{ const seq = make().driver; for (let t = 0; t <= 40; t++) seq.sync(t); const A = verts(seq, 40);
  const jump = make().driver; const t0 = performance.now(); const B = verts(jump, 40); const ms = performance.now() - t0;
  const back = make().driver; verts(back, 55); verts(back, 5); const Cc = verts(back, 40); back.sync(0); verts(back, 12); const Dd = verts(back, 40);
  check('jump, seek back and restart reach the same vertices', diff(A, B) <= 1e-12 && diff(A, Cc) <= 1e-12 && diff(A, Dd) <= 1e-12, `residuals ${diff(A, B)}, ${diff(A, Cc)}, ${diff(A, Dd)}`);
  const mid = verts(seq, 40.5), a40 = verts(seq, 40), a41 = verts(seq, 41); let e = 0; for (let i = 0; i < mid.length; i++) e = Math.max(e, Math.abs(mid[i] - (a40[i] + a41[i]) / 2));
  check('presentation interpolates between committed ticks', e <= 1e-6, `max ${e.toExponential(2)}`); console.log(`INFO  cold jump to tick 40 replayed in ${ms.toFixed(0)} ms (this machine)`); }
{ const { driver, cloth } = make(); driver.sync(10); const before = verts(driver, 8);
  check('unlisted input refused', driver.input('col.ball.px', 1).ok === false);
  check('detach is an explicit input', driver.input('pin.l.on', 0).ok === true); driver.sync(30);
  const l = cloth.pins().find((p) => p.id === 'l'), hand = driver.sync(30)['h.gripL'];
  check('released corner leaves the hand, the other stays', !l.pinned && Math.hypot(l.position[0] - hand.px, l.position[1] - hand.py) > 0.05 && cloth.pins().find((p) => p.id === 'r').pinned);
  const after = verts(driver, 30); driver.sync(0); const replay = verts(driver, 30);
  check('replay after seek keeps the forked input history', diff(after, replay) <= 1e-12);
  check('ticks before the input are unchanged', diff(before, verts(driver, 8)) <= 1e-12); driver.dispose(); }
{ const mut = (f) => { const s = structuredClone(spec); f(s); return () => make(s); };
  check('missing target is an explicit diagnostic', /missing target/.test(thrown(mut((s) => { s.pins[0].follow = 'h.gripX'; }))));
  check('feedback loop rejected', /feedback loop/.test(thrown(mut((s) => { s.pins[0].follow = 'cloth.towel'; }))));
  const two = () => { const a = i11Writers(W, rigs), b = i11Writers(W, rigs); const c = W.clothAdapter(C.clothConfigFor(spec, 8, 2, 4)); W.createCoupledWorld({ writers: [a.rigid, b.rigid, a.articulated], cloth: c, asset: 1 }); };
  check('two writers of one body rejected', /conflicting writers|duplicate adapter/.test(thrown(two)));
  const bare = W.clothAdapter(C.clothConfigFor(spec, 8, 2, 4)); bare.prepare(100); bare.initialize({});
  check('a followed pose missing at step time stops the step', /no committed pose/.test(thrown(() => bare.step(1 / 60, {}))));
  check('the scripted registry refuses a world-coupled spec', /world coordinator/.test(thrown(() => new C.LiveClothRegistry('desktop').bind(1, spec, 0)))); }
{ const states = JSON.parse(await readFile('local/cloth-coupled-demo.states.json', 'utf8')); const { driver } = make(); let d = 0;
  for (let t = 0; t <= I11_TICKS; t++) { const s = driver.sync(t); for (const [id, p] of Object.entries(states[t])) d = Math.max(d, Math.hypot(s[id].px - p[0], s[id].py - p[1], s[id].pz - p[2])); }
  check('visible baked tracks equal the runtime world', d <= 1e-12, `max ${d.toExponential(2)} m`);
  const lesson = decodeLessonStrict(new Uint8Array(await readFile('local/cloth-coupled-demo.ves'))); const plan = planRuntime(lesson);
  check('lesson plan: cloth and gpu3d only', plan.modules.join(',') === 'cloth,gpu3d', `${plan.modules} (world writers are host-chosen, not manifest-derived)`); }
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((r) => !r).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
