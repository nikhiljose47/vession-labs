// P04 — an original layered cutout character (13 flat parts, a declared joint hierarchy) lowered to P01 position and rotation tracks.
// Forward kinematics and an analytic two-bone arm solve run here, per frame, in screen pixels; every part then gets sampled x / y / rotation keys.
// It is a 2D screen-space animation: planted-foot and grip distances are measured in pixels of the 720-pixel short side, not a physics claim.
// Faces right. Static stock art (Humaaans, Open Peeps, Kenney) is NOT used here and is never given actions it does not have.
import { fail, num, hexc, finish } from './diagrams.mjs';

const rad = (d) => (d * Math.PI) / 180, dir = (a) => [Math.sin(rad(a)), Math.cos(rad(a))], add = (p, q) => [p[0] + q[0], p[1] + q[1]], mul = (p, k) => [p[0] * k, p[1] * k];
const smooth = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
export const PROP_KINDS = Object.freeze(['notebook', 'book']);
export const RIG = Object.freeze({
  id: 'cutout-a', parts: ['torso', 'head', 'eye', 'thighR', 'shinR', 'thighL', 'shinL', 'upperR', 'foreR', 'upperL', 'foreL', 'handR', 'handL'],
  hierarchy: { root: 'hip', hip: ['torso', 'thighR', 'thighL'], torso: ['head', 'upperR', 'upperL'], head: ['eye'], thighR: ['shinR'], thighL: ['shinL'], upperR: ['foreR'], upperL: ['foreL'], foreR: ['handR'], foreL: ['handL'] },
  proportions: { thigh: 0.22, shin: 0.22, torso: 0.3, upper: 0.17, fore: 0.16 }, jointLimitsDeg: { knee: [0, 40], elbow: [0, 160], hip: [-35, 35] },
  actions: ['idle', 'walk', 'reach-grip', 'carry', 'wave'], anchors: ['shoulder', 'hip', 'handR', 'handL', 'footR', 'footL'],
  notSupported: ['pick up from the ground (no bend)', 'jump', 'walk left (mirroring is not implemented)', 'expressions and lip sync', 'more than one prop'],
});

const lengths = (H0) => ({ thigh: 0.22 * H0, shin: 0.22 * H0, torso: 0.3 * H0, upper: 0.17 * H0, fore: 0.16 * H0 });
function ik(S, T, a, b) { // absolute angles (degrees from straight down, positive forward) of upper arm and forearm so the hand reaches T, elbow low
  const dx = T[0] - S[0], dy = T[1] - S[1], d = Math.min(Math.hypot(dx, dy), a + b - 1e-6), beta = (Math.atan2(dx, dy) * 180) / Math.PI, alpha = (Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)))) * 180) / Math.PI;
  const c = [beta + alpha, beta - alpha].map((u) => ({ u, e: add(S, mul(dir(u), a)) })).sort((p, q) => q.e[1] - p.e[1])[0];
  return [c.u, (Math.atan2(T[0] - c.e[0], T[1] - c.e[1]) * 180) / Math.PI];
}

/** The whole pose from joint angles: positions of every joint, in pixels. */
function pose(hip, g, a) {
  const S = [hip[0], hip[1] - g.torso], kR = add(hip, mul(dir(a.tR), g.thigh)), fR = add(kR, mul(dir(a.sR), g.shin)), kL = add(hip, mul(dir(a.tL), g.thigh)), fL = add(kL, mul(dir(a.sL), g.shin));
  const eR = add(S, mul(dir(a.uR), g.upper)), hR = add(eR, mul(dir(a.fR), g.fore)), eL = add(S, mul(dir(a.uL), g.upper)), hL = add(eL, mul(dir(a.fL), g.fore));
  return { hip, S, kR, fR, kL, fL, eR, hR, eL, hL };
}
const legAngles = (ph, A, ramp) => { const sr = Math.sin(ph) * A * ramp, sl = -sr, cr = Math.max(0, Math.cos(ph)) * 65 * ramp, cl = Math.max(0, -Math.cos(ph)) * 65 * ramp; return { tR: sr, sR: sr - cr, tL: sl, sL: sl - cl, uR: -0.75 * sl, fR: -0.75 * sl + 15 * ramp, uL: -0.75 * sr, fL: -0.75 * sr + 15 * ramp }; };

