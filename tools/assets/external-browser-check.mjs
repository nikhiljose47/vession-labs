/* global fetch, WebSocket */
// Real-browser check of Workshop > 3D Assets (Chrome via the DevTools protocol). Usage: node external-browser-check.mjs <baseUrl> <identity> <outDir> [--approve=<assetName>]
// With no --approve it only reads and screenshots; it never clicks Approve or Reject.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base, identity, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'chrome-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,1600', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'); } catch { await wait(250); } }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: `${base}/workshop` }); await wait(1500);
await evalJs(`localStorage.setItem('ws-identity', ${JSON.stringify(identity)}); true`);
await send('Page.navigate', { url: `${base}/workshop#assets` }); await send('Page.reload'); await wait(9000);
const text = await evalJs(`document.body.innerText`);
const canvases = await evalJs(`JSON.stringify([...document.querySelectorAll('canvas')].map((c) => ({ drawn: c.dataset.draw === '1', error: c.dataset.error ?? null })))`);
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
writeFileSync(join(out, 'workshop-assets.png'), Buffer.from(shot.result.data, 'base64'));
writeFileSync(join(out, 'workshop-assets.txt'), `${text}\n\ncanvases: ${canvases}\n`);
console.log(text.slice(0, 1800)); console.log('canvases:', canvases);
ws.close(); chrome.kill();
