// AD13 browser proof (development only): the compressed region lesson streams, changes level, evicts, re-enters and tears down; a host without a
// decoder is refused; a 2D lesson fetches nothing extra. Prints cold transfer by category (uncompressed loopback bytes) for both region lessons.
//   npm run build && node lessons/catalog/build-region-assets.mjs && node lessons/catalog/build-region-lesson.mjs
//   node lessons/catalog/build-region-lesson.mjs --meshopt && node tools/quality/ad13-proof.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const dist = (p) => `/packages/${p}`;
const imports = {
  katex: '/node_modules/katex/dist/katex.mjs', three: '/node_modules/three/build/three.module.js', 'three/addons/': '/node_modules/three/examples/jsm/',
  '@vession/protocol': dist('protocol/dist/index.js'), '@vession/codec': dist('codec/dist/index.js'), '@vession/player': dist('player/dist/index.js'), '@vession/gpu3d': dist('gpu3d/dist/index.js'),
  '@vession/runtime': dist('runtime/dist/index.js'), '@vession/runtime/spatial': dist('runtime/dist/spatial/index.js'), '@vession/runtime/regions': dist('runtime/dist/world/regions.js'),
  '@vession/runtime/meshopt': dist('runtime/dist/spatial/meshopt.js'), meshoptimizer: '/node_modules/meshoptimizer/meshopt_decoder.module.js',
};
const page = `<!doctype html><meta charset="utf-8"><script type="importmap">${JSON.stringify({ imports })}</script><div id="player" style="width:960px"></div>
<script type="module">
import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer, prepareLesson } from '@vession/player';
import { planRuntime, SelectiveHost } from '@vession/runtime';
const q = new URLSearchParams(location.search), name = q.get('lesson');
const log = window.__log = { regions: [], errors: [], refused: null };
try {
  const root = name === '2d' ? null : '/local/audio/export/' + name;
  const lesson = decodeLessonStrict(new Uint8Array(await (await fetch(root ? root + '/lesson.ves' : '/packages/test-fixtures/golden/v1/minimal.ves')).arrayBuffer()));
  await prepareLesson(lesson);
  log.modules = planRuntime(lesson).modules;
  const host = document.querySelector('#player');
  const selective = new SelectiveHost(planRuntime(lesson), { gpu3d: () => import('@vession/gpu3d'), regions: () => import('@vession/runtime/regions'), meshopt: async () => (await import('meshoptimizer')).MeshoptDecoder });
  const manifest = root ? await (await fetch(root + '/manifest.json')).json() : null;
  const resolveModelAsset = async (id, signal) => { const e = manifest.assets.find((a) => a.id === id); return e ? new Uint8Array(await (await fetch(root + '/assets/' + e.sha256, { signal })).arrayBuffer()) : null; };
  host.addEventListener('regionchange', (e) => log.regions.push({ current: e.detail.current, resident: e.detail.resident, bytes: e.detail.bytes }));
  host.addEventListener('asseterror', (e) => log.errors.push(e.detail.message));
  window.__player = mountPlayer(host, lesson, { loadGpu: selective.loadGpu, ...(root ? { resolveModelAsset, loadRegions: selective.loadRegions } : {}), ...(q.has('nodecoder') ? {} : { loadMeshopt: selective.loadMeshopt }) });
} catch (error) { log.refused = String(error.message || error); }
window.__ready = true;
</script>`;

const ALLOW = /^\/(?:packages\/(?:protocol|codec|runtime|player|gpu3d)\/dist\/[\w./-]+\.js|packages\/test-fixtures\/golden\/v1\/minimal\.ves|node_modules\/(?:three\/(?:build|examples\/jsm)\/[\w./-]+\.js|katex\/dist\/katex\.mjs|meshoptimizer\/meshopt_decoder\.module\.js)|local\/audio\/export\/regions(?:-meshopt)?\/(?:lesson\.ves|manifest\.json|assets\/[0-9a-f]{64}))$/;
let served = [];
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') { response.writeHead(200, { 'Content-Type': 'text/html' }).end(page); return; }
  const file = resolve(join(ROOT, path));
  try {
    if (!ALLOW.test(path) || !file.startsWith(resolve(ROOT) + sep)) throw new Error('refused');
    const body = await readFile(file);
    served.push([path, body.length]);
    response.writeHead(200, { 'Content-Type': /\.m?js$/.test(path) ? 'text/javascript' : 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch { response.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(query) {
  served = [];
  await browser.navigate(`${origin}/?${query}`);
  for (let i = 0; i < 200 && !(await read('window.__ready === true')); i++) await wait(100);
  await wait(2500);
}
const transfer = () => {
  const by = { player: 0, engine: 0, assets: 0, scene: 0 };
  for (const [path, bytes] of served) by[path.includes('/assets/') ? 'assets' : path.startsWith('/local/') ? 'scene' : /gpu3d|three/.test(path) ? 'engine' : 'player'] += bytes;
  return by;
};
let failed = false;
try {
  await browser.start();
  for (const lesson of ['regions', 'regions-meshopt']) {
    await open(`lesson=${lesson}`);
    console.log(lesson, 'cold transfer at the first region', JSON.stringify(transfer()));
    if (!(await read("!!window.__player"))) { console.log(await read("JSON.stringify(window.__log)"), JSON.stringify(browser.drainErrors())); failed = true; continue; }
    for (const seconds of [12, 23.5, 0]) { await read(`window.__player.seek(${seconds})`); await wait(2500); }
    const log = JSON.parse(await read('JSON.stringify(window.__log)'));
    console.log(lesson, 'modules', log.modules.join(','), '| errors', JSON.stringify(log.errors), '| refused', log.refused);
    for (const r of log.regions) console.log('  ', r.current, JSON.stringify(r.resident), r.bytes);
    await read('window.__player.destroy()');
    const before = served.length; await wait(1000);
    console.log(lesson, 'after destroy: canvases', await read('document.querySelectorAll("canvas").length'), '| new requests', served.length - before, '| browser errors', JSON.stringify(browser.drainErrors()));
    failed ||= log.refused !== null || log.errors.length > 0 || new Set(log.regions.map((r) => r.current)).size < 3;
  }
  await open('lesson=regions-meshopt&nodecoder');
  const refused = await read('window.__log.refused');
  console.log('without a decoder:', refused);
  await open('lesson=2d');
  const extra = served.map(([p]) => p).filter((p) => ['meshopt', '/gpu3d/', 'node_modules/three', 'world/regions'].some((part) => p.includes(part)));
  console.log('2D lesson extra requests:', JSON.stringify(extra), '| refused', await read('window.__log.refused'));
  failed ||= !refused || extra.length > 0;
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? 'FAIL' : 'PASS');
process.exitCode = failed ? 1 : 0;
