// CF03.5 Create: HTTP API + page for the four-stage story workflow, mounted on the CF03 review server (127.0.0.1 only).
// The production logic lives in cf035-core.mjs / cf035-profiles.mjs and knows nothing about HTTP or the DOM.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dependencyMarkdown, dependencyReport, applyEdit, buildPatchPrompt, buildStagePrompt, checkPatchReply, checkStageReply, commit, coverage, defaultInventory, EDIT_FIELDS, impacted, lock, newProduction, open, redo, refreshStale, STAGES, totalSeconds, undo, validate, allShots, clone, LIMITS } from './cf035-core.mjs';
import { draftProfile, eligible, getProfile, listProfiles, pinProfile, PROFILE_PARAMS, reviewProfile, attachEvidence } from './cf035-profiles.mjs';
import { spawn } from 'node:child_process';
import { compileNative } from './cf035-compile.mjs';
import { createPage } from './cf035-page.mjs';
import { fixtureReply } from './cf035-fixtures.mjs';
import { bindLive, cancelJob, jobFile, jobFor, startJob } from './cf04-job.mjs';
import { copyFileSync, createReadStream, statSync } from 'node:fs';

const ROOT = (r) => (r.startsWith('/') || /^[A-Za-z]:/.test(r) ? r : join(process.cwd(), r));
const DIR = () => ROOT('local/cf035/project');
const fileOf = (id) => join(DIR(), `${id}.json`);
const ID = /^[a-z][a-z0-9-]{0,38}$/;
const projects = new Map();
let exporting = { running: false, text: 'No export started.', project: null };

function load(id) {
  if (!ID.test(id ?? '')) return null;
  if (projects.has(id)) return projects.get(id);
  if (!existsSync(fileOf(id))) return null;
  const p = JSON.parse(readFileSync(fileOf(id), 'utf8'));
  projects.set(id, p);
  return p;
}
function save(p) { mkdirSync(DIR(), { recursive: true }); writeFileSync(fileOf(p.name), JSON.stringify(p, null, 1)); projects.set(p.name, p); }
const list = () => (existsSync(DIR()) ? readdirSync(DIR()).filter((f) => f.endsWith('.json')).map((f) => { const p = JSON.parse(readFileSync(join(DIR(), f), 'utf8')); return { id: p.name, title: p.present.title, revision: p.present.revision, mode: p.present.mode, scenes: p.present.scenes.length, fixture: Boolean(p.meta?.fixture) }; }) : []);
const inventory = () => defaultInventory(existsSync(ROOT('local/cf035/inventory.json')) ? JSON.parse(readFileSync(ROOT('local/cf035/inventory.json'), 'utf8')) : {});

function view(p) {
  const d = p.present, inv = inventory(), cov = coverage(d, inv), val = validate(d, inv);
  return {
    id: p.name, title: d.title, revision: d.revision, mode: d.mode, brief: d.brief, script: d.script, synopsis: d.synopsis ?? '', beats: d.beats ?? [], seconds: totalSeconds(d), fixture: Boolean(p.meta?.fixture),
    stages: Object.fromEntries([1, 2, 3, 4].map((n) => [n, { name: STAGES[n], ...d.stages[n], status: displayStatus(p, n) }])), impacted: impacted(d), locks: d.locks, profiles: d.profiles,
    bible: d.bible, sequences: d.sequences, findings: d.findings, canUndo: p.past.length > 0, canRedo: p.future.length > 0, log: p.log.slice(-10), exchanges: p.meta?.exchanges ?? [],
    scenes: d.scenes.map((s) => ({ ...s, shots: s.shots.map((h) => ({ ...h, status: cov.shots.find((r) => r.shot === h.id)?.status ?? 'READY' })) })),
    coverage: { requested: cov.requested, effective: cov.effective, ready: cov.ready, total: cov.total, missing: cov.missing }, validation: val,
    inventory: { worlds: Object.fromEntries(Object.entries(inv.worlds).map(([k, v]) => [k, v.status])), characters: Object.fromEntries(Object.entries(inv.characters).map(([k, v]) => [k, v.status])), props: Object.fromEntries(Object.entries(inv.props).map(([k, v]) => [k, v.status])), actions: Object.fromEntries(Object.entries(inv.actions).map(([k, v]) => [k, v.status])) },
    editFields: EDIT_FIELDS, limits: LIMITS, native: p.meta?.native ?? null,
  };
}
function displayStatus(p, n) {
  const st = p.present.stages[n].status;
  if (st === 'stale' || st === 'accepted') return st === 'accepted' ? 'accepted' : 'needs update';
  if (p.meta?.rejected?.[n]) return 'rejected';
  if (p.meta?.awaiting?.[n]?.revision === p.present.revision) return 'awaiting external reply';
  return n > 1 && p.present.stages[n - 1].status === 'todo' ? 'locked until previous stage' : 'not started';
}
const meta = (p) => (p.meta ??= { exchanges: [], awaiting: {}, rejected: {} });
const note = (p, entry) => { meta(p).exchanges.push({ ...entry, at: new Date().toISOString() }); meta(p).exchanges = meta(p).exchanges.slice(-200); };

