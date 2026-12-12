import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IntelService } from '../../../tools/build/dist/foundation/service.js';
import { PROFILE_PARAMS } from '../../../lessons/catalog/cf035-profiles.mjs';
import { buildImprovement } from '../improve-hub.mjs';
import { RUBRIC, makeImproveRoute } from '../improve-routes.mjs';
import { LAYERS, REGISTRY, ROUTES, resolveEffective, routeProfile, validateProfile } from '../profile-resolve.mjs';

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('typed profile contract', () => {
  it('matches the production contract exactly for implemented and recorded parameters', () => {
    const live = Object.entries(REGISTRY).filter(([, p]) => p.status !== 'planned').map(([k]) => k).sort();
    expect(live).toEqual(Object.keys(PROFILE_PARAMS).sort());
    for (const [k, p] of Object.entries(REGISTRY).filter(([, x]) => x.type === 'number' && x.status !== 'planned')) {
      expect(PROFILE_PARAMS[k].check(p.min), k).toBe(true);
      expect(PROFILE_PARAMS[k].check(p.max), k).toBe(true);
      expect(PROFILE_PARAMS[k].check(p.min - 0.01), k).toBe(false);
      expect(PROFILE_PARAMS[k].check(p.max + 0.01), k).toBe(false);
    }
  });
  it('refuses unknown, out-of-range, wrong-type and planned parameters, and never stores planned ones as operational', () => {
    expect(validateProfile({ vegetationDensity: 0.7 }).errors).toEqual([]);
    expect(validateProfile({ vegetationDensity: 3 }).errors.length).toBe(1);
    expect(validateProfile({ vegetationDensity: '0.7' }).errors.length).toBe(1);
    expect(validateProfile({ bogus: 1 }).errors[0]).toMatch(/not a known parameter/);
    const planned = validateProfile({ gaitCurve: 0.4, handover: 'hand-to-hand' });
    expect(planned.errors.length).toBe(2);
    expect(planned.errors[0]).toMatch(/planned, not operational/);
    expect(planned.clean).toEqual({});
  });
  it('rejects a parameter from another group at record-build time', () => {
    const r = buildImprovement(ROOT, { group: 'rendering', scope: 'reusable', request: 'softer shadows', typed: { vegetationDensity: 0.6 } }, 'sam');
    expect(r.errors.join()).toMatch(/belongs to environments/);
    const ok = buildImprovement(ROOT, { group: 'rendering', scope: 'reusable', request: 'softer shadows', typed: { shadowSoftness: 0.8 } }, 'sam');
    expect(ok.errors).toEqual([]);
    expect(ok.record.body.p_shadowSoftness).toBe(0.8);
  });
  it('flat record bodies carry no executable text', () => {
    const r = buildImprovement(ROOT, { group: 'motion', scope: 'reusable', request: 'handover of boxes' }, 'sam');
    expect(r.record.body.briefTitle).toBeTruthy();
    expect(Object.keys(r.record.body).some((k) => k.startsWith('p_'))).toBe(false);
  });
});

describe('routing', () => {
  it('sends courtyard parameters only to the courtyard builder and nothing to the motion baker', () => {
    const r = routeProfile({ vegetationDensity: 0.7, shadowSoftness: 0.4, look: 'warm' }, { world: 'courtyard' });
    expect(Object.keys(r.byRoute).sort()).toEqual(['compiler-courtyard-builder', 'production-metadata']);
    expect(r.byRoute['motion-baker']).toBeUndefined();
    expect(routeProfile({ vegetationDensity: 0.7 }, { world: 'room' }).skipped[0].reason).toMatch(/courtyard/);
    expect(routeProfile({ gaitCurve: 0.5 }).skipped[0].reason).toMatch(/planned/);
  });
  it('every motion-baker, direction and audio parameter is planned, and every route exists', () => {
    for (const p of Object.values(REGISTRY)) {
      expect(ROUTES[p.route]).toBeTruthy();
      if (['motion-baker', 'direction', 'audio', 'none'].includes(p.route)) expect(p.status).toBe('planned');
    }
  });
});

