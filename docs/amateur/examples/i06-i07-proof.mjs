// I06/I07 focused proof (rig, retarget, blend, two-bone IK, CCD, grasp phases, adapter seek). Run after `npm run build`:  node docs/amateur/examples/i06-i07-proof.mjs
// TOLERANCES, fixed BEFORE running: reachable IK residual 1e-6 m; limb lengths preserved 1e-9 m (no stretch); CCD residual 2 mm within 24 iterations;
// retargeted world arm direction vs source 1e-6 rad; blend endpoints exact (0); repeated seek identical (0); grasp contact error within the task tolerance 5 mm.
// Nothing here is a visual, skinning or device claim.
import { Rig, validateRig, validateClip, sampleClip, retarget, blendPoses, transitionWeight, twoBoneIK, ccdIK, evaluateGrasp, validateGraspTasks, articulatedAdapter, NEUTRAL, qaxisAngle, qrot, vlen, vsub, tQ } from '../../../packages/runtime/dist/world/index.js';
import { humanoidRig, robotArmRig, idleClip, reachClip } from '../../../tools/build/dist/character/rigs.js';
let ok = 0, bad = 0; const c = (n, v, extra = '') => { console.log((v ? 'PASS ' : 'FAIL ') + n + (extra ? '  ' + extra : '')); v ? ok++ : bad++; };
const thr = (f) => { try { f(); return false; } catch { return true; } };
const sci = (x) => x.toExponential(1);

const A = Rig.from(humanoidRig({ id: 'a' })), B = Rig.from(humanoidRig({ id: 'b', scale: 0.8, armScale: 1.2 })), ARM = Rig.from(robotArmRig());
c('validate: fixtures valid', validateRig(A.spec).length + validateRig(ARM.spec).length === 0);
c('validate: cycle rejected', validateRig({ ...A.spec, bones: A.spec.bones.map((b) => (b.id === 'hips' ? { ...b, parent: 'head' } : b)) }).length > 0);
c('validate: duplicate role rejected', validateRig({ ...A.spec, bones: A.spec.bones.map((b) => (b.id === 'head' ? { ...b, role: 'neck' } : b)) }).length > 0);
c('validate: missing required role rejected', validateRig({ ...A.spec, requiredRoles: ['tail'] }).length > 0);
c('validate: clips valid', validateClip(idleClip('a')).length + validateClip(reachClip('a')).length === 0);

// ---- two-bone IK, left arm, reachable target
const chain = { upper: 'upperArmL', lower: 'forearmL', effector: 'gripL' };
const lens = (r, p) => { const w = r.world(p); const S = [w.get('upperArmL').px, w.get('upperArmL').py, w.get('upperArmL').pz], E = [w.get('forearmL').px, w.get('forearmL').py, w.get('forearmL').pz]; return [vlen(vsub(E, S)), vlen(vsub(r.effectorPos('gripL', w), E))]; };
const s0 = A.world(NEUTRAL).get('upperArmL'); const sh = [s0.px, s0.py, s0.pz];
const tgt = [sh[0] + 0.15, sh[1] - 0.1, sh[2] + 0.35];
const r1 = twoBoneIK(A, NEUTRAL, chain, tgt, { pole: [0, -1, 0], flex: [0, 2.5] });
c('ik: reachable target hit', r1.reachable && r1.residual < 1e-6, 'residual ' + sci(r1.residual));
const [l0a, l0b] = lens(A, NEUTRAL), [l1a, l1b] = lens(A, r1.pose);
c('ik: bones not stretched', Math.abs(l0a - l1a) < 1e-9 && Math.abs(l0b - l1b) < 1e-9);
c('ik: limits respected', A.violations(r1.pose).length === 0, JSON.stringify(A.violations(r1.pose)));
const far = [sh[0], sh[1], sh[2] + 3];
const r2 = twoBoneIK(A, NEUTRAL, chain, far, { flex: [0, 2.5] });
const [l2a, l2b] = lens(A, r2.pose);
c('ik: unreachable reported, residual > 2 m', !r2.reachable && r2.residual > 2, 'residual ' + r2.residual.toFixed(2));
c('ik: unreachable still not stretched', Math.abs(l0a - l2a) < 1e-9 && Math.abs(l0b - l2b) < 1e-9);
const r3 = twoBoneIK(A, NEUTRAL, chain, tgt, { pole: [0, -1, 0], flex: [0, 2.5] });
c('ik: deterministic repeat', JSON.stringify(r1.pose) === JSON.stringify(r3.pose));

