// Shared offline helpers for baking Quaternius clips and solved poses onto the AD05 skeletons (used by build.mjs and the AD19 workshop demo).
import { readFileSync } from 'node:fs';
import { Rig, qconj, qmul, qnorm, qrot, qslerp, retarget } from '../../packages/runtime/dist/world/index.js';

export function skeleton(doc) {
  const joints = doc.getRoot().listSkins()[0].listJoints(), parent = new Map();
  for (const n of doc.getRoot().listNodes()) for (const c of n.listChildren()) parent.set(c, n);
  return { joints, parent: joints.map((j) => joints.indexOf(parent.get(j))) };
}
export function rigOf(id, doc, roles, effectors = []) {
  const s = skeleton(doc), roleOf = new Map(Object.entries(roles).map(([r, j]) => [j, r]));
  return Rig.from({ id, revision: 1, representation: 'skinned',
    effectors: [...['L', 'R'].map((side) => ({ id: `ankle${side}`, bone: roles[`foot${side}`], offset: [0, 0, 0], kind: 'foot' })), ...effectors],
    bones: s.joints.map((j, i) => ({ id: j.getName(), ...(s.parent[i] >= 0 ? { parent: s.joints[s.parent[i]].getName() } : {}), ...(roleOf.has(j.getName()) ? { role: roleOf.get(j.getName()) } : {}), pos: j.getTranslation(), rot: qnorm(j.getRotation()) })) });
}
/** The joint with role hips (pelvis on the UBC bodies, hips on the robot). */
export const hipsOf = (rig) => rig.spec.bones.find((b) => b.role === 'hips')?.id ?? 'pelvis';
export const legsOf = (roles) => ['L', 'R'].map((s) => ({ thigh: roles[`thigh${s}`], shin: roles[`shin${s}`], foot: roles[`foot${s}`], effector: `ankle${s}` }));

const keyAt = (times, t) => { let i = 0; while (i < times.length - 2 && times[i + 1] <= t) i++; const j = Math.min(i + 1, times.length - 1); return [i, j, j === i ? 0 : Math.min(1, Math.max(0, (t - times[i]) / (times[j] - times[i])))]; };

/** `source` maps our clip ids to [library clip name, loops]. Returns `clipOn(rig, id)`: rotations retargeted by role, pelvis offset scaled by height, no travel. */
/** `srcRoles`: the library skeleton's own role map (default: the target's, as for the UBC bodies that share the library's joint names). */
export async function clipLibrary(io, path, profile, source, srcRoles = profile.roles) {
  const bytes = readFileSync(path);
  const lib = await io.readBinary(new Uint8Array(bytes));
  const srcRig = rigOf('ual', lib, srcRoles), srcHips = srcRoles.hips;
  const roleOf = new Map(Object.entries(srcRoles).map(([r, j]) => [j, r]));
  const channelsByClip = Object.fromEntries(Object.entries(source).map(([id, [name]]) => {
    const anim = lib.getRoot().listAnimations().find((a) => a.getName() === name);
    if (!anim) throw new Error(`the animation library has no clip "${name}"`);
    return [id, anim.listChannels().map((c) => ({ joint: c.getTargetNode().getName(), path: c.getTargetPath(), times: [...c.getSampler().getInput().getArray()], values: [...c.getSampler().getOutput().getArray()] }))];
  }));
  function clipOn(rig, id) {
    const channels = channelsByClip[id], seconds = Math.max(...channels.map((c) => c.times[c.times.length - 1]));
    const ratio = (rig.world().get(hipsOf(rig)).py) / (srcRig.world().get(srcHips).py);
    const memo = new Map();
    return { id, seconds, loop: source[id][1], at(t) {
      const key = Math.round(t * 1000);
      if (memo.has(key)) return memo.get(key);
      const roles = {}; let root = [0, 0, 0];
      for (const c of channels) {
        const [i, j, u] = keyAt(c.times, t);
        if (c.path === 'rotation') {
          const role = roleOf.get(c.joint);
          if (role) roles[role] = qnorm(qmul(qconj(srcRig.bone(c.joint).rot), qslerp(qnorm(c.values.slice(i * 4, i * 4 + 4)), qnorm(c.values.slice(j * 4, j * 4 + 4)), u)));
        } else if (c.path === 'translation' && c.joint === srcHips) {
          const d = [0, 1, 2].map((k) => c.values[i * 3 + k] + (c.values[j * 3 + k] - c.values[i * 3 + k]) * u - srcRig.bone(srcHips).pos[k]);
          root = qrot(srcRig.restWorldQ(srcRig.rootId), d).map((v) => v * ratio);
        }
      }
      const pose = { rot: retarget(srcRig, rig, { roles }, 'in-place').pose.rot, root };
      memo.set(key, pose);
      return pose;
    } };
  }
  return { bytes, clipOn };
}

/** Poses as GLB channel data: absolute local rotations per joint and the pelvis translation. The root joint is never translated. */
export function channelData(rig, times, poses) {
  const joints = [...new Set(poses.flatMap((p) => Object.keys(p.rot)))].sort();
  const toLocal = qconj(rig.restWorldQ(rig.rootId));
  return { times, hips: hipsOf(rig), pelvis: poses.flatMap((p) => { const d = qrot(toLocal, p.root ?? [0, 0, 0]); return rig.bone(hipsOf(rig)).pos.map((v, k) => v + d[k]); }),
    rotations: Object.fromEntries(joints.map((j) => { let last; return [j, poses.flatMap((p) => { let q = qnorm(qmul(rig.bone(j).rot ?? [0, 0, 0, 1], p.rot[j] ?? [0, 0, 0, 1])); if (last && q.reduce((n, v, k) => n + v * last[k], 0) < 0) q = q.map((v) => -v); last = q; return q; })]; })) };
}
export function addClip(doc, name, data) {
  const anim = doc.createAnimation(name), buffer = doc.getRoot().listBuffers()[0], nodes = new Map(skeleton(doc).joints.map((j) => [j.getName(), j]));
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(data.times)).setBuffer(buffer);
  const channel = (joint, path, type, values) => {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(doc.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer)).setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(joint)).setTargetPath(path).setSampler(sampler));
  };
  for (const [joint, values] of Object.entries(data.rotations)) channel(joint, 'rotation', 'VEC4', values);
  channel(data.hips ?? 'pelvis', 'translation', 'VEC3', data.pelvis);
}
export const dropClips = (doc) => { for (const a of doc.getRoot().listAnimations()) { for (const ch of a.listChannels()) ch.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); } };
