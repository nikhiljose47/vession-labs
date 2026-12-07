import { describe, expect, it } from 'vitest';
import {
  Rig, validateRig, validateClip, sampleClip, retarget, blendPoses, transitionWeight, twoBoneIK, ccdIK, aimBone, validateGraspTasks, articulatedAdapter,
  NEUTRAL, qrot, vlen, vsub, tQ, angleAt, anchorFrame, attachIntents, bakeInteraction, evaluateInteraction, validateInteraction, toBonePose, humanInteractionDriver,
  cubeTurnInteraction, valveTurnInteraction, FINGER_PRESETS, type InteractionSpec, type Pose, type V3,
} from '@vession/runtime/world';
import { inspectGlb } from '@vession/runtime/spatial';
import { cubeRecipe } from '@vession/authoring';
import { humanoidRig, robotArmRig, idleClip, reachClip } from '../src/character/rigs.js';
import { rigToGlb } from '../src/character/glb.js';

// Tolerances fixed before the runs: reachable IK 1e-6 m; no stretch 1e-9 m; contact 5 mm (task tolerance); determinism exact; retarget direction 1e-6 rad.
const A = Rig.from(humanoidRig({ id: 'human' })), B = Rig.from(humanoidRig({ id: 'b', scale: 0.8, armScale: 1.2 })), ARM = Rig.from(robotArmRig());
const base = (): Pose => retarget(A, A, sampleClip(idleClip('human'), 0), 'in-place').pose;
const CUBE = cubeTurnInteraction({ rig: 'human', centre: [0, 1.2, 0.42], size: 0.18, turns: [{ tick: 40, duration: 20, deg: -90 }, { tick: 120, duration: 20, deg: -90 }] });
const VALVE = valveTurnInteraction({ rig: 'human', centre: [0, 1.25, 0.42], radius: 0.13, turns: [{ tick: 40, duration: 20, deg: -60 }, { tick: 120, duration: 20, deg: -60 }] });
const chainL = { upper: 'upperArmL', lower: 'forearmL', effector: 'gripL' };

describe('I06 rig, clips and retargeting', () => {
  it('accepts the fixtures and rejects cycles, duplicate roles and missing required roles', () => {
    expect(validateRig(A.spec)).toEqual([]); expect(validateRig(ARM.spec)).toEqual([]);
    expect(validateRig({ ...A.spec, bones: A.spec.bones.map((b) => (b.id === 'hips' ? { ...b, parent: 'head' } : b)) }).length).toBeGreaterThan(0);
    expect(validateRig({ ...A.spec, bones: A.spec.bones.map((b) => (b.id === 'head' ? { ...b, role: 'neck' } : b)) }).join()).toMatch(/two bones/);
    expect(validateRig({ ...A.spec, requiredRoles: ['tail'] }).join()).toMatch(/tail/);
    expect(() => humanoidRig({ scale: 9 })).toThrow(RangeError);
  });
  it('clips: valid, looping wraps, negative time refused, keys must be unit and increasing', () => {
    const idle = idleClip('human'); expect(validateClip(idle)).toEqual([]); expect(validateClip(reachClip('human'))).toEqual([]);
    expect(sampleClip(idle, 0.5)).toEqual(sampleClip(idle, 3.5)); expect(() => sampleClip(idle, -1)).toThrow();
    expect(validateClip({ ...idle, roles: { head: [{ t: 1, q: [0, 0, 0, 1] }, { t: 1, q: [0, 0, 0, 1] }] } }).length).toBeGreaterThan(0);
    expect(validateClip({ ...idle, roles: { head: [{ t: 0, q: [0, 0, 0, 2] }] } }).join()).toMatch(/unit/);
  });
  it('retargets by role: the same world arm direction on another scale; a different anatomy maps nothing', () => {
    const s = sampleClip(reachClip('human'), 0.8); const rt = retarget(A, B, s, 'in-place'); expect(rt.unmapped).toEqual([]);
    const dir = (r: Rig, p: Pose): V3 => { const w = r.world(p); const S = w.get('upperArmL')!, E = w.get('forearmL')!; const v: V3 = [E.px - S.px, E.py - S.py, E.pz - S.pz]; const n = vlen(v); return [v[0] / n, v[1] / n, v[2] / n]; };
    const da = dir(A, { rot: Object.fromEntries(Object.entries(s.roles).map(([r, q]) => [A.boneOfRole(r)!, q])) }), db = dir(B, rt.pose);
    expect(Math.acos(Math.min(1, da[0] * db[0] + da[1] * db[1] + da[2] * db[2]))).toBeLessThan(1e-6);
    const odd = retarget(A, ARM, s, 'in-place'); expect(odd.mapped).toEqual([]); expect(odd.unmapped.length).toBe(4);
  });
  it('root motion is either extracted or dropped, never both; blending endpoints are exact and bounded', () => {
    const s = { roles: {}, root: [1, 0, 2] as V3 }; expect(retarget(A, A, s, 'in-place').pose.root).toBeUndefined(); expect(retarget(A, B, s, 'extract').pose.root![0]).toBeCloseTo(B.rootHeight() / A.rootHeight(), 9);
    const a = retarget(A, A, sampleClip(idleClip('human'), 1), 'in-place').pose, b = retarget(A, A, sampleClip(reachClip('human'), 0.8), 'in-place').pose;
    expect(blendPoses(a, b, 0).rot).toEqual(blendPoses(a, b, -5).rot); expect(blendPoses(a, b, 1).rot.upperArmL).toEqual(b.rot.upperArmL);
    expect(transitionWeight(10, 10, 5)).toBe(0); expect(transitionWeight(15, 10, 5)).toBe(1); expect(() => transitionWeight(1, 0, 0)).toThrow();
  });
});

