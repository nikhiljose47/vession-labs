/**
 * Private, development-only (ADR 0089): an ORIGINAL skinned GLB built from a rig spec (box limbs, each rigidly weighted to one joint), with an
 * optional baked pose clip (I15). It exists so the browser can show real skinning of a solved pose without any licensed asset. Never shipped.
 */
import { Document, NodeIO } from '@gltf-transform/core';
import { Rig, NEUTRAL, tP, tQ, qrot, vcross, vlen, vscale, vsub, type BakedPoseClip, type RigSpec, type V3 } from '@vession/runtime/world';

export interface RigGlbOptions { /** baked clip to embed (absolute local rotations per joint; ticks are 10 per second) */ clip?: BakedPoseClip; clipName?: string; thickness?: number }
const unit = (v: V3): V3 => { const n = vlen(v); return n < 1e-9 ? [0, 1, 0] : vscale(v, 1 / n); };

/** Triangle and joint counts a lesson must declare for this GLB (MODEL version 3). */
export async function rigToGlb(spec: RigSpec, o: RigGlbOptions = {}): Promise<{ bytes: Uint8Array; triangles: number; joints: number; box: { min: V3; max: V3 } }> {
  const rig = Rig.from(spec); const world = rig.world(NEUTRAL); const order = rig.order;
  const doc = new Document(); const buf = doc.createBuffer();
  const nodes = new Map(order.map((id) => { const b = rig.bone(id); const n = doc.createNode(id).setTranslation(b.pos); if (b.rot) n.setRotation(b.rot); return [id, n] as const; }));
  for (const id of order) { const p = rig.bone(id).parent; if (p !== undefined) nodes.get(p)!.addChild(nodes.get(id)!); }
  const children = new Map<string, string[]>(); for (const id of order) { const p = rig.bone(id).parent; if (p !== undefined) children.set(p, [...(children.get(p) ?? []), id]); }
  const pos: number[] = [], nor: number[] = [], jts: number[] = [], wts: number[] = [], idx: number[] = []; const jointIndex = new Map(order.map((id, i) => [id, i] as const));
  const th = o.thickness ?? 0.035;
  for (const id of order) {
    const a = tP(world.get(id)!); const kids = children.get(id) ?? [];
    const target = kids.length ? kids.reduce((best, k) => (vlen(vsub(tP(world.get(k)!), a)) > vlen(vsub(tP(world.get(best)!), a)) ? k : best), kids[0]!) : undefined;
    const end: V3 = target ? tP(world.get(target)!) : [a[0] + (rig.bone(id).pos[0] >= 0 ? 0.05 : -0.05), a[1] - 0.03, a[2] + 0.05];
    const d = unit(vsub(end, a)); const up: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const s1 = unit(vcross(d, up)), s2 = unit(vcross(d, s1));
    const w = id === 'hips' || id === 'chest' || id === 'spine' ? th * 2.2 : id.startsWith('head') ? th * 2.5 : id.startsWith('fingers') || id.startsWith('thumb') ? th * 0.6 : th;
    const L = Math.max(vlen(vsub(end, a)), 0.03); const j = jointIndex.get(id)!;
    const corner = (t: number, u: number, v: number): V3 => [a[0] + d[0] * L * t + s1[0] * w * u + s2[0] * w * v, a[1] + d[1] * L * t + s1[1] * w * u + s2[1] * w * v, a[2] + d[2] * L * t + s1[2] * w * u + s2[2] * w * v];
    const faces: [V3, number[][]][] = [[d, [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]], [vscale(d, -1), [[0, -1, -1], [0, -1, 1], [0, 1, 1], [0, 1, -1]]], [s1, [[0, 1, -1], [0, 1, 1], [1, 1, 1], [1, 1, -1]]], [vscale(s1, -1), [[0, -1, -1], [1, -1, -1], [1, -1, 1], [0, -1, 1]]], [s2, [[0, -1, 1], [1, -1, 1], [1, 1, 1], [0, 1, 1]]], [vscale(s2, -1), [[0, -1, -1], [0, 1, -1], [1, 1, -1], [1, -1, -1]]]];
    for (const [n, quad] of faces) { const base = pos.length / 3; for (const [t, u, v] of quad as [number, number, number][]) { pos.push(...corner(t, u, v)); nor.push(...n); jts.push(j, 0, 0, 0); wts.push(1, 0, 0, 0); } idx.push(base, base + 1, base + 2, base, base + 2, base + 3); }
  }
  const acc = (type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4', arr: Float32Array | Uint8Array | Uint16Array) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array(jts))).setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(wts))).setIndices(acc('SCALAR', new Uint16Array(idx)))
    .setMaterial(doc.createMaterial('body').setBaseColorFactor([0.35, 0.55, 0.85, 1]).setRoughnessFactor(0.7).setMetallicFactor(0));
  const ibm = new Float32Array(16 * order.length);
  order.forEach((id, i) => { const t = world.get(id)!; const q = tQ(t); const p = tP(t); const cols = [qrot(q, [1, 0, 0]), qrot(q, [0, 1, 0]), qrot(q, [0, 0, 1])]; // world bind = [R | p]; inverse = [R^T | -R^T p]
    const m = [cols[0]![0], cols[1]![0], cols[2]![0], 0, cols[0]![1], cols[1]![1], cols[2]![1], 0, cols[0]![2], cols[1]![2], cols[2]![2], 0, -(cols[0]![0] * p[0] + cols[0]![1] * p[1] + cols[0]![2] * p[2]), -(cols[1]![0] * p[0] + cols[1]![1] * p[1] + cols[1]![2] * p[2]), -(cols[2]![0] * p[0] + cols[2]![1] * p[1] + cols[2]![2] * p[2]), 1];
    ibm.set(m, i * 16); });
  const skin = doc.createSkin('skin').setInverseBindMatrices(acc('MAT4', ibm)); for (const id of order) skin.addJoint(nodes.get(id)!);
  const body = doc.createNode('body').setMesh(doc.createMesh('body').addPrimitive(prim)).setSkin(skin);
  doc.createScene('scene').addChild(body).addChild(nodes.get(rig.rootId)!);
  if (o.clip) {
    const c = o.clip; const times = new Float32Array(c.ticks.map((t) => (t - c.fromTick) / 10)); const anim = doc.createAnimation(o.clipName ?? 'baked');
    for (const id of order) {
      const keys = c.bones[id]; if (!keys) continue; const out = new Float32Array(keys.length * 4); let prev: number[] | null = null;
      keys.forEach((q, i) => { let v = [...q]; if (prev && prev[0]! * v[0]! + prev[1]! * v[1]! + prev[2]! * v[2]! + prev[3]! * v[3]! < 0) v = v.map((x) => -x); out.set(v, i * 4); prev = v; });
      const sampler = doc.createAnimationSampler().setInput(acc('SCALAR', times)).setOutput(acc('VEC4', out)).setInterpolation('LINEAR');
      anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(id)!).setTargetPath('rotation').setSampler(sampler));
    }
  }
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, pos[i + k]!); max[k] = Math.max(max[k]!, pos[i + k]!); }
  return { bytes: await new NodeIO().writeBinary(doc), triangles: idx.length / 3, joints: order.length, box: { min, max } };
}