function actor(c, p) {
  const H0 = num(p.height ?? 0.46, 'height', 0.2, 0.7) * c.H, ground = num(p.groundY ?? 0.86, 'groundY', 0.5, 0.97) * c.H, x0 = num(p.from ?? 0.15, 'from', -0.2, 1.2) * c.W, g = lengths(H0), shirt = hexc(p.color, 'color', '#2471A3'), script = p.script;
  if (!Array.isArray(script) || !script.length || script.length > 8) fail('params.script', '1-8 actions', Array.isArray(script) ? script.length : typeof script, `Give actions from: ${RIG.actions.join(', ')}.`);
  const prop = p.prop === undefined ? null : { x: num(p.prop.x, 'prop.x', 0, 1) * c.W, y: num(p.prop.y, 'prop.y', 0.1, 0.95) * c.H, w: num(p.prop.w ?? 70, 'prop.w', 20, 240), h: num(p.prop.h ?? 90, 'prop.h', 20, 240), color: hexc(p.prop.color, 'prop.color', '#C0392B'), kind: p.prop.kind ?? 'notebook' };
  if (prop && !PROP_KINDS.includes(prop.kind)) fail('params.prop.kind', PROP_KINDS.join(' | '), prop.kind, 'The figure can only handle a notebook or a book; other objects are not drawn by this recipe.');
  const planeDepth = p.depth === undefined ? null : num(p.depth, 'depth', 0.05, 0.95);
  const N = c.end - c.start, fps = c.fps, t0 = Math.round(0.2 * fps); let f = t0; const acts = [];
  script.forEach((s, i) => {
    if (!RIG.actions.includes(s?.action)) fail(`params.script[${i}].action`, RIG.actions.join(' | '), s?.action, `This rig has no "${s?.action}" clip; ${RIG.notSupported.join('; ')}.`);
    const frames = Math.round(num(s.seconds, `script[${i}].seconds`, 0.3, 30) * fps); if (s.action === 'walk') num(s.to, `script[${i}].to`, -0.2, 1.2);
    if (['reach-grip', 'carry'].includes(s.action) && !prop) fail('params.prop', 'a prop to reach', 'none', 'Declare the prop the actor handles.');
    acts.push({ ...s, f0: f, f1: f + frames }); f += frames;
  });
  if (f > N - 1) fail('params.script', `at most ${(N - 1 - t0) / fps} s of actions in this scene`, `${((f - t0) / fps).toFixed(1)} s`, 'Shorten the actions or lengthen the scene.');
  const ph = (k) => 2 * Math.PI * (k / fps) / 1.0; // one stride cycle per second
  const idleA = { tR: 0, sR: 0, tL: 0, sL: 0, uR: 3, fR: 10, uL: 3, fL: 10 };
  // 1. the walks: choose each stride scale so the walk covers exactly its distance, with the stance foot held still on the ground
  const walkRun = (a, startX, scale) => {
    const out = []; let x = startX, prev = null;
    for (let k = 0; k <= a.f1 - a.f0; k++) {
      const dur = a.f1 - a.f0, ramp = smooth(Math.min(k / (0.5 * fps), (dur - k) / (0.5 * fps), 1)), ang = { ...idleA, ...legAngles(ph(k), 28 * scale, ramp) }, down = (l) => (l === 'R' ? g.thigh * Math.cos(rad(ang.tR)) + g.shin * Math.cos(rad(ang.sR)) : g.thigh * Math.cos(rad(ang.tL)) + g.shin * Math.cos(rad(ang.sL)));
      const stance = Math.cos(ph(k)) < 0 ? 'R' : 'L', hip = [x, ground - Math.max(down('R'), down('L'))], pz = pose(hip, g, ang), rel = stance === 'R' ? pz.fR[0] - hip[0] : pz.fL[0] - hip[0];
      if (prev && prev.stance) x -= rel - prev[stance]; out.push({ x, ang, stance }); prev = { stance, R: pose([0, 0], g, ang).fR[0], L: pose([0, 0], g, ang).fL[0] }; prev[stance] = rel; if (k) { /* continue */ }
    }
    return out;
  };
  const walkOf = (a, startX) => { const D = a.to * c.W - startX; if (D <= 4) fail(`params.script.walk.to`, `a point to the right of x = ${(startX / c.W).toFixed(2)}`, a.to, 'This rig walks right only.'); let lo = 0.02, hi = 1.6; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2, r = walkRun(a, startX, mid); if (r.at(-1).x - startX < D) lo = mid; else hi = mid; } const r = walkRun(a, startX, (lo + hi) / 2); if (Math.abs(r.at(-1).x - startX - D) > 2) fail('params.script.walk', 'a distance this stride range can cover in that time', `${(D / c.W).toFixed(2)} of the width in ${((a.f1 - a.f0) / fps).toFixed(1)} s`, 'Change the time or the distance.'); return { run: r, scale: (lo + hi) / 2 }; };
  // 2. per-frame state
  const frames = new Array(N), propRest = prop ? [prop.x, prop.y] : null, carry = (S) => [S[0] + 0.2 * H0, S[1] + 0.1 * H0], gripPoint = prop ? [prop.x, prop.y - prop.h / 2] : null, walks = new Map();
  let x = x0, wx = x0, reachFrom = null, last = idleA; const reachAct = acts.find((q) => q.action === 'reach-grip'), carryAct = acts.find((q) => q.action === 'carry'), graspFrame = reachAct ? reachAct.f1 - 1 : Infinity;
  for (const a of acts) if (a.action === 'walk') { const w = walkOf(a, wx); walks.set(a, w); wx = w.run.at(-1).x; }
  if (carryAct && !reachAct) fail('params.script', 'a reach-grip before carry', 'carry only', 'The actor can only carry what it has gripped.');
  if (carryAct && reachAct && carryAct.f0 < reachAct.f1) fail('params.script', 'carry after reach-grip', 'carry first', 'Reorder the actions.');
  for (let k = 0; k < N; k++) {
    const a = acts.find((q) => k >= q.f0 && k < q.f1) ?? null, down = (an, L) => (L === 'R' ? g.thigh * Math.cos(rad(an.tR)) + g.shin * Math.cos(rad(an.sR)) : g.thigh * Math.cos(rad(an.tL)) + g.shin * Math.cos(rad(an.sL)));
    let ang = { ...idleA }, stance = null, hip;
    if (a?.action === 'walk') { const w = walks.get(a), sm = w.run[Math.min(w.run.length - 1, k - a.f0)]; x = sm.x; ang = { ...sm.ang }; stance = sm.stance; hip = [x, ground - Math.max(down(ang, 'R'), down(ang, 'L'))]; }
    else { if (k > 0 && acts.some((q) => q.action === 'walk' && k >= q.f1)) x = walks.get([...acts].reverse().find((q) => q.action === 'walk' && k >= q.f1)).run.at(-1).x; hip = [x, ground - g.thigh - g.shin]; }
    const S = [hip[0], hip[1] - g.torso], held = k >= graspFrame;
    if (a?.action === 'reach-grip') {
      if (reachFrom === null) reachFrom = pose(hip, g, { ...last }).hR;
      const t = smooth((k - a.f0) / Math.max(1, a.f1 - 1 - a.f0)), T = lerp(reachFrom, gripPoint, t);
      if (k === graspFrame && Math.hypot(gripPoint[0] - S[0], gripPoint[1] - S[1]) > (g.upper + g.fore) * 0.98) fail('params.prop', `within ${Math.round((g.upper + g.fore) * 0.98)} px of the shoulder`, `${Math.round(Math.hypot(gripPoint[0] - S[0], gripPoint[1] - S[1]))} px away`, 'The prop is out of reach; walk closer or move it.');
      [ang.uR, ang.fR] = ik(S, T, g.upper, g.fore);
    } else if (held) {
      const ct = carryAct ? smooth((k - carryAct.f0) / Math.max(1, carryAct.f1 - 1 - carryAct.f0)) : 0;
      [ang.uR, ang.fR] = ik(S, lerp(gripPoint, carry(S), carryAct ? Math.min(1, ct) : 0), g.upper, g.fore);
    }
    if (a?.action === 'wave') { const tt = (k - a.f0) / fps; ang.uL = 150; ang.fL = 170 + 28 * Math.sin(2 * Math.PI * 1.5 * tt); }
    frames[k] = { hip, ang, pz: pose(hip, g, ang), stance, held }; last = ang;
  }
  // 3. parts -> tracks. A limb is a rect drawn vertically: its centre sits at the middle of the bone and it is rotated by minus the bone angle.
  const W = c.W, H = c.H, id = (s) => `${c.id}-${s.toLowerCase()}`, wd = { thigh: 0.075 * H0, shin: 0.06 * H0, upper: 0.055 * H0, fore: 0.048 * H0 };
  const bone = (J, a, L) => ({ c: add(J, mul(dir(a), L / 2)), r: -a });
  const partAt = (fr) => { const { pz, ang, hip } = fr; return {
    torso: { c: [hip[0], hip[1] - g.torso / 2] }, head: { c: [pz.S[0], pz.S[1] - 0.11 * H0] }, eye: { c: [pz.S[0] + 0.03 * H0, pz.S[1] - 0.12 * H0] },
    thighR: bone(hip, ang.tR, g.thigh), shinR: bone(pz.kR, ang.sR, g.shin), thighL: bone(hip, ang.tL, g.thigh), shinL: bone(pz.kL, ang.sL, g.shin),
    upperR: bone(pz.S, ang.uR, g.upper), foreR: bone(pz.eR, ang.fR, g.fore), upperL: bone(pz.S, ang.uL, g.upper), foreL: bone(pz.eL, ang.fL, g.fore), handR: { c: pz.hR }, handL: { c: pz.hL } }; };
  const keyFrames = new Set([0, N - 1, ...acts.flatMap((a) => [a.f0, a.f1].filter((q) => q < N))]), step = Math.max(3, Math.ceil(N / 118)); for (let k = 0; k < N; k += step) keyFrames.add(k);
  for (let k = 1; k < N; k++) if (frames[k].stance !== frames[k - 1].stance) { keyFrames.add(k); keyFrames.add(k - 1); } // a foot lands or lifts exactly here
  const kf = [...keyFrames].sort((a, b) => a - b), skin = '#F5CBA7', ink = '#1B2A41', trou = '#34495E';
  const spec = { torso: ['rect', 0.15 * H0, g.torso + 0.02 * H0, shirt, 0.5], head: ['ellipse', 0.15 * H0, 0.16 * H0, skin, 0.52], eye: ['ellipse', 0.022 * H0, 0.022 * H0, ink, 0.53], thighR: ['rect', wd.thigh, g.thigh, trou, 0.55], shinR: ['rect', wd.shin, g.shin, trou, 0.55], thighL: ['rect', wd.thigh, g.thigh, '#2C3E50', 0.45], shinL: ['rect', wd.shin, g.shin, '#2C3E50', 0.45], upperR: ['rect', wd.upper, g.upper, shirt, 0.56], foreR: ['rect', wd.fore, g.fore, skin, 0.56], upperL: ['rect', wd.upper, g.upper, '#1F618D', 0.44], foreL: ['rect', wd.fore, g.fore, skin, 0.44], handR: ['ellipse', 0.056 * H0, 0.056 * H0, skin, 0.57], handL: ['ellipse', 0.056 * H0, 0.056 * H0, skin, 0.43] };
  const objs = [], tracks = [], P0 = partAt(frames[0]), samples = {};
  for (const name of RIG.parts) {
    const [type, w, h, fill, depth] = spec[name], c0 = P0[name].c; samples[name] = kf.map((k) => partAt(frames[k])[name]);
    objs.push({ id: id(name), type, x: c0[0] / W, y: c0[1] / H, w: w / W, h: h / H, fill, color: type === 'rect' || name === 'head' ? ink : fill, strokeWidth: 2, depth, ...(type === 'rect' ? { radius: 0.3 } : {}) });
    tracks.push({ target: id(name), property: 'x', interpolation: 'linear', keys: kf.map((k, i) => ({ frame: c.start + k, value: samples[name][i].c[0] / W })) }, { target: id(name), property: 'y', interpolation: 'linear', keys: kf.map((k, i) => ({ frame: c.start + k, value: samples[name][i].c[1] / H })) });
    if (samples[name][0].r !== undefined) tracks.push({ target: id(name), property: 'rotation', interpolation: 'linear', keys: kf.map((k, i) => ({ frame: c.start + k, value: Math.round(samples[name][i].r * 10) / 10 })) });
  }
  const handOf = (fr) => fr.pz.hR;
  if (prop) {
    const cx = (fr) => { const h = handOf(fr); return fr.held ? [h[0] + 0.0 * prop.w, h[1] + prop.h / 2] : propRest; };
    objs.push({ id: id('prop'), type: 'rect', x: propRest[0] / W, y: propRest[1] / H, w: prop.w / W, h: prop.h / H, fill: prop.color, color: ink, strokeWidth: 3, depth: 0.6, radius: 0.08 }, { id: id('spine'), type: 'rect', x: (propRest[0] - prop.w * 0.38) / W, y: propRest[1] / H, w: (prop.w * 0.14) / W, h: prop.h / H, fill: ink, color: ink, strokeWidth: 1, depth: 0.61 });
    tracks.push({ target: id('prop'), property: 'x', interpolation: 'linear', keys: kf.map((k) => ({ frame: c.start + k, value: cx(frames[k])[0] / W })) }, { target: id('prop'), property: 'y', interpolation: 'linear', keys: kf.map((k) => ({ frame: c.start + k, value: cx(frames[k])[1] / H })) },
      { target: id('spine'), property: 'x', interpolation: 'linear', keys: kf.map((k) => ({ frame: c.start + k, value: (cx(frames[k])[0] - prop.w * 0.38) / W })) }, { target: id('spine'), property: 'y', interpolation: 'linear', keys: kf.map((k) => ({ frame: c.start + k, value: cx(frames[k])[1] / H })) });
  }
  if (planeDepth !== null) { objs.sort((a, b) => a.depth - b.depth); for (const o of objs) o.depth = planeDepth; } // one plane for the whole figure; draw order keeps back limbs behind
  // 4. measure what was actually keyed: replay the keyed tracks frame by frame and compare with the geometry
  const at = (list, k) => { let i = 0; while (i + 2 < kf.length && kf[i + 1] <= k) i++; const t = kf[i + 1] === kf[i] ? 0 : (k - kf[i]) / (kf[i + 1] - kf[i]); return [list[i].c[0] + (list[i + 1].c[0] - list[i].c[0]) * t, list[i].c[1] + (list[i + 1].c[1] - list[i].c[1]) * t, (list[i].r ?? 0) + ((list[i + 1].r ?? 0) - (list[i].r ?? 0)) * t]; };
  const foot = (side, k) => { const s = at(samples[`shin${side}`], k), a = -s[2]; return [s[0] + (Math.sin(rad(a)) * g.shin) / 2, s[1] + (Math.cos(rad(a)) * g.shin) / 2]; };
  let drift = 0, lift = 0, geom = 0; const px720 = 720 / Math.min(W, H);
  for (let k = 1; k < N; k++) if (frames[k].stance && frames[k - 1].stance === frames[k].stance) {
    let k0 = k; while (k0 > 0 && frames[k0 - 1].stance === frames[k].stance) k0--;
    const a = foot(frames[k].stance, k0), b = foot(frames[k].stance, k), side = frames[k].stance, fp = (q) => frames[q].pz[`f${side}`];
    drift = Math.max(drift, Math.abs(a[0] - b[0]) * px720); lift = Math.max(lift, Math.abs(ground - b[1]) * px720); geom = Math.max(geom, Math.abs(fp(k0)[0] - fp(k)[0]) * px720);
  }
  let gap = 0;
  if (prop) { const ps = kf.map((k) => ({ c: (frames[k].held ? [frames[k].pz.hR[0], frames[k].pz.hR[1] + prop.h / 2] : propRest) }));
    for (let k = 0; k < N; k++) if (frames[k].held) { const s = at(samples.foreR, k), an = -s[2], hand = [s[0] + (Math.sin(rad(an)) * g.fore) / 2, s[1] + (Math.cos(rad(an)) * g.fore) / 2], pc = at(ps, k); gap = Math.max(gap, Math.hypot(hand[0] - pc[0], hand[1] - (pc[1] - prop.h / 2)) * (720 / Math.min(W, H))); } }
  return finish(c, objs, tracks, { rig: RIG.id, actions: acts.map((a) => ({ action: a.action, from: ((a.f0) / fps).toFixed(2), to: ((a.f1) / fps).toFixed(2) })), plantedFootDriftPx720: Math.round(drift * 10) / 10, plantedFootGeometryDriftPx720: Math.round(geom * 10) / 10, plantedFootLiftPx720: Math.round(lift * 10) / 10, graspGapPx720: Math.round(gap * 10) / 10, keysPerTrack: kf.length, held: prop ? frames.some((q) => q.held) : false });
}

