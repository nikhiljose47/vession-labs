// Shared mount for the Intelligence panel: used by the Console (/intelligence) and the standalone Studio (/intelligence).
// One service, two entrypoints. LOCAL DEVELOPER MODE: no real authentication; the actor header is a convenience.
import { readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { IntelService } from '../../tools/build/dist/foundation/service.js';
import { FirebaseAuthProvider } from '../../tools/build/dist/foundation/auth.js';

import { hubData, readMedia, saveMedia, serveRender } from './intel-hub.mjs';
import { buildImprovement, typedOf, listProjects, profileConfig, readPins, resolveProfile, setPin } from './improve-hub.mjs';

const HERE = new URL('.', import.meta.url);
let service;
/** VESSION_INTEL_DIR opens another store (for example the labelled synthetic one); it must stay under <repo>/local, which is git-ignored. */
function storeDir(root) {
  const local = resolve(root, 'local'), dir = resolve(root, process.env.VESSION_INTEL_DIR || join('local', 'intelligence'));
  if (!dir.startsWith(local + sep)) throw new Error('VESSION_INTEL_DIR must be inside local/');
  return dir;
}
/** Returns true when the request was handled. ctx: { root, token, tokenHeader, send, fail, readBody, authorised }. */
export async function handleIntel(req, res, url, ctx) {
  const p = url.pathname;
  const pages = { '/intelligence': 'intelligence-hub.html', '/intelligence/studio': 'intelligence.html', '/intelligence/improve': 'improve.html' };
  if (req.method === 'GET' && pages[p]) {
    const html = readFileSync(new URL(pages[p], HERE), 'utf8').replace('__TOKEN__', ctx.token).replace('__HEADER__', ctx.tokenHeader);
    ctx.send(res, 200, html, 'text/html; charset=utf-8');
    return true;
  }
  if (req.method === 'GET' && (p === '/intelligence.js' || p === '/intelligence-hub.js' || p === '/intelligence-improve.js')) {
    ctx.send(res, 200, readFileSync(new URL(p.slice(1), HERE), 'utf8'), 'text/javascript; charset=utf-8');
    return true;
  }
  if (req.method === 'GET' && p.startsWith('/intelligence/render/')) return serveRender(req, res, p, ctx);
  if (!p.startsWith('/api/intel/')) return false;
  if (!ctx.authorised(req)) { ctx.fail(res, 403, 'missing or wrong token'); return true; }
  // VESSION_AUTH=firebase + FIREBASE_PROJECT_ID selects server-verified identity; otherwise local developer mode (refused when VESSION_ENV=production).
  service ??= new IntelService(storeDir(ctx.root), process.env.VESSION_AUTH === 'firebase' ? { auth: new FirebaseAuthProvider(String(process.env.FIREBASE_PROJECT_ID ?? '')), bootstrapOwnerEmail: process.env.VESSION_BOOTSTRAP_OWNER_EMAIL } : {});
  let body = {};
  if (req.method === 'POST') {
    try { body = JSON.parse((await ctx.readBody(req)) || '{}'); } catch { ctx.fail(res, 400, 'bad JSON'); return true; }
  }
  if (p === '/api/intel/hub' || p === '/api/intel/hub/media') {
    const who = await service.handleRequest('GET', '/status', url.searchParams, {}, req.headers); // answers with the verified or local-developer actor
    if (who.status !== 200 || !who.body.actor.roles.some((r) => r !== 'public')) { ctx.fail(res, 403, 'this identity has no role in the workspace'); return true; }
    try {
      if (p === '/api/intel/hub') ctx.send(res, 200, hubData(ctx.root));
      else if (req.method === 'POST') ctx.send(res, 200, saveMedia(storeDir(ctx.root), body, who.body.actor.id));
      else {
        const file = readMedia(storeDir(ctx.root), String(url.searchParams.get('id') ?? ''));
        if (file) ctx.send(res, 200, file.bytes, file.type); else ctx.fail(res, 404, 'not found');
      }
    } catch (e) { ctx.fail(res, 400, e.message); }
    return true;
  }
  if (p.startsWith('/api/intel/improve/')) {
    const who = await service.handleRequest('GET', '/status', url.searchParams, {}, req.headers);
    if (who.status !== 200 || !who.body.actor.roles.some((r) => r !== 'public')) { ctx.fail(res, 403, 'this identity has no role in the workspace'); return true; }
    try { ctx.send(res, 200, await improveRoute(p.slice('/api/intel/improve/'.length), req, url, body, who.body.actor, ctx)); } catch (e) { ctx.fail(res, 400, e.message); }
    return true;
  }
  const r = await service.handleRequest(req.method ?? 'GET', p.slice('/api/intel'.length), url.searchParams, body, req.headers);
  ctx.send(res, r.status, r.body);
  return true;
}

const call = async (req, method, path, body = {}, query = new URLSearchParams()) => {
  const r = await service.handleRequest(method, path, query, body, req.headers);
  if (r.status >= 400) throw new Error(r.body?.error ?? `request failed (${r.status})`);
  return r.body;
};
const declareRisk = (req, key, defectClass) => {
  const [application, consequence] = defectClass === 'factual' ? ['teaching-illustration', 'factual-claim'] : defectClass === 'physical' ? ['teaching-illustration', 'illustrative-teaching'] : ['decoration', 'cosmetic'];
  return call(req, 'POST', '/risk', { key, application, consequence });
};
/** F04F improvement dashboard: every write goes through the existing record, revise, review and approval API. */
async function improveRoute(name, req, url, body, actor, ctx) {
  const dir = storeDir(ctx.root), key = String(url.searchParams.get('key') ?? body.key ?? '');
  if (name === 'config' && req.method === 'GET') return { config: profileConfig(ctx.root), projects: listProjects(ctx.root), actor: actor.id };
  if (name === 'list' && req.method === 'GET') {
    const rows = (await call(req, 'GET', '/search')).rows.filter((r) => r.tags.includes('improvement') && r.tags.some((t) => t.startsWith('grp-')));
    const out = [];
    for (const r of rows) { const d = await call(req, 'GET', '/record', {}, new URLSearchParams({ key: r.key })); out.push({ ...r, body: d.record.body, revision: d.record.revision, recordId: d.record.recordId, audit: d.audit.slice(-6) }); }
    return { rows: out, pins: readPins(dir) };
  }
  if (name === 'resolve' && req.method === 'GET') {
    const group = String(url.searchParams.get('group') ?? ''), project = String(url.searchParams.get('project') ?? '');
    const rows = (await call(req, 'GET', '/search')).rows, bodies = {};
    const expired = new Set(), now = new Date().toISOString();
    for (const r of rows.filter((x) => x.tags.includes('improvement'))) {
      const d = await call(req, 'GET', '/record', {}, new URLSearchParams({ key: r.key }));
      bodies[r.key] = d.record.body;
      if (d.rights?.expiresAt && d.rights.expiresAt <= now) expired.add(r.key);
    }
    return resolveProfile(rows, readPins(dir), project, group, bodies, expired);
  }
  if (req.method !== 'POST') throw new Error('unknown improvement route');
  if (name === 'draft') { // save a versioned draft; submitting for review is a separate explicit step
    const built = buildImprovement(ctx.root, body, actor.id);
    if (built.errors.length) throw new Error(built.errors.join('; '));
    const d = await call(req, 'POST', '/draft', { record: built.record, submissionId: built.record.recordId });
    const version = (await call(req, 'POST', '/update', { key: d.key, patch: {}, expectedVersion: d.version, rights: { creator: actor.id, license: 'owner request', evidence: 'entered in the improvement dashboard', permittedUses: ['reference'], providers: [] } })).version;
    // The author must declare how the record would be used before a reviewer can assess risk; the reviewer still decides the level.
    await declareRisk(req, d.key, built.record.body.defectClass);
    return { key: d.key, version };
  }
  if (name === 'edit') { // edit a draft in place: typed values and request text only, re-validated
    const cur = (await call(req, 'GET', '/record', {}, new URLSearchParams({ key }))).record;
    const built = buildImprovement(ctx.root, { ...cur.body, ...body.fields, group: cur.body.group, scope: cur.body.scope, projectId: cur.body.projectId, scenes: body.fields?.scenes ?? cur.body.affectedScenes, typed: body.fields?.typed ?? typedOf(cur.body), symptom: body.fields?.symptom ?? cur.body.before }, actor.id);
    if (built.errors.length) throw new Error(built.errors.join('; '));
    return { version: (await call(req, 'POST', '/update', { key, patch: { body: built.record.body }, expectedVersion: Number(body.expectedVersion) })).version };
  }
  if (name === 'submit') {
    const cur = await call(req, 'GET', '/record', {}, new URLSearchParams({ key }));
    return await call(req, 'POST', '/transition', { key, to: 'submitted', reason: 'submitted from the improvement dashboard', expectedVersion: Number(cur.version ?? body.expectedVersion) });
  }
  if (name === 'rollback') { // restore an earlier revision's body as a NEW draft revision; it must be reviewed again. Earlier revisions stay immutable.
    const id = key.split('@')[0], to = String(body.toRevision), latest = String(body.fromKey);
    const old = await call(req, 'GET', '/record', {}, new URLSearchParams({ key: `${id}@${to}` }));
    const rev = await call(req, 'POST', '/revise', { key: latest, reason: `roll back to revision ${to}: ${String(body.reason ?? '').slice(0, 200)}` });
    const nk = `${id}@${rev.record?.revision ?? String(rev.key).split('@')[1]}`;
    const version = (await call(req, 'POST', '/update', { key: nk, patch: { body: { ...old.record.body, rolledBackTo: Number(to) } }, expectedVersion: rev.version })).version;
    await declareRisk(req, nk, old.record.body.defectClass);
    return { key: nk, version };
  }
  if (name === 'pin') { // project opts into one approved revision, or unpins (null). Only approved or published records can be newly pinned.
    const project = String(body.project ?? ''), group = String(body.group ?? '');
    if (!listProjects(ctx.root).some((x) => x.id === project)) throw new Error('unknown project');
    if (body.key) {
      const d = await call(req, 'GET', '/record', {}, new URLSearchParams({ key: String(body.key) }));
      if (!['approved', 'published'].includes(d.record.reviewState)) throw new Error('only an approved or published revision can be pinned');
      if (d.rights?.expiresAt && d.rights.expiresAt <= new Date().toISOString()) throw new Error('its rights have expired');
      if (d.record.body.group !== group || d.record.body.scope !== 'reusable') throw new Error('that record is not a reusable profile for this group');
    }
    return setPin(dir, project, group, body.key ? String(body.key) : null, actor.id, body.reason);
  }
  throw new Error('unknown improvement route');
}
