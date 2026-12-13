// Directed Create (the four-stage story production, CF03.5/CF04) mounted in the Console at /create/directed.
// One page, one project store: the production code in lessons/catalog is reused unchanged; only the page gets the Console token.
// Every /api/c35 and /api/c04 call needs the Console token (header). The one exception is GET /api/c04/file, a read-only
// download of a finished MP4 by hashed job name, which also accepts ?token= because a link cannot send a header.
import { createHash } from 'node:crypto';
import { timingSafeEqual } from 'node:crypto';
import { createPage } from '../../lessons/catalog/cf035-page.mjs';

let create;
const sameToken = (given, want) => { const a = Buffer.from(String(given ?? '')), b = Buffer.from(String(want)); return a.length === b.length && timingSafeEqual(a, b); };
/** Returns true when the request was handled. ctx: { token, authorised, send, fail, readBody }. */
export async function handleDirected(req, res, url, ctx) {
  const p = url.pathname;
  if (req.method === 'GET' && (p === '/create/directed' || p === '/create/directed/')) {
    const html = createPage({ token: ctx.token, embedded: true });
    const script = /<script type="module">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    const csp = ["default-src 'none'", `script-src 'self' 'sha256-${createHash('sha256').update(script).digest('base64')}'`, "style-src 'unsafe-inline'", "connect-src 'self'", "img-src 'self' data:", "media-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': csp });
    res.end(html);
    return true;
  }
  if (!(p.startsWith('/api/c35/') || p.startsWith('/api/c04/'))) return false;
  const download = req.method === 'GET' && p === '/api/c04/file' && sameToken(url.searchParams.get('token'), ctx.token);
  if (!download && !ctx.authorised(req)) { ctx.fail(res, 403, 'missing or wrong console token'); return true; }
  create ??= (await import('../../lessons/catalog/cf035-create.mjs')).handleCreate;
  const send = (r, code, type, body) => { r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); r.end(body); };
  const json = (r, code, v) => send(r, code, 'application/json', JSON.stringify(v));
  return create(req, res, url, { json, send, readBody: ctx.readBody });
}
