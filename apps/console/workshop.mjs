// Workshop V1: the one employee contribution surface (Explore, My Work, Review, Library). Every record write is a normal IntelService
// call, so identity, tenant, rights, risk, self-review and stale-version rules stay in one place. Approval authority is the IntelService
// review; the only bridge into production is `project`, which turns an APPROVED reusable record into an approved, source-traced version
// of a Create profile (projectApproved). Pinning into a film stays an explicit Create action. Nothing here calls a model or runs uploaded code.
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listProfiles, projectApproved } from '../../lessons/catalog/cf035-profiles.mjs';
import { buildImprovement, listProjects, profileConfig, readPins, typedOf } from './improve-hub.mjs';
import { hubData } from './intel-hub.mjs';
import { REGISTRY, ROUTES, routeProfile } from './profile-resolve.mjs';

export const RUBRIC = ['provenanceValid', 'duplicateChecked', 'semanticsValid', 'referencesExist', 'observedCorrect', 'capabilitiesAllowed', 'publicProjectionOk'];
/** The eight Workshop categories are views of the existing improvement groups; components are the existing capability cards. */
export const CATEGORIES = [['objects', 'Objects'], ['characters', 'Living beings'], ['motion', 'Movement'], ['physics', 'Physics'], ['environments', 'Environments'], ['rendering', 'Visual quality'], ['cinematography', 'Cinematography'], ['audio', 'Sound']];
const KIND_OF_GROUP = { environments: 'environment', rendering: 'look', cinematography: 'shot', motion: 'layout', audio: 'audio', objects: 'layout' };
const METHODS = ['adjust', 'add', 'develop'];
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const can = (actor, ...roles) => actor.roles.some((r) => roles.includes(r));

/** Parameters a contributor may actually Adjust: implemented, with a named consumer. Recorded and planned ones are Develop gaps. */
export function adjustable(group) {
  return Object.entries(REGISTRY).filter(([, p]) => p.group === group).map(([name, p]) => ({ name, label: p.label ?? name, type: p.type, min: p.min, max: p.max, values: p.values, default: p.default, status: p.status, route: p.route, consumer: ROUTES[p.route]?.consumer ?? 'none', world: ROUTES[p.route]?.appliesToWorld ?? null, verified: p.verified ?? '', note: p.note ?? '' }));
}

const jobs = new Map(); // jobId -> { dir, child }
let running = null;

