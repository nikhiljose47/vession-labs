// CF03.5 motion baker (build time only). Composes reusable primitives on a VRoid-skeleton character from a structured plan and bakes ONE
// ordinary clip per actor, exactly like the CF02.5 recipes it reuses (openRig, two-bone IK, finger/contact fitting, the emotion tables).
// No new animation engine: the base pose is the actor's own clip, overlays are IK + curl, travel sits under the root (ADR 0081), and
// playback only plays the clip, so seek and replay stay deterministic. Nothing here knows about any one story, character or object.
//
// Plan (all units metres / seconds, Y up, heading psi = angle from +Z towards +X):
//   { fps, seconds, actors: { id: { rig, home:[x,z], heading } }, objects: { id: { box:{w,d,h}, segments:[...] } },
//     tracks: { actorId: { move:[{t0,t1,kind:'stand'|'walk', ...}], grips:[...], gestures:[...], looks:[...] } },
//     obstacles:[{x0,x1,z0,z1,h}] }
// Segments: stand {at:[x,z], heading}; walk {path:[[x,z],...], obstacle?}. Grips: {t0,t1,hand:'L'|'R'|'both',object,mode:'sides'|'support'|'press'|'tape', ramp}.
// Gestures: knock {t0,t1,hand,at:[x,y,z],normal:[x,y,z],count}, emote {t0,t1,emotion}. Looks: {t0,t1,at:[x,y,z] | actor}.
import { writeFile } from 'node:fs/promises';
import { add, axisAngle, cross, dot, len, mix, mul, norm, openRig, qinv, qmul, qnorm, qrot, slerp, smooth, sub } from './cf025-contact.mjs';
import { EMOTIONS } from './cf025-emotion.mjs';

const Y = [0, 1, 0], Z = [0, 0, 1];
const MORPH = { angry: 'target_0', fun: 'target_1', joy: 'target_2', sorrow: 'target_3', surprised: 'target_4', blink: 'target_12', aah: 'target_29' };
const yawQ = (a) => axisAngle(Y, a);
const boxDist = (pt, p, box) => { const q = qrot(yawQ(-p.yaw), sub(pt, p.p)), d = [Math.abs(q[0]) - box.w / 2, Math.abs(q[1]) - box.h / 2, Math.abs(q[2]) - box.d / 2]; return Math.max(...d) < 0 ? Math.max(...d) : Math.hypot(...d.map((c) => Math.max(c, 0))); };
const dir = (psi) => [Math.sin(psi), 0, Math.cos(psi)];
const side = (psi) => [Math.cos(psi), 0, -Math.sin(psi)]; // the character's LEFT (+X when facing +Z)
const bone = (s, ...names) => names.map((n) => `J_Bip_${s}_${n}`);
const SIDES = { L: { sign: 1, arm: bone('L', 'UpperArm', 'LowerArm', 'Hand'), leg: bone('L', 'UpperLeg', 'LowerLeg', 'Foot'), fingers: ['Index', 'Middle', 'Ring', 'Little'].map((f) => [1, 2, 3].map((j) => `J_Bip_L_${f}${j}`)), thumb: [1, 2, 3].map((j) => `J_Bip_L_Thumb${j}`) },
  R: { sign: -1, arm: bone('R', 'UpperArm', 'LowerArm', 'Hand'), leg: bone('R', 'UpperLeg', 'LowerLeg', 'Foot'), fingers: ['Index', 'Middle', 'Ring', 'Little'].map((f) => [1, 2, 3].map((j) => `J_Bip_R_${f}${j}`)), thumb: [1, 2, 3].map((j) => `J_Bip_R_Thumb${j}`) } };

// ---- 3x3 helpers: rotation that takes frame (f0, n0) to (f1, n1)
const basis = (f, n) => { const a = norm(f), c = norm(cross(a, n)), b = norm(cross(c, a)); return [a, b, c]; }; // columns
const matQuat = (m) => { // m = rows of a rotation matrix
  const [m00, m01, m02] = m[0], [m10, m11, m12] = m[1], [m20, m21, m22] = m[2], tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return qnorm([(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]); }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return qnorm([s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]); }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return qnorm([(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]); }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return qnorm([(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]);
};
/** World rotation taking frame0 (fingers f0, palm n0) onto frame1. */
function frameRotation(f0, n0, f1, n1) {
  const A = basis(f0, n0), B = basis(f1, n1); // columns
  const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => A.reduce((s, _, k) => s + B[k][r] * A[k][c], 0)));
  return matQuat(R);
}

