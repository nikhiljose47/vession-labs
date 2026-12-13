// CF02.5 shared contact and motion foundation (build time only; nothing here ships or runs at playback).
// A packed skinned GLB is resampled to per-frame joint transforms, corrected (two-bone IK, contact fitting) and written
// back as an ordinary clip, so seek and replay stay deterministic. Units are metres, Y up, joints must be unscaled.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// ---- vectors and quaternions [x, y, z, w] ----
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(...a);
export const norm = (a) => mul(a, 1 / (len(a) || 1));
export const mix = (a, b, t) => add(a, mul(sub(b, a), t));
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qrot = (q, v) => {
  const t = mul(cross(q, v), 2);
  return add(add(v, mul(t, q[3])), cross(q, t));
};
export const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((c) => c / l); };
export const axisAngle = (axis, angle) => { const a = norm(axis); const s = Math.sin(angle / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)]; };
export const slerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const c = d < 0 ? b.map((x) => -x) : b; d = Math.abs(d);
  if (d > 0.9995) return qnorm(a.map((x, i) => x + (c[i] - x) * t));
  const o = Math.acos(d), s = Math.sin(o);
  return a.map((x, i) => (x * Math.sin((1 - t) * o) + c[i] * Math.sin(t * o)) / s);
};
export const fromTo = (a, b) => {
  const u = norm(a), v = norm(b), c = cross(u, v), d = dot(u, v);
  return d < -0.9999 ? axisAngle(cross(u, [0, 0, 1]), Math.PI) : qnorm([c[0], c[1], c[2], 1 + d]);
};
export const smooth = (t, a, b) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return u * u * (3 - 2 * u); };

// ---- rigid frames {p, q} ----
export const compose = (a, b) => ({ p: add(a.p, qrot(a.q, b.p)), q: qmul(a.q, b.q) });
export const inverse = (a) => ({ p: qrot(qinv(a.q), mul(a.p, -1)), q: qinv(a.q) });
export const apply = (f, v) => add(f.p, qrot(f.q, v));

/** Signed distance from a point to an axis-aligned box (negative inside) and the way out. */
export function boxDistance(point, box) {
  const centre = mul(add(box.min, box.max), 0.5), half = mul(sub(box.max, box.min), 0.5), d = sub(point, centre);
  const q = d.map((c, i) => Math.abs(c) - half[i]);
  const outside = q.map((c) => Math.max(c, 0));
  if (len(outside) > 0) return { distance: len(outside), out: norm(outside.map((c, i) => c * Math.sign(d[i]))) };
  const axis = q.indexOf(Math.max(...q)), out = [0, 0, 0];
  out[axis] = Math.sign(d[axis]) || 1;
  return { distance: q[axis], out };
}

