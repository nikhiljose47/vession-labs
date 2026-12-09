// Shared mount for the Intelligence panel: used by the Console (/intelligence) and the standalone Studio (/intelligence).
// One service, two entrypoints. LOCAL DEVELOPER MODE: no real authentication; the actor header is a convenience.
import { readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { IntelService } from '../../tools/build/dist/foundation/service.js';
import { FirebaseAuthProvider } from '../../tools/build/dist/foundation/auth.js';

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
  if (req.method === 'GET' && p === '/intelligence') {
    const html = readFileSync(new URL('intelligence.html', HERE), 'utf8').replace('__TOKEN__', ctx.token).replace('__HEADER__', ctx.tokenHeader);
    ctx.send(res, 200, html, 'text/html; charset=utf-8');
    return true;
  }
  if (req.method === 'GET' && p === '/intelligence.js') {
    ctx.send(res, 200, readFileSync(new URL('intelligence.js', HERE), 'utf8'), 'text/javascript; charset=utf-8');
    return true;
  }
  if (!p.startsWith('/api/intel/')) return false;
  if (!ctx.authorised(req)) { ctx.fail(res, 403, 'missing or wrong token'); return true; }
  // VESSION_AUTH=firebase + FIREBASE_PROJECT_ID selects server-verified identity; otherwise local developer mode (refused when VESSION_ENV=production).
  service ??= new IntelService(storeDir(ctx.root), process.env.VESSION_AUTH === 'firebase' ? { auth: new FirebaseAuthProvider(String(process.env.FIREBASE_PROJECT_ID ?? '')), bootstrapOwnerEmail: process.env.VESSION_BOOTSTRAP_OWNER_EMAIL } : {});
  let body = {};
  if (req.method === 'POST') {
    try { body = JSON.parse((await ctx.readBody(req)) || '{}'); } catch { ctx.fail(res, 400, 'bad JSON'); return true; }
  }
  const r = await service.handleRequest(req.method ?? 'GET', p.slice('/api/intel'.length), url.searchParams, body, req.headers);
  ctx.send(res, r.status, r.body);
  return true;
}
