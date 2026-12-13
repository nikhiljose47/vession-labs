import { describe, expect, it } from 'vitest';
import { checkStageReply, defaultInventory, newProduction } from '../../../lessons/catalog/cf035-core.mjs';
import { fixtureReply } from '../../../lessons/catalog/cf035-fixtures.mjs';
import { lowerProduction } from '../../../lessons/catalog/cf04-lower.mjs';
import { jobFile, startJob } from '../../../lessons/catalog/cf04-job.mjs';

const inv = defaultInventory();
const make = (fx = 'street-short') => [1, 2, 3].reduce((d, n) => { const r = checkStageReply(d, inv, fixtureReply(d, inv, n), { stage: n }); if (!r.ok) throw new Error(JSON.stringify(r.diagnostics)); return r.next; }, newProduction({ id: 'street-test', title: 'T', brief: { fixture: fx, seconds: 40 } }));
const clone = (v) => JSON.parse(JSON.stringify(v));

describe('CF04 lowering and cache keys', () => {
  it('lowers the same revision to the same keys every time', () => {
    const a = lowerProduction(make(), inv), b = lowerProduction(make(), inv);
    expect(a.ok).toBe(true);
    expect(a.seconds).toBe(40);
    expect(a.specKey).toBe(b.specKey);
    expect(a.bakeKey).toBe(b.bakeKey);
  });
  it('a camera edit changes the spec but reuses the bake; a timing edit invalidates the bake', () => {
    const d = make(), base = lowerProduction(d, inv);
    const cam = clone(d); cam.scenes[0].shots[0].camera.side = 'front';
    const c = lowerProduction(cam, inv);
    expect(c.specKey).not.toBe(base.specKey);
    expect(c.bakeKey).toBe(base.bakeKey);
    const time = clone(d); time.scenes[0].shots.forEach((h) => { h.end += 0; });
    const longer = clone(d); longer.scenes[1].shots.at(-1).end += 1; // knock window longer: every later action moves
    const l = lowerProduction(longer, inv);
    expect(l.ok).toBe(true);
    expect(l.bakeKey).not.toBe(base.bakeKey);
  });
  it('refuses what it cannot build instead of substituting', () => {
    const d = make(); d.scenes.forEach((s) => { s.world = 'orbit'; });
    expect(lowerProduction(d, inv).reasons.join(' ')).toMatch(/cannot be built by Create/);
    const one = make(); one.scenes.forEach((s) => { s.cast = ['maya']; });
    expect(lowerProduction(one, inv).reasons.join(' ')).toMatch(/second character/);
    const noKnock = make(); noKnock.scenes.forEach((s) => s.shots.forEach((h) => { if (h.action === 'knock') h.action = null; }));
    expect(lowerProduction(noKnock, inv).reasons.join(' ')).toMatch(/knock/);
  });
});

describe('CF04 multi-world lowering', () => {
  it('builds room, garden and street segments with one parcel timeline and a sound plan', () => {
    const l = lowerProduction(make('delivery-multi'), inv);
    expect(l.ok).toBe(true);
    expect(l.segments.map((g) => g.world)).toEqual(['room', 'courtyard', 'street']);
    expect(l.segments.every((g, i, a) => i === 0 || g.t0 === a[i - 1].t1)).toBe(true);
    const parcel = l.spec.plan.objects.parcel.segments;
    expect(parcel.map((x) => x.kind)).toEqual(['fixed', 'rel', 'rel']); // desk, courier, receiver
    expect(parcel.every((x, i) => i === 0 || x.t0 === parcel[i - 1].t1)).toBe(true);
    expect(l.spec.plan.actors.priya.clips[0][0]).toBe(l.segments[2].t0); // the receiver is baked only where she appears
    expect(l.spec.sound.beds.map((b) => b.src)).toEqual(['761024', '798842', '812416']);
    expect(l.spec.sound.cues.some((c) => c.src === '865363')).toBe(true); // recorded knock (CC0) on the knock gesture
    expect(l.spec.plan.obstacles.length).toBe(1);
  });
  it('refuses a handover without a knock and a walk that is too fast', () => {
    const d = make(); d.scenes.forEach((s) => s.shots.forEach((h) => { if (h.action === 'knock') h.action = null; }));
    expect(lowerProduction(d, inv).reasons.join(' ')).toMatch(/knock/);
    const fast = make(); fast.scenes[0].shots.forEach((h) => { h.start = h.start / 4; h.end = h.end / 4; });
    expect(lowerProduction(fast, inv).ok).toBe(false);
  });
});

