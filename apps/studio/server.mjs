#!/usr/bin/env node
/**
 * Vession Studio server (spec 07 section 3): a localhost-only review tool.
 *
 * Binds the loopback interface only, refuses requests whose Host header is not loopback (so a
 * DNS-rebinding page cannot reach it), and requires a per-run secret token on every request that
 * changes anything. It serves a fixed allowlist of files, never a directory, and writes only under
 * local/. It holds no model credential and makes no outbound request.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../packages/authoring/dist/index.js';

const ROOT = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.VESSION_STUDIO_PORT ?? 4174);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  process.stderr.write('VESSION_STUDIO_PORT must be an integer between 1024 and 65535.\n');
  process.exit(2);
}
const TOKEN = randomBytes(24).toString('hex');
const MAX_BODY = 11_000_000;
const NAME_RE = /^(fixtures|examples|local)\/[A-Za-z0-9][A-Za-z0-9_.-]{0,100}\.json$/;
const SOURCE_DIRS = { fixtures: 'lessons/fixtures', examples: 'lessons/examples', local: 'local/lessons' };
const CATEGORIES = ['correctness', 'pedagogy', 'pacing', 'visual-layout', 'accessibility', 'interaction', 'audio-sync', 'data-size', 'performance', 'bug-security', 'reusable-capability'];
const SEVERITIES = ['blocker', 'major', 'minor', 'enhancement'];
const MIME = { '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.map': 'application/json; charset=utf-8' };

const indexHtml = readFileSync(join(ROOT, 'apps/studio/index.html'), 'utf8');
// The import map is inline, so the CSP admits exactly that script by hash and nothing else inline.
const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? '';
const CSP = [
  "default-src 'none'", `script-src 'self' 'sha256-${createHash('sha256').update(importMap).digest('base64')}'`,
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
  const data = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, ...extra });
  res.end(data);
};
const fail = (res, status, message) => send(res, status, { error: message });

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const authorised = (req) => {
  const given = Buffer.from(String(req.headers['x-studio-token'] ?? ''));
  const want = Buffer.from(TOKEN);
  return given.length === want.length && timingSafeEqual(given, want);
};

function sourcePath(name) {
  if (!NAME_RE.test(name)) return null;
  const [dir, file] = name.split('/');
  return join(ROOT, SOURCE_DIRS[dir], file);
}

function listSources() {
  const out = [];
  for (const [dir, rel] of Object.entries(SOURCE_DIRS)) {
    const abs = join(ROOT, rel);
    if (!existsSync(abs)) continue;
    for (const file of readdirSync(abs).sort()) {
      if (NAME_RE.test(`${dir}/${file}`) && statSync(join(abs, file)).isFile()) out.push(`${dir}/${file}`);
    }
  }
  return out;
}

const historyDir = (name) => join(ROOT, 'local/lessons/.history', name.split('/')[1]);

/** Read feedback.jsonl and events.jsonl, merge into one list with per-item event history. Read-only. */
function listFeedback() {
  const file = join(ROOT, 'local/feedback/feedback.jsonl');
  const eventsFile = join(ROOT, 'local/feedback/events.jsonl');
  const items = [];
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { items.push({ ...JSON.parse(line), events: [] }); } catch { /* skip malformed */ }
    }
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  if (existsSync(eventsFile)) {
    for (const line of readFileSync(eventsFile, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      const target = byId.get(event.feedbackId);
      if (target) target.events.push(event);
    }
  }
  for (const item of items) {
    const last = item.events[item.events.length - 1];
    item.state = last ? last.to : (item.status ?? 'open');
  }
  return items;
}

