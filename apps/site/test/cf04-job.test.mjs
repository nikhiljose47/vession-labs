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
    expect(l.spec.sound.beds.map((b) => b.src)).toEqual(['761024', '798842']);
    expect(l.spec.sound.pending.some((p) => /knock/.test(p.need))).toBe(true); // no recording yet: listed, not faked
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