describe('CF04 job authorization and stale protection', () => {
  it('serves only fixed outputs of validated project and job ids (no traversal)', () => {
    expect(jobFile('../x', 'abcdef0123456789-r1', 'video.mp4')).toBeNull();
    expect(jobFile('proj', '../../etc', 'video.mp4')).toBeNull();
    expect(jobFile('proj', 'abcdef0123456789-r1', '../job.json')).toBeNull();
    expect(jobFile('proj', 'abcdef0123456789-r1', 'job.json')).toBeNull();
  });
  it('rejects unsafe project ids, unknown kinds and unsupported productions without starting a process', () => {
    const d = make();
    expect(startJob({ name: '../evil', present: d }, 'preview', inv).ok).toBe(false);
    expect(startJob({ name: 'ok-proj', present: d }, 'rm -rf', inv).ok).toBe(false);
    const bad = clone(d); bad.scenes.forEach((s) => { s.world = 'orbit'; });
    const r = startJob({ name: 'ok-proj', present: bad }, 'preview', inv);
    expect(r.ok).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/cannot be built/);
  });
});

describe('CF04 C/D reusable motion and sound', () => {
  it('a curved walk passes through every authored point and ends exactly at the last', async () => {
    const { catmull } = await import('../../../lessons/catalog/cf035-motion.mjs');
    const pts = [[0, 0], [2, 1], [4, 0]], c = catmull(pts, 12);
    expect(c[0]).toEqual([0, 0]); expect(c[12][0]).toBeCloseTo(2); expect(c[12][1]).toBeCloseTo(1); expect(c.at(-1)).toEqual([4, 0]);
  });
  it('a hinged part swings about its hinge: the centre stays at arm length', async () => {
    const { objectPose } = await import('../../../lessons/catalog/cf035-motion.mjs');
    const o = { segments: [{ t0: 0, t1: 2, kind: 'hinge', hinge: [1, 0, 2], arm: [0.45, 1, 0], yaw0: 0, yaw1: Math.PI / 2, open: [0, 1] }] };
    for (const t of [0, 0.3, 0.7, 1, 1.5]) { const p = objectPose(o, t).p; expect(Math.hypot(p[0] - 1, p[2] - 2)).toBeCloseTo(0.45, 6); expect(p[1]).toBe(1); }
    expect(objectPose(o, 1.5).yaw).toBeCloseTo(Math.PI / 2);
  });
  it('the leveller reaches the target loudness under a sparse loud transient and holds peaks at -1.5 dBFS', async () => {
    const { levelTo, RATE } = await import('../../../lessons/catalog/cf03-soundtrack.mjs');
    const n = RATE * 4, s = new Float32Array(n);
    for (let i = 0; i < n; i++) s[i] = 0.02 * Math.sin(i * 0.07);
    for (let i = RATE; i < RATE + 200; i++) s[i] = 0.9 * Math.sin(i * 0.5);
    const r = levelTo({ samples: s }, -16);
    expect(Math.abs(r.loudnessLufs + 16)).toBeLessThanOrEqual(2);
    expect(20 * Math.log10(r.peak)).toBeLessThanOrEqual(-1.49);
  });
});