export function newId(title) { return String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 30) || 'story'; }

export function createProject({ title, brief, mode, fixture = false }) {
  let id = newId(title); let n = 1;
  while (load(id)) id = `${newId(title).slice(0, 26)}-${++n}`;
  const present = newProduction({ id, title: String(title).slice(0, 80), brief, mode });
  const p = { ...open(present), meta: { exchanges: [], awaiting: {}, rejected: {}, fixture } };
  save(p);
  return p;
}

/** Route handler. Returns true when it answered. `ctx` supplies the base dir. */
export async function handleCreate(req, res, url, helpers) {
  const { json, send, readBody } = helpers;
  const path = url.pathname;
  if (req.method === 'GET' && (path === '/create' || path === '/create/')) { send(res, 200, 'text/html; charset=utf-8', createPage()); return true; }
  if (path.startsWith('/api/c04/')) return handleC04(req, res, url, path.slice(9), helpers);
  if (!path.startsWith('/api/c35/')) return false;
  const route = path.slice('/api/c35/'.length);
  if (req.method === 'GET') {
    if (route === 'projects') return json(res, 200, { projects: list() }), true;
    if (route === 'state') { const p = load(url.searchParams.get('id')); return json(res, p ? 200 : 404, p ? view(p) : { error: 'unknown project' }), true; }
    if (route === 'dependencies') { const p = load(url.searchParams.get('id')); if (!p) return json(res, 404, { error: 'unknown project' }), true; const rep = dependencyReport(p.present, inventory()); mkdirSync(ROOT('local/cf035/reports'), { recursive: true }); writeFileSync(ROOT(`local/cf035/reports/${p.name}-dependencies.md`), dependencyMarkdown(p.present, rep)); writeFileSync(ROOT(`local/cf035/reports/${p.name}-dependencies.json`), JSON.stringify(rep, null, 1)); return json(res, 200, rep), true; }
    if (route === 'export-state') return json(res, 200, exporting), true;
    if (route === 'profiles') return json(res, 200, { all: listProfiles(process.cwd()), params: Object.fromEntries(Object.entries(PROFILE_PARAMS).map(([k, v]) => [k, v.scope])) }), true;
    return json(res, 404, { error: 'unknown endpoint' }), true;
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST only' }), true;
  let body = {};
  try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return json(res, 400, { error: 'bad json' }), true; }
  const inv = inventory();
  if (route === 'new') {
    if (!String(body.title ?? '').trim()) return json(res, 400, { error: 'A title is required.' }), true;
    const p = createProject({ title: body.title, brief: body.brief ?? {}, mode: ['full3d', 'hybrid', 'illustrated'].includes(body.mode) ? body.mode : 'full3d' });
    return json(res, 200, { ok: true, id: p.name }), true;
  }
  const p = load(body.id);
  if (!p) return json(res, 404, { error: 'unknown project' }), true;
  const d = p.present;
  const done = (extra = {}) => { save(p); json(res, 200, { ok: true, ...extra, state: view(p) }); return true; };
  const refuse = (reason, extra = {}) => { json(res, 200, { ok: false, reason, ...extra }); return true; };
  const swap = (np, what) => { Object.assign(p, commit(p, np, what)); };

  switch (route) {
    case 'brief': {
      const b = body.brief ?? {};
      const next = clone(d);
      next.brief = { ...next.brief, topic: String(b.topic ?? next.brief.topic).slice(0, 400), audience: String(b.audience ?? next.brief.audience).slice(0, 80), seconds: Math.max(30, Math.min(LIMITS.seconds, Number(b.seconds) || next.brief.seconds)), genre: String(b.genre ?? next.brief.genre).slice(0, 60), language: String(b.language ?? next.brief.language).slice(0, 20), ending: String(b.ending ?? next.brief.ending).slice(0, 300), sources: (Array.isArray(b.sources) ? b.sources : next.brief.sources).slice(0, 10).map((s) => String(s).slice(0, 200)), fictional: b.fictional !== false };
      if (['full3d', 'hybrid', 'illustrated'].includes(body.mode)) next.mode = body.mode;
      next.revision = d.revision + 1;
      swap(refreshStale(next), 'brief edited');
      return done();
    }
    case 'prompt': {
      const stage = Number(body.stage);
      if (![1, 2, 3, 4].includes(stage)) return refuse('stage must be 1, 2, 3 or 4');
      if (stage > 1 && d.stages[stage - 1].status === 'todo') return refuse(`Stage ${stage - 1} (${STAGES[stage - 1]}) must be accepted first.`);
      let sceneIds = Array.isArray(body.sceneIds) && body.sceneIds.length ? body.sceneIds.filter((x) => d.scenes.some((s) => s.id === x)) : null;
      const text0 = (ids) => buildStagePrompt(d, inv, stage, { notes: body.notes, sceneIds: ids });
      let batches = null;
      if (stage === 3 && !sceneIds) {
        const whole = text0(null);
        if (Buffer.byteLength(whole) > 60_000 / 2 || d.scenes.length > 20) {
          const n = Math.min(LIMITS.direction_batches, Math.ceil(d.scenes.length / 20));
          const per = Math.ceil(d.scenes.length / n);
          batches = Array.from({ length: n }, (_, i) => d.scenes.slice(i * per, (i + 1) * per).map((s) => s.id));
          if (d.scenes.length > per * LIMITS.direction_batches) return refuse(`The story needs more than ${LIMITS.direction_batches} direction batches. Reduce scenes or scope (size diagnostic: ${d.scenes.length} scenes).`);
        }
      }
      const ids = sceneIds ?? (batches ? batches[Math.max(0, Math.min(batches.length - 1, Number(body.batch) || 0))] : null);
      const text = text0(ids);
      meta(p).awaiting[stage] = { revision: d.revision, at: new Date().toISOString(), ids: ids ?? null };
      delete meta(p).rejected[stage];
      note(p, { kind: 'prompt', stage, chars: text.length, batch: batches ? Number(body.batch) || 0 : null });
      save(p);
      return json(res, 200, { ok: true, text, revision: d.revision, chars: text.length, bytes: Buffer.byteLength(text), targetIds: ids ?? d.scenes.map((s) => s.id), batches: batches ? batches.length : 1, state: view(p) }), true;
    }
    case 'check': case 'apply': {
      const stage = Number(body.stage);
      if (![1, 2, 3, 4].includes(stage)) return refuse('stage must be 1, 2, 3 or 4');
      const r = checkStageReply(d, inv, body.text, { stage, targetIds: meta(p).awaiting[stage]?.ids ?? undefined });
      if (!r.ok) { if (route === 'apply') { meta(p).rejected[stage] = r.diagnostics.slice(0, 12); note(p, { kind: 'rejected', stage, count: r.diagnostics.length }); save(p); } return json(res, 200, { ok: false, diagnostics: r.diagnostics, applied: false, state: route === 'apply' ? view(p) : undefined }), true; }
      if (route === 'check') return json(res, 200, { ok: true, diagnostics: [], preview: r.preview }), true;
      swap(r.next, `stage ${stage} accepted`);
      delete meta(p).rejected[stage]; delete meta(p).awaiting[stage]; note(p, { kind: 'accepted', stage, fixture: Boolean(body.fixture) }); if (body.fixture) meta(p).fixture = true;
      return done({ applied: true, preview: r.preview });
    }
    case 'fixture': {
      const stage = Number(body.stage);
      const text = fixtureReply(d, inv, stage);
      return text ? (json(res, 200, { ok: true, text, label: 'FIXTURE: a deterministic sample reply written by the test author, not an external AI response.' }), true) : refuse('No fixture for this stage yet.');
    }
    case 'script': {
      if (d.locks.includes('/script')) return refuse('The script is locked.');
      const next = clone(d); next.script = { text: String(body.text ?? '').slice(0, LIMITS.script), revision: d.script.revision + 1, locked: false }; next.revision = d.revision + 1;
      swap(refreshStale(next), 'script edited');
      return done({ impacted: impacted(p.present) });
    }
    case 'outline': { // manual story, no external reply: "seq-id | goal" lines then "scene-id | purpose | seconds | location" lines
      const seqs = []; for (const raw of String(body.text ?? '').split('\n')) { const parts = raw.split('|').map((x) => x.trim()); if (parts.length === 2) seqs.push({ id: parts[0], goal: parts[1], scenes: [] }); else if (parts.length === 4 && seqs.length) seqs.at(-1).scenes.push({ id: parts[0], purpose: parts[1], seconds: Number(parts[2]), location: parts[3] }); }
      const reply = { schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 1, targetIds: [], dependencyDigest: '', proposals: [{ title: d.title, synopsis: d.synopsis ?? '', script: d.script.text || body.script || '', characters: [], beats: [], sequences: seqs }] };
      reply.dependencyDigest = (await import('./cf035-core.mjs')).depDigest(d, 1);
      const r = checkStageReply(d, inv, JSON.stringify(reply), { stage: 1 });
      if (!r.ok) return json(res, 200, { ok: false, diagnostics: r.diagnostics }), true;
      swap(r.next, 'stage 1 approved from a manual outline'); note(p, { kind: 'manual', stage: 1 });
      return done({ applied: true, preview: r.preview });
    }
    case 'edit': case 'edit/apply': {
      const r = applyEdit(d, { field: body.field, target: body.target, value: body.value, scope: body.scope });
      if (!r.ok) return refuse(r.reason);
      if (route === 'edit') return json(res, 200, { ok: true, changes: r.changes, impacted: r.impacted, shifted: r.shifted, seconds: r.seconds }), true;
      swap(r.next, `${body.field} ${body.target}`.slice(0, 120));
      return done({ applied: true, changes: r.changes, impacted: r.impacted, shifted: r.shifted });
    }
    case 'compile': {
      const r = await compileNative(d, inv);
      if (!r.ok) { delete meta(p).native; save(p); return json(res, 200, { ok: false, reasons: r.reasons, report: r.report ? { blocked: r.report.blockedShots, unique: r.report.uniqueRequirements } : undefined, state: view(p) }), true; }
      meta(p).native = { variants: r.variants, profile: r.variants ? `garden-${r.variants.yard}` : 'garden', film: r.film, name: r.name, revision: r.compiledRevision, seconds: r.seconds };
      return done({ compiled: r });
    }
    case 'export': {
      const nat = meta(p).native;
      if (!nat) return refuse('Compile the production first.');
      if (nat.revision !== d.revision) return refuse('The project changed after the last compile; compile again before exporting.');
      if (exporting.running) return refuse('An export is already running.');
      const tag = body.tag === '9x16' ? '9x16' : '16x9';
      exporting = { running: true, text: `Exporting ${tag} 1080p (several minutes)…`, project: p.name, tag, file: `/media/${nat.name}-${tag}.mp4` };
      const c = spawn('node', ['lessons/catalog/cf03-export.mjs', nat.name, `local/cf03/film/${nat.name}.direction.json`, tag], { cwd: process.cwd() });
      let log = ''; c.stdout.on('data', (b) => { log += b; }); c.stderr.on('data', (b) => { log += b; });
      c.on('close', (code) => { exporting = { ...exporting, running: false, ok: code === 0, text: code === 0 ? `Done: ${exporting.file}` : `Failed (exit ${code}). ${log.slice(-500)}` }; });
      return done();
    }
    case 'lock': { swap(lock(d, String(body.path ?? ''), body.on !== false), `${body.on === false ? 'unlock' : 'lock'} ${body.path}`); return done(); }
    case 'patch-prompt': {
      const scope = body.scope === 'shot' ? 'shot' : 'scene';
      if (!String(body.request ?? '').trim()) return refuse('Describe what should change.');
      const text = buildPatchPrompt(d, inv, { scope, target: String(body.target), request: body.request });
      note(p, { kind: 'patch-prompt', chars: text.length }); save(p);
      return json(res, 200, { ok: true, text, revision: d.revision }), true;
    }
    case 'patch-check': case 'patch-apply': {
      const r = checkPatchReply(d, body.text);
      if (!r.ok) return json(res, 200, { ok: false, diagnostics: r.diagnostics }), true;
      if (route === 'patch-check') return json(res, 200, { ok: true, changes: r.changes, impacted: r.impacted, seconds: r.seconds, rationale: r.rationale }), true;
      swap(r.next, 'scoped external patch'); note(p, { kind: 'patch-accepted' });
      return done({ applied: true, changes: r.changes });
    }
    case 'undo': { Object.assign(p, undo(p)); return done(); }
    case 'redo': { Object.assign(p, redo(p)); return done(); }
    case 'profile-draft': {
      const r = draftProfile(process.cwd(), { id: body.profileId, kind: body.kind, tags: body.tags ?? [], applies: body.applies ?? {}, params: body.params, note: body.note });
      return r.ok ? json(res, 200, { ok: true, profile: r.profile }) : refuse(r.reason), true;
    }
    case 'profile-evidence': { const r = attachEvidence(process.cwd(), body.profileId, Number(body.version), { kind: String(body.kind ?? 'note').slice(0, 30), text: String(body.text ?? '').slice(0, 300), files: (body.files ?? []).slice(0, 6).map((f) => String(f).slice(0, 120)) }); return r.ok ? json(res, 200, r) : refuse(r.reason), true; }
    case 'profile-review': { // Workshop V1: approval has one authority (Workshop review, server-side identity); Create may still reject or reopen a draft.
      if (body.state === 'approved') return refuse('Approve profiles in Workshop review (/workshop). Approvals made before Workshop V1 stay valid.');
      const r = reviewProfile(process.cwd(), body.profileId, Number(body.version), body.state, 'Create page (unverified)'); return r.ok ? json(res, 200, r) : refuse(r.reason), true; }
    case 'profile-pin': {
      const r = pinProfile(process.cwd(), d, { id: body.profileId, version: Number(body.version), sceneIds: Array.isArray(body.sceneIds) ? body.sceneIds : [] });
      if (!r.ok) return refuse(r.reason);
      if (body.preview) return json(res, 200, { ok: true, changes: r.changes, note: r.note }), true;
      swap(r.next, `profile ${body.profileId} v${body.version}`); return done({ changes: r.changes, note: r.note });
    }
    case 'profile-unpin': {
      const next = clone(d); delete next.profiles[body.profileId];
      for (const s of next.scenes) if (s.profile?.id === body.profileId) { delete s.profile; delete s.worldParams; }
      next.revision = d.revision + 1; swap(next, `profile ${body.profileId} removed (the look fields it set stay until you undo)`); return done();
    }
    default: return json(res, 404, { error: 'unknown endpoint' }), true;
  }
}
export { eligible, getProfile, allShots };