const RUN_ID_RE = /^[0-9]{8}-[0-9]{6}-[a-z]+$/;
const IMPROVE_ID_RE = /^[0-9]{8}-[0-9]{6}-improve$/;
function listImproveRuns() {
  const dir = join(ROOT, 'reports');
  if (!existsSync(dir)) return [];
  const runs = [];
  for (const name of readdirSync(dir).sort().reverse()) {
    if (!IMPROVE_ID_RE.test(name)) continue;
    const reportPath = join(dir, name, 'report.json');
    if (!existsSync(reportPath)) continue;
    try {
      const data = JSON.parse(readFileSync(reportPath, 'utf8'));
      runs.push({ runId: data.runId ?? name, lessonId: data.lessonId ?? '', decision: data.decision ?? '', commands: data.commands ?? [] });
    } catch { /* skip */ }
    if (runs.length >= 50) break;
  }
  return runs;
}
const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}\n… (truncated)` : text);
function readImproveRun(runId) {
  if (!RUN_ID_RE.test(runId) || !IMPROVE_ID_RE.test(runId)) return null;
  const base = join(ROOT, 'reports', runId);
  const reportPath = join(base, 'report.json');
  if (!existsSync(reportPath)) return null;
  let report;
  try { report = JSON.parse(readFileSync(reportPath, 'utf8')); } catch { return null; }
  const plan = existsSync(join(base, 'plan.md')) ? clip(readFileSync(join(base, 'plan.md'), 'utf8'), 20_000) : '';
  const diff = existsSync(join(base, 'diff.txt')) ? clip(readFileSync(join(base, 'diff.txt'), 'utf8'), 20_000) : '';
  return { report, plan, diff };
}

function allowedStatic(pathname) {
  if (pathname === '/node_modules/katex/dist/katex.mjs') return pathname.slice(1);
  if (pathname === '/' || pathname === '/apps/studio/index.html') return null; // served with the token
  if (pathname === '/apps/studio/studio.js') return pathname.slice(1);
  const match = /^\/packages\/(protocol|codec|runtime|player)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.exec(pathname);
  return match ? pathname.slice(1) : null;
}

function runtimeVersion() {
  try { return JSON.parse(readFileSync(join(ROOT, 'packages/runtime/package.json'), 'utf8')).version; } catch { return 'unknown'; }
}

const short = (value, max) => (typeof value === 'string' && value.trim() !== '' && value.length <= max ? value : null);

const INPUT_TYPES = ['mouse', 'touch', 'stylus', 'keyboard', 'other'];

/** Optional interaction details for an `interaction` record; null means present but invalid. */
function interactionFeedback(input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const id = input.interactionId === null || input.interactionId === undefined ? null : input.interactionId;
  if (id !== null && !(Number.isSafeInteger(id) && id >= 1)) return null;
  const out = {
    interactionId: id, inputType: INPUT_TYPES.includes(input.inputType) ? input.inputType : null,
    reportedFailure: short(input.reportedFailure, 2000), expectedBehavior: short(input.expectedBehavior, 2000),
    learningImpact: short(input.learningImpact, 2000),
  };
  return Object.entries(out).some(([key, value]) => value === null && key !== 'interactionId') ? null : out;
}

/** Validate and append one feedback record (spec 07 section 4). Raw notes stay under local/. */
function recordFeedback(input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { error: 'feedback must be an object' };
  const record = {
    lessonId: short(input.lessonId, 100), lessonRevision: Number.isSafeInteger(input.lessonRevision) && input.lessonRevision > 0 ? input.lessonRevision : null,
    scene: short(input.scene, 100), tick: Number.isSafeInteger(input.tick) && input.tick >= 0 && input.tick <= 9000 ? input.tick : null,
    object: input.object === null ? null : short(input.object, 100), device: short(input.device, 40),
    category: CATEGORIES.includes(input.category) ? input.category : null, severity: SEVERITIES.includes(input.severity) ? input.severity : null,
    observed: short(input.observed, 2000), expected: short(input.expected, 2000),
  };
  const interaction = input.interaction === undefined ? undefined : interactionFeedback(input.interaction);
  if (interaction === null) return { error: 'interaction details are invalid' };
  const missing = Object.entries(record).filter(([key, value]) => value === null && key !== 'object').map(([key]) => key);
  if (input.object === undefined) missing.push('object');
  if (missing.length > 0) return { error: `missing or invalid: ${missing.join(', ')}` };
  const dir = join(ROOT, 'local/feedback');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'feedback.jsonl');
  const count = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0;
  const full = { id: `feedback-${String(count + 1).padStart(3, '0')}`, ...record, runtimeVersion: runtimeVersion(), evidence: [], status: 'open', ...(interaction ? { interaction } : {}) };
  appendFileSync(file, `${JSON.stringify(full)}\n`); // append-only; history is never rewritten
  return { record: full };
}

const server = createServer(async (req, res) => {
  const hostOk = new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(String(req.headers.host ?? ''));
  if (!hostOk) return fail(res, 403, 'forbidden host');
  let url;
  try { url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`); } catch { return fail(res, 400, 'bad request'); }
  const pathname = url.pathname;
  const mutating = req.method === 'POST' || req.method === 'PUT';

  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/' || pathname === '/apps/studio/index.html') {
        return send(res, 200, indexHtml.replace('__STUDIO_TOKEN__', TOKEN), MIME['.html']);
      }
      if (pathname === '/api/sources') return send(res, 200, { names: listSources() });
      if (pathname === '/api/source') {
        const path = sourcePath(url.searchParams.get('name') ?? '');
        if (!path || !existsSync(path)) return fail(res, 404, 'unknown source');
        return send(res, 200, { text: readFileSync(path, 'utf8') });
      }
      if (pathname === '/api/history') {
        const name = url.searchParams.get('name') ?? '';
        if (!sourcePath(name)) return fail(res, 404, 'unknown source');
        const dir = historyDir(name);
        return send(res, 200, { entries: existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse() : [] });
      }
      if (pathname === '/api/history-entry') {
        const name = url.searchParams.get('name') ?? '';
        const entry = url.searchParams.get('entry') ?? '';
        if (!sourcePath(name) || !/^[0-9TZ.-]+\.json$/.test(entry)) return fail(res, 404, 'unknown revision');
        const path = join(historyDir(name), entry);
        return existsSync(path) ? send(res, 200, { text: readFileSync(path, 'utf8') }) : fail(res, 404, 'unknown revision');
      }
      if (pathname === '/api/session') return send(res, 200, { runtimeVersion: runtimeVersion() });
      if (pathname === '/api/feedback-list') return send(res, 200, { items: listFeedback() });
      if (pathname === '/api/improve-runs') return send(res, 200, { runs: listImproveRuns() });
      if (pathname === '/api/improve-run') {
        const runId = url.searchParams.get('id') ?? '';
        const run = readImproveRun(runId);
        return run ? send(res, 200, run) : fail(res, 404, 'unknown run');
      }
      const relativePath = allowedStatic(pathname);
      if (!relativePath) return fail(res, 404, 'not found');
      const actual = realpathSync(resolve(ROOT, relativePath));
      const rel = relative(ROOT, actual);
      if (rel === '..' || rel.startsWith(`..${sep}`) || !statSync(actual).isFile()) return fail(res, 404, 'not found');
      res.writeHead(200, { 'Content-Type': MIME[extname(actual)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP });
      return req.method === 'HEAD' ? res.end() : createReadStream(actual).pipe(res);
    }

    if (!mutating) return fail(res, 405, 'method not allowed');
    if (!authorised(req)) return fail(res, 403, 'missing or wrong studio token');
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return fail(res, 415, 'JSON required');
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return fail(res, 400, 'invalid JSON body'); }

    if (req.method === 'POST' && pathname === '/api/compile') {
      if (typeof body?.text !== 'string') return fail(res, 400, 'text required');
      const result = compile(body.text);
      // Local only: base64 keeps the response one JSON document. Production never does this.
      return send(res, 200, { diagnostics: result.diagnostics, stats: result.stats, ves: result.bytes ? Buffer.from(result.bytes).toString('base64') : null });
    }
    if (req.method === 'PUT' && pathname === '/api/source') {
      const name = String(body?.name ?? '');
      if (!name.startsWith('local/')) return fail(res, 403, 'only local/ sources can be saved; use Save as');
      const path = sourcePath(name);
      if (!path || typeof body?.text !== 'string') return fail(res, 400, 'name and text required');
      try { JSON.parse(body.text); } catch { return fail(res, 400, 'the source is not valid JSON; fix it before saving'); }
      mkdirSync(join(ROOT, SOURCE_DIRS.local), { recursive: true });
      if (existsSync(path) && readFileSync(path, 'utf8') !== body.text) {
        mkdirSync(historyDir(name), { recursive: true });
        // The previous version is kept before it is replaced, so no save loses work.
        writeFileSync(join(historyDir(name), `${new Date().toISOString().replace(/[:]/g, '')}.json`), readFileSync(path));
      }
      const temporary = `${path}.tmp`;
      writeFileSync(temporary, body.text);
      renameSync(temporary, path);
      return send(res, 200, { saved: name });
    }
    if (req.method === 'POST' && pathname === '/api/feedback') {
      const result = recordFeedback(body);
      return result.error ? fail(res, 400, result.error) : send(res, 200, result.record);
    }
    return fail(res, 404, 'not found');
  } catch {
    return fail(res, 500, 'internal error');
  }
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Vession Studio: http://127.0.0.1:${port}/\nLocal only. Press Ctrl+C to stop.\n`);
});
