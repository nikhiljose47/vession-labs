// CF02.5 effect recorder (build time only). Anything computed here - drops, ripples, cloth, leaves, flipbook frames - is written
// as one skinned GLB with an ordinary clip, so the unchanged player draws it, seeks it and loads it only for lessons that use it.
// Two encodings: `morph` (a deforming surface, up to 64 recorded shapes) and joints (rigid pieces that move, turn, scale).
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';

const MAX_SHAPES = 64, MAX_JOINTS = 80;

/** The one wind every effect obeys; cf025-*-blender.py use the same gusts. */
export const gust = (t) => 1 + 0.45 * Math.sin(2 * Math.PI * 0.35 * t) + 0.2 * Math.sin(2 * Math.PI * 0.93 * t + 1.7);

/** Seeded 0..1, so a rebuild gives the same effect. */
export const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

export function normalsOf(positions, indices) {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const u = [0, 1, 2].map((k) => positions[b + k] - positions[a + k]), v = [0, 1, 2].map((k) => positions[c + k] - positions[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const at of [a, b, c]) for (let k = 0; k < 3; k++) out[at + k] += n[k];
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
  }
  return out;
}

export function sphere(radius, segments = 10, rings = 7) {
  const positions = [], indices = [];
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= segments; i++) {
    const a = (Math.PI * j) / rings, b = (2 * Math.PI * i) / segments;
    positions.push(radius * Math.sin(a) * Math.cos(b), radius * Math.cos(a), radius * Math.sin(a) * Math.sin(b));
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segments; i++) {
    const at = j * (segments + 1) + i;
    indices.push(at, at + 1, at + segments + 1, at + 1, at + segments + 2, at + segments + 1);
  }
  return { positions, indices };
}

/**
 * parts: { positions, indices, uvs?, joint? (index into joints), material: { color, roughness?, metallic?, image?, mime?, unlit?, alpha? 'BLEND'|'MASK' },
 *          morph?: { times: seconds[], shape: (i) => positions[] } }
 * joints: [{ at: [x,y,z] }]; tracks: [{ joint, path: 'translation'|'rotation'|'scale', times, values, step? }]. Positions are world metres.
 */
export async function record(path, { parts, joints = [], tracks = [] }) {
  if (joints.length + 1 > MAX_JOINTS) throw new Error(`${joints.length + 1} joints; the desktop budget is ${MAX_JOINTS}`);
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const root = doc.createNode('fx-root');
  scene.addChild(root);
  const nodes = joints.map((j, i) => doc.createNode(`fx${i}`).setTranslation(j.at));
  nodes.forEach((n) => root.addChild(n));
  const inverse = [[0, 0, 0], ...joints.map((j) => j.at)].flatMap((p) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1]);
  const skin = doc.createSkin().setInverseBindMatrices(accessor('MAT4', new Float32Array(inverse))).setSkeleton(root);
  [root, ...nodes].forEach((n) => skin.addJoint(n));

  const clip = doc.createAnimation('fx');
  const channel = (node, target, times, type, values, step) => {
    const sampler = doc.createAnimationSampler().setInput(accessor('SCALAR', new Float32Array(times))).setOutput(accessor(type, new Float32Array(values))).setInterpolation(step ? 'STEP' : 'LINEAR');
    clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(target).setSampler(sampler));
  };
  const unlit = doc.createExtension(KHRMaterialsUnlit);
  const materials = new Map();
  const material = (spec) => {
    const key = JSON.stringify({ ...spec, image: spec.image?.length });
    if (materials.has(key)) return materials.get(key);
    const made = doc.createMaterial().setBaseColorFactor(spec.color ?? [1, 1, 1, 1]).setRoughnessFactor(spec.roughness ?? 0.7).setMetallicFactor(spec.metallic ?? 0).setDoubleSided(true);
    if (spec.image) made.setBaseColorTexture(doc.createTexture().setImage(spec.image).setMimeType(spec.mime ?? 'image/png'));
    if (spec.alpha) made.setAlphaMode(spec.alpha);
    if (spec.unlit) made.setExtension('KHR_materials_unlit', unlit.createUnlit());
    materials.set(key, made);
    return made;
  };

  let triangles = 0;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  parts.forEach((part, n) => {
    const positions = new Float32Array(part.positions), indices = new Uint32Array(part.indices), count = positions.length / 3;
    for (let i = 0; i < positions.length; i++) { min[i % 3] = Math.min(min[i % 3], positions[i]); max[i % 3] = Math.max(max[i % 3], positions[i]); }
    triangles += indices.length / 3;
    const normals = normalsOf(positions, indices);
    const bone = (part.joint ?? -1) + 1;
    const primitive = doc.createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', positions)).setAttribute('NORMAL', accessor('VEC3', normals))
      .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : bone)))))
      .setAttribute('WEIGHTS_0', accessor('VEC4', new Float32Array(Array.from({ length: count * 4 }, (_, i) => (i % 4 ? 0 : 1)))))
      .setIndices(accessor('SCALAR', indices)).setMaterial(material(part.material));
    if (part.uvs) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(part.uvs)));
    const node = doc.createNode(`part${n}`).setSkin(skin);
    if (part.morph) {
      const { times, shape } = part.morph;
      if (times.length > MAX_SHAPES) throw new Error(`${times.length} shapes; the limit is ${MAX_SHAPES}`);
      times.forEach((_, i) => {
        const at = new Float32Array(shape(i));
        const bent = normalsOf(at, indices);
        primitive.addTarget(doc.createPrimitiveTarget()
          .setAttribute('POSITION', accessor('VEC3', at.map((v, k) => v - positions[k]))).setAttribute('NORMAL', accessor('VEC3', bent.map((v, k) => v - normals[k]))));
      });
      channel(node, 'weights', times, 'SCALAR', times.flatMap((_, i) => times.map((__, k) => +(i === k))));
    }
    scene.addChild(node.setMesh(doc.createMesh(`mesh${n}`).addPrimitive(primitive)));
  });
  for (const t of tracks) channel(nodes[t.joint], t.path, t.times, t.path === 'rotation' ? 'VEC4' : 'VEC3', t.values, t.step);

  const glb = await new NodeIO().registerExtensions([KHRMaterialsUnlit]).writeBinary(doc);
  const report = inspectGlb(glb, { skinned: true });
  if (!report.ok) throw new Error(`${path}: ${report.problem}`);
  await writeFile(path, glb);
  return { path, sha256: createHash('sha256').update(glb).digest('hex'), sizeBytes: glb.length, triangles, joints: report.skin.joints, min, max };
}
