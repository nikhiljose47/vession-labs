import { describe, expect, it } from 'vitest';
import { Document, NodeIO } from '@gltf-transform/core';
import { inspectGlb, clipLocalTime, skinRepresentation, SKIN_LIMITS } from '../src/spatial/index.js';

interface Opts { joints?: number; badWeightSum?: boolean; badIndex?: boolean; fifthInfluence?: boolean; badTimes?: boolean; nan?: boolean; rootMoves?: boolean; noIbm?: boolean; morph?: { targets: number; weight?: number; short?: boolean; clipped?: boolean } }
/** An original primitive-bone fixture: a chain of joints under one skinned triangle and one clip that bends joint 1. */
export async function skinnedFixture(o: Opts = {}): Promise<Uint8Array> {
  const n = o.joints ?? 3;
  const doc = new Document(); const buf = doc.createBuffer();
  const joints = Array.from({ length: n }, (_, i) => doc.createNode(i === 0 ? 'root' : `j${i}`).setTranslation([0, i === 0 ? 0 : 0.5, 0]));
  joints.forEach((j, i) => { if (i > 0) joints[i - 1]!.addChild(j); });
  const acc = (type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4', arr: Float32Array | Uint8Array) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])))
    .setAttribute('JOINTS_0', acc('VEC4', new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, o.badIndex ? 9 : 1, 0, 0, 0])))
    .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, o.badWeightSum ? 2 : 1, 0, 0, 0])));
  if (o.fifthInfluence) prim.setAttribute('JOINTS_1', acc('VEC4', new Uint8Array(12))).setAttribute('WEIGHTS_1', acc('VEC4', new Float32Array(12)));
  for (let t = 0; o.morph && t < o.morph.targets; t++) prim.addTarget(doc.createPrimitiveTarget().setAttribute('POSITION', acc('VEC3', new Float32Array(9))));
  const mesh = doc.createMesh('m').addPrimitive(prim);
  const ibm = new Float32Array(16 * n);
  for (let i = 0; i < n; i++) ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.5 * i, 0, 1], i * 16);
  const skin = doc.createSkin('s').setInverseBindMatrices(o.noIbm ? null : acc('MAT4', ibm));
  joints.forEach((j) => skin.addJoint(j));
  const body = doc.createNode('body').setMesh(mesh).setSkin(skin);
  doc.createScene('scene').addChild(body).addChild(joints[0]!);
  const times = o.badTimes ? [0, 1, 1] : [0, 0.5, 1];
  const rot = (a: number) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
  const anim = doc.createAnimation('bend');
  const add = (node: (typeof joints)[number], path: 'rotation' | 'translation', values: number[], type: 'VEC4' | 'VEC3') => {
    const sampler = doc.createAnimationSampler().setInput(acc('SCALAR', new Float32Array(times))).setOutput(acc(type, new Float32Array(values))).setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  };
  add(joints[Math.min(1, n - 1)]!, 'rotation', [...rot(0), ...rot(0.8), ...(o.nan ? [NaN, 0, 0, 1] : rot(0))], 'VEC4');
  if (o.rootMoves) add(joints[0]!, 'translation', [0, 0, 0, 1, 0, 0, 2, 0, 0], 'VEC3');
  if (o.morph) {
    const targets = o.morph.clipped ? 1 : o.morph.targets;
    const values = new Float32Array(times.length * targets - (o.morph.short ? 1 : 0)).fill(o.morph.weight ?? 0.5);
    const sampler = doc.createAnimationSampler().setInput(acc('SCALAR', new Float32Array(times))).setOutput(acc('SCALAR', values)).setInterpolation('LINEAR');
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(body).setTargetPath('weights').setSampler(sampler));
  }
  return new NodeIO().writeBinary(doc);
}

describe('skinned GLB check (skin3d)', () => {
  it('accepts a bounded skinned model and reports its skeleton', async () => {
    const r = inspectGlb(await skinnedFixture(), { skinned: true });
    expect(r.ok, r.problem).toBe(true);
    expect(r.skin).toMatchObject({ joints: 3, rootName: 'root', vertices: 3, jointParents: [-1, 0, 1] });
    expect(r.skin!.clips[0]).toMatchObject({ name: 'bend', seconds: 1 });
  });
  it('keeps the legacy refusals: version 1 and 2 still reject skins and animations', async () => {
    const bytes = await skinnedFixture();
    expect(inspectGlb(bytes).ok).toBe(false);
    expect(inspectGlb(bytes, { textured: true })).toMatchObject({ ok: false, problem: 'animations are not supported' });
  });
  it.each([
    ['a weight sum that is not one', { badWeightSum: true }, /sum to one/],
    ['a vertex naming a joint outside the skin', { badIndex: true }, /outside the skin/],
    ['more than four influences', { fifthInfluence: true }, /bone influences/],
    ['keyframe times that do not increase', { badTimes: true }, /increasing/],
    ['a non-finite clip value', { nan: true }, /non-finite/],
    ['a skin without inverse bind matrices', { noIbm: true }, /inverse bind/],
    ['a skeleton over 128 joints (never truncated)', { joints: SKIN_LIMITS.joints + 1 }, /never truncated/],
  ] as [string, Opts, RegExp][])('refuses %s', async (_n, o, re) => {
    const r = inspectGlb(await skinnedFixture(o), { skinned: true });
    expect(r.ok).toBe(false);
    expect(r.problem).toMatch(re);
  });
  it('picks the schematic representation when the skeleton exceeds a profile budget', () => {
    expect(skinRepresentation(65, 'desktop')).toBe('skinned');
    expect(skinRepresentation(65, 'mobile')).toBe('schematic');
    expect(skinRepresentation(40, 'mobile')).toBe('skinned');
  });
});

describe('facial shape targets (ADR 0129)', () => {
  it('accepts a clip that animates the weights of a mesh with shape targets', async () => {
    const r = inspectGlb(await skinnedFixture({ morph: { targets: 3 } }), { skinned: true });
    expect(r.ok, r.problem).toBe(true);
  });
  it.each([
    ['more targets than the budget', { targets: SKIN_LIMITS.morphTargets + 1 }, /shape targets/],
    ['values that do not cover every target', { targets: 3, short: true }, /match/],
    ['values for fewer targets than the mesh has', { targets: 3, clipped: true }, /match/],
    ['a weight outside -1..2', { targets: 2, weight: 5 }, /outside/],
    ['a non-finite weight', { targets: 2, weight: NaN }, /outside/],
  ] as [string, NonNullable<Opts['morph']>, RegExp][])('refuses %s', async (_n, morph, re) => {
    const r = inspectGlb(await skinnedFixture({ morph }), { skinned: true });
    expect(r.ok).toBe(false);
    expect(r.problem).toMatch(re);
  });
});

describe('clipLocalTime (absolute-time sampling)', () => {
  it('loops, holds and never depends on history', () => {
    expect(clipLocalTime(2.5, 2, true)).toBeCloseTo(0.5);
    expect(clipLocalTime(4, 2, true)).toBe(0);
    expect(clipLocalTime(2.5, 2, false)).toBe(2);
    expect(clipLocalTime(-1, 2, true)).toBe(0);
    expect(clipLocalTime(NaN, 2, true)).toBe(0);
    expect(clipLocalTime(1.3, 0, true)).toBe(0);
  });
});