/** Open an actor: its rig plus what the baker needs to know about the clip: neutral stance, walk cycle, hand frames. */
export async function openActor(path, fps = 30) {
  const rig = await openRig(path, fps);
  const node = rig.node, hips = node('J_Bip_C_Hips'), root = node('Root');
  const stand = rig.sample('story', 3.35); // the CF02.5 neutral stance (faces +Z, left is +X)
  const standW = rig.world(stand);
  const hand0 = {};
  for (const [s, S] of Object.entries(SIDES)) {
    const hw = standW.get(node(S.arm[2]));
    const f0 = norm(sub(standW.get(node(S.fingers[1][0])).p, hw.p));
    hand0[s] = { q: hw.q, f0, n0: [-S.sign, 0, 0] }; // hanging hands: fingers down-ish, palm towards the body
  }
  // walk cycle: the long walk in the clip; find the period from the left foot's forward lead
  const lf = node('J_Bip_L_Foot'), t0 = 30, t1 = 42, step = 1 / 60;
  const lead = []; for (let t = t0; t <= t1; t += step) { const w = rig.world(rig.sample('story', t)); lead.push({ t, v: w.get(lf).p[0] - w.get(hips).p[0], x: w.get(hips).p[0] }); }
  const peaks = []; for (let i = 2; i < lead.length - 2; i++) if (lead[i].v > lead[i - 1].v && lead[i].v >= lead[i + 1].v && lead[i].v > lead[i - 2].v && lead[i].v >= lead[i + 2].v && lead[i].v > 0.05) peaks.push(lead[i]);
  const cycle = { t0: peaks[1].t, period: (peaks.at(-1).t - peaks[1].t) / (peaks.length - 2), stride: (peaks.at(-1).x - peaks[1].x) / (peaks.length - 2), facing: Math.PI / 2 };
  const floor = Math.min(...[node('J_Bip_L_Foot'), node('J_Bip_R_Foot')].map((n) => standW.get(n).p[1]));
  const hipsStand = standW.get(hips);
  // a rig without face morph targets (a body-only character) is allowed: it acts with posture and gaze, no facial expression
  const face = rig.document.getRoot().listNodes().find((n) => n.getMesh()?.listPrimitives()[0]?.listTargets().length) ?? null;
  const targets = face ? face.getMesh().getExtras().targetNames : [];
  const shadowY = standW.get(node('shadow')).p[1];
  const fingerSurface = Object.fromEntries(Object.entries(SIDES).map(([s, S]) => [s, rig.surface((owner) => [...S.fingers.flat(), ...S.thumb].includes(owner))]));
  const handSurface = Object.fromEntries(Object.entries(SIDES).map(([s, S]) => [s, rig.surface((owner) => owner === S.arm[2] || owner === S.arm[1])]));
  const bodySurface = rig.surface((owner) => /Spine|Chest|Hips|Neck/.test(owner));
  return { rig, node, shadowY, hips, root, stand, standW, hand0, cycle, ankleH: floor, hipsY: hipsStand.p[1], face, targets, fingerSurface, handSurface, bodySurface, fps };
}

// ---- timeline helpers
const active = (list, t) => list?.find((s) => t >= s.t0 && t <= s.t1);
const env = (t, a, b, ramp = 0.4) => smooth(t, a, a + ramp) * (1 - smooth(t, b - ramp, b));

