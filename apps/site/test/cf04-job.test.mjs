import { describe, expect, it } from 'vitest';
import { checkStageReply, defaultInventory, newProduction } from '../../../lessons/catalog/cf035-core.mjs';
import { fixtureReply } from '../../../lessons/catalog/cf035-fixtures.mjs';
import { lowerProduction } from '../../../lessons/catalog/cf04-lower.mjs';
import { jobFile, startJob } from '../../../lessons/catalog/cf04-job.mjs';

const inv = defaultInventory();
const make = () => [1, 2, 3].reduce((d, n) => { const r = checkStageReply(d, inv, fixtureReply(d, inv, n), { stage: n }); if (!r.ok) throw new Error(JSON.stringify(r.diagnostics)); return r.next; }, newProduction({ id: 'street-test', title: 'T', brief: { fixture: 'street-short', seconds: 40 } }));
const clone = (v) => structuredClone(v);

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
    const d = make(); d.scenes.forEach((s) => { s.world = 'courtyard'; });
    expect(lowerProduction(d, inv).reasons.join(' ')).toMatch(/one street world/);
    const one = make(); one.scenes.forEach((s) => { s.cast = ['maya']; });
    expect(lowerProduction(one, inv).reasons.join(' ')).toMatch(/two characters/);
    const noKnock = make(); noKnock.scenes.forEach((s) => s.shots.forEach((h) => { if (h.action === 'knock') h.action = null; }));
    expect(lowerProduction(noKnock, inv).reasons.join(' ')).toMatch(/knock/);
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
    const bad = clone(d); bad.scenes.forEach((s) => { s.world = 'room'; });
    const r = startJob({ name: 'ok-proj', present: bad }, 'preview', inv);
    expect(r.ok).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/street world/);
  });
});
