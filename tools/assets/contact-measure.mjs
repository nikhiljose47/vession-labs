// Pack 02B: verify foot placement and hand contact of an external skinned humanoid with the EXISTING runtime solvers (no new solver).
// Builds a semantic Rig from the GLB's own skeleton (names, hierarchy, rest pose), then
//   1. WALK    : createWalk (planted feet + two-bone leg IK). Reports, in millimetres: worst sole-to-target error, worst slip of a planted foot
//                between consecutive ticks, and the lowest sole height (negative = into the ground). Reference targets from CF04: slip <= 10 mm.
//   2. REACH   : evaluateGrasp onto a named anchor of an external object (anchor position from the asset sidecar), scanning the standing
//                distance. Reports the hand-to-anchor error, reachability and the solver's own violations. Reference: grip gap <= 5 mm.
// Rig-frame convention: the character stands at the origin facing +Z (as createWalk assumes). Measurement of the SOLVERS on this rig; the
// preview films play authored clips instead, so this is not a measurement of those pictures. Finger bones are not solved (hand origin only).
// Usage: node tools/assets/contact-measure.mjs <character.glb> <anchorSidecar.json> <anchorName> <anchorHeightOffsetM> [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { Rig, createWalk, evaluateGrasp, sampleClip, tP } from '../../packages/runtime/dist/world/index.js';

const [glbFile, sidecarFile, anchorName, liftArg, outFile] = process.argv.slice(2);
if (!glbFile || !sidecarFile || !anchorName) { console.log('usage: contact-measure.mjs <glb> <sidecar.json> <anchorName> <anchorHeightOffsetM> [out.json]'); process.exit(1); }
const doc = await new NodeIO().readBinary(new Uint8Array(readFileSync(glbFile)));
const joints = doc.getRoot().listSkins()[0].listJoints(), names = new Set(joints.map((j) => j.getName()));
const ROLE = { thigh_l: 'thighL', thigh_r: 'thighR', calf_l: 'shinL', calf_r: 'shinR', foot_l: 'footL', foot_r: 'footR' };
const bones = joints.map((j) => ({ id: j.getName(), ...(names.has(j.getParentNode()?.getName()) ? { parent: j.getParentNode().getName() } : {}), role: ROLE[j.getName()] ?? j.getName(), pos: j.getTranslation(), rot: j.getRotation() }));
const spec = { id: 'ubc-65', revision: 1, bones, effectors: [], representation: 'skinned' };
// foot soles: the foot bone's rest world height is the ankle height; put the sole effector straight down from the ankle in WORLD axes.
const rest = Rig.from(spec);
for (const s of ['l', 'r']) {
  const w = rest.world({ rot: {} }), foot = `foot_${s}`, ankle = tP(w.get(foot));
  const q = rest.restWorldQ(foot); const c = [-q[0], -q[1], -q[2], q[3]], v = [0, -ankle[1], 0];
  const t = [2 * (c[1] * v[2] - c[2] * v[1]), 2 * (c[2] * v[0] - c[0] * v[2]), 2 * (c[0] * v[1] - c[1] * v[0])];
  const off = [v[0] + c[3] * t[0] + (c[1] * t[2] - c[2] * t[1]), v[1] + c[3] * t[1] + (c[2] * t[0] - c[0] * t[2]), v[2] + c[3] * t[2] + (c[0] * t[1] - c[1] * t[0])];
  spec.effectors.push({ id: `sole_${s}`, bone: foot, offset: off, kind: 'foot' });
}
spec.effectors.push({ id: 'grip_r', bone: 'hand_r', offset: [0, 0, 0], kind: 'grip' });
const rig = Rig.from(spec);
const out = { rig: `${spec.id} from ${glbFile.split(/[\\/]/).pop()}`, standingHeightM: +rig.rootHeight().toFixed(3) };