/** A polyline walked by distance. */
function route(points) {
  const parts = points.slice(1).map((b, i) => ({ a: points[i], b, length: Math.hypot(b[0] - points[i][0], b[1] - points[i][1]) }));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const at = (s) => { let r = Math.max(0, Math.min(total, s)); for (const p of parts) { if (r <= p.length || p === parts.at(-1)) { const u = p.length ? r / p.length : 0; return [p.a[0] + (p.b[0] - p.a[0]) * u, p.a[1] + (p.b[1] - p.a[1]) * u]; } r -= p.length; } return points[0]; };
  const heading = (s) => { const a = at(Math.max(0, s - 0.3)), b = at(Math.min(total, s + 0.3)); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
  return { total, at, heading };
}

/** Where an actor is (ground position, heading, walking weight, distance walked) at time t, from its move segments. */
export function locomotion(track, t, cycle) {
  const seg = track.move.find((s) => t >= s.t0 && t < s.t1) ?? (t < track.move[0].t0 ? track.move[0] : track.move.at(-1));
  if (seg.kind === 'stand') {
    const i = track.move.indexOf(seg), prev = track.move[i - 1];
    let heading = seg.heading;
    if (prev) { const h0 = prev.kind === 'stand' ? prev.heading : (prev.route ??= route(prev.path)).heading(prev.route.total), dh = Math.atan2(Math.sin(seg.heading - h0), Math.cos(seg.heading - h0)), u = smooth(t - seg.t0, 0, seg.turn ?? 0.8); heading = h0 + dh * u; }
    return { pos: seg.at, heading, moving: 0, phase: 0, speed: 0, seg };
  }
  const r = seg.route ??= route(seg.path), dur = seg.t1 - seg.t0, ramp = Math.min(0.7, dur / 3), cruise = r.total / (dur - ramp);
  const u = Math.max(0, Math.min(dur, t - seg.t0));
  const s = u < ramp ? (cruise * u * u) / (2 * ramp) : u > dur - ramp ? r.total - (cruise * (dur - u) ** 2) / (2 * ramp) : cruise * (u - ramp / 2);
  const speed = u < ramp ? (cruise * u) / ramp : u > dur - ramp ? (cruise * (dur - u)) / ramp : cruise;
  const phase = (s + (seg.phase0 ?? 0) * cycle.stride) / cycle.stride;
  return { pos: r.at(s), heading: r.heading(s), moving: smooth(speed / (cruise || 1), 0.05, 0.6) * (r.total > 0 ? 1 : 0), phase, speed, s, seg };
}

/** Where along a walk the obstacle sits, and a phase offset that keeps every planted foot clear of it (step over, never on). */
export function clearPhase(actor, seg, obstacle) {
  const r = (seg.route ??= route(seg.path)), { cycle, node, rig } = actor;
  const lf = node('J_Bip_L_Foot'), rf = node('J_Bip_R_Foot'), hips = actor.hips;
  const plants = [lf, rf].map((f) => {
    const ys = [], xs = []; for (let u = 0; u < 120; u++) { const w = rig.world(rig.sample('story', cycle.t0 + (u / 120) * cycle.period)); ys.push(w.get(f).p[1]); xs.push(w.get(f).p[0] - w.get(hips).p[0]); }
    const low = Math.min(...ys); const down = ys.map((y) => y < low + 0.03);
    const idx = down.map((d, i) => (d ? i : -1)).filter((i) => i >= 0);
    const mid = idx.length ? idx.reduce((a, b) => a + b, 0) / idx.length / 120 : 0; // cycle fraction of planting (approx., contiguous)
    return { mid, count: idx.length / 120, x: xs[Math.round(mid * 119)] };
  });
  const along = ((obstacle.x0 + obstacle.x1) / 2 - seg.path[0][0]) * Math.sign(seg.path.at(-1)[0] - seg.path[0][0] || 1); // route distance, straight paths
  const half = Math.abs(obstacle.x1 - obstacle.x0) / 2 + 0.22;
  let best = 0, score = -1;
  for (let k = 0; k < 100; k++) {
    const p0 = k / 100;
    let worst = Infinity;
    for (const pl of plants) for (let n = -2; n < r.total / cycle.stride + 3; n++) { const centre = (n + pl.mid - p0) * cycle.stride + pl.x; worst = Math.min(worst, Math.abs(centre - along) - half); }
    if (worst > score) { score = worst; best = p0; }
  }
  return { phase0: best, clearanceM: +score.toFixed(3) };
}

// ---- parcel / object pose from its segments
export function objectPose(obj, t, poseOfActor, poseOfObject) {
  const one = (s) => {
    if (s.kind === 'fixed') return { p: s.pos, yaw: s.yaw ?? 0 };
    // hinged part (door leaf, parcel flap): turns about a vertical hinge from yaw0 to yaw1 over open:[ta,tb]; arm is the
    // part's centre relative to the hinge when closed, so the centre swings on a circle and the hinge edge stays put
    // attached part (parcel flap): hinge at a parent-local point, turned yawOff about the parent's yaw, tilted (pitch, about its
    // own hinge axis = local x) from pitch0 to pitch1 over open:[ta,tb]; the renderer composes Ry(yaw)*Rx(pitch)
    if (s.kind === 'attached') { const q = poseOfObject(s.parent), [ta, tb] = s.open ?? [s.t0, s.t1], c = Math.cos(q.yaw), sn = Math.sin(q.yaw), [lx, ly, lz] = s.local; const pitch = s.pitch0 + (s.pitch1 - s.pitch0) * smooth(t, ta, tb), yaw = q.yaw + s.yawOff;
      // the model's box centre (model-local `centre`) turned by Ry(yaw)*Rx(pitch), added to the hinge point
      const [cx, cy0, cz0] = s.centre ?? [0, 0, 0], cp = Math.cos(pitch), sp = Math.sin(pitch), cy = cy0 * cp - cz0 * sp, cz = cy0 * sp + cz0 * cp, cw = Math.cos(yaw), sw = Math.sin(yaw);
      return { p: [q.p[0] + c * lx + sn * lz + cw * cx + sw * cz, q.p[1] + ly + cy, q.p[2] - sn * lx + c * lz - sw * cx + cw * cz], yaw, pitch }; }
    if (s.kind === 'hinge') { const [ta, tb] = s.open ?? [s.t0, s.t1], a = s.angle0 !== undefined ? s.angle0 + (s.angle1 - s.angle0) * smooth(t, ta, tb) : (s.yaw1 - s.yaw0) * smooth(t, ta, tb), c = Math.cos(a), sn = Math.sin(a), [ax, ay, az] = s.arm; return { p: [s.hinge[0] + c * ax + sn * az, s.hinge[1] + ay, s.hinge[2] - sn * ax + c * az], yaw: s.yaw0 + a }; }
    if (s.kind === 'rel') { const a = poseOfActor(s.actor, t); const lat = side(a.heading), f = dir(a.heading); return { p: add(add(add(a.hips0, mul(lat, s.offset[0])), [0, s.offset[1], 0]), mul(f, s.offset[2])), yaw: a.heading + (s.yaw ?? 0) }; }
    throw new Error(`unknown object segment ${s.kind}`);
  };
  const segs = obj.segments;
  let i = segs.findIndex((s) => t >= s.t0 && t < s.t1); if (i < 0) i = t < segs[0].t0 ? 0 : segs.length - 1;
  let cur = one(segs[i]);
  const blendOf = (j, k) => { const w = segs[k].blend ?? 0.5, c = segs[j].t1; return { w, c }; };
  const next = segs[i + 1], prev = segs[i - 1];
  if (next) { const { w, c } = blendOf(i, i + 1); if (t > c - w / 2) { const u = smooth(t, c - w / 2, c + w / 2); const b = one(next); cur = { p: mix(cur.p, b.p, u), yaw: cur.yaw + (b.yaw - cur.yaw) * u, pitch: (cur.pitch ?? 0) + ((b.pitch ?? 0) - (cur.pitch ?? 0)) * u }; } }
  if (prev) { const { w, c } = blendOf(i - 1, i); if (t < c + w / 2) { const u = smooth(t, c - w / 2, c + w / 2); const a = one(prev); cur = { p: mix(a.p, cur.p, u), yaw: a.yaw + (cur.yaw - a.yaw) * u, pitch: (a.pitch ?? 0) + ((cur.pitch ?? 0) - (a.pitch ?? 0)) * u }; } }
  return cur;
}

/** Anchor points of a box-shaped object at a pose, for sides (palms on the lateral faces), support (palms under) and press/tape (on the lid). */
export function anchors(box, pose, mode) {
  const lat = side(pose.yaw), f = dir(pose.yaw), c = pose.p, hw = box.w / 2, hh = box.h / 2;
  if (mode === 'sides') return { L: { p: add(c, mul(lat, hw + 0.012)), f: f, n: mul(lat, -1) }, R: { p: add(c, mul(lat, -(hw + 0.012))), f: f, n: lat } };
  if (mode === 'support') { const back = mul(f, -0.07); return { L: { p: add(c, add(add(mul(lat, 0.06), back), [0, -(hh + 0.012), 0])), f: f, n: Y }, R: { p: add(c, add(add(mul(lat, -0.06), back), [0, -(hh + 0.012), 0])), f: f, n: Y } }; } // wrist behind the centre so the palm, not the forearm, sits under the box
  return { L: { p: add(c, add(mul(lat, 0.06), [0, hh + 0.012, 0])), f: f, n: [0, -1, 0] }, R: { p: add(c, add(mul(lat, -0.06), [0, hh + 0.012, 0])), f: f, n: [0, -1, 0] } };
}

/** Bake every actor of a plan. Returns { glbs, objects (per-tick poses), metrics }. */
export function catmull(pts, per = 12) {
  const P = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))], out = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < per; k++) { const t = k / per, t2 = t * t, t3 = t2 * t; out.push([0, 1].map((c) => 0.5 * (2 * P(i)[c] + (-P(i - 1)[c] + P(i + 1)[c]) * t + (2 * P(i - 1)[c] - 5 * P(i)[c] + 4 * P(i + 1)[c] - P(i + 2)[c]) * t2 + (-P(i - 1)[c] + 3 * P(i)[c] - 3 * P(i + 1)[c] + P(i + 2)[c]) * t3))); }
  out.push([...pts.at(-1)]); return out;
}
export async function bake(plan, { out = {} } = {}) {
  const fps = plan.fps ?? 30, frames = Math.round(plan.seconds * fps) + 1;
  const actors = {};
  for (const [id, a] of Object.entries(plan.actors)) actors[id] = { ...a, name: id, ...(await openActor(a.rig, fps)) };
  // curved walks: {kind:'walk', curve:true} turns the polyline into a Catmull-Rom curve (dense polyline, heading follows the tangent)
  for (const tr of Object.values(plan.tracks)) for (const seg of tr.move) if (seg.kind === 'walk' && seg.curve && seg.path.length > 2 && !seg.curved) seg.path = catmull(seg.path), seg.curved = true;
  for (const [id, tr] of Object.entries(plan.tracks)) for (const seg of tr.move) if (seg.obstacle && seg.kind === 'walk' && seg.phase0 === undefined) Object.assign(seg, clearPhase(actors[id], seg, plan.obstacles.find((o) => o.id === seg.obstacle)));
  const metrics = { penetrationMm: { fingers: 0, hands: 0, body: 0 }, objectJumpMm: 0, handOffObjectMm: 0, footSlipMm: 0 };
  const ground = (x, z) => 0; void ground;
  // body pose of an actor at time t without overlays that depend on objects (used for object anchoring)
  const hips0 = (id, t) => { const A = actors[id], L = locomotion(plan.tracks[id], t, A.cycle); return { hips0: [L.pos[0], A.hipsY, L.pos[1]], heading: L.heading }; };
  const objects = Object.fromEntries(Object.entries(plan.objects ?? {}).map(([id, o]) => [id, { ...o, id, poses: [] }]));
  for (let f = 0; f < frames; f++) { const t = f / fps; for (const o of Object.values(objects)) o.poses.push(objectPose(o, t, hips0, (pid) => objects[pid].poses[f])); }

  const glbs = {};
  for (const [id, A] of Object.entries(actors)) {
    const { rig, node, hips, root, cycle } = A, track = plan.tracks[id];
    const poses = [], weights = [];
    let lastObj = null;
    for (let f = 0; f < frames; f++) {
      const t = f / fps, L = locomotion(track, t, cycle);
      if (plan.only && (t < plan.only[0] || t > plan.only[1])) { poses.push(new Map([...A.stand].map(([n, v]) => [n, { p: [...v.p], q: [...v.q] }]))); weights.push(...A.targets.map(() => 0)); continue; }
      // ---- base pose: stance blended into the actor's own walk cycle
      const stand = A.stand, ph = ((L.phase % 1) + 1) % 1, walk = rig.sample('story', cycle.t0 + ph * cycle.period);
      const pose = new Map([...stand].map(([n, v]) => [n, { p: [...v.p], q: [...v.q] }]));
      const m = L.moving;
      for (const [n, v] of pose) { const w = walk.get(n); v.q = slerp(v.q, w.q, m); if (n !== hips && n !== root) v.p = mix(v.p, w.p, m); }
      // hips: world position from the route; bob and sway come from the cycle; yaw turns the whole body to the heading
      const sw = rig.world(walk).get(hips).p, hs = rig.world(stand).get(hips).p;
      const swayZ = sw[2] - (A.walkMeanZ ??= rig.world(rig.sample('story', cycle.t0)).get(hips).p[2]);
      // the walk source faces +X (psi = pi/2); the stance faces +Z (psi = 0). Turn each to the heading, then blend.
      const par = rig.world(pose).get(rig.parent.get(hips)), wStand = rig.world(stand).get(hips).q, wWalk = rig.world(walk).get(hips).q;
      const worldQ = slerp(qmul(yawQ(L.heading), wStand), qmul(yawQ(L.heading - cycle.facing), wWalk), m);
      pose.get(hips).q = qmul(qinv(par.q), worldQ);
      const lateral = side(L.heading);
      const walkY = sw[1], bob = mix([0, hs[1], 0], [0, walkY, 0], m)[1];
      const wantP = [L.pos[0] + lateral[0] * swayZ * m * -1, bob, L.pos[1] + lateral[2] * swayZ * m * -1];
      pose.get(hips).p = qrot(qinv(par.q), sub(wantP, par.p));
      // The rig carries a blob shadow and the CF02 notebook as joints: the shadow stays under the actor, the notebook is put away underground.
      for (const [jn, at] of [['shadow', [wantP[0], A.shadowY, wantP[2]]], ['prop', [0, -50, 0]]]) {
        const jt = A.node(jn), pw = rig.world(pose).get(rig.parent.get(jt));
        pose.get(jt).p = qrot(qinv(pw.q), sub(at, pw.p));
      }
      const bodyAhead = dir(L.heading);

      // ---- step over: lift a swinging foot clear of an obstacle (never lowers a foot, never moves a planted one onto it)
      for (const o of plan.obstacles ?? []) {
        if (L.seg?.obstacle !== o.id) continue;
        for (const sKey of ['L', 'R']) {
          const chain = SIDES[sKey].leg.map(node), w = rig.world(pose), ankle = w.get(chain[2]).p;
          const hx = Math.max(0, Math.abs(ankle[0] - (o.x0 + o.x1) / 2) - (o.x1 - o.x0) / 2), inside = hx < 0.2 && ankle[2] > o.z0 - 0.15 && ankle[2] < o.z1 + 0.15;
          if (!inside) continue;
          const lift = Math.max(0, o.h + A.ankleH * 0 + 0.07 - (ankle[1])) * smooth(0.2 - hx, 0, 0.12);
          if (lift <= 0.001) continue;
          const q = w.get(chain[2]).q;
          const short = rig.reach(pose, chain, add(ankle, [0, lift, 0]), bodyAhead);
          rig.setWorldRotation(pose, chain[2], q);
          if (short > 0.003) pose.get(hips).p[1] -= short * 1.1;
        }
      }
      // ---- emotion posture: applied BEFORE the arms are solved, so lean and bounce move the body and the arm IK then keeps the hands on the object
      {
        const emoP = active(track.gestures?.filter((g) => g.kind === 'emote'), t);
        if (emoP) {
          const e = EMOTIONS[emoP.emotion], local = t - emoP.t0, k = env(t, emoP.t0, emoP.t1, 0.7) * (emoP.strength ?? 1);
          const turnJ = (n, axis, deg) => rig.turn(pose, node(n), axisAngle(axis, deg * Math.PI / 180));
          const bodyRight = qrot(yawQ(L.heading), [1, 0, 0]);
          turnJ('J_Bip_C_Spine', bodyRight, e.lean(local) * k * 0.4); turnJ('J_Bip_C_Chest', bodyRight, e.lean(local) * k * 0.35); turnJ('J_Bip_C_Neck', bodyRight, e.nod(local) * k * 0.45); turnJ('J_Bip_C_Head', bodyRight, e.nod(local) * k * 0.55);
          turnJ('J_Bip_C_Head', Y, e.shake(local) * k);
          if (e.bounce) pose.get(hips).p[1] += e.bounce(local) * k;
        }
      }
      const world0 = rig.world(pose);
      const hipsW = world0.get(hips).p, chest = world0.get(node('J_Bip_C_UpperChest')).p;

      // ---- arms: relaxed (swinging with the stride) unless a grip or gesture takes them
      const grips = (track.grips ?? []).filter((g) => t >= g.t0 && t <= g.t1);
      const knock = active(track.gestures?.filter((g) => g.kind === 'knock'), t), emo = active(track.gestures?.filter((g) => g.kind === 'emote'), t);
      for (const [s, S] of Object.entries(SIDES)) {
        const chain = S.arm.map(node);
        const swing = Math.sin(ph * Math.PI * 2) * 0.1 * m * (s === 'L' ? 1 : -1);
        let goal = add(hipsW, add(add(mul(lateral, S.sign * 0.25), [0, -0.08, 0]), mul(bodyAhead, swing - 0.02)));
        let orient = { f: [0, -1, 0], n: mul(lateral, -S.sign), w: 0.35 }, curl = 12, wgt = 1;
        let pole = add(mul(lateral, S.sign * 0.8), mul(bodyAhead, -0.5));
        // grips
        for (const g of grips) {
          if (g.hand !== 'both' && g.hand !== s) continue;
          const o = objects[g.object], pose_ = o.poses[f], a = anchors(o.box, { p: pose_.p, yaw: L.heading }, g.mode)[s];
          const k = env(t, g.t0, g.t1, g.ramp ?? 0.5);
          let target = a.p;
          if (g.mode === 'tape') target = add(a.p, mul(side(pose_.yaw), 0.07 * Math.sin((t - g.t0) * 2.2))); // sliding along the lid
          goal = mix(goal, target, k); goal[1] += (g.mode === 'press' || g.mode === 'tape' ? 0.14 : 0.04) * Math.sin(Math.PI * k); orient = { f: a.f, n: a.n, w: k }; // arc: hands go over a box, never through it curl = mix([12, 0, 0], [60, 0, 0], k)[0]; wgt = 1;
          pole = add(mul(lateral, S.sign * 0.8), [0, -0.3, -0.2]);
          g._k = k; g._anchor = a;
        }
        if (knock && (knock.hand === s)) {
          const k = env(t, knock.t0, knock.t1, 0.5), n = norm(knock.normal), beat = ((t - knock.t0) / (knock.t1 - knock.t0)) * knock.count, hit = Math.max(0, Math.sin(beat * Math.PI * 2 - Math.PI / 2)) ** 3;
          const strike = add(knock.at, mul(n, 0.035 + 0.07 * (1 - hit))); // knuckles reach the surface at each beat
          goal = mix(goal, strike, k); orient = { f: [0, -1, 0], n: n, w: k }; curl = mix([12, 0, 0], [75, 0, 0], k)[0]; pole = add(mul(lateral, S.sign * 0.8), [0, -0.5, 0]);
        }
        if (emo && !grips.some((g) => g.hand === 'both' || g.hand === s)) { const e = EMOTIONS[emo.emotion], kk = env(t, emo.t0, emo.t1, 0.7) * (emo.strength ?? 1), want = e.hands[s]; if (want && want !== 'face') { const hang = add(hipsW, add(mul(lateral, S.sign * (0.25 + want[0])), [0, 0.0 + want[1] - 0.08, 0])); goal = mix(goal, add(hang, mul(bodyAhead, want[2] * 0.6)), kk); pole = add(mul(lateral, S.sign * 0.8), [0, -0.4, -0.5]); } }
        // solve: IK, hand orientation from the frame (fingers f, palm n), then finger curl
        const hand = chain[2];
        const fingerJoints = S.fingers.flat().map((j) => node(j)), saved = fingerJoints.map((n) => ({ ...pose.get(n), q: [...pose.get(n).q] }));
        const solveArm = (target) => {
          fingerJoints.forEach((n, i) => { pose.get(n).q = [...saved[i].q]; });
          rig.reach(pose, chain, target, pole);
          const hw = rig.world(pose).get(hand);
          const restQ = qmul(frameRotation(A.hand0[s].f0, A.hand0[s].n0, orient.f, orient.n), A.hand0[s].q);
          rig.setWorldRotation(pose, hand, slerp(hw.q, restQ, orient.w));
          for (const finger of S.fingers) for (const jn of finger) {
            const handQ = rig.world(pose).get(hand).q, axis = qrot(handQ, qrot(qinv(A.hand0[s].q), Z));
            rig.turn(pose, node(jn), axisAngle(axis, -S.sign * curl * Math.PI / 180 / 3));
          }
        };
        solveArm(goal);
        // Contact fitting: while a hand holds an object its fingers and palm must touch the box (0..6 mm), never sink into it.
        const hold = grips.find((g) => (g.hand === 'both' || g.hand === s) && g._k > 0.9 && g._anchor);
        if (hold) {
          const o = objects[hold.object], bp = o.poses[f];
          for (let it = 0; it < 10; it++) {
            const w = rig.world(pose), d = Math.min(...[...A.fingerSurface[s], ...A.handSurface[s]].map((x) => boxDist(rig.place(x, w), bp, o.box)));
            if (d >= 0.001 && d <= 0.004) break;
            goal = add(goal, mul(hold._anchor.n, -(0.0025 - d)));
            solveArm(goal);
          }
        } else {
          // Not yet holding (reaching, releasing, knocking, relaxing): a hand may not pass through any object; push the goal out of it.
          for (const o of Object.values(objects)) {
            const bp = o.poses[f];
            if (len(sub(rig.world(pose).get(hand).p, bp.p)) > 0.9) continue;
            for (let it = 0; it < 4; it++) {
              const w = rig.world(pose);
              let dmin = Infinity, at = null;
              for (const x of [...A.fingerSurface[s], ...A.handSurface[s]]) { const pt = rig.place(x, w), d = boxDist(pt, bp, o.box); if (d < dmin) { dmin = d; at = pt; } }
              if (dmin >= 0.002) break;
              goal = add(goal, mul(norm(sub(at, bp.p)), 0.014 - dmin));
              solveArm(goal);
            }
          }
        }
      }
      // ---- emotion face (posture was applied before the arms so the IK keeps hands on what they hold)
      const face = {};
      if (emo) {
        const e = EMOTIONS[emo.emotion], local = t - emo.t0, k = env(t, emo.t0, emo.t1, 0.7) * (emo.strength ?? 1);
        for (const [n, v] of Object.entries(e.face(local))) face[MORPH[n]] = v * k;
      }
      // ---- look: head (and a little neck) toward a point
      const look = active(track.looks, t);
      if (look) {
        const k = env(t, look.t0, look.t1, 0.5), w = rig.world(pose), head = w.get(node('J_Bip_C_Head')).p;
        const at = look.actor ? (() => { const o = hips0(look.actor, t); return [o.hips0[0], 1.5, o.hips0[2]]; })() : look.at;
        const v = sub(at, head), fw = dir(L.heading), yaw = Math.atan2(dot(v, lateral) * -1, dot(v, fw)), pitch = Math.atan2(v[1], Math.hypot(v[0], v[2]));
        rig.turn(pose, node('J_Bip_C_Neck'), axisAngle(Y, Math.max(-1, Math.min(1, yaw)) * k * 0.4)); rig.turn(pose, node('J_Bip_C_Head'), axisAngle(Y, Math.max(-1.2, Math.min(1.2, yaw)) * k * 0.6));
        rig.turn(pose, node('J_Bip_C_Head'), axisAngle(cross(Y, fw), -Math.max(-0.5, Math.min(0.5, pitch)) * k * 0.5));
      }
      blinkInto(face, t);
      weights.push(...A.targets.map((n) => face[n] ?? 0));
      poses.push(pose);
      // foot-contact events from the baked pose itself (an ankle coming down to the floor while walking): used to place footstep sounds
      { const fw = rig.world(pose); A.events ??= []; A.down ??= {};
        for (const [fs, fn] of [['L', 'J_Bip_L_Foot'], ['R', 'J_Bip_R_Foot']]) { const ank = fw.get(node(fn)).p, c = ank[1] < A.ankleH + 0.03 && L.moving > 0.5; if (c && !A.down[fs]) A.events.push({ kind: 'footstep', foot: fs, t: +t.toFixed(3), at: [+ank[0].toFixed(3), +ank[2].toFixed(3)] }); A.down[fs] = c; } }
    }
    // metrics: finger / hand / body against the object's box, and the travel moved under the root (ADR 0081)
    if (!plan.only || process.env.METRICS) metricsFor(A, plan, objects, poses, metrics, rig, track);
    const home = [...root.getTranslation()], pel = hips;
    const hipsRelax = poses.map((p) => rig.world(p).get(hips).p);
    poses.forEach((p, i) => { p.get(root).p = [...home]; const b = rig.world(p).get(root); p.get(hips).p = qrot(qinv(b.q), sub(hipsRelax[i], b.p)); });
    void pel;
    // Only the stretch where the actor appears is written (the asset budget is 60 MB); the clip then starts at range[0].
    // A clip may not exceed 120 s at playback, so one actor's timeline is written as several clips in one file (CLIP track param 0 = index).
    const ranges = A.clips ?? [[0, plan.seconds]], nt = A.targets.length;
    A.clipStarts = ranges.map((r) => r[0]);
    for (const [k, [ra, rb]] of ranges.entries()) {
      const fa = Math.round(ra * fps), fb = Math.min(poses.length - 1, Math.round(rb * fps));
      glbs[id] = await rig.write(`${id}-clip${k}`, poses.slice(fa, fb + 1), k === ranges.length - 1 ? out[id] ?? null : null, { append: k > 0, prune: true, ...(nt ? { weights: new Map([[A.face, weights.slice(fa * nt, (fb + 1) * nt)]]) } : {}) });
    }
    A.poses = poses;
  }
  return { glbs, objects, metrics, fps, frames, actors };
}

