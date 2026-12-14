/* global URL, process */
// Unified Create journey: the structured story on the CF03.5 production, its compatibility with older productions, honest length
// handling, and the adapters from one accepted story to native 2D and to a 3D object production.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkStageReply, defaultInventory, depDigest, digestOf, LIMITS, newProduction, stageDigest, storyNotes, validate, applyEdit, lock } from '../../../lessons/catalog/cf035-core.mjs';
import { fixtureReply } from '../../../lessons/catalog/cf035-fixtures.mjs';
import { handleCreate, localStoryReply, unifiedBrief } from '../../../lessons/catalog/cf035-create.mjs';
import { characterRoute } from '../../../lessons/catalog/create-capabilities.mjs';
import { blenderEligibility, checkObjectPlanReply, fit2D, keepUnchanged, localObjectPlan, objectProduction, storyDigests, storyTo2D } from '../story.mjs';
import { newProject, sanitizeProject } from '../project.mjs';
import { composeProduction } from '../production.mjs';

const inv = defaultInventory();
const journey = (seconds = 60, extra = {}) => {
  const b = unifiedBrief({ original: 'A seed becomes a plant when it gets water, light and soil.', requestedSeconds: seconds, purpose: 'education', fictional: false, ...extra });
  return newProduction({ id: 'seed', title: 'Seed', brief: b.brief });
};
const reply = (d, p0) => JSON.stringify({ schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 1, targetIds: [], dependencyDigest: depDigest(d, 1), proposals: [p0] });
const rich = (scenes) => ({ title: 'Seed', logline: 'A seed grows.', objective: 'Name three needs.', synopsis: 's', script: 'A seed sleeps in the soil. Rain wakes it. Light helps it grow.',
  characters: [{ id: 'sid', name: 'Sid the seed', role: 'hero', identity: 'small brown seed with a smile' }], locations: [{ id: 'bed', name: 'Garden bed', description: 'soil' }],
  claims: [{ text: 'Seeds need water.', source: '', status: 'needs-verification' }],
  sequences: [{ id: 'seq-1', goal: 'grow', scenes }] });
const scene = (id, seconds, more = {}) => ({ id, purpose: `purpose ${id}`, seconds, location: 'bed', participants: ['sid'], events: ['it happens'], narration: 'Rain wakes the seed.', caption: 'Rain wakes it', entry: { seed: 'dry' }, exit: { seed: 'wet' }, continuity: ['same seed'], ...more });