describe('I07 IK', () => {
  const s0 = A.world(NEUTRAL).get('upperArmL')!;
  it('hits a reachable target without stretching a bone and within the joint limits', () => {
    const t: V3 = [s0.px + 0.15, s0.py - 0.1, s0.pz + 0.35]; const r = twoBoneIK(A, NEUTRAL, chainL, t, { pole: [0, -1, 0], flex: [0, 2.5] });
    expect(r.reachable).toBe(true); expect(r.residual).toBeLessThan(1e-6); expect(A.violations(r.pose)).toEqual([]);
    const len = (p: Pose) => { const w = A.world(p); return vlen(vsub([w.get('forearmL')!.px, w.get('forearmL')!.py, w.get('forearmL')!.pz], [w.get('upperArmL')!.px, w.get('upperArmL')!.py, w.get('upperArmL')!.pz])); };
    expect(Math.abs(len(r.pose) - len(NEUTRAL))).toBeLessThan(1e-9);
  });
  it('reports an unreachable target instead of stretching, and is deterministic', () => {
    const far: V3 = [s0.px, s0.py, s0.pz + 3]; const r = twoBoneIK(A, NEUTRAL, chainL, far, { flex: [0, 2.5] });
    expect(r.reachable).toBe(false); expect(r.residual).toBeGreaterThan(2); expect(JSON.stringify(twoBoneIK(A, NEUTRAL, chainL, far, { flex: [0, 2.5] }))).toBe(JSON.stringify(r));
  });
  it('CCD converges inside limits and refuses unbounded iteration', () => {
    const c = ccdIK(ARM, NEUTRAL, ['turret', 'shoulder', 'elbow', 'wrist'], 'gripper', [0.25, 0.7, 0.2], { iterations: 24, tolerance: 1e-3 });
    expect(c.residual).toBeLessThan(2e-3); expect(ARM.violations(c.pose)).toEqual([]);
    expect(() => ccdIK(ARM, NEUTRAL, ['wrist'], 'gripper', [0, 1, 0], { iterations: 999 })).toThrow(RangeError);
  });
  it('aims a hand by swing only and keeps its joint limit', () => {
    const h = Math.SQRT1_2; const r = aimBone(A, NEUTRAL, 'handL', [1, 0, 0], [h, 0, h]); expect(r.residual).toBeLessThan(1e-6); // acos near 1 loses digits
    const w = qrot(tQ(A.world(r.pose).get('handL')!), [1, 0, 0]); expect(w[2]).toBeCloseTo(h, 9); expect(A.violations(r.pose)).toEqual([]);
    expect(aimBone(A, NEUTRAL, 'handL', [1, 0, 0], [0, 0, 1]).residual).toBeCloseTo(Math.PI / 2 - 1.2, 9); // 90 degrees is beyond the 1.2 rad wrist limit: clamped and reported, not forced
  });
});

