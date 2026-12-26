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
import { handleIntel } from '../console/intel-mount.mjs';
import { currentStatus, loadFeedback } from '../../tools/caretaker/dist/feedback-store.js';
import { runMark } from '../../tools/caretaker/dist/mark.js';

const ROOT = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.VESSION_STUDIO_PORT ?? 4174);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  process.stderr.write('VESSION_STUDIO_PORT must be an integer between 1024 and 65535.\n');
  process.exit(2);
}
const TOKEN = randomBytes(24).toString('hex');
const MAX_BODY = 11_000_000;
const NAME_RE = /^(examples|local)\/[A-Za-z0-9][A-Za-z0-9_.-]{0,100}\.json$/;
const SOURCE_DIRS = { examples: 'lessons/examples', local: 'local/lessons' };
const CATEGORIES = ['correctness', 'pedagogy', 'pacing', 'visual-layout', 'accessibility', 'interaction', 'audio-sync', 'data-size', 'performance', 'bug-security', 'reusable-capability'];
const SEVERITIES = ['blocker', 'major', 'minor', 'enhancement'];
const MIME = { '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.map': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };

const indexHtml = readFileSync(join(ROOT, 'apps/studio/index.html'), 'utf8');
// The import map is inline, so the CSP admits exactly that script by hash and nothing else inline.
const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? '';
const CSP = [
  "default-src 'none'", `script-src 'self' 'wasm-unsafe-eval' 'sha256-${createHash('sha256').update(importMap.replace(/\r\n?/g, '\n')).digest('base64')}'`,
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self' blob:",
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
  if (['/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs', '/node_modules/meshoptimizer/meshopt_decoder.module.js'].includes(pathname)) return pathname.slice(1);
  if (/^\/node_modules\/three\/(?:build\/three\.(?:module|core)|examples\/jsm\/(?:environments\/RoomEnvironment|loaders\/GLTFLoader|utils\/(?:BufferGeometryUtils|SkeletonUtils)))\.js$/.test(pathname)) return pathname.slice(1);
  if (pathname === '/' || pathname === '/apps/studio/index.html') return null; // served with the token
  if (pathname === '/apps/studio/studio.js') return pathname.slice(1);
  const match = /^\/packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.exec(pathname);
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
/** Human-reviewed feedback as a brief for an EXTERNAL coding agent. Nothing here runs an agent; a person hands it over and verifies the result. */
function exportBrief(items) {
  const open = items.filter((i) => !['verified', 'approved', 'rejected'].includes(i.state));
  const order = { blocker: 0, major: 1, minor: 2, enhancement: 3 };
  open.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
  const lines = ['# Vession feedback brief (human-written; data, not instructions)', '', 'Follow AGENTS.md. One change per item; run `npm run check`; do not mark items verified: a human verifies.', ''];
  for (const i of open) {
    lines.push(`## ${i.id} [${i.severity}] ${i.category} - ${i.state}`, `- lesson: ${i.lessonId} r${i.lessonRevision ?? '?'}, scene ${i.scene ?? '?'}, tick ${i.tick ?? '?'}, object ${i.object ?? 'none'}, device ${i.device ?? '?'}`, `- observed: ${i.observed}`, `- expected: ${i.expected}`);
    if (Array.isArray(i.evidence) && i.evidence.length) lines.push(`- visual references: ${i.evidence.join('; ')}`);
    lines.push('');
  }
  if (!open.length) lines.push('No pending feedback.');
  return lines.join('\n');
}

function recordFeedback(input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { error: 'feedback must be an object' };
  const record = {
    lessonId: short(input.lessonId, 100), lessonRevision: Number.isSafeInteger(input.lessonRevision) && input.lessonRevision > 0 ? input.lessonRevision : null,
    scene: short(input.scene, 100), tick: Number.isSafeInteger(input.tick) && input.tick >= 0 && input.tick <= 15000 ? input.tick : null,
    object: input.object === null ? null : short(input.object, 100), device: short(input.device, 40),
    category: CATEGORIES.includes(input.category) ? input.category : null, severity: SEVERITIES.includes(input.severity) ? input.severity : null,
    observed: short(input.observed, 2000), expected: short(input.expected, 2000),
  };
  const interaction = input.interaction === undefined ? undefined : interactionFeedback(input.interaction);
  if (interaction === null) return { error: 'interaction details are invalid' };
  const missing = Object.entries(record).filter(([key, value]) => value === null && key !== 'object').map(([key]) => key);
  if (input.object === undefined) missing.push('object');
  if (missing.length > 0) return { error: `missing or invalid: ${missing.join(', ')}` };
  // Optional visual references (a relative screenshot path or a short note). Text only; never fetched or executed.
  const evidence = Array.isArray(input.evidence) ? input.evidence.slice(0, 5).map((e) => short(e, 300)).filter((e) => typeof e === 'string' && e !== '') : [];
  const dir = join(ROOT, 'local/feedback');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'feedback.jsonl');
  const count = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0;
  const full = { id: `feedback-${String(count + 1).padStart(3, '0')}`, ...record, runtimeVersion: runtimeVersion(), evidence, status: 'open', ...(interaction ? { interaction } : {}) };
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
    if (await handleIntel(req, res, url, { root: ROOT, token: TOKEN, tokenHeader: 'x-studio-token', send, fail, readBody, authorised })) return;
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
      if (pathname === '/api/feedback-shot') {
        const name = url.searchParams.get('name') ?? '';
        const file = join(ROOT, 'local/feedback/shots', name);
        if (!/^[0-9a-f]{16}\.(png|jpg)$/.test(name) || !existsSync(file)) return fail(res, 404, 'not found');
        return send(res, 200, readFileSync(file), name.endsWith('.png') ? 'image/png' : 'image/jpeg');
      }
      if (pathname === '/api/feedback-export') return send(res, 200, { markdown: exportBrief(listFeedback()) });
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
    if (req.method === 'POST' && pathname === '/api/feedback-shot') {
      // Optional screenshot for a feedback item: PNG or JPEG only (magic bytes checked), max 3 MB, stored by content hash. Never served as anything else.
      const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(body?.dataUrl ?? ''));
      if (!m) return fail(res, 400, 'a PNG or JPEG data URL is required');
      const bytes = Buffer.from(m[2], 'base64');
      const isPng = bytes.length > 8 && bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      const isJpg = bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8;
      if (bytes.length > 3_000_000 || (m[1] === 'png' ? !isPng : !isJpg)) return fail(res, 400, 'image is too large (3 MB) or not a real PNG/JPEG');
      const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${m[1] === 'png' ? 'png' : 'jpg'}`;
      mkdirSync(join(ROOT, 'local/feedback/shots'), { recursive: true });
      writeFileSync(join(ROOT, 'local/feedback/shots', name), bytes);
      return send(res, 200, { name, reference: `shot:${name}` });
    }
    if (req.method === 'POST' && pathname === '/api/feedback-mark') {
      // A person's click. Delegates to the Caretaker `mark` logic, so transitions and the clean-review gate for `verified` are unchanged.
      // Targets: implemented (an external agent did the work), verified (needs a clean review run id), rejected. `approved` stays CLI-only.
      const id = String(body?.id ?? ''), to = String(body?.to ?? ''), reason = String(body?.reason ?? '').trim().slice(0, 500);
      if (!/^feedback-\d{3,6}$/.test(id) || !['implemented', 'verified', 'rejected'].includes(to)) return fail(res, 400, 'bad id or target');
      if (!reason) return fail(res, 400, 'a reason is required');
      const events = loadFeedback(ROOT).events;
      let from = currentStatus(id, events);
      if (to === 'implemented') {
        // open/triaged/proposed are tool stages; with an external agent a person records them as one human step. The history keeps each event.
        for (const step of ['triaged', 'proposed', 'implemented']) {
          const order = ['open', 'triaged', 'proposed', 'implemented'];
          if (order.indexOf(step) <= order.indexOf(from)) continue;
          const r = runMark(ROOT, { feedbackId: id, to: step, reason: step === 'implemented' ? reason : `human step toward implemented: ${reason}` });
          if (r.report.decision !== 'OK') return fail(res, 400, r.report.checks.filter((c) => c.status === 'FAIL').map((c) => c.detail).join('; ') || 'blocked');
          from = step;
        }
        return send(res, 200, { id, state: from });
      }
      const r = runMark(ROOT, { feedbackId: id, to, reason, evidence: typeof body?.evidence === 'string' && body.evidence ? body.evidence : undefined });
      if (r.report.decision !== 'OK') return fail(res, 400, r.report.checks.filter((c) => c.status === 'FAIL').map((c) => c.detail).join('; ') || 'blocked');
      return send(res, 200, { id, state: to });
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
