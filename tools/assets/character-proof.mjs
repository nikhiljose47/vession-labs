// Browser proof for skinned character playback (AM04/AM05, ADR 0081). Development-only: serves a compiled lesson on 127.0.0.1,
// seeks the existing player in headless Chrome/Edge with the GPU adapter, and saves PNG stills plus a report.
//   node tools/assets/character-proof.mjs <lesson.ves> <assets-dir> <out-dir> [skin=desktop|mobile] [seconds,seconds,...]
// It reuses the page script of tools/video/export.mjs by reading it from that file, so there is one player page, not two.
// What it proves: the same seek gives the same picture after forward and reverse seeks. What it does not: device speed, touch,
// screen readers, or that the pose is anatomically right (a person must look at the stills).
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, sep } from 'node:path';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const [lessonPath, assetDir, outDir, skin = 'desktop', times = '0.2,2.0,3.8,5.9,7.0,2.0,3.8,0.2'] = process.argv.slice(2);
if (!lessonPath || !assetDir || !outDir) throw new Error('usage: character-proof.mjs <lesson.ves> <assets-dir> <out-dir> [desktop|mobile] [seconds,...]');
const ROOT = resolve(new URL('../..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const source = readFileSync(resolve(ROOT, 'tools/video/export.mjs'), 'utf8');
const grab = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const { page, PAGE_JS } = new Function(`${grab('function page(', 'const PAGE_JS')}\n${grab('const PAGE_JS', '\n`;') + '\n`;'}\nreturn { page, PAGE_JS };`)();
const pageJs = PAGE_JS.replace('{ ...options, maxPixelRatio: ratio, adaptive: false, lighting }', `{ ...options, skinProfile: ${JSON.stringify(skin)}, maxPixelRatio: ratio, adaptive: false, lighting }`);
const lessonBytes = readFileSync(lessonPath);
const lesson = decodeLessonStrict(new Uint8Array(lessonBytes));
const assets = new Map(lesson.assets.map((a) => [a.id, readFileSync(resolve(assetDir, Buffer.from(a.sha256).toString('hex')))]));

let port = 0;
const server = createServer((request, response) => {
  const send = (status, type, body) => { response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); response.end(body); };
  if (request.method !== 'GET' || request.headers.host !== `127.0.0.1:${port}`) return send(403, 'text/plain', 'refused');
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  if (pathname === '/') return send(200, 'text/html; charset=utf-8', page(false, [1280, 720], false));
  if (pathname === '/page.js') return send(200, 'text/javascript', pageJs);
  if (pathname === '/lesson.ves') return send(200, 'application/octet-stream', lessonBytes);
  const a = /^\/asset\/(\d+)$/.exec(pathname);
  if (a) { const b = assets.get(Number(a[1])); return b ? send(200, 'application/octet-stream', b) : send(404, 'text/plain', 'no'); }
  if (!/^\/node_modules\/(katex\/dist\/katex\.mjs|three\/(build|examples\/jsm)\/[A-Za-z0-9_./-]+\.js)$/.test(pathname) && !/^\/packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.test(pathname)) return send(404, 'text/plain', 'no');
  const path = resolve(ROOT, pathname.slice(1));
  if (!path.startsWith(ROOT + sep) || !existsSync(path)) return send(404, 'text/plain', 'no');
  response.writeHead(200, { 'Content-Type': 'text/javascript' });
  createReadStream(path).pipe(response);
});
await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
port = server.address().port;

mkdirSync(outDir, { recursive: true });
const browser = findBrowser();
if (!browser) throw new Error('no Chrome or Edge found');
const session = new BrowserSession(browser, { gpu: true });
const rows = [];
try {
  await session.start();
  await session.resize(1280, 720, 1);
  await session.navigate(`http://127.0.0.1:${port}/?gpu=1&ratio=1&clean=1&lighting=studio&clip=0`);
  const failure = await session.evaluate('window.__ready');
  if (failure !== '') throw new Error(`the player could not load the lesson: ${failure}`);
  for (const t of times.split(',').map(Number)) {
    const started = Date.now();
    const drawn = await session.evaluate(`window.__frame(${t})`);
    const png = await session.capture('png');
    const hash = createHash('sha256').update(png).digest('hex').slice(0, 16);
    writeFileSync(resolve(outDir, `${skin}-t${String(t).replace('.', '_')}-${rows.length}.png`), png);
    rows.push({ seconds: t, gpu: drawn.state, bytes: png.length, hash, ms: Date.now() - started });
  }
} finally { await session.close(); server.closeAllConnections(); server.close(); }
const same = new Map();
for (const r of rows) { const first = same.get(r.seconds); if (first === undefined) same.set(r.seconds, r.hash); else r.sameAsFirstSeek = first === r.hash; }
writeFileSync(resolve(outDir, `${skin}-report.json`), JSON.stringify({ skin, browser, rows }, null, 1) + '\n');
console.table(rows);
