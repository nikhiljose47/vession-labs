import { describe, expect, it } from 'vitest';
import { applyEdit, checkStageReply, coverage, defaultInventory, dependencyReport, depDigest, lock, newProduction, refreshStale, validate, LIMITS } from '../../../lessons/catalog/cf035-core.mjs';
import { fixtureReply } from '../../../lessons/catalog/cf035-fixtures.mjs';

const inv = defaultInventory();
const apply = (d, stage, text) => { const r = checkStageReply(d, inv, text ?? fixtureReply(d, inv, stage), { stage }); if (!r.ok) throw new Error(JSON.stringify(r.diagnostics)); return r.next; };
const full = () => [1, 2, 3, 4].reduce((d, n) => apply(d, n), newProduction({ id: 'delivery', title: 'A Special Delivery' }));

describe('CF03.5 stages', () => {
  it('accepts the four fixture stages and reports blocked shots grouped by requirement', () => {
    const d = full();
    expect(d.scenes.length).toBe(10);
    const rep = dependencyReport(d, inv);
    expect(rep.blockedShots).toBe(1); // CF03.5 baker made every action but door-opening experimental
    expect(rep.requirements.map((r) => r.id)).toEqual(['open-door']);
    expect(rep.requirements.some((r) => r.id === 'parcel')).toBe(false);
    expect(rep.requirements.every((r) => r.kind === 'action')).toBe(true);
    expect(coverage(d, inv).effective).toBe('blocked');
  });
  it('rejects stale, wrong-stage, script-like and unknown-id replies without mutating', () => {
    const d0 = newProduction({ id: 'delivery', title: 't' });
    const d1 = apply(d0, 1);
    const r = JSON.parse(fixtureReply(d1, inv, 2));
    expect(checkStageReply(d1, inv, JSON.stringify({ ...r, baseRevision: 99 }), { stage: 2 }).diagnostics[0].code).toBe('STALE_REVISION');
    expect(checkStageReply(d1, inv, JSON.stringify(r), { stage: 3 }).diagnostics.some((x) => x.code === 'WRONG_STAGE')).toBe(true);
    r.proposals[0].look = 'see http://evil.example';
    expect(checkStageReply(d1, inv, JSON.stringify(r), { stage: 2 }).diagnostics.some((x) => x.code === 'FORBIDDEN_CONTENT')).toBe(true);
    r.proposals[0].look = 'ok'; r.proposals[0].world = 'moon';
    expect(checkStageReply(d1, inv, JSON.stringify(r), { stage: 2 }).diagnostics.some((x) => x.code === 'UNSUPPORTED_WORLD')).toBe(true);
    expect(d1.scenes[0].world).toBeNull();
  });
  it('marks downstream stages stale when the script changes, and keeps them otherwise', () => {
    const d = full();
    const edited = refreshStale({ ...JSON.parse(JSON.stringify(d)), script: { ...d.script, text: d.script.text + ' More.' } });
    expect(edited.stages[2].status).toBe('stale');
    expect(refreshStale(d).stages[3].status).toBe('accepted');
  });
  it('a locked script cannot be replaced by a reply', () => {
    const d = lock(apply(newProduction({ id: 'delivery', title: 't' }), 1), '/script');
    const r = JSON.parse(fixtureReply(newProduction({ id: 'delivery', title: 't' }), inv, 1));
    r.baseRevision = d.revision; r.dependencyDigest = depDigest(d, 1); r.proposals[0].script = 'A completely different script that is long enough.';
    expect(checkStageReply(d, inv, JSON.stringify(r), { stage: 1 }).diagnostics.some((x) => x.code === 'LOCKED')).toBe(true);
  });
});

describe('CF03.5 continuity, edits and budgets', () => {
  it('flags a wardrobe change without an approved change and accepts it with one', () => {
    const d = full();
    for (const s of d.scenes.slice(1)) s.wardrobe = { maya: 'red-coat' };
    expect(validate(d, inv).errors.some((e) => e.code === 'WARDROBE_CONFLICT')).toBe(true);
    d.scenes[1].changes = [{ kind: 'wardrobe', who: 'maya', to: 'red-coat' }];
    expect(validate(d, inv).errors.some((e) => e.code === 'WARDROBE_CONFLICT')).toBe(false);
  });
  it('typed edits change only the intended field; a lock refuses them', () => {
    const d = full();
    const shot = d.scenes[0].shots[0];
    const r = applyEdit(d, { field: 'shot.framing', target: shot.id, value: 'insert' });
    expect(r.ok).toBe(true);
    expect(r.next.scenes[0].shots[0].framing).toBe('insert');
    expect(JSON.stringify(r.next.scenes[1])).toBe(JSON.stringify(d.scenes[1]));
    expect(applyEdit(lock(d, `/scenes/${d.scenes[0].id}`), { field: 'shot.framing', target: shot.id, value: 'wide' }).ok).toBe(false);
    expect(applyEdit(d, { field: 'shot.exposure', target: shot.id, value: 9 }).ok).toBe(false);
  });
  it('enforces the 300 s budget', () => {
    const d = full();
    d.scenes[0].shots[0].end += 400;
    expect(validate(d, inv).errors.some((e) => e.code === 'BUDGET')).toBe(true);
    expect(LIMITS.seconds).toBe(300);
  });
});
