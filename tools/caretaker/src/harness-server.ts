import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative, resolve, sep } from 'node:path';

const MIME: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.map': 'application/json' };

export interface HarnessServer { url: string; close(): Promise<void> }

/**
 * Serve one lesson to the review browser: the harness page, the harness script, the lesson bytes
 * from memory, and the built runtime files. Loopback only, a random port, no directory listing.
 */
export async function startHarnessServer(root: string, harnessDir: string, lessonBytes: Uint8Array): Promise<HarnessServer> {
  const realRoot = realpathSync(root);
  const page = readFileSync(join(harnessDir, 'review.html'));
  const script = readFileSync(join(harnessDir, 'harness.js'));
  let port = 0;
  const server: Server = createServer((request, response) => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, headers).end(); return; }
    if (!new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(String(request.headers.host ?? ''))) { response.writeHead(403, headers).end(); return; }
    let pathname: string;
    try { pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname); } catch { response.writeHead(400, headers).end(); return; }
    if (pathname === '/' || pathname === '/review.html') { response.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(page); return; }
    if (pathname === '/harness.js') { response.writeHead(200, { ...headers, 'Content-Type': MIME['.js'] as string }).end(script); return; }
    if (pathname === '/lesson.ves') { response.writeHead(200, { ...headers, 'Content-Type': 'application/octet-stream' }).end(Buffer.from(lessonBytes)); return; }
    if (pathname !== '/node_modules/katex/dist/katex.mjs'
      && !/^\/node_modules\/three\/(?:build\/three\.(?:module|core)|examples\/jsm\/(?:environments\/RoomEnvironment|loaders\/GLTFLoader|utils\/(?:BufferGeometryUtils|SkeletonUtils)))\.js$/.test(pathname)
      && !/^\/packages\/(protocol|codec|runtime|player|gpu3d)\/dist\/[A-Za-z0-9_./-]+\.m?js$/.test(pathname)) { response.writeHead(404, headers).end(); return; }
    try {
      const actual = realpathSync(resolve(realRoot, pathname.slice(1)));
      const rel = relative(realRoot, actual);
      if (rel === '..' || rel.startsWith(`..${sep}`) || !statSync(actual).isFile()) { response.writeHead(404, headers).end(); return; }
      response.writeHead(200, { ...headers, 'Content-Type': MIME['.js'] as string });
      if (request.method === 'HEAD') response.end(); else createReadStream(actual).pipe(response);
    } catch { response.writeHead(404, headers).end(); }
  });
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/review.html`, close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }) };
}