describe('unified Story stage on the CF03.5 production', () => {
  it('keeps the idea verbatim and the requested length as asked; refuses impossible lengths instead of clamping', () => {
    const idea = 'Line one.\nLine two, exactly as typed!  ';
    const b = unifiedBrief({ original: idea, requestedSeconds: 600 });
    expect(b.brief.original).toBe(idea);
    expect(b.brief.requestedSeconds).toBe(600);
    expect(b.brief.seconds).toBe(600);
    expect(unifiedBrief({ original: idea, requestedSeconds: 5000 }).error).toMatch(/up to 60 minutes/);
    expect(unifiedBrief({ original: idea, requestedSeconds: 5 }).error).toMatch(/at least 10/);
    expect(unifiedBrief({ original: ' ', requestedSeconds: 60 }).error).toMatch(/idea/);
  });
  it('accepts a developed Story Bible and stores locations, identity, events, narration, entry/exit and claims', () => {
    const d = journey(30);
    const r = checkStageReply(d, inv, reply(d, rich([scene('sc-1', 12), scene('sc-2', 18, { narration: 'Light helps it grow.' })])), { stage: 1 });
    expect(r.ok).toBe(true);
    const n = r.next;
    expect(n.bible.locations.bed).toMatchObject({ name: 'Garden bed' });
    expect(n.bible.characters.sid.identity).toMatch(/brown seed/);
    expect(n.scenes[0]).toMatchObject({ participants: ['sid'], events: ['it happens'], narration: 'Rain wakes the seed.', caption: 'Rain wakes it', entry: { seed: 'dry' }, exit: { seed: 'wet' } });
    expect(n.claims[0].status).toBe('needs-verification');
    expect(n.brief.original).toBe(d.brief.original);
    expect(r.preview.requested).toBe(30);
    expect(storyNotes(n).some((t) => t.includes('need verification'))).toBe(true);
  });
  it('rejects unknown locations and participants, stale replies and a changed locked script, and changes nothing', () => {
    const d = journey(30);
    const bad = checkStageReply(d, inv, reply(d, rich([scene('sc-1', 12, { location: 'moon', participants: ['ghost'] })])), { stage: 1 });
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.map((x) => x.code)).toEqual(expect.arrayContaining(['UNKNOWN_ID']));
    const stale = JSON.parse(reply(d, rich([scene('sc-1', 12)]))); stale.baseRevision = 99;
    expect(checkStageReply(d, inv, JSON.stringify(stale), { stage: 1 }).diagnostics[0].code).toBe('STALE_REVISION');
    const locked = lock({ ...d, script: { text: 'My own words, kept.', revision: 1, locked: false } }, '/script');
    const r = checkStageReply(locked, inv, reply(locked, rich([scene('sc-1', 12)])), { stage: 1 });
    expect(r.diagnostics.some((x) => x.code === 'LOCKED')).toBe(true);
    expect(d.scenes).toEqual([]);
  });
  it('plans a 600 s story whole (no truncation) but the render budget still refuses to compile it', () => {
    const d = journey(600);
    const scenes = Array.from({ length: 10 }, (_, i) => scene(`sc-${i + 1}`, 60));
    const r = checkStageReply(d, inv, reply(d, rich(scenes)), { stage: 1 });
    expect(r.ok).toBe(true);
    expect(r.preview.seconds).toBe(600);
    expect(validate(r.next, inv).errors.some((e) => e.code === 'BUDGET')).toBe(true);
    // an older (non-journey) production keeps its old 300 s story budget
    const old = newProduction({ id: 'old', title: 'old' });
    const o = checkStageReply(old, inv, reply(old, rich(scenes)), { stage: 1 });
    expect(o.diagnostics.some((x) => x.code === 'BUDGET')).toBe(true);
  });
  it('keeps the stage digest of productions saved before the journey fields (nothing goes stale on load)', () => {
    const d0 = newProduction({ id: 'delivery', title: 'A Special Delivery' });
    const d = checkStageReply(d0, inv, fixtureReply(d0, inv, 1), { stage: 1 }).next;
    delete d.execution; // as saved before this change
    const legacy = digestOf({ script: d.script.text, brief: d.brief, sequences: d.sequences.map((q) => [q.id, q.goal]), scenes: d.scenes.map((s) => [s.id, s.seq, s.purpose, s.seconds]) });
    expect(stageDigest(d, 1)).toBe(legacy);
  });
  it('an edit to one scene’s words marks later accepted stages stale', () => {
    const d = journey(30);
    const n = checkStageReply(d, inv, reply(d, rich([scene('sc-1', 12), scene('sc-2', 18)])), { stage: 1 }).next;
    n.stages[2] = { status: 'accepted', revision: 1, digest: 'x', deps: { 1: stageDigest(n, 1) } };
    const e = applyEdit(n, { field: 'scene.narration', target: 'sc-2', value: 'New words.' });
    expect(e.ok).toBe(true);
    expect(e.next.stages[2].status).toBe('stale');
    expect(e.next.scenes[0].narration).toBe('Rain wakes the seed.');
  });
  it('Vession’s local outline passes the same checker and adds no characters, places or events of its own', () => {
    const d = journey(40);
    const r = localStoryReply(d);
    const c = checkStageReply(d, inv, JSON.stringify(r), { stage: 1 });
    expect(c.ok).toBe(true);
    expect(c.next.scenes.map((s) => s.narration).join(' ')).toBe(d.brief.original);
    expect(Object.keys(c.next.bible.characters)).toEqual([]);
  });
});

describe('journey routes on the server', () => {
  const call = async (method, path, body) => { let out; await handleCreate({ method }, {}, new URL(`http://x${path}`), { json: (_r, _c, v) => { out = v; }, send: () => {}, readBody: async () => JSON.stringify(body ?? {}) }); return out; };
  it('creates a journey production, refuses to bake a native 2D route and reports the character route honestly', async () => {
    const made = await call('POST', '/api/c35/new', { journey: true, title: 'Unit journey test', brief: { original: 'A seed grows in the rain and the sun. It becomes a plant.', requestedSeconds: 30 } });
    try {
      expect(made.ok).toBe(true);
      expect(made.state.requestedSeconds).toBe(30);
      expect((await call('POST', '/api/c35/local-story', { id: made.id })).ok).toBe(true);
      const set = await call('POST', '/api/c35/execution', { id: made.id, route: 'native2d' });
      expect(set.state.execution).toBe('native2d');
      const job = await call('POST', '/api/c04/start', { id: made.id });
      expect(job.ok).toBe(false);
      expect(job.reasons[0]).toMatch(/illustrated 2D/);
      expect((await call('POST', '/api/c35/execution', { id: made.id, route: 'hologram' })).ok).toBe(false);
    } finally { rmSync(join(process.cwd(), 'local/cf035/project', `${made.id}.json`), { force: true }); }
  });
  it('the character route is available only with the files its baker reads, and says why otherwise', () => {
    const r = characterRoute(inv);
    expect(r.seconds).toEqual([20, 230]);
    if (!r.available) { expect(r.reasons.length).toBeGreaterThan(0); expect(r.missing.length).toBeGreaterThan(0); }
    for (const w of Object.values(r.worlds)) if (w.ready) expect(w.missing).toEqual([]);
  });
});

