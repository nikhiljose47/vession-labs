#!/usr/bin/env node
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.VESSION_DEMO_PORT ?? 4173);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  process.stderr.write('VESSION_DEMO_PORT must be an integer between 1024 and 65535.\n');
  process.exit(2);
}

const MIME = {
  '.mjs': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.ves': 'application/octet-stream',
  '.vdc': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
};

function allowedPath(pathname) {
  if (pathname === '/node_modules/katex/dist/katex.mjs') return pathname.slice(1);
  if (/^\/node_modules\/three\/(?:build\/three\.(?:module|core)|examples\/jsm\/(?:environments\/RoomEnvironment|loaders\/GLTFLoader|utils\/(?:BufferGeometryUtils|SkeletonUtils)))\.js$/.test(pathname)) return pathname.slice(1); // optional GPU adapter (ADR 0065)
  // AD13: the meshopt decoder and the KTX2 loader with its transcoder, loaded only by lessons with compressed models.
  if (pathname === '/node_modules/meshoptimizer/meshopt_decoder.module.js') return pathname.slice(1);
  if (pathname === '/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs') return pathname.slice(1); // optional live physics (ADR 0120); the compat build embeds its WebAssembly
  if (/^\/node_modules\/three\/examples\/jsm\/(?:loaders\/KTX2Loader\.js|utils\/WorkerPool\.js|math\/ColorSpaces\.js|libs\/(?:zstddec|ktx-parse)\.module\.js|libs\/basis\/basis_transcoder\.(?:js|wasm))$/.test(pathname)) return pathname.slice(1);
  if (pathname === '/' || pathname === '/apps/demo/' || pathname === '/apps/demo/index.html') return 'apps/demo/index.html';
  if (pathname === '/packages/test-fixtures/golden/v1/minimal.ves') return pathname.slice(1);
  if (pathname === '/local/geometry-explorers.ves') return pathname.slice(1);
  if (pathname === '/local/graph-classification.ves') return pathname.slice(1);
  if (pathname === '/local/motion-solids-demo.ves') return pathname.slice(1);
  if (pathname === '/local/deform-flag-demo.ves' || pathname === '/local/cloth-live-demo.ves' || pathname === '/local/combined-demo.ves' || pathname === '/local/variants-demo.ves' || pathname === '/local/media-demo.ves' || /^\/local\/deform-assets\/[0-9a-f]{64}$/.test(pathname)) return pathname.slice(1); // AM06 cached deformation demo
  if (/^\/local\/human-ops\/(?:human-(?:cube|valve)(?:-baked)?\.ves|assets\/[0-9a-f]{64})$/.test(pathname)) return pathname.slice(1); // I06/I07 demo (git-ignored local/)
  if (pathname === '/apps/demo/human.html') return 'apps/demo/human.html';
  if (pathname === '/showcase.html') return 'apps/demo/showcase.html';
  if (/^\/local\/showcase-dashboard\/(?:catalog\.json|[a-z0-9-]{1,64}\.png)$/.test(pathname)) return pathname.slice(1); // owner's quality showcase (git-ignored local/)
  if (pathname === '/apps/demo/i11-scene.mjs' || pathname === '/local/cloth-coupled-demo.ves' || pathname === '/local/cloth-coupled-demo.spec.json') return pathname.slice(1); // I11 coupled demo
  if (pathname === '/tools/build/dist/character/rigs.js') return pathname.slice(1); // fixture rigs (dev demo only)
  if (/^\/local\/reference\/[a-z0-9-]{1,64}\.ves$/.test(pathname)) return pathname.slice(1); // reference lessons (git-ignored local/)
  if (/^\/local\/audio\/export\/[A-Za-z0-9._-]{1,64}\/(lesson\.ves|manifest\.json|assets\/[0-9a-f]{64})$/.test(pathname)) return pathname.slice(1);
  const match = /^\/packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.exec(pathname);
  return match ? pathname.slice(1) : null;
}

const server = createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname); }
  catch { response.writeHead(400).end(); return; }

  const relativePath = allowedPath(pathname);
  if (!relativePath) { response.writeHead(404).end('Not found'); return; }
  const absolutePath = resolve(ROOT, relativePath);
  const rel = relative(ROOT, absolutePath);
  if (rel === '..' || rel.startsWith(`..${sep}`)) { response.writeHead(403).end(); return; }
  let actualPath;
  try { actualPath = realpathSync(absolutePath); }
  catch { response.writeHead(404).end('Not found'); return; }
  const actualRel = relative(ROOT, actualPath);
  if (actualRel === '..' || actualRel.startsWith(`..${sep}`) || !statSync(actualPath).isFile()) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': MIME[extname(actualPath)] ?? 'application/octet-stream',
    'Content-Length': statSync(actualPath).size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'HEAD') response.end();
  else createReadStream(actualPath).pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Vession demo: http://127.0.0.1:${port}/\nPress Ctrl+C to stop.\n`);
});