describe('CF04 articulated props and scene controls', () => {
  it('a factory door opens towards the side asked for and its leaf keeps the hinge edge fixed', async () => {
    const { doorSegments } = await import('../../../lessons/catalog/cf04-factory.mjs');
    const { objectPose } = await import('../../../lessons/catalog/cf035-motion.mjs');
    for (const [opens, sign] of [['in', 1], ['out', -1]]) {
      const d = doorSegments({ at: [6.2, 0.15, -1.5], yaw: Math.PI / 2, opens, sequence: [[0, 0], [5, 80]], t1: 20 });
      const closed = objectPose({ segments: d.leaf }, 1), open = objectPose({ segments: d.leaf }, 10), h = d.leaf[0].hinge;
      expect(closed.p[0]).toBeCloseTo(6.2); expect(Math.sign(open.p[0] - 6.2)).toBe(sign); // street is -x: 'in' goes +x
      expect(Math.hypot(open.p[0] - h[0], open.p[2] - h[2])).toBeCloseTo(0.475, 3);
      expect(closed.p[1]).toBeCloseTo(0.15 + 1.098, 3); // pose = box centre
    }
  });
  it('carton flaps lie closed over the top, then fold outwards, following the carried body', async () => {
    const { flapSegments } = await import('../../../lessons/catalog/cf04-factory.mjs');
    const { objectPose } = await import('../../../lessons/catalog/cf035-motion.mjs');
    const f = flapSegments({ parent: 'parcel', box: { w: 0.3, d: 0.22, h: 0.14 }, sequence: [[0, 0], [2, 215]], t1: 10 });
    const body = { p: [1, 1, 1], yaw: 0 }, at = (k, t) => objectPose({ segments: f[k] }, t, null, () => body);
    expect(at('front', 1).p[1]).toBeCloseTo(1.072, 3); expect(at('front', 1).p[2]).toBeCloseTo(1 - 0.11 + 0.055, 3); // on top, reaching inwards
    expect(at('front', 6).p[2]).toBeLessThan(1 - 0.11); expect(at('front', 6).p[1]).toBeLessThan(1.07); // folded down outside
    expect(at('left', 2.3).pitch).toBeLessThan(at('front', 2.3).pitch); // side flaps first
  });
  it('scene controls switch the door, the opening parcel and the curved arrival, and are refused outside their range', async () => {
    const { applyEdit } = await import('../../../lessons/catalog/cf035-core.mjs');
    let d = make();
    const base = lowerProduction(d, inv);
    expect(base.spec.objects['door-leaf']?.asset).toBe('door-leaf');
    const street = d.scenes.filter((s) => s.world === 'street').map((s) => s.id);
    for (const id of street) for (const [field, value] of [['scene.door', 'closed'], ['scene.parcelOpens', 'no'], ['scene.walkCurve', 0.8]]) { const r = applyEdit(d, { field, target: id, value }); expect(r.ok).toBe(true); d = r.next; }
    const l = lowerProduction(d, inv);
    expect(l.spec.objects['door-leaf']).toBeUndefined(); expect(l.spec.objects.parcel.asset).toBe('parcel-m');
    expect(Object.values(l.spec.plan.tracks).flatMap((t) => t.move).some((m) => m.curve)).toBe(true);
    expect(l.bakeKey).not.toBe(base.bakeKey);
    expect(applyEdit(d, { field: 'scene.doorAngle', target: street[0], value: 170 }).ok).toBe(false);
  });
});

describe('CF04 door-swing clearance', () => {
  it('flags an actor standing in the sweep after opening, and not one outside it or before it opens', async () => {
    const { doorSweepConflicts } = await import('../../../lessons/catalog/cf04-factory.mjs');
    const door = { at: [6.2, 0.15, -1.5], yaw: Math.PI / 2, opens: 'in', sequence: [[0, 0], [10, 80]] };
    expect(doorSweepConflicts(door, { a: [{ t0: 0, t1: 20, kind: 'stand', at: [5.75, -1.5] }] })).toEqual([]); // courier outside, door opens in
    expect(doorSweepConflicts({ ...door, opens: 'out' }, { a: [{ t0: 0, t1: 20, kind: 'stand', at: [5.75, -1.5] }] }).length).toBe(1);
    expect(doorSweepConflicts({ ...door, opens: 'out' }, { a: [{ t0: 0, t1: 9, kind: 'stand', at: [5.75, -1.5] }] })).toEqual([]); // gone before
    expect(doorSweepConflicts({ ...door, opens: 'out' }, { a: [{ t0: 8, t1: 11, kind: 'walk', path: [[4, -5], [5.8, -1.4]] }] }).length).toBe(1);
    expect(doorSweepConflicts({ ...door, opens: 'out' }, { a: [{ t0: 12, t1: 20, kind: 'walk', path: [[4, -5], [5.8, -1.4]] }] })).toEqual([]); // the leaf rests open: walkable
  });
});

