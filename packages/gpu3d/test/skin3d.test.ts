import { describe, expect, it } from 'vitest';
import { Object3D, type Bone, type SkinnedMesh } from 'three';
import { skinnedFixture } from '../../runtime/test/skin3d.test.js';
import { ModelLibrary } from '../src/model.js';

const frame = (clip?: { index: number; seconds: number; loop: boolean }) => ({ id: 1, generator: 12, generatorVersion: 3, params: [1, 1_000_000, 1, 3], parent: 0, position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1], visible: true, baseQuaternion: [0, 0, 0, 1], ...(clip ? { clip } : {}) }) as never;

async function rig(opts = {}) {
  const bytes = await skinnedFixture(opts);
  const lib = new ModelLibrary({ resolve: async () => bytes, onChange: () => {} });
  await lib.preload([{ asset: 1, triangles: 1, textured: false, joints: 3 }]);
  const root = new Object3D();
  lib.attach(root as never, frame(), null, new Map());
  const bones: Bone[] = [];
  root.traverse((c) => { if ((c as Bone).isBone) bones.push(c as Bone); });
  const snap = () => bones.map((b) => [...b.quaternion.toArray(), ...b.position.toArray()]);
  return { lib, root, bones, snap, at: (seconds: number, loop = true, index = 0) => { lib.pose(root as never, frame({ index, seconds, loop })); return snap(); } };
}

describe('skeletal playback through ModelLibrary', () => {
  it('gives the same joint transforms for the same time after forward and reverse seeks', async () => {
    const r = await rig();
    const a = r.at(0.4), b = r.at(0.9), a2 = r.at(0.4), b2 = r.at(0.9);
    expect(a2).toEqual(a); expect(b2).toEqual(b);
    expect(a).not.toEqual(b);
  });
  it('treats the loop edge and the hold end exactly', async () => {
    const r = await rig();
    expect(r.at(2.0, true)).toEqual(r.at(0, true));     // one full loop equals the start
    expect(r.at(5, false)).toEqual(r.at(1, false));      // hold stays on the last pose
    expect(r.at(1, false)).toEqual(r.at(1.0001, false));
  });
  it('returns to the bind pose before any clip and ignores a missing clip index', async () => {
    const r = await rig();
    const bind = r.snap();
    r.at(0.5); r.lib.pose(r.root as never, frame());
    expect(r.snap()).toEqual(bind);
    r.lib.pose(r.root as never, frame({ index: 7, seconds: 0.5, loop: true }));
    expect(r.snap()).toEqual(bind);
  });
  it('drops root translation so only the authored transform moves the body', async () => {
    const r = await rig({ rootMoves: true });
    const root = r.bones.find((b) => b.name === 'root')!;
    const rest = root.position.toArray();
    r.at(0.9);
    expect(root.position.toArray()).toEqual(rest);
  });
  it('frees each copy\'s skeleton on release', async () => {
    const r = await rig();
    const meshes: SkinnedMesh[] = [];
    r.root.traverse((c) => { if ((c as SkinnedMesh).isSkinnedMesh) meshes.push(c as SkinnedMesh); });
    let freed = 0;
    for (const m of meshes) { const d = m.skeleton.dispose.bind(m.skeleton); m.skeleton.dispose = () => { freed++; d(); }; }
    r.at(0.3);
    r.lib.releaseRig(r.root as never);
    expect(freed).toBe(meshes.length);
    expect(r.root.userData['rig']).toBeUndefined();
  });
  it('refuses a file whose joint count differs from the declaration', async () => {
    const bytes = await skinnedFixture();
    const warnings: string[] = [];
    const lib = new ModelLibrary({ resolve: async () => bytes, onChange: () => {}, onWarning: (m) => warnings.push(m) });
    await lib.preload([{ asset: 1, triangles: 1, textured: false, joints: 5 }]);
    expect(lib.stateOf(1)).toBe('failed');
    expect(warnings[0]).toMatch(/3 joints but the lesson declared 5/);
  });
});