export async function openRig(path, fps = 30) {
  const document = await io.read(path), root = document.getRoot();
  const nodes = root.listNodes(), byName = new Map(nodes.map((n) => [n.getName(), n]));
  const parent = new Map(nodes.map((n) => [n, n.getParentNode()]));
  const order = [];
  const visit = (n) => { order.push(n); n.listChildren().forEach(visit); };
  nodes.filter((n) => !parent.get(n)).forEach(visit);
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  for (const n of joints) if (n.getScale().some((s) => Math.abs(s - 1) > 1e-3)) throw new Error(`scaled joint ${n.getName()}: unsupported`);

  const animations = new Map(root.listAnimations().map((a) => [a.getName(), a]));
  /** Local transform of every joint at a time in one clip; joints without a channel keep their rest value. */
  function sample(name, seconds, loop = false) {
    const pose = new Map(order.map((n) => [n, { p: [...n.getTranslation()], q: [...n.getRotation()] }]));
    for (const channel of animations.get(name).listChannels()) {
      const path_ = channel.getTargetPath(), node = channel.getTargetNode();
      if (path_ !== 'translation' && path_ !== 'rotation') continue;
      const sampler = channel.getSampler(), times = sampler.getInput().getArray(), out = sampler.getOutput();
      const end = times[times.length - 1];
      const t = loop && end > 0 ? ((seconds % end) + end) % end : Math.max(times[0], Math.min(end, seconds));
      let i = 0;
      while (i < times.length - 2 && times[i + 1] < t) i++;
      const j = Math.min(times.length - 1, i + 1);
      const u = sampler.getInterpolation() === 'STEP' || times[j] === times[i] ? (t >= times[j] ? 1 : 0) : Math.max(0, Math.min(1, (t - times[i]) / (times[j] - times[i])));
      const a = out.getElement(i, []), b = out.getElement(j, []);
      if (path_ === 'rotation') pose.get(node).q = slerp(a, b, u);
      else pose.get(node).p = mix(a, b, u);
    }
    return pose;
  }

  /** World transform of every node in a pose. */
  function world(pose) {
    const out = new Map();
    for (const n of order) out.set(n, parent.get(n) ? compose(out.get(parent.get(n)), pose.get(n)) : { ...pose.get(n) });
    return out;
  }
  /** Turn a node (and so everything below it) by a world-space rotation. */
  function turn(pose, node, rotation) {
    const w = world(pose), up = parent.get(node) ? w.get(parent.get(node)).q : [0, 0, 0, 1];
    pose.get(node).q = qnorm(qmul(qinv(up), qmul(rotation, w.get(node).q)));
  }
  /** Two-bone IK: bring `end` to `target`, keeping the elbow or knee on the side it already bends towards. */
  function reach(pose, [upper, lower, end], target, pole) {
    let w = world(pose);
    const a = w.get(upper).p, b = w.get(lower).p, c = w.get(end).p;
    const l1 = len(sub(b, a)), l2 = len(sub(c, b)), to = sub(target, a);
    const d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-4, len(to))), along = norm(to);
    let side = pole ?? sub(b, a);
    side = norm(sub(side, mul(along, dot(side, along))));
    const cos = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const elbow = add(a, add(mul(along, l1 * cos), mul(side, l1 * Math.sqrt(1 - cos * cos))));
    turn(pose, upper, fromTo(sub(b, a), sub(elbow, a)));
    w = world(pose);
    turn(pose, lower, fromTo(sub(w.get(end).p, w.get(lower).p), sub(add(a, mul(along, d)), w.get(lower).p)));
    return len(to) - d;
  }
  function setWorldRotation(pose, node, q) {
    const w = world(pose), up = parent.get(node) ? w.get(parent.get(node)).q : [0, 0, 0, 1];
    pose.get(node).q = qnorm(qmul(qinv(up), q));
  }

  /**
   * Surface samples (vertices, edge midpoints, face centres) of skinned meshes, each bound to its dominant joint so a
   * correction can pick "the points of this finger". `keep(jointName, meshName)` selects them.
   */
  function surface(keep) {
    const found = [];
    for (const node of nodes) {
      const mesh = node.getMesh(), skin = node.getSkin();
      if (!mesh || !skin) continue;
      const bind = skin.getInverseBindMatrices(), skinJoints = skin.listJoints();
      for (const primitive of mesh.listPrimitives()) {
        const position = primitive.getAttribute('POSITION'), ji = primitive.getAttribute('JOINTS_0'), jw = primitive.getAttribute('WEIGHTS_0');
        if (!ji || !jw) continue;
        const vertices = [];
        for (let i = 0; i < position.getCount(); i++) {
          const v = position.getElement(i, []), index = ji.getElement(i, []), weight = jw.getElement(i, []);
          const parts = [];
          let best = 0;
          for (let k = 0; k < 4; k++) {
            if (weight[k] <= 0) continue;
            const m = bind.getElement(index[k], []);
            parts.push({ joint: skinJoints[index[k]], weight: weight[k], local: [0, 1, 2].map((r) => m[r] * v[0] + m[r + 4] * v[1] + m[r + 8] * v[2] + m[r + 12]) });
            if (weight[k] > weight[best]) best = k;
          }
          const owner = skinJoints[index[best]].getName();
          vertices.push({ parts, owner, kept: keep(owner, node.getName()), bind: v });
        }
        const indices = primitive.getIndices();
        const count = indices?.getCount() ?? position.getCount();
        const at = (i) => (indices ? indices.getScalar(i) : i);
        const used = new Set();
        for (let i = 0; i + 2 < count; i += 3) {
          const tri = [vertices[at(i)], vertices[at(i + 1)], vertices[at(i + 2)]];
          if (!tri.every((x) => x.kept)) continue;
          for (let k = 0; k < 3; k++) {
            const a = at(i + k), b = at(i + ((k + 1) % 3)), key = a < b ? a * 1e6 + b : b * 1e6 + a;
            if (!used.has(a)) { used.add(a); found.push({ owner: tri[k].owner, mix: [tri[k]] }); }
            if (!used.has(-key - 1)) { used.add(-key - 1); found.push({ owner: tri[k].owner, mix: [tri[k], tri[(k + 1) % 3]] }); }
          }
          found.push({ owner: tri[0].owner, mix: tri });
        }
      }
    }
    return found;
  }
  const place = (sampleAt, w) => {
    let p = [0, 0, 0];
    for (const vertex of sampleAt.mix) for (const part of vertex.parts) p = add(p, mul(apply(w.get(part.joint), part.local), part.weight / sampleAt.mix.length));
    return p;
  };

  /** Replace every clip with one clip of the given poses (frame i at i / fps). Morph-weight channels are carried over. */
  async function write(name, poses, outPath, extra = {}) {
    const buffer = root.listBuffers()[0];
    const kept = root.listAnimations().flatMap((a) => a.listChannels().filter((c) => c.getTargetPath() === 'weights').map((c) => ({ node: c.getTargetNode(), sampler: c.getSampler() })))
      .filter((k) => !extra.weights?.has(k.node));
    const times = document.createAccessor().setType('SCALAR').setArray(new Float32Array(poses.map((_, i) => i / fps))).setBuffer(buffer);
    const clip = document.createAnimation(name);
    const channel = (node, target, type, data) => {
      const sampler = document.createAnimationSampler().setInput(times).setOutput(document.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer)).setInterpolation('LINEAR');
      clip.addSampler(sampler).addChannel(document.createAnimationChannel().setTargetNode(node).setTargetPath(target).setSampler(sampler));
    };
    for (const node of order) {
      if (!joints.has(node)) continue;
      let previous = null;
      const rotations = [];
      for (const pose of poses) {
        let q = pose.get(node).q;
        if (previous && previous.reduce((s, c, i) => s + c * q[i], 0) < 0) q = q.map((c) => -c);
        previous = q; rotations.push(...q);
      }
      // `prune` (F04G): a joint that never leaves its rest rotation needs no rotation channel either (long films reach the
      // per-model keyframe budget); the joint then simply stays at rest, which is what the channel said
      const r0 = node.getRotation();
      const still = extra.prune && poses.every((pose) => Math.abs(pose.get(node).q.reduce((s, c, i) => s + c * r0[i], 0)) > 1 - 1e-9);
      if (!still) channel(node, 'rotation', 'VEC4', rotations);
      // `prune` (CF03.5): a joint whose translation never leaves its rest value needs no translation channel (the keyframe budget is per model).
      const rest = node.getTranslation();
      if (extra.prune && poses.every((pose) => pose.get(node).p.every((c, i) => Math.abs(c - rest[i]) < 1e-5))) continue;
      channel(node, 'translation', 'VEC3', poses.flatMap((pose) => pose.get(node).p));
    }
    for (const { node, sampler } of kept) {
      const copy = document.createAnimationSampler().setInput(sampler.getInput()).setOutput(sampler.getOutput()).setInterpolation(sampler.getInterpolation());
      clip.addSampler(copy).addChannel(document.createAnimationChannel().setTargetNode(node).setTargetPath('weights').setSampler(copy));
    }
    for (const [node, data] of extra.weights ?? []) channel(node, 'weights', 'SCALAR', data);
    for (const [node, data] of extra.scales ?? []) channel(node, 'scale', 'VEC3', data);
    if (!extra.append) for (const a of root.listAnimations()) if (a !== clip) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }
    const glb = await io.writeBinary(document);
    if (outPath) await (await import('node:fs/promises')).writeFile(outPath, glb);
    return glb;
  }

  const node = (name) => { const n = byName.get(name); if (!n) throw new Error(`rig has no node ${name}`); return n; };
  return { document, node, parent, order, sample, world, turn, reach, setWorldRotation, surface, place, write, fps };
}