export const RIG_RECIPES = Object.freeze({
  'cutout-actor': { title: 'Original layered cutout character (13 parts) that walks, reaches, grips, carries and waves', build: actor,
    params: [{ name: 'script', type: 'list', required: true, note: `1-8 of { action: ${RIG.actions.join(' | ')}, seconds, to (walk, 0..1 of the width) }` }, { name: 'from', type: 'number', note: 'start x, fraction of the width' }, { name: 'groundY', type: 'number', note: '0.5..0.97' }, { name: 'height', type: 'number', note: 'fraction of the height, 0.2..0.7' }, { name: 'color', type: 'colour', note: 'shirt colour' }, { name: 'prop', type: 'object', note: '{ kind: notebook | book, x, y (centre, fractions), w, h px, color } the one prop it may grip' }, { name: 'depth', type: 'number', note: '2.5D only: the one plane the whole figure stands on, 0.05..0.95' }],
    example: { recipeId: 'cutout-actor', params: { from: 0.12, script: [{ action: 'walk', to: 0.5, seconds: 3 }, { action: 'reach-grip', seconds: 1.2 }, { action: 'carry', seconds: 1 }, { action: 'wave', seconds: 2 }], prop: { x: 0.62, y: 0.6, w: 70, h: 90 } } } },
});