function blinkInto(face, t) { const b = Math.max(0, 1 - Math.abs(((t + 0.7) % 4.1) - 0.1) / 0.09); face[MORPH.blink] = Math.max(face[MORPH.blink] ?? 0, b); }

/** Penetration (mm) of fingers, hands and torso into each object's box, and how far a gripping hand is from the box it should touch. */
function metricsFor(A, plan, objects, poses, metrics, rig, track) {
  metrics.gripGapMm ??= {}; metrics.gripPenMm ??= {};
  // one skeleton pose per sampled frame (shared by every object), and objects out of reach (hips farther than 1.6 m plus the
  // object's half-diagonal) are skipped: a full film with doors and flaps no longer multiplies the surface tests per object
  const worldAt = new Map(), hipsNode = A.hips, at = (f) => { if (!worldAt.has(f)) worldAt.set(f, rig.world(poses[f])); return worldAt.get(f); };
  const handled = new Set((track.grips ?? []).map((g) => g.object));
  for (const [id, o] of Object.entries(objects)) {
    if (!handled.has(id)) continue; // contact metrics judge objects this actor handles (props it never touches are not measured)
    const half = [o.box.w / 2, o.box.h / 2, o.box.d / 2], reach = 1.6 + Math.hypot(...half);
    for (let f = 0; f < poses.length; f += 2) {
      const p = o.poses[f], t = f / plan.fps;
      if (plan.only && (t < plan.only[0] || t > plan.only[1])) continue;
      const w = at(f), hp = w.get(hipsNode).p; if (Math.hypot(hp[0] - p.p[0], hp[1] - p.p[1], hp[2] - p.p[2]) > reach) continue;
      const dist = (pt) => { const q = qrot(yawQ(-p.yaw), sub(pt, p.p)), d = q.map((c, i) => Math.abs(c) - half[i]); return Math.max(...d) < 0 ? Math.max(...d) : Math.hypot(...d.map((c) => Math.max(c, 0))); };
      for (const s of Object.keys(SIDES)) {
        const pts = [...A.fingerSurface[s], ...A.handSurface[s]].map((x) => dist(rig.place(x, w)));
        const hold = (track.grips ?? []).find((g) => g.object === id && t >= g.t0 + (g.ramp ?? 0.5) && t <= g.t1 - (g.ramp ?? 0.5) && (g.hand === 'both' || g.hand === s));
        if (hold) { const key = `${A.name}/${s}/${hold.mode}`; metrics.gripGapMm[key] = Math.max(metrics.gripGapMm[key] ?? 0, +(Math.min(...pts) * 1000).toFixed(1)); }
        for (const x of A.fingerSurface[s]) { const d = dist(rig.place(x, w)); if (-d * 1000 > metrics.penetrationMm.fingers) { metrics.penetrationMm.fingers = +(-d * 1000).toFixed(1); metrics.worstFingers = { actor: A.name, hand: s, second: +t.toFixed(2) }; } }
        if (process.env.CF04_TRACE) { const m = Math.max(...A.handSurface[s].map((x) => -dist(rig.place(x, w)) * 1000)); if (m > 8) console.log('trace', A.name, s, t.toFixed(2), m.toFixed(1), hold ? hold.mode : 'none'); }
        for (const x of A.handSurface[s]) { const d = dist(rig.place(x, w)); if (-d * 1000 > metrics.penetrationMm.hands) { metrics.penetrationMm.hands = +(-d * 1000).toFixed(1); metrics.worstHands = { actor: A.name, hand: s, second: +t.toFixed(2), grip: hold ? hold.mode : 'none' }; } }
      }
      for (const x of A.bodySurface) { const d = dist(rig.place(x, w)); if (-d * 1000 > metrics.penetrationMm.body) { metrics.penetrationMm.body = +(-d * 1000).toFixed(1); metrics.worstBody = { actor: A.name, second: +t.toFixed(2) }; } }
    }
  }
}