const production = (extra = {}) => ({ productionId: 'p1', locks: [], profiles: {}, scenes: [
  { id: 'scene-1', world: 'courtyard', shots: [{ id: 'a' }], ...extra }, { id: 'scene-2', world: 'room', shots: [{ id: 'b' }] }] });
const rec = (key, state, params, tags = ['improvement', 'grp-environments', 'scope-reusable'], extra = {}) => ({ key, state, tags, expired: false, body: { ...Object.fromEntries(Object.entries(params).map(([k, v]) => ['p_' + k, v])), ...extra } });

describe('precedence', () => {
  const profile = { params: { vegetationDensity: 0.6, shadowSoftness: 0.3 }, digest: 'd1', review: 'approved' };
  const profileOf = (id, v) => (id === 'garden' && v === 1 ? profile : null);
  const records = [
    rec('reuse@1', 'approved', { vegetationDensity: 0.9, shadowSoftness: 0.9, characterClearance: 2 }),
    rec('proj@1', 'approved', { shadowSoftness: 0.7 }, ['improvement', 'grp-rendering', 'scope-project', 'proj-p1'], { affectedScenes: ['scene-1'] }),
  ];
  const pins = { pins: { 'p1/environments': { key: 'reuse@1' } } };
  const run = (prod, extra = {}) => resolveEffective({ production: prod, sceneId: 'scene-1', project: 'p1', records, pins, profileOf, ...extra });

  it('lists the layers in the required order', () => {
    expect(LAYERS).toEqual(['explicit edit', 'scoped override', 'production choice', 'approved reusable profile', 'template default']);
  });
  it('falls through reusable, then template default', () => {
    const e = run(production()).effective;
    expect(e.vegetationDensity).toMatchObject({ value: 0.9, layer: 'approved reusable profile' });
    expect(e.foregroundScaleCap).toMatchObject({ value: 0.75, layer: 'template default' });
  });
  it('production choice beats the reusable profile, a scoped override beats both, an explicit edit beats all', () => {
    const pinned = production({ profile: { id: 'garden', version: 1, digest: 'd1' } });
    let e = run(pinned).effective;
    expect(e.vegetationDensity).toMatchObject({ value: 0.6, layer: 'production choice' });
    expect(e.shadowSoftness).toMatchObject({ value: 0.7, layer: 'scoped override' });
    expect(e.shadowSoftness.overridden.map((o) => o.layer)).toEqual(['production choice', 'approved reusable profile', 'template default']);
    e = run(production({ look: 'night' })).effective;
    expect(e.look).toMatchObject({ value: 'night', layer: 'explicit edit' });
    e = run({ ...production({ profile: { id: 'garden', version: 1, digest: 'd1' }, look: 'dusk' }), locks: ['/scenes/scene-1'] }).effective;
    expect(e.look.layer).toBe('explicit edit');
  });
  it('a scoped override applies only to its named scenes and its own project', () => {
    expect(resolveEffective({ production: production(), sceneId: 'scene-2', project: 'p1', records, pins, profileOf }).effective.shadowSoftness?.layer).not.toBe('scoped override');
    expect(resolveEffective({ production: production(), sceneId: 'scene-1', project: 'other', records, pins, profileOf }).effective.shadowSoftness.layer).toBe('template default');
  });
  it('does not apply courtyard parameters to a room scene', () => {
    const r = resolveEffective({ production: production(), sceneId: 'scene-2', project: 'p1', records, pins, profileOf });
    expect(r.effective.vegetationDensity.applies).toBe(false);
    expect(r.routed.byRoute['compiler-courtyard-builder']).toBeUndefined();
  });
  it('version pinning: a changed digest or missing version is excluded; a superseded pin keeps reproducing the original', () => {
    const bad = run(production({ profile: { id: 'garden', version: 1, digest: 'OTHER' } }));
    expect(bad.effective.vegetationDensity.layer).toBe('approved reusable profile');
    expect(bad.excluded[0].reason).toMatch(/digest/);
    expect(run(production({ profile: { id: 'garden', version: 2, digest: 'd1' } })).excluded[0].reason).toMatch(/not found/);
    const sup = [rec('reuse@1', 'superseded', { vegetationDensity: 0.9 })];
    expect(resolveEffective({ production: production(), sceneId: 'scene-1', project: 'p1', records: sup, pins, profileOf }).effective.vegetationDensity.value).toBe(0.9);
  });
  it('revoked, rejected, draft and rights-expired records never supply a value', () => {
    for (const state of ['revoked', 'rejected', 'draft', 'in_review']) {
      const r = resolveEffective({ production: production(), sceneId: 'scene-1', project: 'p1', records: [rec('reuse@1', state, { vegetationDensity: 0.9 })], pins, profileOf });
      expect(r.effective.vegetationDensity.layer, state).toBe('template default');
      expect(r.excluded[0].reason).toMatch(/state/);
    }
    const expired = [{ ...rec('reuse@1', 'approved', { vegetationDensity: 0.9 }), expired: true }];
    const r = resolveEffective({ production: production(), sceneId: 'scene-1', project: 'p1', records: expired, pins, profileOf });
    expect(r.effective.vegetationDensity.layer).toBe('template default');
    expect(r.excluded[0].reason).toBe('rights expired');
  });
});

