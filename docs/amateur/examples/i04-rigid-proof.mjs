// I04 proof for the in-house rigid adapter. Run after `npx tsc -b`:  node docs/amateur/examples/i04-rigid-proof.mjs
// TOLERANCES (fixed BEFORE measuring):
//   free fall (sphere, no contact, t = 1 s):      |y - analytic| <= 1e-6 m, |v - analytic| <= 1e-6 m/s
//   slider, constant force, t = 1 s:              |s - analytic| <= 1e-6 m; at the limit s == limit and v == 0
//   hinge door, constant torque, t = 1 s:         |theta - analytic| <= 1e-6 rad; |centre-pivot| distance error <= 1e-9 m
//   block drop: first contact-begin step within +-1 of ceil(t_impact / dt); resting y within 1e-6 m of floor top + half;
//               max penetration <= v_impact * dt (never worse than one step of travel); exactly 1 begin event when resting
//   sliding friction: stop distance within 5 % of v0^2 / (2 mu g)
//   replay / seek across a collision: committed state and event log identical (digest equal, residual <= 1e-12)
const root = new URL('../../../packages/runtime/dist/world/index.js', import.meta.url).href;
const W = await import(root);
const results = []; const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ?? ''}`); };
const DT = 1 / 60; const G = 9.81;
const run = (a, n, input = {}) => { let o; for (let i = 0; i < n; i++) o = a.step(DT, input); return o; };
const mk = (cfg) => { const a = W.rigidAdapter(cfg); a.prepare(10); a.initialize({}); return a; };

// 1. free fall
{ const a = mk({ bodies: [{ id: 'ball', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.5 }, position: [0, 10, 0] }] });
  const o = run(a, 60); const y = o.world.ball.py, e = 10 - 0.5 * G; check('free fall y', Math.abs(y - e) <= 1e-6, `y=${y} analytic=${e} err=${Math.abs(y - e).toExponential(2)}`);
  const v = a.snapshot().state['d:ball'][4]; check('free fall v', Math.abs(v + G) <= 1e-6, `v=${v}`); }

// 2. slider
{ const cfg = (hi) => ({ bodies: [], sliders: [{ id: 'sl', shape: { kind: 'box', half: [0.1, 0.1, 0.1] }, mass: 2, anchor: [0, 1, 0], axis: [1, 0, 0], limits: [0, hi] }] });
  let a = mk(cfg(5)); let o = run(a, 60, { 'sl.force': 4 }); check('slider s(1s)=1', Math.abs(o.world.sl.px - 1 - 0) <= 1e-6, `px=${o.world.sl.px} (anchor x=0, s=${o.world.sl.px})`);
  a = mk(cfg(0.5)); o = run(a, 60, { 'sl.force': 4 }); const st = a.snapshot().state['s:sl']; check('slider stops at limit', st[0] === 0.5 && st[1] === 0, `s=${st[0]} v=${st[1]}`); }

// 3. hinge door: vertical axis, half (0.5,1,0.05), centre 0.5 m from the pivot, m = 10 kg
{ const a = mk({ bodies: [], hinges: [{ id: 'door', shape: { kind: 'box', half: [0.5, 1, 0.05] }, mass: 10, pivot: [0, 1, 0], axis: [0, 1, 0], offset: [0.5, 0, 0], limits: [-3, 3] }] });
  const I = (10 / 3) * (0.25 + 0.0025) + 10 * 0.25; const th = 0.5 * (1 / I) * 1; const o = run(a, 60, { 'door.torque': 1 });
  const got = a.snapshot().state['h:door'][0]; check('hinge angle', Math.abs(got - th) <= 1e-6, `theta=${got} analytic=${th} (I=${I.toFixed(5)})`);
  const t = o.world.door; const dist = Math.hypot(t.px - 0, t.py - 1, t.pz - 0); check('hinge constraint error', Math.abs(dist - 0.5) <= 1e-9, `|c-p|=${dist}`);
  const a2 = mk({ bodies: [], hinges: [{ id: 'door', shape: { kind: 'box', half: [0.5, 1, 0.05] }, mass: 10, pivot: [0, 1, 0], axis: [0, 1, 0], offset: [0.5, 0, 0], limits: [-0.1, 0.1] }] });
  run(a2, 60, { 'door.torque': 1 }); const s2 = a2.snapshot().state['h:door']; check('hinge limit holds', s2[0] === 0.1 && s2[1] === 0, `theta=${s2[0]} w=${s2[1]}`); }

// 4. block drop on a floor (static box top at y = 0)
const floor = { id: 'floor', mode: 'static', shape: { kind: 'box', half: [10, 0.5, 10] }, position: [0, -0.5, 0] };
const drop = (rest) => ({ bodies: [floor, { id: 'block', mode: 'dynamic', mass: 1, shape: { kind: 'box', half: [0.25, 0.25, 0.25] }, position: [0, 2, 0], restitution: rest }] });
{ const a = mk(drop(0)); const tImp = Math.sqrt((2 * 1.75) / G), vImp = G * tImp; run(a, 180);
  const ev = a.events(), first = ev.find((e) => e.type === 'contact-begin'); const expect = Math.ceil(tImp / DT);
  check('first contact step', first && Math.abs(first.step - expect) <= 1, `step=${first?.step} expected~${expect} impact speed reported=${first?.speed.toFixed(3)} analytic=${vImp.toFixed(3)}`);
  check('resting height', Math.abs(a.evaluateAt().block.py - 0.25) <= 1e-6, `y=${a.evaluateAt().block.py}`);
  check('max penetration bound', a.stats().maxPenetration <= vImp * DT, `maxPen=${a.stats().maxPenetration.toExponential(3)} bound=${(vImp * DT).toFixed(4)}`);
  check('single begin event when resting', ev.filter((e) => e.type === 'contact-begin').length === 1, `begins=${ev.filter((e) => e.type === 'contact-begin').length} total=${ev.length}`); }
{ const a = mk(drop(0.5)); run(a, 240); const b = a.events().filter((e) => e.type === 'contact-begin'); check('bounce emits several ordered events, no NaN', b.length >= 2 && Number.isFinite(a.evaluateAt().block.py), `begins=${b.length} y=${a.evaluateAt().block.py.toFixed(4)}`); }

// 5. sliding friction: v0 = 3 m/s, mu = 0.5 -> stop distance v0^2/(2 mu g)
{ const a = mk({ bodies: [{ ...floor, friction: 0.5 }, { id: 'block', mode: 'dynamic', mass: 1, shape: { kind: 'box', half: [0.25, 0.25, 0.25] }, position: [0, 0.25, 0], velocity: [3, 0, 0], friction: 0.5 }] });
  run(a, 120); const d = a.evaluateAt().block.px, e = 9 / (2 * 0.5 * G); check('friction stop distance', Math.abs(d - e) <= 0.05 * e, `x=${d.toFixed(4)} analytic=${e.toFixed(4)} err=${(100 * Math.abs(d - e) / e).toFixed(2)}%`); }

// 6. layers: a body whose mask excludes the floor falls through; with the default mask it does not
{ const a = mk({ bodies: [floor, { id: 'ghost', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.2 }, position: [0, 1, 0], layer: 1, mask: 0b100 }] }); run(a, 120); check('collision layers', a.evaluateAt().ghost.py < -1, `y=${a.evaluateAt().ghost.py.toFixed(3)}`); }

// 7. kinematic mover pushes a dynamic ball (authored target sampled before the step)
{ const a = mk({ gravity: [0, 0, 0], bodies: [{ id: 'mover', mode: 'kinematic', shape: { kind: 'box', half: [0.2, 0.5, 0.5] }, position: [-2, 0, 0] }, { id: 'ball', mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.3 }, position: [0, 0, 0] }] });
  for (let i = 0; i < 90; i++) a.step(DT, { 'mover.px': -2 + (i + 1) * (2.2 / 60) }); check('kinematic pushes dynamic', a.evaluateAt().ball.px > 0.3 && a.events().some((e) => e.type === 'contact-begin'), `ball.x=${a.evaluateAt().ball.px.toFixed(3)}`); }

// 8. pick proxy
{ const a = mk(drop(0)); const hit = a.pick([0, 5, 0], [0, -1, 0]); const miss = a.pick([5, 5, 0], [0, 1, 0]); check('pick proxy', hit?.id === 'block' && Math.abs(hit.distance - 2.75) < 1e-9 && miss === null, `hit=${JSON.stringify(hit)} proxies=${a.pickProxies().length}`); }

// 9. coordinator: replay twice and seek across the collision (impact ~ tick 6 at 10 Hz lesson clock, 6 steps per tick)
const coord = () => { const a = W.rigidAdapter(drop(0.4)); a.prepare(10);
  const graph = W.WorldGraph.from([{ id: 'block', kind: 'object', local: W.IDENTITY }]);
  return { a, c: new W.WorldCoordinator({ adapters: [a], graph, ownership: [['block', 'pose', 'rigid.inhouse']], stepsPerTick: 6, lessonTicksPerSecond: 10 }) }; };
const straight = () => { const { a, c } = coord(); const states = [W.stateDigest(c.start())]; const res = [c.committed.block]; for (let t = 1; t <= 24; t++) { const w = c.advance(t); states.push(W.stateDigest(w)); res.push(w.block); } return { states, res, ev: JSON.stringify(a.events()), n: a.events().length }; };
{ const r1 = straight(), r2 = straight(); check('replay twice identical', JSON.stringify(r1.states) === JSON.stringify(r2.states) && r1.ev === r2.ev, `events=${r1.n}`);
  const { a, c } = coord(); c.start(); for (let t = 1; t <= 8; t++) c.advance(t); for (let t = 9; t <= 16; t++) c.advance(t); for (let t = 17; t <= 24; t++) c.advance(t);
  let ok = true, worst = 0; for (const t of [20, 3, 12, 6, 7, 5, 24, 0, 15]) { const w = c.seek(t); const e = r1.res[t]; worst = Math.max(worst, W.maxResidual({ block: w.block }, { block: e })); if (W.stateDigest(w) !== r1.states[t]) ok = false; }
  check('seek across collision matches straight run', ok && worst <= 1e-12, `ticks 20,3,12,6,7,5,24,0,15 worst residual=${worst}`);
  c.seek(24); check('events identical after seeks', JSON.stringify(a.events()) === r1.ev, `events=${a.events().length}`); }

// 10. invalid input and budget failures
const bad = (name, cfg) => { try { W.rigidAdapter(cfg); check(name, false, 'accepted'); } catch (e) { check(name, /rejected/.test(e.message), e.message.slice(0, 90)); } };
const sph = (id, extra = {}) => ({ id, mode: 'dynamic', mass: 1, shape: { kind: 'sphere', radius: 0.5 }, position: [0, 0, 0], ...extra });
bad('mass 0 rejected', { bodies: [sph('a', { mass: 0 })] }); bad('negative mass rejected', { bodies: [sph('a', { mass: -1 })] });
bad('NaN position rejected', { bodies: [sph('a', { position: [NaN, 0, 0] })] }); bad('zero radius rejected', { bodies: [sph('a', { shape: { kind: 'sphere', radius: 0 } })] });
bad('degenerate box rejected', { bodies: [{ ...sph('a'), shape: { kind: 'box', half: [1, 0, 1] } }] }); bad('duplicate id rejected', { bodies: [sph('a'), sph('a')] });
bad('unsupported shape rejected', { bodies: [{ ...sph('a'), shape: { kind: 'capsule', radius: 1 } }] }); bad('restitution > 1 rejected', { bodies: [sph('a', { restitution: 2 })] });
bad('zero hinge axis rejected', { bodies: [], hinges: [{ id: 'h', shape: { kind: 'box', half: [1, 1, 1] }, mass: 1, pivot: [0, 0, 0], axis: [0, 0, 0], offset: [1, 0, 0], limits: [0, 1] }] });
bad('inverted limits rejected', { bodies: [], sliders: [{ id: 's', shape: { kind: 'box', half: [1, 1, 1] }, mass: 1, anchor: [0, 0, 0], axis: [1, 0, 0], limits: [2, 1] }] });
bad('too many bodies rejected', { bodies: Array.from({ length: 65 }, (_, i) => sph(`b${i}`)) });
{ const reg = new W.AdapterRegistry(); reg.register('rigid.inhouse', () => W.rigidAdapter({ bodies: Array.from({ length: 64 }, (_, i) => sph(`b${i}`, { position: [i * 3, 0, 0] })) }));
  try { reg.activate('rigid.inhouse', 1); check('budget failure before allocation', false, 'activated'); } catch (e) { check('budget failure before allocation', /exceeds budget/.test(e.message) && reg.liveCount === 0, e.message); } }
{ const a = mk({ bodies: [sph('a')] }); try { a.step(1 / 30, {}); check('wrong dt rejected', false); } catch (e) { check('wrong dt rejected', /fixed step/.test(e.message), e.message.slice(0, 60)); } }
bad('velocity above maxSpeed rejected', { bodies: [sph('a', { velocity: [1e6, 0, 0] })] });
{ const a = mk({ gravity: [0, 0, 0], bodies: [sph('a')] }); run(a, 120, { 'a.fx': 1e6 }); const v = a.snapshot().state['d:a'][3]; check('speed clamp (maxSpeed 50)', v <= 50 + 1e-9 && Number.isFinite(a.evaluateAt().a.px), `v=${v}`); }

console.log(results.every(Boolean) ? `\nALL ${results.length} CHECKS PASS` : `\n${results.filter((x) => !x).length} of ${results.length} FAILED`);
process.exit(results.every(Boolean) ? 0 : 1);