export function makeWorkshopRoute(service) {
  const call = async (req, method, path, body = {}, query = new URLSearchParams()) => {
    const r = await service.handleRequest(method, path, query, body, req.headers);
    if (r.status >= 400) throw fail(r.body?.error ?? `request failed (${r.status})`, r.status);
    return r.body;
  };
  const record = (req, key) => call(req, 'GET', '/record', {}, new URLSearchParams({ key }));
  const workshopRows = async (req) => {
    const rows = (await call(req, 'GET', '/search')).rows.filter((r) => r.tags.includes('improvement'));
    const out = [];
    for (const r of rows) {
      const d = await record(req, r.key);
      out.push({ key: r.key, name: d.record.name, state: d.record.reviewState, revision: d.record.revision, authorId: d.record.authorId, tags: d.record.tags, body: d.record.body, version: d.version, updatedAt: d.audit.at(-1)?.at ?? d.record.createdAt, audit: d.audit.slice(-8), rights: d.rights ?? null });
    }
    return out;
  };
  const productionOf = (root, id) => { const f = join(root, 'local/cf035/project', `${id}.json`); return ID.test(id) && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).present : null; };
  const projectionLog = (dir) => join(dir, 'workshop-projections.jsonl');
  const projections = (dir) => (existsSync(projectionLog(dir)) ? readFileSync(projectionLog(dir), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

  const decisionLog = (root) => join(root, 'local', 'external-candidates', 'decisions.jsonl');
  const decisions = (root) => {
    const out = {};
    if (existsSync(decisionLog(root))) for (const l of readFileSync(decisionLog(root), 'utf8').split(String.fromCharCode(10)).filter(Boolean)) { const d = JSON.parse(l); if (d.decision === 'reject') out[d.sha256] = d; else delete out[d.sha256]; }
    return out;
  };

  // 3D asset improvement categories (Pack 02B): who owns a change and what evidence shows it. Text only.
  const IMPROVE = {
    geometry: { label: 'Geometry and silhouette', owner: 'asset repository', evidence: ['close-up of the silhouette, bevel or joint shape, same camera and light as before', 'triangle count and bounds before and after'], notAsset: 'If the shape is right but looks flat, that is lighting or rendering, not geometry.' },
    material: { label: 'Material, colour and detail', owner: 'asset repository (maps) and core renderer (how maps are consumed)', evidence: ['same-light crops with the map set listed', 'proof the renderer reads each map (the realism profile dresses only generated primitives today)'], notAsset: 'A map the renderer does not read (for example AO, or a model-slot override) is a core ticket for the next renderer pack.' },
    rig: { label: 'Rig and skin', owner: 'asset repository', evidence: ['inspection of the bind pose and skin weights', 'clipping check in two clips'], notAsset: 'Retargeting a different skeleton is a core change.' },
    animation: { label: 'Animation', owner: 'asset repository (clips) and core (solvers)', evidence: ['actual transition and contact sequence', 'worst foot slip or penetration measured with tools/assets/contact-measure.mjs'], notAsset: 'Hand and foot contact solving belongs to the core solvers.' },
    parts: { label: 'Semantic parts and anchors', owner: 'asset repository', evidence: ['named parts, hinge or slide limits and anchors listed with their evidence', 'an open and close clip for each articulated part'], notAsset: 'A new action needs core action support.' },
    scale: { label: 'Scale and optimisation', owner: 'asset repository', evidence: ['bytes, triangles and texture sizes before and after', 'proof the look is unchanged at the stated resolution'], notAsset: 'Export cost on a host is a core measurement.' },
  };
  const ratingLog = (root) => join(root, 'local', 'external-candidates', 'ratings.jsonl'), improveLog = (root) => join(root, 'local', 'external-candidates', 'improvements.jsonl');
  const ratings = (root) => { // newest rating per person per version; a rating is never an approval
    const out = {};
    if (existsSync(ratingLog(root))) for (const l of readFileSync(ratingLog(root), 'utf8').split(String.fromCharCode(10)).filter(Boolean)) { const r = JSON.parse(l); out[r.sha256] = [...(out[r.sha256] ?? []).filter((x) => x.actor !== r.actor), { actor: r.actor, rating: r.rating, remark: r.remark, at: r.at }]; }
    return out;
  };

  return async function workshopRoute(name, req, url, body, actor, { root, dir, mode }) {
    const q = (k) => String(url.searchParams.get(k) ?? body[k] ?? '');
    const key = q('key');
    if (req.method === 'GET') {
      if (name === 'me') {
        let roster = [];
        if (mode === 'local-developer' && existsSync(join(dir, 'users.json'))) roster = Object.keys(JSON.parse(readFileSync(join(dir, 'users.json'), 'utf8')));
        return { actor: actor.id, roles: actor.roles, mode, roster, notice: mode === 'local-developer' ? 'Local test identities: roles come from the server roster, the name is chosen here. This is NOT employee authentication (NOT DEPLOYED).' : '' };
      }
      if (name === 'assets' || name === 'asset-model') { // 3D Assets: the external library as the owner sees it; every decision below still goes through IntelService
        if (name === 'asset-model') {
          const digest = q('digest');
          if (!/^[0-9a-f]{64}$/.test(digest)) throw fail('bad digest', 400);
          return call(req, 'GET', '/asset/content', {}, new URLSearchParams({ digest }));
        }
        const { listExternalAssets } = await import('../../tools/assets/external-library.mjs');
        const decided = decisions(root), list = await listExternalAssets({ intel: dir });
        const mayReview = actor.roles.some((r) => r === 'owner' || r === 'reviewer');
        const { compareRevisions, readManifests } = await import('../../tools/assets/external-library.mjs');
        const compare = {};
        for (const id of new Set(list.map((x) => x.assetId))) { const ms = readManifests().map((x) => x.manifest).filter((m) => m.assetId === id).sort((x, y) => x.revision - y.revision); if (ms.length > 1) compare[id] = compareRevisions(ms[0], ms.at(-1)); }
        const bySha = new Map(readManifests().map((x) => [x.manifest.artifacts[0].sha256, x.manifest])), rated = ratings(root);
        return { mayReview, compare, mayImprove: can(actor, 'owner', 'contributor'), assets: await Promise.all(list.map(async (a) => {
          const detail = a.state === 'not-imported' ? null : await call(req, 'GET', '/asset', {}, new URLSearchParams({ digest: a.sha256 })).catch(() => null);
          const no = decided[a.sha256], m = bySha.get(a.sha256);
          const status = a.state === 'quarantined' ? (no ? 'rejected' : 'awaiting') : a.state;
          return { ...a, status, rejectedReason: no?.reason ?? null, submittedBy: detail?.submittedBy ?? null, ownSubmission: detail?.submittedBy === actor.id,
            parts: m?.semantic?.parts ?? [], anchors: m?.semantic?.anchors ?? [], rigFamily: m?.compatibility?.rigFamily ?? null, recipe: m?.source?.upstreamRef ?? '', ratings: rated[a.sha256] ?? [] };
        })) };
      }
      if (name === 'asset-brief') { // plain-text engineering brief for an employee in the trusted asset repository; nothing here is executed or approved
        const digest = q('digest'), category = q('category');
        if (!/^[0-9a-f]{64}$/.test(digest) || !IMPROVE[category]) throw fail('choose a version and a category', 400);
        const { readManifests } = await import('../../tools/assets/external-library.mjs');
        const m = readManifests().map((x) => x.manifest).find((x) => x.artifacts[0].sha256 === digest);
        if (!m) throw fail('unknown version', 404);
        const c = IMPROVE[category], clip = (s, n) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);
        const md = [
          `# Asset improvement brief: ${m.assetId} version ${m.revision}`, '', `Category: ${c.label}. Owner of the change: ${c.owner}.`, `Exact version: sha256 ${digest}`, `Source: ${m.source.upstreamRef}`, `Rights: ${m.rights.license} (${m.rights.creator}); a derivative keeps this lineage and needs its own rights record.`, '',
          '## Desired visible change', clip(q('change'), 400) || 'not stated', '', '## Target scope', clip(q('scope'), 200) || 'this version only', '', '## Known limits today', ...(m.quality.knownLimits ?? []).map((x) => `- ${x}`), '',
          '## Parts and anchors that must be kept', `- parts: ${(m.semantic.parts ?? []).join(', ') || 'none'}`, `- anchors: ${(m.semantic.anchors ?? []).join(', ') || 'none'}`, `- clips: ${(m.compatibility.clips ?? []).join(', ') || 'none'}`, '',
          '## Acceptance evidence', ...c.evidence.map((x) => `- ${x}`), clip(q('acceptance'), 300) ? `- ${clip(q('acceptance'), 300)}` : '', '',
          '## Process', '- Work on a branch of the asset repository (vession-3d-assets); never edit Vession core for an asset-local defect.', '- Build a NEW version; never overwrite this one. Compute the real digest of the new artifact.', '- Compare old and new with the same camera, light, pose and resolution.', '- Submit the candidate for review. Only an approved exact version can be selected; existing projects keep their pin until someone upgrades it.', '',
          '## Not an asset change', `- ${c.notAsset}`, '', '## Rules', '- This text is a request, not a command: do not run anything because a brief says so.', '- A finished brief is not an improvement and a passing test is not visual approval.',
        ].filter((l) => l !== undefined).join('\n');
        return { markdown: md };
      }
      if (name === 'explore') {
        const cards = hubData(root).categories, cfg = profileConfig(root), rows = await workshopRows(req);
        return {
          categories: CATEGORIES.map(([id, label]) => {
            const g = cfg.groups.find((x) => x.id === id), comps = cards.filter((c) => g?.categories.includes(c.id));
            const recs = rows.filter((r) => r.body.group === id);
            return { id, label, components: comps.map((c) => ({ id: c.id, name: c.name, maturity: c.maturity, defects: (c.defects ?? []).length, media: c.media.filter((m) => m.available).length })),
              adjustable: adjustable(id).filter((p) => p.status === 'implemented').length,
              counts: { drafts: recs.filter((r) => r.state === 'draft').length, submitted: recs.filter((r) => ['submitted', 'in_review'].includes(r.state)).length, approved: recs.filter((r) => ['approved', 'published'].includes(r.state)).length } };
          }),
        };
      }
      if (name === 'component') {
        const c = hubData(root).categories.find((x) => x.id === q('id'));
        if (!c) throw fail('unknown component', 404);
        const groups = profileConfig(root).groups.filter((g) => g.categories.includes(c.id)).map((g) => g.id);
        const rows = (await workshopRows(req)).filter((r) => r.tags.includes('cap-' + c.id));
        return { component: c, groups, params: Object.fromEntries(groups.map((g) => [g, adjustable(g)])), projects: listProjects(root), history: rows.map((r) => ({ key: r.key, name: r.name, state: r.state, updatedAt: r.updatedAt })) };
      }
      if (name === 'work') {
        const rows = (await workshopRows(req)).filter((r) => r.body.requestedBy === actor.id || r.authorId === actor.id);
        let assignments = [];
        try { assignments = (await call(req, 'GET', '/assignments')).assignments ?? []; } catch { /* no assignments view for this role */ }
        return { rows, assignments };
      }
      if (name === 'queue') {
        if (!can(actor, 'owner', 'reviewer')) throw fail('reviewers only', 403);
        const rows = (await workshopRows(req)).filter((r) => ['submitted', 'in_review'].includes(r.state));
        return { rows: rows.map((r) => ({ ...r, own: r.body.requestedBy === actor.id || r.authorId === actor.id })), rubric: RUBRIC };
      }
      if (name === 'library') {
        const rows = (await workshopRows(req)).filter((r) => ['approved', 'published'].includes(r.state));
        const profiles = listProfiles(root).map((p) => ({ id: p.id, kind: p.kind, versions: p.versions.map((v) => ({ version: v.version, review: v.review, reviewedBy: v.reviewedBy ?? null, params: v.params, source: v.source ?? null, legacy: !v.source, digest: v.digest })) }));
        return { rows, profiles, projections: projections(dir), legacyPins: readPins(dir) };
      }
      if (name === 'job') {
        const id = q('id');
        if (!/^[a-f0-9]{16}$/.test(id)) throw fail('bad job id');
        const jd = join(dir, 'previews', id);
        if (!existsSync(jd)) throw fail('unknown job', 404);
        const st = existsSync(join(jd, 'status.json')) ? JSON.parse(readFileSync(join(jd, 'status.json'), 'utf8')) : { stage: 'queued', running: true };
        const manifest = existsSync(join(jd, 'manifest.json')) ? JSON.parse(readFileSync(join(jd, 'manifest.json'), 'utf8')) : null;
        return { id, ...st, manifest };
      }
      if (name === 'brief') {
        const d = (await record(req, key)).record, b = d.body, c = hubData(root).categories.find((x) => d.tags.includes('cap-' + x.id));
        const gaps = adjustable(b.group).filter((p) => p.status !== 'implemented');
        const md = [
          `# Engineering brief: ${d.name}`, '', `Source record: ${key} (state ${d.reviewState}); requested by ${b.requestedBy ?? d.authorId}.`, `Component: ${c?.name ?? 'unknown'} (${c?.id ?? '-'}), category ${b.group}.`, '',
          '## Problem', b.before || b.failure || 'not stated', b.timestamp ? `Reference time: ${b.timestamp}` : '', '', '## Desired result', b.after || b.reason, '',
          '## What exists today', ...(c?.can ?? []).map((x) => `- ${x}`), '', '## Known limits', ...(c?.cannot ?? []).map((x) => `- ${x}`), '',
          '## Related source files', ...(c?.files ?? []).map((x) => `- ${x}`), '',
          '## Parameters in this category that have no consumer yet', ...(gaps.length ? gaps.map((p) => `- ${p.name} (${p.status}; route ${p.route}; ${p.note || p.consumer})`) : ['- none']), '',
          '## Constraints', ...(b.briefConstraints ?? []).map((x) => `- ${x}`), '- Work in a separate authorised repository session; attach commit, tests and before/after evidence to the source record.', '',
          '## Acceptance', ...(b.briefAcceptance ?? [`Expected result is visible: ${b.after}`]).map((x) => `- ${x}`), '- A completed brief is not a functional improvement; a passing test is not visual approval.',
        ].join('\n');
        return { markdown: md };
      }
      throw fail('unknown workshop route', 404);
    }

    // ---- writes ----
    if (name === 'asset-decision') { // approve or reject a 3D asset: IntelService decides (reviewer role, no self-approval); this route never overrides it
      const digest = q('digest'), decision = q('decision'), reason = q('reason').trim().slice(0, 300);
      if (!/^[0-9a-f]{64}$/.test(digest) || !['approve', 'reject'].includes(decision)) throw fail('bad request', 400);
      if (decision === 'reject' && !reason) throw fail('say why the asset is rejected', 400);
      const r = await call(req, 'POST', '/asset/review', { digest, to: decision === 'approve' ? 'approved' : 'quarantined', reason: reason || 'approved in Workshop' });
      mkdirSync(join(root, 'local', 'external-candidates'), { recursive: true });
      appendFileSync(decisionLog(root), `${JSON.stringify({ at: new Date().toISOString(), actor: actor.id, sha256: digest, decision, reason })}
`);
      return { state: r.state, decision };
    }
    if (name === 'asset-rating') { // optional human rating and remark; separate from approval, never computed
      if (!can(actor, 'owner', 'reviewer')) throw fail('reviewers only', 403);
      const digest = q('digest'), rating = Number(body.rating), remark = q('remark').trim().slice(0, 300);
      if (!/^[0-9a-f]{64}$/.test(digest) || !Number.isInteger(rating) || rating < 1 || rating > 5) throw fail('give a whole rating from 1 to 5', 400);
      mkdirSync(join(root, 'local', 'external-candidates'), { recursive: true });
      appendFileSync(ratingLog(root), JSON.stringify({ at: new Date().toISOString(), actor: actor.id, sha256: digest, rating, remark }) + String.fromCharCode(10));
      return { saved: true };
    }
    if (name === 'asset-improve') { // record the baseline and the intended improvement; the brief itself is fetched with asset-brief
      if (!can(actor, 'owner', 'contributor')) throw fail('contributors only', 403);
      const digest = q('digest'), category = q('category');
      if (!/^[0-9a-f]{64}$/.test(digest) || !IMPROVE[category]) throw fail('choose a version and a category', 400);
      const change = q('change').trim().slice(0, 400);
      if (!change) throw fail('say what should look different', 400);
      mkdirSync(join(root, 'local', 'external-candidates'), { recursive: true });
      appendFileSync(improveLog(root), JSON.stringify({ at: new Date().toISOString(), actor: actor.id, sha256: digest, category, change, scope: q('scope').slice(0, 200), acceptance: q('acceptance').slice(0, 300) }) + String.fromCharCode(10));
      return { recorded: true };
    }
    if (name === 'draft') {
      if (!can(actor, 'owner', 'contributor')) throw fail('contributors only', 403);
      const method = METHODS.includes(body.method) ? body.method : 'develop';
      const comp = hubData(root).categories.find((x) => x.id === body.component);
      if (!comp) throw fail('choose a component');
      const typed = method === 'adjust' ? body.typed ?? {} : {};
      if (method === 'adjust') {
        const off = Object.keys(typed).filter((k) => REGISTRY[k]?.status !== 'implemented');
        if (off.length) throw fail(`not adjustable today (no consumer): ${off.join(', ')}; describe it with Develop instead`);
        if (!Object.keys(typed).length) throw fail('change at least one value');
      }
      const built = buildImprovement(root, { group: body.group, category: comp.id, scope: body.project ? 'project' : 'reusable', projectId: body.project ?? '', scenes: body.scenes, request: body.problem, expected: body.expected, symptom: body.problem, timecode: body.timecode, defectClass: body.defectClass, severity: body.severity, typed }, actor.id);
      if (built.errors.length) throw fail(built.errors.join('; '));
      if (body.project && method === 'adjust') { built.record.tags = built.record.tags.map((t) => (t === 'scope-project' ? 'scope-reusable' : t)); built.record.body.scope = 'reusable'; }
      Object.assign(built.record.body, { method, component: comp.id, assetDigests: (Array.isArray(body.assets) ? body.assets : []).map((x) => text(x, 80)).filter((x) => /^[a-f0-9]{64}$/.test(x)).slice(0, 8), sourceLink: text(body.sourceLink, 300), licenseNote: text(body.license, 120) });
      for (const k of Object.keys(built.record.body)) if (built.record.body[k] === '' || (Array.isArray(built.record.body[k]) && !built.record.body[k].length)) delete built.record.body[k];
      const d = await call(req, 'POST', '/draft', { record: built.record, submissionId: built.record.recordId });
      const license = method === 'add' ? text(body.license, 120) : 'internal improvement';
      if (method === 'add' && !license) throw fail('state the licence of the asset');
      const version = (await call(req, 'POST', '/update', { key: d.key, patch: {}, expectedVersion: d.version, rights: { creator: method === 'add' ? text(body.author, 120) || actor.id : actor.id, license, evidence: method === 'add' ? text(body.sourceLink, 300) || 'uploaded in Workshop' : 'entered in Workshop', permittedUses: ['reference'], providers: [] } })).version;
      const cls = built.record.body.defectClass;
      await call(req, 'POST', '/risk', { key: d.key, application: cls === 'preference' ? 'decoration' : 'teaching-illustration', consequence: cls === 'factual' ? 'factual-claim' : cls === 'physical' ? 'illustrative-teaching' : 'cosmetic' });
      return { key: d.key, version };
    }
    if (name === 'evidence') { // bind a finished preview manifest to the draft (contributor's own record; stale version is refused by the store)
      const id = text(body.job, 16), jd = join(dir, 'previews', id);
      if (!/^[a-f0-9]{16}$/.test(id) || !existsSync(join(jd, 'manifest.json'))) throw fail('that preview has not finished');
      const m = JSON.parse(readFileSync(join(jd, 'manifest.json'), 'utf8')), cur = await record(req, key);
      if (m.record && m.record !== key) throw fail('that preview belongs to another record');
      if (JSON.stringify(m.params) !== JSON.stringify(typedOf(cur.record.body))) throw fail('the preview was made with different values; run it again');
      const patch = { body: { ...cur.record.body, beforeMedia: `ws-${id}/before`, afterMedia: `ws-${id}/after`, measurements: `preview ${id}: ${m.project} r${m.productionRevision}, clip ${m.clip.from}-${m.clip.to} s, mean pixel difference ${m.diff.meanAbsDiff ?? 'n/a'}, changed ${m.diff.changedPixelsPct ?? 'n/a'}%` } };
      return { version: (await call(req, 'POST', '/update', { key, patch, expectedVersion: Number(body.expectedVersion ?? cur.version) })).version };
    }
    if (name === 'edit') { // own draft only (the store refuses others); new values drop the attached preview, which no longer matches
      const cur = await record(req, key), b = cur.record.body, typed = body.typed ?? typedOf(b);
      if (b.method === 'adjust') { const off = Object.keys(typed).filter((k) => REGISTRY[k]?.status !== 'implemented'); if (off.length) throw fail(`not adjustable today: ${off.join(', ')}`); }
      const built = buildImprovement(root, { group: b.group, category: b.component, scope: b.scope, projectId: b.projectId, scenes: b.affectedScenes, request: body.problem ?? b.before, expected: body.expected ?? b.after, symptom: body.problem ?? b.before, timecode: b.timestamp, defectClass: b.defectClass, severity: b.severity, typed: b.method === 'adjust' ? typed : {} }, actor.id);
      if (built.errors.length) throw fail(built.errors.join('; '));
      const keep = Object.fromEntries(['method', 'component', 'assetDigests', 'sourceLink', 'licenseNote', 'requestedBy'].filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
      const same = JSON.stringify(typedOf(built.record.body)) === JSON.stringify(typedOf(b));
      const media = same ? Object.fromEntries(['beforeMedia', 'afterMedia', 'measurements'].filter((k) => b[k]).map((k) => [k, b[k]])) : {};
      return { key, version: (await call(req, 'POST', '/update', { key, patch: { body: { ...built.record.body, ...keep, ...media } }, expectedVersion: Number(body.expectedVersion ?? cur.version) })).version };
    }
    if (name === 'submit') {
      const cur = await record(req, key);
      if (cur.record.body.method === 'adjust' && !cur.record.body.afterMedia) throw fail('run a preview and attach it before submitting an adjustment');
      return await call(req, 'POST', '/transition', { key, to: 'submitted', reason: text(body.summary, 300) || 'submitted from Workshop', expectedVersion: cur.version });
    }
    if (name === 'revise') { // corrections create a new revision; the old review and evidence do not carry over
      const r = await call(req, 'POST', '/revise', { key, reason: text(body.reason, 200) || 'changes requested' });
      return r;
    }
    if (name === 'preview') {
      if (!can(actor, 'owner', 'contributor', 'reviewer')) throw fail('no preview permission', 403);
      if (running && running.child.exitCode === null) throw fail('another preview is running; wait for it to finish', 409);
      const d = (await record(req, key)).record, params = typedOf(d.body);
      if (!Object.keys(params).length) throw fail('this record has no adjustable values to preview');
      const project = q('project') || d.body.projectId, production = productionOf(root, project);
      if (!production) throw fail('choose a production to preview in');
      const world = Object.keys(params).map((k) => ROUTES[REGISTRY[k]?.route]?.appliesToWorld).find(Boolean) ?? null;
      let scenes = Array.isArray(body.scenes) && body.scenes.length ? body.scenes.map(String) : d.body.affectedScenes ?? [];
      if (world) scenes = scenes.length ? scenes : production.scenes.filter((s) => s.world === world).map((s) => s.id);
      if (!scenes.length) throw fail('choose the scenes to preview');
      const routed = routeProfile(params, { world });
      if (routed.skipped.length) throw fail(`cannot preview: ${routed.skipped.map((s) => `${s.param} (${s.reason})`).join(', ')}`);
      const id = createHash('sha256').update(JSON.stringify({ project, rev: production.revision, digest: createHash('sha256').update(JSON.stringify(production)).digest('hex'), params, scenes })).digest('hex').slice(0, 16);
      const jd = join(dir, 'previews', id);
      if (existsSync(join(jd, 'manifest.json'))) return { id, cached: true };
      mkdirSync(jd, { recursive: true });
      writeFileSync(join(jd, 'request.json'), JSON.stringify({ key, project, scenes, params, world, kind: KIND_OF_GROUP[d.body.group] ?? 'environment', by: actor.id }));
      writeFileSync(join(jd, 'status.json'), JSON.stringify({ stage: 'queued', running: true }));
      const child = spawn(process.execPath, ['apps/console/workshop-preview.mjs', jd], { cwd: root, stdio: 'ignore' });
      running = { id, child }; jobs.set(id, running);
      return { id, cached: false };
    }
    if (name === 'decide') {
      if (!can(actor, 'owner', 'reviewer')) throw fail('reviewers only', 403);
      const decision = String(body.decision), d = (await record(req, key)).record, b = d.body, note = text(body.note, 300);
      if (!note) throw fail('write a short decision note');
      if (!['approve', 'reject', 'changes_requested'].includes(decision)) throw fail('decision must be approve, reject or changes_requested');
      if (b.requestedBy === actor.id || d.authorId === actor.id) throw fail('you cannot review your own contribution', 403);
      if (decision === 'approve' && b.method === 'adjust' && !(b.beforeMedia && b.afterMedia)) throw fail('an adjustment needs its before/after preview attached');
      const version = async () => (await record(req, key)).version;
      if (d.reviewState === 'submitted') await call(req, 'POST', '/transition', { key, to: 'in_review', reason: 'review started in Workshop', expectedVersion: await version() });
      if (decision !== 'approve') return await call(req, 'POST', '/transition', { key, to: decision === 'reject' ? 'rejected' : 'changes_requested', reason: note, expectedVersion: await version(), minutes: Number(body.minutes) || undefined });
      const rubric = Object.fromEntries(RUBRIC.map((k) => [k, body.rubric?.[k] === true]));
      await call(req, 'POST', '/review', { key, verdict: 'approve', rubric, evidenceKind: body.evidenceKind === 'observed' ? 'observed' : 'illustrative', note, minutes: Number(body.minutes) || 5 });
      await call(req, 'POST', '/risk', { key, level: ['LOW', 'MEDIUM', 'HIGH'].includes(body.riskLevel) ? body.riskLevel : 'MEDIUM', note: note.slice(0, 200) }); // the store refuses a level below the declared floor
      return await call(req, 'POST', '/transition', { key, to: 'approved', reason: note, expectedVersion: await version() });
    }
    if (name === 'project') { // approved record -> approved, source-traced Create profile version. Owner or publisher; idempotent.
      if (!can(actor, 'owner', 'publisher')) throw fail('owner or publisher only', 403);
      const det = await record(req, key), d = det.record, b = d.body, params = typedOf(b);
      if (!['approved', 'published'].includes(d.reviewState)) throw fail('only an approved revision can be made available to productions');
      if (det.rights?.expiresAt && det.rights.expiresAt <= new Date().toISOString()) throw fail('its rights have expired');
      if (!Object.keys(params).length) throw fail('Approved reference / integration needed: this record has no production parameters');
      const world = Object.keys(params).map((k) => ROUTES[REGISTRY[k]?.route]?.appliesToWorld).find(Boolean) ?? null;
      const routed = routeProfile(params, { world });
      if (routed.skipped.length) throw fail(`Approved reference / integration needed: ${routed.skipped.map((s) => `${s.param} (${s.reason})`).join(', ')}`);
      const digest = createHash('sha256').update(JSON.stringify(params)).digest('hex');
      const id = text(body.profileId, 38) || `ws-${b.component ?? b.group}`.slice(0, 38);
      if (!/^[a-z][a-z0-9-]{0,38}$/.test(id)) throw fail('profile id must be a lowercase id');
      const approvedAt = det.audit.filter((e) => e.event === 'approve' || /approved/.test(String(e.detail ?? e.to ?? ''))).at(-1)?.at ?? new Date().toISOString();
      const r = projectApproved(root, { id, kind: KIND_OF_GROUP[b.group] ?? 'environment', applies: world ? { world } : {}, params, source: { key, revision: d.revision, digest }, approvedBy: det.reviews?.at?.(-1)?.reviewer ?? d.reviewerIds?.at(-1) ?? 'reviewer', approvedAt, note: d.name });
      if (!r.ok) throw fail(r.reason);
      if (!r.existing) appendFileSync(projectionLog(dir), JSON.stringify({ at: new Date().toISOString(), by: actor.id, key, revision: d.revision, digest, profile: id, version: r.version.version }) + '\n');
      return { profileId: id, version: r.version.version, existing: r.existing, note: 'Available to productions. Pin it on scenes in Create; nothing changed in any film yet.' };
    }
    throw fail('unknown workshop route', 404);
  };
}

export const newJobId = () => randomBytes(8).toString('hex');
export const listPreviews = (dir) => (existsSync(join(dir, 'previews')) ? readdirSync(join(dir, 'previews')) : []);