describe('I07 grasp, cube turn and valve turn', () => {
  const specs: [string, InteractionSpec][] = [['cube', CUBE], ['valve', VALVE]];
  it('both contracts validate; bad parts, objects and rigs are refused', () => {
    for (const [, s] of specs) expect(validateInteraction(A, s)).toEqual([]);
    expect(validateInteraction(A, { ...CUBE, tasks: CUBE.tasks.map((t, i) => (i ? { ...t, part: 'nope' } : t)) }).join()).toMatch(/unknown part/);
    expect(validateInteraction(B, CUBE).join()).toMatch(/not b/);
    expect(validateInteraction(A, { ...CUBE, version: 2 as 1 }).join()).toMatch(/version/);
  });
  it('conflicting tasks are rejected: one arm twice, two primaries, a lone secondary', () => {
    const [hold, t1] = CUBE.tasks as [typeof CUBE.tasks[0], typeof CUBE.tasks[0]];
    expect(validateGraspTasks(A, [t1, { ...t1, id: 'dup' }]).length).toBeGreaterThan(0);
    expect(validateGraspTasks(A, [hold, { ...t1, role: 'primary' }]).join()).toMatch(/both hold/);
    expect(validateGraspTasks(A, [t1]).join()).toMatch(/secondary hold needs a primary/);
  });
  it.each(specs)('%s: the hands reach every anchor inside the 5 mm tolerance with no joint violation, at every tick', (_n, s) => {
    for (let t = 0; t <= 170; t++) {
      const r = evaluateInteraction(A, s, base, t);
      for (const x of r.reports) { expect(x.phase, `${t} ${x.task}`).not.toBe('failed'); expect(x.withinTolerance, `${t} ${x.task}`).toBe(true); expect(x.violations, `${t} ${x.task}`).toEqual([]); }
      expect(A.violations(r.pose)).toEqual([]);
    }
  });
  it.each(specs)('%s: phases run approach -> contact -> attached -> release -> done, and a seek gives the identical pose', (_n, s) => {
    const first = s.tasks[0]!; const seq = [0, 15, 25, 40, 90, 170].map((t) => evaluateInteraction(A, s, base, t).reports.find((x) => x.task === first.id)!.phase);
    expect(seq).toEqual(['approach', 'align', 'contact', 'attached', first.id === 'hold' ? 'attached' : 'release', 'done']);
    const order = [120, 5, 90, 40, 160, 40, 120].map((t) => JSON.stringify(evaluateInteraction(A, s, base, t).pose));
    expect(order[3]).toBe(order[5]); expect(order[0]).toBe(order[6]);
  });
  it('the hands follow the committed anchor and never write it: anchors are a function of data only', () => {
    const f0 = anchorFrame(CUBE.objects['cube']!['face1']!, 30), f1 = anchorFrame(CUBE.objects['cube']!['face1']!, 90);
    expect(Math.hypot(f1.pos[0] - 0, f1.pos[2] - 0.42)).toBeCloseTo(Math.hypot(f0.pos[0], f0.pos[2] - 0.42), 9); // stays on its circle
    expect(Object.isFrozen(CUBE)).toBe(false); const before = JSON.stringify(CUBE); evaluateInteraction(A, CUBE, base, 70); expect(JSON.stringify(CUBE)).toBe(before);
  });
  it('an unreachable object is a reported failure and the arm keeps its base pose (no stretch, no partial attach)', () => {
    const far: InteractionSpec = { ...CUBE, objects: { cube: { ...CUBE.objects['cube']!, base: { kind: 'fixed', pos: [0.25, 1.2, 2.4], rot: [0, 0, 0, 1] } } } };
    const r = evaluateInteraction(A, far, base, 60); const hold = r.reports.find((x) => x.task === 'hold')!;
    expect(hold.phase).toBe('failed'); expect(hold.reachable).toBe(false); expect(hold.reason).toMatch(/beyond reach/); expect(r.pose.rot['upperArmL']).toEqual(base().rot['upperArmL']);
  });
  it('the face anchor agrees with the SPIN track the cube recipe emits (one quarter turn over 20 ticks)', () => {
    const rec = cubeRecipe({ id: 'cube', size: 0.18, at: [0, 1.2, 0.42], turn: { move: 'U', tick: 40, duration: 20 } });
    const spin = rec.events.find((e) => e.op === 'SPATIAL_TRACK' && (e as { track?: string }).track === 'SPIN') as unknown as { params: number[]; duration: number };
    const rpm = spin.params[3]! / 1000; const degAt = (ticks: number) => rpm * 6 * (ticks / 10);
    expect(degAt(spin.duration)).toBeCloseTo(-90, 9); expect(angleAt(CUBE.objects['cube']!['face1']!.kind === 'orbit' ? (CUBE.objects['cube']!['face1'] as { keys: [number, number][] }).keys : [], 60)).toBe(-90);
    expect(angleAt((CUBE.objects['cube']!['face1'] as { keys: [number, number][] }).keys, 50)).toBeCloseTo(degAt(10), 9);
  });
  it('the I02 attach and release intents are ordered and carry the owner role', () => {
    const it = attachIntents(CUBE); expect(it.map((i) => `${i.kind}:${i.task}`)).toEqual(['attach:hold', 'attach:turn1', 'release:turn1', 'attach:turn2', 'release:hold', 'release:turn2']);
    expect(it.find((i) => i.task === 'hold')!.owner).toBe('primary'); expect(it.every((i, k) => k === 0 || i.tick >= it[k - 1]!.tick)).toBe(true);
  });
  it('authored finger presets stay inside the finger joint limits and are reported by grip', () => {
    for (const [, s] of specs) for (const t of [10, 25, 60, 130]) { const p = evaluateInteraction(A, s, base, t).pose; expect(A.violations(p)).toEqual([]); }
    const closed = evaluateInteraction(A, CUBE, base, 60).pose.rot['fingersL']!, open = evaluateInteraction(A, CUBE, base, 0).pose.rot['fingersL']!;
    expect(Math.abs(closed[2])).toBeGreaterThan(Math.abs(open[2])); expect(FINGER_PRESETS.power.fingers).toBeGreaterThan(FINGER_PRESETS.flat.fingers);
  });
  it('the world driver exposes bones and anchors keyed for the world graph, and the articulated adapter seeks identically', () => {
    const d = humanInteractionDriver(A, CUBE, base); const w = d.sync(60); expect(w['human.handL']).toBeDefined(); expect(w['cube.face1']).toBeDefined(); expect(JSON.stringify(d.sync(60))).toBe(JSON.stringify(w));
    const lone = articulatedAdapter(A, { base }); lone.prepare({} as never); lone.initialize({} as never); const a = JSON.stringify(lone.evaluateAt(7)); lone.evaluateAt(90); expect(JSON.stringify(lone.evaluateAt(7))).toBe(a);
  });
});

