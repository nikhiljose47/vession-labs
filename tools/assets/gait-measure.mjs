// Pack 02B-D: measure an in-place gait clip of a skinned GLB with forward kinematics (no render, no network).
// For each foot it finds the stance phase (sole near its lowest point), and reports the body speed at which the stance foot would be
// stationary in the world (natural speed), plus the worst foot slip in mm if the body travels at `--speed` m/s instead.
// Usage: node tools/assets/gait-measure.mjs <file.glb> <clipName> [--speed 1.1]   (units metres, +Z forward in the model)
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';

const [file, clipName] = process.argv.slice(2);
const speedArg = process.argv.indexOf('--speed'); const travel = speedArg > 0 ? Number(process.argv[speedArg + 1]) : null;
const doc = await new NodeIO().readBinary(new Uint8Array(readFileSync(file)));
const anim = doc.getRoot().listAnimations().find((a) => a.getName() === clipName);
if (!anim) { console.log(`no clip ${clipName}; have ${doc.getRoot().listAnimations().map((a) => a.getName()).join(', ')}`); process.exit(1); }
const joints = doc.getRoot().listSkins()[0].listJoints();
const feet = joints.filter((j) => /^foot_[lr]$/i.test(j.getName()));
if (feet.length !== 2) { console.log(`foot bones not found by name; joints: ${joints.map((j) => j.getName()).join(',')}`); process.exit(1); }
const track = new Map(); for (const c of anim.listChannels()) track.set(`${c.getTargetNode().getName()}.${c.getTargetPath()}`, c.getSampler());
const duration = anim.listSamplers()[0].getInput().getArray().at(-1);
const sample = (s, t) => { // linear (quaternions: nlerp), clamped
  const times = s.getInput().getArray(), out = s.getOutput(); let i = 0; while (i < times.length - 2 && times[i + 1] <= t) i++;
  const k = Math.min(Math.max((t - times[i]) / (times[i + 1] - times[i] || 1), 0), 1), a = out.getElement(i, []), b = out.getElement(i + 1, []);
  const v = a.map((x, n) => x + (b[n] - x) * k); if (v.length === 4) { const l = Math.hypot(...v); return v.map((x) => x / l); } return v;
};
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => { const u = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]); return [u[0], u[1], u[2]]; };
const world = (node, t) => { // position + rotation of a node's origin relative to the skin root, pose at time t
  const chain = []; for (let n = node; n && joints.includes(n); n = n.getParentNode()) chain.unshift(n);
  let p = [0, 0, 0], q = [0, 0, 0, 1];
  for (const n of chain) {
    const tr = track.get(`${n.getName()}.translation`), ro = track.get(`${n.getName()}.rotation`);
    const lp = tr ? sample(tr, t) : n.getTranslation(), lq = ro ? sample(ro, t) : n.getRotation();
    const r = qrot(q, lp); p = [p[0] + r[0], p[1] + r[1], p[2] + r[2]]; q = qmul(q, lq);
  }
  return p;
};
const N = 120, dt = duration / N;
const result = { clip: clipName, seconds: +duration.toFixed(3), feet: {} };
const natural = [];
for (const f of feet) {
  const P = Array.from({ length: N + 1 }, (_, i) => world(f, i * dt));
  const ys = P.map((p) => p[1]), lo = Math.min(...ys), tol = 0.03; // stance = within 3 cm of the lowest height
  const stance = P.map((p, i) => ({ i, p })).filter(({ p }) => p[1] - lo < tol);
  // body-relative foot velocity along Z over stance samples: the world is still when the body moves at -that velocity
  const v = []; for (let k = 1; k < stance.length; k++) if (stance[k].i === stance[k - 1].i + 1) v.push((stance[k].p[2] - stance[k - 1].p[2]) / dt);
  const mean = v.reduce((s, x) => s + x, 0) / (v.length || 1), speed = -mean;
  const spread = Math.max(...v) - Math.min(...v);
  natural.push(speed);
  const stanceDur = stance.length * dt;
  const slipMm = travel === null ? null : Math.max(...v.map((x) => Math.abs((travel + x) * dt))) * 1000;
  const stanceSlip = travel === null ? null : Math.abs(travel - speed) * stanceDur * 1000;
  result.feet[f.getName()] = { lowestYm: +lo.toFixed(4), stanceSeconds: +stanceDur.toFixed(3), naturalSpeedMps: +speed.toFixed(3), stanceVelocitySpreadMps: +spread.toFixed(3), ...(travel === null ? {} : { atSpeedMps: travel, driftOverStanceMm: +stanceSlip.toFixed(1), worstStepMm: +slipMm.toFixed(2) }) };
}
result.naturalSpeedMps = +(natural.reduce((s, x) => s + x, 0) / natural.length).toFixed(3);
console.log(JSON.stringify(result, null, 1));
