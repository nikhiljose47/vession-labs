import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IntelService } from '../../../tools/build/dist/foundation/service.js';
import { clone, defaultInventory } from '../../../lessons/catalog/cf035-core.mjs';
import { toDirection } from '../../../lessons/catalog/cf035-compile.mjs';
import { PROFILE_PARAMS, draftProfile, getProfile, pinProfile } from '../../../lessons/catalog/cf035-profiles.mjs';
import { buildImprovement } from '../improve-hub.mjs';
import { RUBRIC, makeWorkshopRoute } from '../workshop.mjs';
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

describe('functional claims', () => {
  it('every implemented parameter names the measured evidence that it changes the output; planned ones never do', () => {
    for (const [k, p] of Object.entries(REGISTRY)) {
      if (p.status === 'implemented') expect(p.verified, k).toMatch(/.{20}/);
      if (p.status === 'planned') expect(p.verified, k).toBeUndefined();
    }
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
      if (['motion-baker', 'audio', 'none'].includes(p.route)) expect(p.status).toBe('planned');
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

describe('Workshop route over the real intelligence service: roles, evidence, review and projection', () => {
  let tmp, service, route;
  const A = 'sam:contributor', B = 'bea:contributor', OWNER = 'kai:owner', REV = 'rita:reviewer';
  const call = (who, name, body = {}, query = '') => route(name, { method: body && Object.keys(body).length ? 'POST' : 'GET', headers: { 'x-dev-actor': who } }, new URL('http://x/?' + query), body, { id: who.split(':')[0], roles: [who.split(':')[1]] }, { root: tmp, dir: join(tmp, 'store'), mode: 'local-developer' });
  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'ws-'));
    mkdirSync(join(tmp, 'knowledge'), { recursive: true });
    for (const f of ['improvement-profiles.json', 'capability-categories.json', 'interaction-capabilities.json']) cpSync(join(ROOT, 'knowledge', f), join(tmp, 'knowledge', f));
    mkdirSync(join(tmp, 'local/cf035/project'), { recursive: true });
    writeFileSync(join(tmp, 'local/cf035/project/p1.json'), JSON.stringify({ present: production() }));
    service = new IntelService(join(tmp, 'store'));
    route = makeWorkshopRoute(service);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const ticks = Object.fromEntries(RUBRIC.map((k) => [k, true]));
  const adjust = async (who = A, typed = { vegetationDensity: 0.7 }) => (await call(who, 'draft', { component: 'environment', group: 'environments', method: 'adjust', problem: 'plants cover the path', expected: 'path visible', typed })).key;
  const fakePreview = (key, params) => { // stands in for a finished preview job: the manifest format the real job writes
    const id = 'a'.repeat(15) + String(Math.floor(Math.random() * 9)), d = join(tmp, 'store/previews', id);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'manifest.json'), JSON.stringify({ record: key, project: 'p1', productionRevision: 1, clip: { from: 1, to: 4 }, params, diff: { meanAbsDiff: 3, changedPixelsPct: 20 } }));
    return id;
  };

  it('Adjust accepts only implemented settings; planned ones are refused and pointed at Develop', async () => {
    await expect(call(A, 'draft', { component: 'materials', group: 'rendering', method: 'adjust', problem: 'flat look', typed: { materialQuality: 'high' } })).rejects.toThrow(/Develop/);
    expect(await adjust()).toMatch(/@1$/);
  });
  it('an adjustment cannot be submitted without its preview, and a preview with other values is refused', async () => {
    const key = await adjust();
    await expect(call(A, 'submit', { key })).rejects.toThrow(/preview/);
    await expect(call(A, 'evidence', { key, job: fakePreview(key, { vegetationDensity: 0.2 }) })).rejects.toThrow(/different values/);
  });
  it('roles come from the server actor; contributors cannot decide or project; nobody reviews their own work', async () => {
    const key = await adjust(OWNER);
    await call(OWNER, 'evidence', { key, job: fakePreview(key, { vegetationDensity: 0.7 }) });
    await call(OWNER, 'submit', { key });
    await expect(call(A, 'decide', { key, decision: 'approve', rubric: ticks, note: 'ok', roles: ['owner'] })).rejects.toMatchObject({ status: 403 });
    await expect(call(OWNER, 'decide', { key, decision: 'approve', rubric: ticks, note: 'mine' })).rejects.toMatchObject({ status: 403 });
    await expect(call(A, 'queue')).rejects.toMatchObject({ status: 403 });
  });
  it('approved record -> source-traced, idempotent approved Create profile; contributors cannot project', async () => {
    const key = await adjust(B, { vegetationDensity: 0.8 });
    await call(B, 'evidence', { key, job: fakePreview(key, { vegetationDensity: 0.8 }) });
    await call(B, 'submit', { key });
    await expect(call(OWNER, 'project', { key })).rejects.toThrow(/approved/);
    await call(REV, 'decide', { key, decision: 'approve', rubric: ticks, note: 'path clearer in the after clip' });
    await expect(call(B, 'project', { key })).rejects.toMatchObject({ status: 403 });
    const first = await call(OWNER, 'project', { key, profileId: 'ws-garden' }), again = await call(OWNER, 'project', { key, profileId: 'ws-garden' });
    expect(first.existing).toBe(false); expect(again).toMatchObject({ existing: true, version: first.version });
    const v = getProfile(tmp, 'ws-garden').versions.at(-1);
    expect(v).toMatchObject({ review: 'approved', params: { vegetationDensity: 0.8 }, source: { key } });
  });
  it('Develop makes a brief with real source paths, and approval of a brief never reaches production', async () => {
    const key = (await call(A, 'draft', { component: 'humans', group: 'motion', method: 'develop', problem: 'feet slip on uneven ground', expected: 'planted feet' })).key;
    const brief = (await call(A, 'brief', {}, 'key=' + encodeURIComponent(key))).markdown;
    expect(brief).toMatch(/## Related source files/); expect(brief).toMatch(/gaitCurve/);
    await call(A, 'submit', { key });
    await call(REV, 'decide', { key, decision: 'approve', rubric: ticks, note: 'brief accepted' });
    await expect(call(OWNER, 'project', { key })).rejects.toThrow(/integration needed/);
  });
});

const REAL = join(ROOT, 'local/cf035/project/f04f-proof-b.json'); // a real, compilable production copy (a copy of notebook-smoke-b); local and git-ignored, so the test skips without it
describe('camera parameters reach the compiled direction (they are functional, not decoration)', () => {
  it.skipIf(!existsSync(REAL))('a pinned framing and move change the direction the film is built from', () => {
    const invFile = join(ROOT, 'local/cf035/inventory.json'), inv = defaultInventory(existsSync(invFile) ? JSON.parse(readFileSync(invFile, 'utf8')) : {}), d = JSON.parse(readFileSync(REAL, 'utf8')).present;
    const scene = d.scenes.find((x) => x.id === 'sc-garden'), other = d.scenes.find((x) => x.id === 'sc-room').id;
    const base = toDirection(clone(d), inv);
    expect(base.ok, JSON.stringify(base.reasons)).toBe(true);
    const tmp = mkdtempSync(join(tmpdir(), 'f04f-cam-'));
    try {
      expect(draftProfile(tmp, { id: 'closer', kind: 'shot', params: { framing: 'insert', move: 'push-in' } }).ok).toBe(true);
      const pin = pinProfile(tmp, clone(d), { id: 'closer', version: 1, sceneIds: [scene.id] });
      expect(pin.ok).toBe(true);
      const after = toDirection(pin.next, inv);
      expect(after.ok, JSON.stringify(after.reasons)).toBe(true);
      const shots = (t, id) => t.direction.scenes.find((x) => x.id === id).shots;
      expect(shots(base, scene.id).some((h) => h.framing !== 'insert')).toBe(true);
      expect(shots(after, scene.id).every((h) => h.framing === 'insert')).toBe(true);
      expect(JSON.stringify(shots(after, scene.id).map((h) => h.camera))).not.toBe(JSON.stringify(shots(base, scene.id).map((h) => h.camera)));
      expect(JSON.stringify(shots(after, other))).toBe(JSON.stringify(shots(base, other)));
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });
  it('rejects a framing the compiler does not support', () => {
    expect(validateProfile({ framing: 'extreme-close-up' }).errors.length).toBe(1);
    expect(validateProfile({ framing: 'wide', move: 'track', keyLightIntensity: 3 }).errors).toEqual([]);
    expect(validateProfile({ keyLightIntensity: 9 }).errors.length).toBe(1);
  });
});