// ----- 1. walk ------------------------------------------------------------------------------------------------------------
const anim = doc.getRoot().listAnimations().find((a) => a.getName() === 'Walk_Loop');
const roles = {};
for (const ch of anim.listChannels()) {
  if (ch.getTargetPath() !== 'rotation') continue;
  const node = ch.getTargetNode(), id = node.getName(); if (!names.has(id)) continue;
  const s = ch.getSampler(), times = s.getInput().getArray(), o = s.getOutput(), r = node.getRotation();
  const rc = [-r[0], -r[1], -r[2], r[3]];
  roles[ROLE[id] ?? id] = Array.from(times, (t, i) => { const q = o.getElement(i, []); return { t, q: qm(rc, q) }; });
}
function qm(a, b) { const q = [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]; const n = Math.hypot(...q); return q.map((x) => x / n); }
const clip = { id: 'walk-loop', revision: 1, rig: spec.id, duration: anim.listSamplers()[0].getInput().getArray().at(-1), loop: true, rootMotion: 'in-place', roles, provenance: 'UAL Walk_Loop (Quaternius, CC0), role keys = rest-relative deltas' };
void sampleClip;
const SPEED = 0.79, DISTANCE = 2.15;
const walk = createWalk(rig, { distance: DISTANCE, speed: SPEED, clip });
let worstErr = 0, worstSlip = 0, lowest = 1e9; const prev = {};
for (let t = 0; t <= walk.endTick; t++) {
  const f = walk.at(t), w = rig.world(f.pose);
  for (const foot of f.feet) {
    worstErr = Math.max(worstErr, foot.error);
    const p = rig.effectorPos(`sole_${foot.side.toLowerCase()}`, w); lowest = Math.min(lowest, p[1]);
    if (foot.planted && prev[foot.side]) worstSlip = Math.max(worstSlip, Math.hypot(p[0] - prev[foot.side][0], p[1] - prev[foot.side][1], p[2] - prev[foot.side][2]));
    prev[foot.side] = foot.planted ? p : null;
  }
}
out.walk = { distanceM: DISTANCE, speedMps: SPEED, ticks: walk.endTick, steps: walk.steps, stepLengthM: +walk.stepLength.toFixed(3),
  worstSoleToTargetMm: +(worstErr * 1000).toFixed(2), worstPlantedSlipMmPerTick: +(worstSlip * 1000).toFixed(2), lowestSoleHeightMm: +(lowest * 1000).toFixed(2),
  referenceSlipMm: 10, slipWithinReference: worstSlip * 1000 <= 10 };

// ----- 2. reach -----------------------------------------------------------------------------------------------------------
const side = JSON.parse(readFileSync(sidecarFile, 'utf8')), anchor = side.anchors.find((a) => a.name === anchorName);
if (!anchor) { console.log(`no anchor ${anchorName}; have ${side.anchors.map((a) => a.name).join(', ')}`); process.exit(1); }
const lift = Number(liftArg ?? 0), base = () => ({ rot: {} });
const task = (extra = {}) => ({ id: 'grip', effector: 'grip_r', arm: { upper: 'upperarm_r', lower: 'lowerarm_r', hand: 'hand_r' }, object: 'prop', part: anchorName, role: 'primary',
  times: { start: 0, align: 10, contact: 20, attach: 25, release: 60, end: 70 }, standoff: [0, 0.05, 0], tolerance: 0.005, onUnreachable: 'fail', pole: [0, -1, 0], grip: 0.6, ...extra });
const shoulderX = tP(rest.world({ rot: {} }).get('upperarm_r'))[0]; // stand beside the prop so the right shoulder is in line with the anchor
const scan = [];
for (const standOff of [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.45, 0.55]) {
  // the prop's anchor in the rig frame: straight ahead (+Z) by standOff + the anchor's depth, lifted by the support surface height
  const target = [anchor.positionM[0] + shoulderX, anchor.positionM[1] + lift, standOff + anchor.positionM[2]];
  const frames = () => ({ pos: target, rot: [0, 0, 0, 1] });
  const r = evaluateGrasp(rig, base, [task()], frames, 25).reports[0];
  scan.push({ standingDistanceM: standOff, anchorM: target.map((v) => +v.toFixed(3)), phase: r.phase, reachable: r.reachable, errorMm: r.error == null ? null : +(r.error * 1000).toFixed(1), withinReferenceMm5: r.withinTolerance, violations: r.violations.length, reason: r.reason ?? null });
}
out.reach = { shoulderXM: +shoulderX.toFixed(3), anchor: anchorName, supportLiftM: lift, referenceGapMm: 5, scan, note: 'hand origin to anchor; fingers are not solved and no mesh-to-mesh penetration was computed' };
console.log(JSON.stringify(out, null, 1));
if (outFile) writeFileSync(outFile, JSON.stringify(out, null, 1));