// ---- CCD on the robot arm
const ct = [0.25, 0.7, 0.2];
const cc = ccdIK(ARM, NEUTRAL, ['turret', 'shoulder', 'elbow', 'wrist'], 'gripper', ct, { iterations: 24, tolerance: 1e-3 });
c('ccd: converges within 2 mm', cc.residual < 2e-3, `residual ${sci(cc.residual)} in ${cc.iterations} iterations`);
c('ccd: joint limits respected', ARM.violations(cc.pose).length === 0);
c('ccd: iteration bound enforced', thr(() => ccdIK(ARM, NEUTRAL, ['wrist'], 'gripper', ct, { iterations: 999 })));

// ---- clips, retarget, blend
const idle = idleClip('a'), reach = reachClip('a');
const sA = sampleClip(reach, 0.8);
const rt = retarget(A, B, sA, 'in-place');
const dirWorld = (r, p, up, lo) => { const w = r.world(p); const S = w.get(up), E = w.get(lo); const v = [E.px - S.px, E.py - S.py, E.pz - S.pz]; const n = vlen(v); return v.map((x) => x / n); };
const da = dirWorld(A, { rot: Object.fromEntries(Object.entries(sA.roles).map(([role, q]) => [A.boneOfRole(role), q])) }, 'upperArmL', 'forearmL'), db = dirWorld(B, rt.pose, 'upperArmL', 'forearmL');
c('retarget: upper-arm world direction equal across scales', Math.acos(Math.min(1, da[0] * db[0] + da[1] * db[1] + da[2] * db[2])) < 1e-6);
c('retarget: roles reported, none missing for a humanoid', rt.unmapped.length === 0 && rt.mapped.length === 4);
const rtArm = retarget(A, ARM, sA, 'in-place');
c('retarget: humanoid clip on robot arm maps nothing, never guesses', rtArm.mapped.length === 0 && rtArm.unmapped.length === 4);
c('retarget: shortest arc (sign-flipped key gives same pose)', (() => { const q = sA.roles.upperArmL; const f = retarget(A, B, { roles: { upperArmL: q.map((x) => -x) } }, 'in-place').pose.rot.upperArmL, g = retarget(A, B, { roles: { upperArmL: q } }, 'in-place').pose.rot.upperArmL; return Math.abs(Math.abs(f[0] * g[0] + f[1] * g[1] + f[2] * g[2] + f[3] * g[3]) - 1) < 1e-9; })());
const pIdle = retarget(A, A, sampleClip(idle, 1), 'in-place').pose, pReach = retarget(A, A, sampleClip(reach, 0.8), 'in-place').pose;
c('blend: endpoints exact', JSON.stringify(blendPoses(pIdle, pReach, 0)) === JSON.stringify(blendPoses(pIdle, pReach, -3)) && JSON.stringify(blendPoses(pIdle, pReach, 1).rot.upperArmL) === JSON.stringify(pReach.rot.upperArmL));
c('blend: transition weight 0 -> 1 over its window', transitionWeight(10, 10, 5) === 0 && transitionWeight(15, 10, 5) === 1 && transitionWeight(12, 10, 5) > 0);
c('clip: loop wraps, repeat identical', JSON.stringify(sampleClip(idle, 0.5)) === JSON.stringify(sampleClip(idle, 3.5)) && JSON.stringify(sampleClip(idle, 1.1)) === JSON.stringify(sampleClip(idle, 1.1)));
c('clip: negative time rejected', thr(() => sampleClip(idle, -1)));

