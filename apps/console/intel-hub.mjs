// Server side of the Intelligence workspace: capability cards from tracked data, local renders, and private contributor media.
// Records, review and approval stay in IntelService; nothing here approves, publishes or sends anything.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MEDIA = { png: 'image/png', jpg: 'image/jpeg', mp4: 'video/mp4', webm: 'video/webm' };
const MAX_MEDIA = 8_000_000;
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const categories = (root) => json(join(root, 'knowledge/capability-categories.json')).categories;

const historyCache = new Map();
/** The last commits that touched a category's source files: real previous improvements and their dates. */
function history(root, files) {
  if (!files.length) return [];
  const key = files.join('|');
  if (!historyCache.has(key)) {
    let rows = [];
    try {
      rows = execFileSync('git', ['log', '-5', '--format=%h%x09%cs%x09%s', '--', ...files], { cwd: root, encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] })
        .split('\n').filter(Boolean).map((l) => { const [commit, date, ...s] = l.split('\t'); return { commit, date, subject: s.join(' ') }; });
    } catch { /* no git: the card says no date recorded */ }
    historyCache.set(key, rows);
  }
  return historyCache.get(key);
}

export function hubData(root) {
  const registry = json(join(root, 'knowledge/interaction-capabilities.json'));
  return {
    categories: categories(root).map((c) => {
      const entries = (c.registry ?? []).flatMap((name) => (registry[name] ? [{ name, status: registry[name].status ?? 'IMPLEMENTED', tested: String(registry[name].tested ?? ''), limits: String(registry[name].limits ?? '') }] : []));
      const maturity = !(c.can ?? []).length ? 'Not started'
        : entries.some((e) => /experimental/i.test(e.tested)) || (c.can ?? []).some((t) => /experimental/i.test(t)) ? 'Experimental' : 'Implemented';
      return {
        ...c, entries, maturity, history: history(root, c.files ?? []),
        files: (c.files ?? []).filter((f) => existsSync(join(root, f))),
        media: (c.media ?? []).map((m, i) => ({ i, label: m.label, available: existsSync(join(root, m.path)), hasBefore: !!m.before && existsSync(join(root, m.before)) })),
      };
    }),
  };
}

function stream(req, res, path, type) {
  const size = statSync(path).size;
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d{1,12})-(\d{0,12})$/.exec(String(req.headers.range ?? ''));
  const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1, ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
  createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res);
}

/** /intelligence/render/<category>/<index>[/before]: only files named in the tracked category data. */
export function serveRender(req, res, pathname, ctx) {
  const m = /^\/intelligence\/render\/([a-z0-9-]{1,40})\/(\d{1,2})(\/before)?$/.exec(pathname);
  if (!m) return false;
  const entry = categories(ctx.root).find((c) => c.id === m[1])?.media?.[Number(m[2])];
  const rel = entry && (m[3] ? entry.before : entry.path);
  if (!rel || !existsSync(join(ctx.root, rel))) ctx.fail(res, 404, 'no render');
  else stream(req, res, join(ctx.root, rel), MEDIA.mp4);
  return true;
}

function sniff(b) {
  if (b.subarray(0, 4).toString('hex') === '89504e47') return 'png';
  if (b.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpg';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  if (b.subarray(0, 4).toString('hex') === '1a45dfa3') return 'webm';
  return null;
}

/** Private reference and result files, kept beside the intelligence store with their stated rights. */
export function saveMedia(dir, body, by) {
  const bytes = Buffer.from(String(body.base64 ?? ''), 'base64'), ext = sniff(bytes);
  if (!ext) throw new Error('use a PNG, JPG, MP4 or WebM file');
  if (bytes.length > MAX_MEDIA) throw new Error('file is larger than 8 MB');
  const creator = String(body.creator ?? '').trim().slice(0, 200), licence = String(body.licence ?? '').trim().slice(0, 200);
  if (!creator || !licence) throw new Error('state who made the file and what permits its use');
  const id = `${createHash('sha256').update(bytes).digest('hex')}.${ext}`, folder = join(dir, 'media');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, id), bytes);
  writeFileSync(join(folder, `${id}.json`), JSON.stringify({ id, creator, licence, externalAiAllowed: body.externalAiAllowed === true, by, at: new Date().toISOString() }));
  return { id };
}

export function readMedia(dir, id) {
  const m = /^[0-9a-f]{64}\.(png|jpg|mp4|webm)$/.exec(id);
  const path = m && join(dir, 'media', id);
  return path && existsSync(path) ? { bytes: readFileSync(path), type: MEDIA[m[1]] } : null;
}