describe('story adapters', () => {
  const story = { id: 'p1', revision: 3, title: 'Plants', scenes: [
    { id: 'sc-a', seconds: 12, purpose: 'Seeds need water', narration: 'A seed sleeps in the soil. Rain wakes it up.', caption: 'A seed wakes up' },
    { id: 'sc-b', seconds: 45, purpose: 'Leaves make food', narration: 'The shoot grows. Leaves open wide. They use light to make food. The plant grows tall.', events: ['shoot grows'] }] };
  const project = sanitizeProject(newProject('class-lesson', 'abc'));
  it('derives native 2D scenes from the story, splitting long scenes, idempotently, with source ids', () => {
    const r = storyTo2D(story, project);
    expect(r.ok).toBe(true);
    expect(r.patch.scenes.map((s) => s.durationMs)).toEqual([12_000, 30_000, 15_000]);
    expect(Object.values(r.map)).toEqual(['story:sc-a', 'story:sc-b', 'story:sc-b']);
    const next = sanitizeProject({ ...project, ...r.patch });
    expect(next.scenes).toHaveLength(3);
    expect(next.script).toContain('Rain wakes it up.');
    expect(JSON.stringify(storyTo2D(story, next).patch.scenes)).toBe(JSON.stringify(r.patch.scenes));
  });
  it('refuses a story longer than the 2D limit unless a shorter part is explicitly chosen', () => {
    const long = { ...story, scenes: Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, seconds: 30, purpose: 'x', narration: 'Hello there.' })) };
    expect(storyTo2D(long, project).ok).toBe(false);
    const f = fit2D(long);
    expect(f.fits).toHaveLength(10);
    const part = storyTo2D(long, project, { only: f.fits });
    expect(part.ok).toBe(true);
    expect(part.scope).toEqual({ scenes: f.fits, seconds: 300, of: 360 });
  });
  it('keeps 2D choices for unchanged story scenes and rebuilds changed ones', () => {
    const r = storyTo2D(story, project), before = r.patch.scenes.map((s) => ({ ...s, recipeId: 'my-pick', onScreenText: 'mine' }));
    const changed = { ...story, scenes: [story.scenes[0], { ...story.scenes[1], narration: 'Different words now.' }] };
    const r2 = storyTo2D(changed, project);
    const k = keepUnchanged(r2.patch.scenes, r2.map, before, r.map, storyDigests(story), storyDigests(changed));
    expect(k.kept).toEqual(['sc1']);
    expect(k.scenes[0].recipeId).toBe('my-pick');
    expect(k.scenes[1].onScreenText).not.toBe('mine');
  });
  it('builds a 3D object production with one shot per story scene, typed moves only, and composes it', () => {
    const plan = localObjectPlan(story);
    const p = objectProduction(story, { assetId: 'object-x', revision: 1, title: 'x', fitMetres: 0.05 }, plan, { id: 'cj-p1' });
    expect(p.scenes.map((s) => s.source)).toEqual(['story:sc-a', 'story:sc-b']);
    expect(p.scenes[1].shots[0].source).toEqual([120, 570]);
    const spin = p.worlds[0].motion.find((m) => m.track === 'SPIN');
    if (spin) expect(spin.id).toBe('ext-1');
    // without the pinned object (added by the server) the world still composes from its floor
    const noPin = { ...p, worlds: [{ ...p.worlds[0], motion: [] }] };
    expect(composeProduction(noPin).ok).toBe(true);
  });
  it('checks an object shot plan reply strictly and states why the professional renderer may refuse', () => {
    const plan = localObjectPlan(story);
    expect(checkObjectPlanReply(story, JSON.stringify({ version: 1, storyId: 'p1', revision: 3, look: 'studio', scenes: plan.scenes })).ok).toBe(true);
    expect(checkObjectPlanReply(story, JSON.stringify({ version: 1, storyId: 'p1', revision: 2, look: 'studio', scenes: plan.scenes })).ok).toBe(false);
    const bad = checkObjectPlanReply(story, JSON.stringify({ version: 1, storyId: 'p1', revision: 3, look: 'neon', scenes: [{ ...plan.scenes[0], move: 'fly' }] }));
    expect(bad.errors.join(' ')).toMatch(/look must be|move must be|exactly 2/);
    const p = objectProduction(story, { assetId: 'object-x', revision: 1, title: 'x', fitMetres: 0.05 }, plan, { id: 'cj-p1' });
    const be = { available: true, maxSeconds: 30, fps: 30 };
    const e = blenderEligibility(p, be);
    expect(e.ok).toBe(false);
    expect(e.reasons.join(' ')).toMatch(/57 s/);
    expect(e.reasons.join(' ')).toMatch(/caption/);
    expect(blenderEligibility({ ...p, scenes: [{ ...p.scenes[0], shots: p.scenes[0].shots.map((h) => ({ ...h, text: undefined })) }] }, be).ok).toBe(true);
    expect(LIMITS.planSeconds).toBe(3600);
  });
});