// ---- grasp: both hands hold a bar at a fixed frame (primary right, secondary left), then release
const box = (tick) => ({ pos: [0, 1.15, 0.45], rot: [0, 0, 0, 1] });
const frames = (obj, part, tick) => ({ pos: [part === 'L' ? 0.2 : -0.2, 1.15, 0.45], rot: [0, 0, 0, 1] });
const base = () => retarget(A, A, sampleClip(idle, 0), 'in-place').pose;
const T = (id, eff, arm, part, role, attach, release) => ({ id, effector: eff, arm, object: 'bar', part, role, times: { start: 0, align: 10, contact: 20, attach, release, end: 70 }, standoff: [0, 0.05, -0.1], gripQ: eff === 'gripL' ? qaxisAngle([0, 1, 0], -Math.PI / 2) : qaxisAngle([0, 1, 0], Math.PI / 2), tolerance: 0.005, onUnreachable: 'fail', flex: [0, 2.5], pole: [0, -1, 0] });
const tasks = [T('holdR', 'gripR', { upper: 'upperArmR', lower: 'forearmR', hand: 'handR' }, 'R', 'primary', 30, 60), T('holdL', 'gripL', { upper: 'upperArmL', lower: 'forearmL', hand: 'handL' }, 'L', 'secondary', 30, 60)];
c('grasp: valid plan', validateGraspTasks(A, tasks).length === 0, validateGraspTasks(A, tasks).join('; '));
c('grasp: two primaries on one object rejected', validateGraspTasks(A, [tasks[0], { ...tasks[1], role: 'primary' }]).length > 0);
c('grasp: same arm twice rejected', validateGraspTasks(A, [tasks[0], { ...tasks[0], id: 'dup' }]).length > 0);
c('grasp: lone secondary rejected', validateGraspTasks(A, [tasks[1]]).length > 0);
const at = (t) => evaluateGrasp(A, base, tasks, frames, t);
const phases = [0, 5, 15, 25, 40, 65, 70].map((t) => at(t).reports.map((r) => r.phase).join('/'));
c('grasp: phase sequence', phases.join(' ') === 'approach/approach approach/approach align/align contact/contact attached/attached release/release done/done', phases.join(' '));
const held = at(40).reports;
c('grasp: contact within tolerance while attached', held.every((r) => r.withinTolerance && r.error <= 0.005 && r.ownership === 'B-follows-A'), 'errors ' + held.map((r) => sci(r.error)).join(','));
c('grasp: joint limits respected while attached', held.every((r) => r.violations.length === 0));
const seq = [40, 5, 65, 40, 25, 40].map((t) => JSON.stringify(at(t).pose));
c('grasp: seek across attach/release is repeatable', seq[0] === seq[3] && seq[3] === seq[5] && seq[1] === JSON.stringify(at(5).pose));
c('grasp: object frame is read, never written', (() => { const f = { pos: [0, 1.15, 0.45], rot: [0, 0, 0, 1] }; Object.freeze(f.pos); Object.freeze(f.rot); Object.freeze(f); return !thr(() => evaluateGrasp(A, base, tasks, () => f, 40)); })());
const unreach = (obj, part, tick) => ({ pos: [part === 'L' ? 0.2 : -0.2, 1.15, 3], rot: [0, 0, 0, 1] });
const ur = evaluateGrasp(A, base, tasks, unreach, 40).reports;
c('grasp: unreachable is a reported failure, not a stretch', ur.every((r) => r.phase === 'failed' && !r.reachable && r.reason));
const urPose = evaluateGrasp(A, base, tasks, unreach, 40).pose;
c('grasp: failed arm keeps base pose', JSON.stringify(urPose.rot.upperArmL) === JSON.stringify(base().rot.upperArmL));
const ad = articulatedAdapter(A, { base, tasks, frames }); ad.prepare({}); ad.initialize({});
const s40 = JSON.stringify(ad.evaluateAt(40)); ad.evaluateAt(5); ad.evaluateAt(65);
c('adapter: seek away and back identical', JSON.stringify(ad.evaluateAt(40)) === s40);
c('adapter: outputs bones and effectors', 'a.hips' in ad.evaluateAt(0) && 'a.gripL' in ad.evaluateAt(0));
c('adapter: snapshot restore', (() => { const s = ad.snapshot(); ad.evaluateAt(10); ad.restore(s); return ad.snapshot().tick === s.tick; })());

console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
void qaxisAngle; void qrot; void tQ;