describe('CF04 F04G Special Delivery recipes', () => {
  const sd = async () => { const { readFileSync, existsSync } = await import('node:fs'); const p = 'local/cf035/project/a-special-delivery.json'; return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).present : null; };
  it('scene.cast accepts only story-bible characters', async () => {
    const { applyEdit } = await import('../../../lessons/catalog/cf035-core.mjs');
    const d = make(), sid = d.scenes[0].id, known = Object.keys(d.bible?.characters ?? {});
    expect(applyEdit(d, { field: 'scene.cast', target: sid, value: 'nobody' }).ok).toBe(false);
    if (known.length) expect(applyEdit(d, { field: 'scene.cast', target: sid, value: known[0] }).ok).toBe(true);
  });
  it('reach/grasp/lift lowers to the desk pickup: a sides grip, the box rides with the hands and returns to the desk', async () => {
    const d = await sd(); if (!d) return; // local owner project (git-ignored); NOT RUN in a clean checkout
    const l = lowerProduction(d, inv); expect(l.ok).toBe(true);
    const segs = l.spec.plan.objects.parcel.segments, rel = segs.findIndex((s) => s.kind === 'rel');
    expect(segs[rel - 1].kind).toBe('fixed'); expect(segs[rel + 1].kind).toBe('fixed'); expect(segs[rel + 1].pos).toEqual(segs[rel - 1].pos);
    expect(l.spec.plan.tracks.maya.grips.some((g) => g.mode === 'sides' && g.t0 < segs[rel].t0)).toBe(true);
  });
  it('open-door: the receiver steps out after the leaf has swung and ends face to face with the courier, clear of the sweep', async () => {
    const d = await sd(); if (!d) return;
    const l = lowerProduction(d, inv), leaf = l.spec.plan.objects['door-leaf'].segments.find((s) => s.angle1 !== s.angle0);
    const walk = l.spec.plan.tracks.priya.move.find((m) => m.kind === 'walk'), stop = walk.path.at(-1);
    expect(walk.t0).toBeGreaterThan(leaf.open[1]);
    expect(Math.hypot(stop[0] - 5.75, stop[1] + 1.5)).toBeCloseTo(1.0, 1);
  });
});

describe('F04G capability routing', async () => {
  const { routeOf, lowerMechanism, addLabel, labelFor, MECHANISMS } = await import('../../../lessons/catalog/cf04-route.mjs');
  const { existsSync } = await import('node:fs');
  it('routes by a fixed table and refuses unknown mechanisms', () => {
    expect(routeOf(make()).route).toBe('character');
    expect(routeOf({ reuse: { mechanism: 'compressor' } })).toEqual({ route: 'mechanism', id: 'compressor' });
    const bad = routeOf({ reuse: { mechanism: '../../etc' } });
    expect(bad.route).toBe('invalid');
    expect(Object.keys(MECHANISMS)).toEqual(['compressor', 'workstation']);
  });
  it('labels news as a fictional reconstruction in every scene', () => {
    expect(labelFor({ brief: { genre: 'news' } })).toMatch(/FICTIONAL RECONSTRUCTION/);
    expect(labelFor({ brief: { genre: 'drama' } })).toBeNull();
    const les = { scenes: [{ view: [1280, 720], events: [] }, { view: [1920, 1080], events: [] }] };
    addLabel(les, 'X');
    expect(les.scenes.map((s) => s.events.find((e) => e.id === 'f04-label').geom[2])).toEqual(['X', 'X']);
    expect(les.scenes[1].events[0].geom[2]).toBe(600);
  });
  it.skipIf(!existsSync('local/lessons/compressor-demo.json'))('lowers a mechanism production to the existing lesson, no bake', () => {
    const d = { ...make(), reuse: { mechanism: 'compressor' }, brief: { genre: 'technical-documentary' } };
    const l = lowerMechanism(d, 'compressor');
    expect(l.ok).toBe(true);
    expect(l.spec.route).toBe('mechanism');
    expect(l.spec.plan).toBeUndefined();
    expect(l.seconds).toBe(58);
    expect(l.spec.sound.pending.length).toBe(1);
  });
});