describe('I15 baking and the skinned GLB', () => {
  it('a baked key equals the solved pose at that tick (absolute local = rest * delta); the range is bounded', () => {
    const clip = bakeInteraction(A, CUBE, base, { fromTick: 0, toTick: 165, step: 5 });
    expect(clip.ticks[0]).toBe(0); expect(clip.ticks[clip.ticks.length - 1]).toBe(165); expect(clip.bones['handR']!.length).toBe(clip.ticks.length);
    const i = clip.ticks.indexOf(50); const bp = toBonePose(A, evaluateInteraction(A, CUBE, base, 50).pose);
    expect(clip.bones['handR']![i]).toEqual(bp.bones['handR']); expect(clip.bones['upperArmL']![i]).toEqual(bp.bones['upperArmL']);
    expect(() => bakeInteraction(A, CUBE, base, { fromTick: 10, toTick: 10 })).toThrow(RangeError); expect(() => bakeInteraction(A, CUBE, base, { fromTick: 0, toTick: 99999 })).toThrow(RangeError);
    expect(JSON.stringify(bakeInteraction(A, CUBE, base, { fromTick: 0, toTick: 165, step: 5 }))).toBe(JSON.stringify(clip));
  });
  it('the generated skinned GLB passes the skin3d check with its baked clip, and is the same bytes every time', async () => {
    const clip = bakeInteraction(A, VALVE, base, { fromTick: 0, toTick: 165, step: 3 });
    const g = await rigToGlb(A.spec, { clip, clipName: 'valve' }); const r = inspectGlb(g.bytes, { skinned: true });
    expect(r.ok, r.problem).toBe(true); expect(r.skin!.joints).toBe(21); expect(r.skin!.clips[0]).toMatchObject({ name: 'valve', seconds: 16.5 }); expect(g.triangles).toBe(252);
    expect((await rigToGlb(A.spec, { clip, clipName: 'valve' })).bytes).toEqual(g.bytes);
  });
});
