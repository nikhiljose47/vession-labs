// F04F improvement routes over the EXISTING IntelService. Every write is a normal intelligence API call (draft, update, revise, review,
// transition), so authorization, rights, risk and review rules stay where they are. Nothing here calls a model, the motion baker,
// the compiler or the renderer, and nothing is applied to a film: the production profile export only writes a DRAFT to the Create profile store.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { draftProfile, getProfile } from '../../lessons/catalog/cf035-profiles.mjs';
import { buildImprovement, listOutputs, listProjects, profileConfig, readPins, setPin, typedOf } from './improve-hub.mjs';
import { LAYERS, REGISTRY, ROUTES, paramsOfGroup, resolveEffective, routeProfile } from './profile-resolve.mjs';

export const RUBRIC = ['provenanceValid', 'duplicateChecked', 'semanticsValid', 'referencesExist', 'observedCorrect', 'capabilitiesAllowed', 'publicProjectionOk'];
const KIND_OF_GROUP = { environments: 'environment', rendering: 'look', cinematography: 'shot' };
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export function makeImproveRoute(service) {
  const call = async (req, method, path, body = {}, query = new URLSearchParams()) => {
    const r = await service.handleRequest(method, path, query, body, req.headers);
    if (r.status >= 400) throw fail(r.body?.error ?? `request failed (${r.status})`, r.status);
    return r.body;
  };
  const record = (req, key) => call(req, 'GET', '/record', {}, new URLSearchParams({ key }));
  const declareRisk = (req, key, defectClass) => {
    const [application, consequence] = defectClass === 'factual' ? ['teaching-illustration', 'factual-claim'] : defectClass === 'physical' ? ['teaching-illustration', 'illustrative-teaching'] : ['decoration', 'cosmetic'];
    return call(req, 'POST', '/risk', { key, application, consequence });
  };
  const owner = (actor) => { if (!actor.roles.includes('owner')) throw fail('owner only', 403); };
  const loadRecords = async (req) => {
    const rows = (await call(req, 'GET', '/search')).rows.filter((r) => r.tags.includes('improvement') && r.tags.some((t) => t.startsWith('grp-'))), now = new Date().toISOString(), out = [];
    for (const r of rows) {
      const d = await record(req, r.key);
      out.push({ ...r, body: d.record.body, revision: d.record.revision, recordId: d.record.recordId, expired: !!(d.rights?.expiresAt && d.rights.expiresAt <= now), audit: d.audit.slice(-6) });
    }
    return out;
  };
  const productionOf = (root, id) => {
    const file = join(root, 'local/cf035/project', `${id}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).present : null;
  };

  return async function improveRoute(name, req, url, body, actor, { root, dir, mode = 'local-developer' }) {
    const key = String(url.searchParams.get('key') ?? body.key ?? '');
    if (name === 'config' && req.method === 'GET') {
      const cfg = profileConfig(root);
      return { config: { ...cfg, layers: LAYERS, groups: cfg.groups.map((g) => ({ ...g, params: paramsOfGroup(g.id) })) }, routes: ROUTES, projects: listProjects(root), actor: actor.id, roles: actor.roles, mode, rubric: RUBRIC, outputs: listOutputs(root) };
    }
    if (name === 'list' && req.method === 'GET') return { rows: await loadRecords(req), pins: readPins(dir) };
    if (name === 'resolve' && req.method === 'GET') {
      const project = String(url.searchParams.get('project') ?? ''), production = productionOf(root, project);
      const sceneId = String(url.searchParams.get('scene') ?? production?.scenes?.[0]?.id ?? '');
      const r = resolveEffective({ production, sceneId, project, records: await loadRecords(req), pins: readPins(dir), profileOf: (id, v) => getProfile(root, id)?.versions.find((x) => x.version === v) ?? null });
      return { ...r, scene: sceneId, world: production?.scenes?.find((s) => s.id === sceneId)?.world ?? null, group: String(url.searchParams.get('group') ?? '') };
    }
    if (req.method !== 'POST') throw fail('unknown improvement route');
    if (name === 'draft') { // versioned draft; submitting is a separate step
      const built = buildImprovement(root, body, actor.id);
      if (built.errors.length) throw fail(built.errors.join('; '));
      const d = await call(req, 'POST', '/draft', { record: built.record, submissionId: built.record.recordId });
      const version = (await call(req, 'POST', '/update', { key: d.key, patch: {}, expectedVersion: d.version, rights: { creator: actor.id, license: 'owner request', evidence: 'entered in the improvement dashboard', permittedUses: ['reference'], providers: [] } })).version;
      await declareRisk(req, d.key, built.record.body.defectClass);
      return { key: d.key, version };
    }
    if (name === 'edit') {
      const cur = (await record(req, key)).record;
      const built = buildImprovement(root, { ...cur.body, ...body.fields, group: cur.body.group, scope: cur.body.scope, projectId: cur.body.projectId, scenes: body.fields?.scenes ?? cur.body.affectedScenes, typed: body.fields?.typed ?? typedOf(cur.body), symptom: body.fields?.symptom ?? cur.body.before }, actor.id);
      if (built.errors.length) throw fail(built.errors.join('; '));
      return { version: (await call(req, 'POST', '/update', { key, patch: { body: built.record.body }, expectedVersion: Number(body.expectedVersion) })).version };
    }
    if (name === 'submit') {
      const cur = await record(req, key);
      return await call(req, 'POST', '/transition', { key, to: 'submitted', reason: 'submitted from the improvement dashboard', expectedVersion: cur.version });
    }
    if (name === 'rollback') { // restore an earlier revision's body as a NEW draft revision; it must be reviewed again
      const id = key.split('@')[0], to = String(body.toRevision), latest = String(body.fromKey);
      const old = await record(req, `${id}@${to}`);
      const rev = await call(req, 'POST', '/revise', { key: latest, reason: `roll back to revision ${to}: ${String(body.reason ?? '').slice(0, 200)}` });
      const nk = `${id}@${rev.record?.revision ?? String(rev.key).split('@')[1]}`;
      const version = (await call(req, 'POST', '/update', { key: nk, patch: { body: { ...old.record.body, rolledBackTo: Number(to) } }, expectedVersion: rev.version })).version;
      await declareRisk(req, nk, old.record.body.defectClass);
      return { key: nk, version };
    }
    if (name === 'pin') {
      const project = String(body.project ?? ''), group = String(body.group ?? '');
      if (!listProjects(root).some((x) => x.id === project)) throw fail('unknown project');
      if (body.key) {
        const d = await record(req, String(body.key));
        if (!['approved', 'published'].includes(d.record.reviewState)) throw fail('only an approved or published revision can be pinned');
        if (d.rights?.expiresAt && d.rights.expiresAt <= new Date().toISOString()) throw fail('its rights have expired');
        if (d.record.body.group !== group || d.record.body.scope !== 'reusable') throw fail('that record is not a reusable profile for this group');
      }
      return setPin(dir, project, group, body.key ? String(body.key) : null, actor.id, body.reason);
    }
    if (name === 'promote') { // any project or upgrade improvement can become a reusable CANDIDATE: a new draft record that starts review from the beginning
      const cur = (await record(req, key)).record, b = cur.body;
      if (b.scope === 'reusable') throw fail('it is already reusable');
      if (!Object.keys(typedOf(b)).length) throw fail('only an improvement with typed values can be made reusable; a brief stays with its project');
      const built = buildImprovement(root, { group: b.group, scope: 'reusable', request: `${b.after ?? b.reason} (from ${key})`.slice(0, 900), expected: b.after, symptom: b.before, defectClass: b.defectClass, severity: b.severity, typed: typedOf(b), beforeMedia: b.beforeMedia, afterMedia: b.afterMedia, measurements: b.measurements }, actor.id);
      if (built.errors.length) throw fail(built.errors.join('; '));
      built.record.body.promotedFrom = key;
      const d = await call(req, 'POST', '/draft', { record: built.record, submissionId: built.record.recordId });
      const version = (await call(req, 'POST', '/update', { key: d.key, patch: {}, expectedVersion: d.version, rights: { creator: actor.id, license: 'owner request', evidence: `promoted from ${key}`, permittedUses: ['reference'], providers: [] } })).version;
      await declareRisk(req, d.key, built.record.body.defectClass);
      return { key: d.key, version };
    }
    if (name === 'decide') { // OWNER ONLY. Drives the existing review rules: rubric, risk assessment and the approval transition all still apply.
      owner(actor);
      const decision = String(body.decision), d = (await record(req, key)).record, b = d.body, note = String(body.note ?? '').trim().slice(0, 300);
      if (!note) throw fail('write a short decision note');
      if (!['approve', 'reject', 'changes_requested'].includes(decision)) throw fail('decision must be approve, reject or changes_requested');
      if (decision === 'approve' && d.tags.includes('scope-reusable') && !(b.beforeMedia && b.afterMedia) && !b.measurements) throw fail('attach before and after evidence or measurements before approving a reusable profile');
      const version = async () => (await record(req, key)).version, state = async () => (await record(req, key)).record.reviewState;
      if ((await state()) === 'submitted') await call(req, 'POST', '/transition', { key, to: 'in_review', reason: 'owner review started', expectedVersion: await version() });
      if (decision !== 'approve') return await call(req, 'POST', '/transition', { key, to: decision === 'reject' ? 'rejected' : 'changes_requested', reason: note, expectedVersion: await version() });
      const rubric = Object.fromEntries(RUBRIC.map((k) => [k, body.rubric?.[k] === true]));
      await call(req, 'POST', '/review', { key, verdict: 'approve', rubric, evidenceKind: body.evidenceKind === 'observed' ? 'observed' : 'illustrative', note, minutes: Number(body.minutes) || 5 });
      await call(req, 'POST', '/risk', { key, level: ['LOW', 'MEDIUM', 'HIGH'].includes(body.riskLevel) ? body.riskLevel : 'LOW', note: note.slice(0, 200) });
      return await call(req, 'POST', '/transition', { key, to: 'approved', reason: note, expectedVersion: await version() });
    }
    if (name === 'export') { // OWNER ONLY. An approved reusable record becomes a DRAFT in the Create profile store; approving and pinning there stay a person's click.
      owner(actor);
      const d = (await record(req, key)).record, b = d.body, params = typedOf(b);
      if (d.reviewState !== 'approved' && d.reviewState !== 'published') throw fail('only an approved record can be exported');
      if (b.scope !== 'reusable') throw fail('only a reusable profile can be exported');
      const kind = KIND_OF_GROUP[b.group];
      if (!kind) throw fail(`${b.group} profiles have no production consumer yet`);
      const routed = routeProfile(params);
      if (!Object.keys(routed.byRoute).length) throw fail('no parameter in this record has an operational route');
      if (routed.skipped.length) throw fail(`not exportable: ${routed.skipped.map((s) => `${s.param} (${s.reason})`).join(', ')}`);
      const world = Object.keys(params).some((k) => ROUTES[REGISTRY[k]?.route]?.appliesToWorld === 'courtyard') ? 'courtyard' : null;
      const id = `${String(d.recordId).slice(0, 36).replace(/-+$/, '')}`;
      const r = draftProfile(root, { id, kind, tags: [b.group], applies: world ? { world } : {}, params, note: `from intelligence record ${key}`.slice(0, 300), provenance: `intelligence ${key}` });
      if (!r.ok) throw fail(r.reason);
      return { profileId: id, version: r.version.version, review: r.version.review, note: 'Draft written to the Create profile store. Attach evidence, approve and pin it in Create.' };
    }
    throw fail('unknown improvement route');
  };
}
