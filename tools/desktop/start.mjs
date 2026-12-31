/** Starts Vession on this computer and opens it in the browser. Copied into the packaged folder by pack.mjs; Node built-ins only. */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('.', import.meta.url)), root = fileURLToPath(new URL('..', import.meta.url));
const say = (text) => process.stdout.write(`${text}\n`);
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
/** The page at this port, or null when nothing answers. */
const page = (port) => new Promise((done) => {
  const req = get({ host: '127.0.0.1', port, path: '/', timeout: 2000 }, (res) => { let text = ''; res.setEncoding('utf8'); res.on('data', (c) => { text += c; }); res.on('end', () => done(text)); });
  req.on('timeout', () => req.destroy()); req.on('error', () => done(null));
});
const free = (port) => new Promise((done) => { const s = createServer(); s.once('error', () => done(false)); s.listen(port, '127.0.0.1', () => s.close(() => done(true))); });
const open = (port) => {
  if (process.env.VESSION_NO_BROWSER) return;
  spawn('explorer.exe', [`http://127.0.0.1:${port}/create/explanation/teacher`], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};

const PORTS = [4175, 4275, 4375, 4475]; // fixed, so the browser finds saved drafts again
let port = Number(process.env.VESSION_CONSOLE_PORT) || 0;
if (!port) {
  for (const p of PORTS) {
    if (await free(p)) { port = p; break; }
    if ((await page(p))?.includes('name="vession-only"')) { say('Vession is already running. Opening it.'); open(p); process.exit(0); }
  }
}
if (!port) { say('Vession could not start: its ports are in use. Restart the computer and try again.'); process.exit(1); }

const ffmpeg = join(root, 'tools', 'ffmpeg.exe');
if (!existsSync(ffmpeg)) { say('A file is missing (tools\\ffmpeg.exe). Unzip the whole Vession ZIP again.'); process.exit(1); }
mkdirSync(join(app, 'local', 'video'), { recursive: true });
say('Starting Vession...');
const server = spawn(process.execPath, [join(app, 'apps/console/server.mjs')], {
  cwd: app, stdio: ['ignore', 'ignore', 'inherit'],
  env: { ...process.env, VESSION_ONLY: 'native', VESSION_CONSOLE_PORT: String(port), VESSION_FFMPEG: ffmpeg },
});
server.on('exit', (code) => { say('Vession has stopped.'); process.exit(code ?? 1); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => server.kill());
let ready = false;
for (let i = 0; i < 120 && !ready; i++) { ready = !!(await page(port)); if (!ready) await wait(500); }
if (!ready) { say('Vession did not start in time. Close this window and try again.'); server.kill(); } else {
  say(`\nVession is open in your browser: http://127.0.0.1:${port}/\n\nKEEP THIS WINDOW OPEN while you work. Close it to stop Vession.`);
  open(port);
}