/** Object tracks as native MOVE/ROTATE segments at the 10 Hz semantic tick. Returns events for a world's motion list. */
export function objectTracks(obj, { fps = 30, from = 0, to, tickOrigin = 0 } = {}) {
  const um = (v) => Math.round(v * 1_000_000), end = to ?? (obj.poses.length - 1) / fps;
  const out = [];
  let prevYaw = null, prev = null;
  for (let t = from; t < end - 1e-6; t += 0.1) {
    const f = Math.min(obj.poses.length - 1, Math.round((t + 0.1) * fps)), p = obj.poses[f];
    const at = [um(p.p[0]), um(p.p[1]), um(p.p[2])];
    if (!prev || at.some((v, i) => Math.abs(v - prev[i]) > 500)) (out.push({ tick: Math.round((t - tickOrigin) * 10), op: 'SPATIAL_TRACK', id: obj.id, track: 'MOVE', duration: 1, params: at }), prev = at);
    const yawTenths = Math.round((p.yaw * 180) / Math.PI * 10), pitchTenths = Math.round(((p.pitch ?? 0) * 180) / Math.PI * 10);
    if (prevYaw === null || Math.abs(yawTenths - prevYaw[1]) >= 2 || Math.abs(pitchTenths - prevYaw[0]) >= 2) { out.push({ tick: Math.round((t - tickOrigin) * 10), op: 'SPATIAL_TRACK', id: obj.id, track: 'ROTATE', duration: 1, params: [pitchTenths, yawTenths, 0] }); prevYaw = [pitchTenths, yawTenths]; }
  }
  return out;
}
export const writeGlbs = async (glbs, dir) => { const out = {}; for (const [id, g] of Object.entries(glbs)) { out[id] = `${dir}/${id}-baked.glb`; await writeFile(out[id], g); } return out; };