/** CF04 job API: start / status / cancel / file. Local authoring server only (127.0.0.1); the public player never calls it. */
async function handleC04(req, res, url, route, { json, send, readBody }) {
  if (req.method === 'GET' && route === 'status') {
    const id = url.searchParams.get('id'), j = jobFor(id ?? '');
    if (!j) return json(res, 200, { none: true }), true;
    const p = load(id);
    if (j.done && j.ok && j.previewFilm && !j.published) { // publish the preview into the review folder under a fixed name (native.html reads there)
      const base = j.previewFilm.split('\\').join('/'), name = `c04-${id}`.slice(0, 36), dir = ROOT('local/cf03/film');
      mkdirSync(dir, { recursive: true });
      for (const [a, b] of [['.json', `${name}-16x9.json`], ['.ves', `${name}-16x9.ves`], ['.manifest.json', `${name}-16x9.manifest.json`]]) copyFileSync(ROOT(`${base}${a}`), join(dir, b));
      j.published = true; j.previewName = `${name}-16x9`;
    }
    return json(res, 200, { ...j, current: p?.present.revision ?? null, stale: p ? p.present.revision !== j.revision : null }), true;
  }
  if (req.method === 'GET' && route === 'file') {
    const f = jobFile(url.searchParams.get('project'), url.searchParams.get('job'), url.searchParams.get('name'));
    if (!f) return send(res, 404, 'text/plain', 'no'), true;
    const size = statSync(f).size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    const a = m && m[1] ? Number(m[1]) : 0, b = m && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    res.writeHead(m ? 206 : 200, { 'Content-Type': f.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${b}/${size}` } : {}) });
    createReadStream(f, { start: a, end: b }).pipe(res); return true;
  }
  if (req.method !== 'POST') return json(res, 405, { error: 'GET or POST only' }), true;
  let body = {}; try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return json(res, 400, { error: 'bad json' }), true; }
  const p = load(body.id);
  if (!p) return json(res, 404, { error: 'unknown project' }), true;
  if (route === 'cancel') return json(res, 200, { ok: cancelJob(p.name) }), true;
  if (route === 'start') {
    const kind = ['export', 'clip'].includes(body.kind) ? body.kind : 'preview';
    if (body.revision !== undefined && Number(body.revision) !== p.present.revision) return json(res, 200, { ok: false, reasons: [`The project is at revision ${p.present.revision}, not ${body.revision}. Reload and try again.`] }), true;
    const r = startJob(p, kind, inventory(), body.clip, body.aspect === '9:16' ? '9:16' : '16:9');
    if (r.ok) bindLive(p.name, () => load(p.name)?.present.revision);
    return json(res, 200, r), true;
  }
  return json(res, 404, { error: 'unknown endpoint' }), true;
}