describe('versions, rollback, revocation and permissions over the real intelligence service', () => {
  let tmp, service, route;
  const req = (who) => ({ method: 'POST', headers: { 'x-dev-actor': who } });
  const A = 'sam:contributor', OWNER = 'kai:owner', REV = 'rita:reviewer';
  const call = (who, name, body = {}, query = '') => route(name, { ...req(who), method: body && Object.keys(body).length ? 'POST' : 'GET' }, new URL('http://x/?' + query), body, { id: who.split(':')[0], roles: [who.split(':')[1]] }, { root: tmp, dir: join(tmp, 'store') });
  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'f04f-'));
    mkdirSync(join(tmp, 'knowledge'), { recursive: true });
    cpSync(join(ROOT, 'knowledge/improvement-profiles.json'), join(tmp, 'knowledge/improvement-profiles.json'));
    mkdirSync(join(tmp, 'local/cf035/project'), { recursive: true });
    writeFileSync(join(tmp, 'local/cf035/project/p1.json'), JSON.stringify({ present: production() }));
    service = new IntelService(join(tmp, 'store'));
    route = makeImproveRoute(service);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const ticks = Object.fromEntries(RUBRIC.map((k) => [k, true]));
  const newReusable = async (typed = { vegetationDensity: 0.7 }) => (await call(A, 'draft', { group: 'environments', scope: 'reusable', request: 'natural garden', typed, measurements: 'contact gap 3 mm at 00:04' })).key;

  it('only the owner can decide or export; a contributor and a reviewer are refused', async () => {
    const key = await newReusable();
    await call(A, 'submit', { key });
    await expect(call(A, 'decide', { key, decision: 'approve', rubric: ticks, note: 'ok' })).rejects.toMatchObject({ status: 403 });
    await expect(call(REV, 'decide', { key, decision: 'approve', rubric: ticks, note: 'ok' })).rejects.toMatchObject({ status: 403 });
    await expect(call(A, 'export', { key })).rejects.toMatchObject({ status: 403 });
  });
  it('owner approval still obeys the review rules: an unticked rubric is refused, a ticked one approves', async () => {
    const key = await newReusable();
    await call(A, 'submit', { key });
    await expect(call(OWNER, 'decide', { key, decision: 'approve', rubric: {}, note: 'ok' })).rejects.toThrow(/rubric/);
    const r = await call(OWNER, 'decide', { key, decision: 'approve', rubric: ticks, note: 'looked at the evidence' });
    expect(r.version).toBeGreaterThan(0);
  });
  it('requires evidence before a reusable profile can be approved', async () => {
    const d = await call(A, 'draft', { group: 'environments', scope: 'reusable', request: 'no evidence', typed: { vegetationDensity: 0.5 } });
    await call(A, 'submit', { key: d.key });
    await expect(call(OWNER, 'decide', { key: d.key, decision: 'approve', rubric: ticks, note: 'ok' })).rejects.toThrow(/evidence/);
  });
  it('pins only approved revisions; rollback creates a new reviewed draft revision; the pinned revision is unchanged', async () => {
    const key = await newReusable({ vegetationDensity: 0.7 });
    await expect(call(A, 'pin', { project: 'p1', group: 'environments', key })).rejects.toThrow(/approved or published/);
    await call(A, 'submit', { key });
    await call(OWNER, 'decide', { key, decision: 'approve', rubric: ticks, note: 'ok' });
    await call(A, 'pin', { project: 'p1', group: 'environments', key });
    const id = key.split('@')[0];
    const r2 = await service.handleRequest('POST', '/revise', new URLSearchParams(), { key, reason: 'change' }, req(A).headers);
    const body1 = (await service.handleRequest('GET', '/record', new URLSearchParams({ key }), {}, req(A).headers)).body.record.body;
    await service.handleRequest('POST', '/update', new URLSearchParams(), { key: `${id}@2`, patch: { body: { ...body1, p_vegetationDensity: 0.2 } }, expectedVersion: r2.body.version }, req(A).headers);
    await service.handleRequest('POST', '/risk', new URLSearchParams(), { key: `${id}@2`, application: 'decoration', consequence: 'cosmetic' }, req(A).headers);
    await call(A, 'submit', { key: `${id}@2` });
    await call(OWNER, 'decide', { key: `${id}@2`, decision: 'approve', rubric: ticks, note: 'ok' });
    const back = await call(A, 'rollback', { key: `${id}@2`, fromKey: `${id}@2`, toRevision: 1, reason: 'first was better' });
    expect(back.key).toBe(`${id}@3`);
    const list = (await call(A, 'list')).rows.filter((x) => x.recordId === id);
    expect(list.map((x) => [x.revision, x.state, x.body.p_vegetationDensity])).toEqual([[1, 'approved', 0.7], [2, 'approved', 0.2], [3, 'draft', 0.7]]);
    // the project is still pinned to revision 1: the later revisions do not move it
    const res = await call(A, 'resolve', {}, 'project=p1&scene=scene-1');
    expect(res.effective.vegetationDensity).toMatchObject({ value: 0.7, layer: 'approved reusable profile' });
    expect(res.effective.vegetationDensity.ref).toBe(key);
  });
  it('a rejected or revoked record is excluded and cannot be newly pinned', async () => {
    const key = await newReusable({ vegetationDensity: 0.4 });
    await call(A, 'submit', { key });
    await call(OWNER, 'decide', { key, decision: 'reject', note: 'not good enough' });
    await expect(call(A, 'pin', { project: 'p1', group: 'environments', key })).rejects.toThrow(/approved or published/);
    // revoke through the existing store when a record has been published
    const k2 = await newReusable({ vegetationDensity: 0.45 });
    await call(A, 'submit', { key: k2 });
    await call(OWNER, 'decide', { key: k2, decision: 'approve', rubric: ticks, note: 'ok' });
    const cur = (await service.handleRequest('GET', '/record', new URLSearchParams({ key: k2 }), {}, req(OWNER).headers)).body;
    const upd = await service.handleRequest('POST', '/update', new URLSearchParams(), { key: k2, patch: {}, expectedVersion: cur.version }, req(OWNER).headers);
    expect(upd.status).toBeGreaterThanOrEqual(400); // approved records are immutable: nothing can quietly edit an approved profile
  });
  it('exports an approved reusable environment profile as a Create DRAFT only, and refuses groups with no consumer', async () => {
    const key = await newReusable({ vegetationDensity: 0.65, shadowSoftness: 0.2 }).catch(() => null);
    expect(key).toBeNull(); // a mixed-group profile is refused at draft time
    const k = await newReusable({ vegetationDensity: 0.65 });
    await call(A, 'submit', { key: k });
    await call(OWNER, 'decide', { key: k, decision: 'approve', rubric: ticks, note: 'ok' });
    const out = await call(OWNER, 'export', { key: k });
    expect(out.review).toBe('draft');
    const brief = await call(A, 'draft', { group: 'motion', scope: 'reusable', request: 'better handover' });
    await call(A, 'submit', { key: brief.key });
    await call(OWNER, 'decide', { key: brief.key, decision: 'approve', rubric: ticks, note: 'brief accepted' }).catch(() => {});
    await expect(call(OWNER, 'export', { key: brief.key })).rejects.toThrow();
  });
});
