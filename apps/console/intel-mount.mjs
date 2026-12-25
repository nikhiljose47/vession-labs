// Shared mount for the Intelligence panel: used by the Console (/intelligence) and the standalone Studio (/intelligence).
// One service, two entrypoints. LOCAL DEVELOPER MODE: no real authentication; the actor header is a convenience.
import { readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { IntelService } from '../../tools/build/dist/foundation/service.js';
import { FirebaseAuthProvider } from '../../tools/build/dist/foundation/auth.js';

import { hubData, readMedia, saveMedia, serveRender } from './intel-hub.mjs';
import { makeWorkshopRoute } from './workshop.mjs';

const HERE = new URL('.', import.meta.url);
let service, workshopRoute;
const PREVIEW_FILE = /^\/workshop\/preview\/([a-f0-9]{16})\/(before|after)\.(mp4|png)$/;
/** VESSION_INTEL_DIR opens another store (for example the labelled synthetic one); it must stay under <repo>/local, which is git-ignored. */
function storeDir(root) {
  const local = resolve(root, 'local'), dir = resolve(root, process.env.VESSION_INTEL_DIR || join('local', 'intelligence'));
  if (!dir.startsWith(local + sep)) throw new Error('VESSION_INTEL_DIR must be inside local/');
  return dir;
}
function openService(root) {
  return new IntelService(storeDir(root), process.env.VESSION_AUTH === 'firebase' ? { auth: new FirebaseAuthProvider(String(process.env.FIREBASE_PROJECT_ID ?? '')), bootstrapOwnerEmail: process.env.VESSION_BOOTSTRAP_OWNER_EMAIL } : {});
}
/**
 * Create's READ-ONLY view of approved intelligence. It reuses the one IntelService and the caller's own identity headers (the same x-dev-actor or
 * bearer token the workspace uses), asks only the existing /ground route (purpose local-generation, approved and cleared records only) and returns a
 * short summary. It never lists drafts, never writes a record, never approves, and an identity with no workspace role simply gets nothing.
 */
export async function approvedForCreate(root, headers, { text, mode = 'auto' }) {
  service ??= openService(root);
  const r = await service.handleRequest('POST', '/ground', new URLSearchParams(), { text: String(text ?? '').slice(0, 1500), mode, purpose: 'local-generation' }, headers ?? {});
  if (r.status === 403) return { available: false, reason: 'This identity has no role in the workspace, so approved intelligence is not used.' };
  if (r.status !== 200) return { available: false, reason: `Approved intelligence could not be read (${r.status}).` };
  const g = r.body, items = (g.items ?? []).slice(0, 8).map((i) => ({ id: String(i.recordId ?? i.key ?? i.id ?? '').slice(0, 60), name: String(i.name ?? '').slice(0, 80), kind: String(i.kind ?? '').slice(0, 20), why: String(i.reason ?? i.why ?? '').slice(0, 120) }));
  return { available: true, decision: g.decision, reason: String(g.reason ?? '').slice(0, 200), records: items, facts: (g.grounding?.facts ?? []).slice(0, 8).map((x) => String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 200)), approximations: (g.grounding?.approximations ?? []).slice(0, 6).map((x) => String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 160)) };
}
/** Returns true when the request was handled. ctx: { root, token, tokenHeader, send, fail, readBody, authorised }. */
export async function handleIntel(req, res, url, ctx) {
  const p = url.pathname;
  // Workshop V1 retired the hub and the improvement dashboard as employee pages; old links land in Workshop with their context.
  if (req.method === 'GET' && (p === '/intelligence' || p === '/intelligence/improve')) {
    const qs = new URLSearchParams(url.search), comp = qs.get('cat') ?? qs.get('category');
    const to = comp && /^[a-z0-9-]{1,40}$/.test(comp) ? `/workshop?component=${comp}` : `/workshop${url.search}`;
    res.writeHead(302, { Location: to }); res.end();
    return true;
  }
  if (req.method === 'GET' && PREVIEW_FILE.test(p)) { // preview media: fixed names under the store's previews folder only
    const [, id, tag, ext] = PREVIEW_FILE.exec(p), file = join(storeDir(ctx.root), 'previews', id, `${tag}.${ext}`);
    try { ctx.send(res, 200, readFileSync(file), ext === 'mp4' ? 'video/mp4' : 'image/png'); } catch { ctx.fail(res, 404, 'not found'); }
    return true;
  }
  const pages = { '/workshop': 'workshop.html', '/intelligence/studio': 'intelligence.html' };
  if (req.method === 'GET' && pages[p]) {
    // The import map is the Console page's own text, so the page CSP hash (computed from it) allows it; 3D previews need it for 'three'.
    const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(readFileSync(new URL('index.html', HERE), 'utf8'))?.[1] ?? '{}';
    const html = readFileSync(new URL(pages[p], HERE), 'utf8').replace('/*__THEME__*/', () => readFileSync(new URL('../site/theme.css', HERE), 'utf8')).replace('__IMPORTMAP__', () => importMap).replace('__TOKEN__', ctx.token).replace('__HEADER__', ctx.tokenHeader);
    ctx.send(res, 200, html, 'text/html; charset=utf-8');
    return true;
  }
  if (req.method === 'GET' && (p === '/intelligence.js' || p === '/workshop.js')) {
    ctx.send(res, 200, readFileSync(new URL(p.slice(1), HERE), 'utf8'), 'text/javascript; charset=utf-8');
    return true;
  }
  if (req.method === 'GET' && p.startsWith('/intelligence/render/')) return serveRender(req, res, p, ctx);
  if (!p.startsWith('/api/intel/')) return false;
  if (!ctx.authorised(req)) { ctx.fail(res, 403, 'missing or wrong token'); return true; }
  // VESSION_AUTH=firebase + FIREBASE_PROJECT_ID selects server-verified identity; otherwise local developer mode (refused when VESSION_ENV=production).
  service ??= openService(ctx.root);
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
  if (p.startsWith('/api/intel/workshop/')) {
    const name = p.slice('/api/intel/workshop/'.length);
    const who = await service.handleRequest('GET', '/status', url.searchParams, {}, req.headers); // role from the verified identity or the server roster, never the body
    if (who.status !== 200) { ctx.fail(res, who.status, who.body?.error ?? 'identity check failed'); return true; }
    if (name !== 'me' && !who.body.actor.roles.some((r) => r !== 'public')) { ctx.fail(res, 403, 'this identity has no role in the workspace'); return true; }
    try { ctx.send(res, 200, await (workshopRoute ??= makeWorkshopRoute(service))(name, req, url, body, who.body.actor, { root: ctx.root, dir: storeDir(ctx.root), mode: who.body.mode })); } catch (e) { ctx.fail(res, e.status ?? 400, e.message); }
    return true;
  }
  const r = await service.handleRequest(req.method ?? 'GET', p.slice('/api/intel'.length), url.searchParams, body, req.headers);
  ctx.send(res, r.status, r.body);
  return true;
}
