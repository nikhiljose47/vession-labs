#!/usr/bin/env node
// Create UX V1 proof, driven through the real pages in Chrome or Edge: main page, Workspace menu, nine purpose routes,
// then one first video (Education, example edited, 720p MP4 exported through the existing exporter) and a phone-size
// screenshot. Writes screenshots and a result.json to local/creator/ux/. Needs `npm run build` and FFmpeg.
//   node tools/creator/create-ux-demo.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const port = 4392; const origin = `http://127.0.0.1:${port}`; const out = 'local/creator/ux';
mkdirSync(out, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ['apps/console/server.mjs'], { env: { ...process.env, VESSION_CONSOLE_PORT: String(port) }, stdio: 'ignore', windowsHide: true });
const browser = new BrowserSession(findBrowser());
const read = (e) => browser.evaluate(e); const q = JSON.stringify;
const shot = async (name) => writeFileSync(`${out}/${name}.png`, await browser.screenshot(3200));
async function until(e, label, timeout = 60_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await read(e).catch(() => false)) return; await delay(200); }
  await shot('failure'); throw new Error(`Timed out waiting for ${label}: ${browser.drainErrors().join(' | ')}`);
}
const click = async (s) => { await until(`!!document.querySelector(${q(s)})`, s); await read(`document.querySelector(${q(s)}).click()`); };
const result = { routes: {}, firstVideo: {}, directed: {}, machine: {}, a11y: {}, permissions: {} };
const section = async (name, work) => { try { await work(); result[name].ok = true; } catch (error) { result[name].ok = false; result[name].error = String(error.message ?? error).slice(0, 300); } };
const clickText = async (t) => { await until(`[...document.querySelectorAll('button,a,summary')].some((b) => b.textContent.trim() === ${q(t)})`, t); await read(`[...document.querySelectorAll('button,a,summary')].find((b) => b.textContent.trim() === ${q(t)}).click()`); };
const key = (k, code) => browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: code ?? k, windowsVirtualKeyCode: { Tab: 9, Escape: 27, Enter: 13 }[k], ...(k === 'Enter' ? { text: String.fromCharCode(13) } : {}) }).then(() => browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code ?? k }));
try {
  await browser.start(); await browser.resize(1280, 900);
  await browser.navigate(`${origin}/`);
  await until(`document.querySelectorAll('.purpose').length === 9`, 'nine purpose cards');
  result.cards = await read(`[...document.querySelectorAll('.purpose h2 a')].map((a) => a.getAttribute('href'))`);
  await shot('01-main-desktop');
  await read(`document.querySelector('.tools summary').click()`); await shot('02-workspace-menu');
  result.menu = await read(`[...document.querySelectorAll('.tools-pop a')].map((a) => a.getAttribute('href'))`);
  for (const href of [...result.cards, '/create/brief', '/create/video', '/create/education/templates']) {
    await browser.navigate(`${origin}${href}`); await delay(500);
    result.routes[href] = await read(`document.querySelector('main h1')?.textContent ?? null`);
  }
  await browser.resize(360, 780); await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'cards');
  result.phoneOverflow = await read(`document.documentElement.scrollWidth > document.documentElement.clientWidth`); await shot('03-main-phone');
  await browser.navigate(`${origin}/create/education`); await shot('04-quick-phone'); await browser.resize(1280, 900);

  // first video: Education -> example -> change the title words -> plan -> make -> play -> download file exists
  const t0 = Date.now(); let clicks = 0;
  await browser.navigate(`${origin}/`); await click(`a[href="/create/education"]`); clicks++;
  await until(`!!document.querySelector('#try-example')`, 'quick page'); await click('#try-example'); clicks++;
  const words = 'Pythagoras’ theorem, my own version. In a right triangle with short sides 6 and 8, the squares are 36 and 64. Together they make 100, so the longest side is 10.';
  await read(`(() => { const el = document.querySelector('#say'); el.value = ${q(words)}; el.dispatchEvent(new Event('input')); })()`);
  await shot('05-quick-desktop'); await click('#stage-4'); clicks++; await shot('06-review'); await click('#make'); clicks++;
  await until(`!!document.querySelector('.made video')`, 'finished video', 600_000);
  result.firstVideo = await read(`(async () => { const v = document.querySelector('.made video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r)));
    const m = JSON.parse(sessionStorage.getItem('vession.create.exports.v1'))[new URLSearchParams(location.search).get('id')];
    return { duration: v.duration, width: v.videoWidth, height: v.videoHeight, file: m.file, download: !!document.querySelector('#download') }; })()`);
  result.firstVideo.decisions = clicks; result.firstVideo.seconds = Math.round((Date.now() - t0) / 1000); result.firstVideo.scriptKept = (await read(`(() => { const all = JSON.parse(localStorage.getItem('vession.create.projects.v1')); return all[new URLSearchParams(location.search).get('id')].project.script; })()`)) === words;
  await shot('07-video-ready');
  assert.equal(result.cards.length, 9); assert.ok(result.firstVideo.duration > 3 && result.firstVideo.download && result.firstVideo.scriptKept);
  result.ok = true;

  // Directed Create: Quick words -> four stages (labelled fixture replies) -> one invalid paste -> scoped edit with undo -> back to Quick
  await section('directed', async () => {
    await browser.navigate(`${origin}/create/education`); await until(`!!document.querySelector('#try-example')`, 'quick'); await click('#try-example');
    const kept = await read(`document.querySelector('#say').value`);
    await read(`document.querySelector('details.directed').open = true`); await click('#direct');
    await until(`location.pathname === '/create/directed' && document.querySelectorAll('ol.steps button').length === 4`, 'directed page');
    result.directed.id = await read(`new URLSearchParams(location.search).get('id')`);
    // an invalid reply is refused with a reason, then the labelled fixture is accepted
    await read(`(() => { const r = document.querySelector('#reply'); r.value = '{"not":"a stage reply"}'; })()`);
    await clickText('Use this plan'); await until(`!!document.querySelector('#out .diag')`, 'a diagnostic for the invalid reply');
    result.directed.invalidReplyRefused = await read(`document.querySelector('#out .diag').textContent.slice(0, 160)`);
    await shot('08-directed-invalid-reply');
    for (let n = 1; n <= 4; n++) {
      await read(`document.querySelectorAll('ol.steps button')[${n - 1}].click()`); await delay(300);
      await clickText('Sample answer (example only)'); await until(`document.querySelector('#reply').value.length > 20`, `fixture ${n}`);
      await clickText('Use this plan'); await until(`document.querySelectorAll('ol.steps button')[${n - 1}].textContent.includes('accepted')`, `stage ${n} accepted`, 90_000);
    }
    result.directed.stages = await read(`[...document.querySelectorAll('ol.steps button')].map((b) => b.textContent)`);
    await shot('09-directed-stages');
    const rev = () => read(`Number((document.querySelector('#save').textContent.match(/revision (\\d+)/) || [])[1] || 0)`);
    const shotBtn = await read(`!!document.querySelector('ul.tree ul ul button')`);
    if (shotBtn) {
      await read(`document.querySelector('ul.tree ul ul button').click()`); await until(`!!document.getElementById('c-shot.framing')`, 'shot inspector');
      const before = await read(`document.getElementById('c-shot.framing').value`); const to = before === 'wide' ? 'medium' : 'wide';
      await read(`(() => { const s = document.getElementById('c-shot.framing'); s.value = ${q(to)}; })()`);
      const r0 = await rev(); await read(`document.getElementById('c-shot.framing').closest('.row').querySelector('button.primary').click()`);
      await until(`document.querySelector('#undo') && !document.querySelector('#undo').disabled`, 'edit applied', 20_000); await delay(500);
      const r1 = await rev(); await clickText('Undo'); await delay(800); const r2 = await rev();
      result.directed.shotEdit = { before, to, revisionBefore: r0, revisionAfterEdit: r1, revisionAfterUndo: r2 };
      await shot('10-directed-shot-edit');
    } else result.directed.shotEdit = 'no shot available in the fixture';
    // back to Quick: the draft is still there
    await browser.navigate(`${origin}/create/education`); await until(`!!document.querySelector('#say')`, 'quick again');
    result.directed.quickDraftKept = (await read(`document.querySelector('#say').value`)) === kept && kept.length > 20;
    await browser.navigate(`${origin}/create/education`); await click('#stage-4'); await click('#customize'); await until(`location.pathname === '/create/video'`, 'script-video flow');
    result.directed.customizeKeepsScript = (await read(`document.querySelector('#script')?.value ?? ''`)) === kept;
  });

  // 3D machine starter: crank-slider, real export at 720p
  await section('machine', async () => {
    await browser.navigate(`${origin}/create/engineering`); await until(`document.querySelectorAll('.starter').length >= 1`, 'starters');
    result.machine.starters = await read(`[...document.querySelectorAll('.starter')].map((l) => l.textContent.replace(/Open this demonstration/, '').trim())`);
    await read(`[...document.querySelectorAll('.starter button')].find((b) => b.closest('.starter').textContent.includes('Crank and slider')).click()`);
    await until(`!!document.querySelector('#make-machine')`, 'machine stage'); await shot('11-machine-starter');
    const t = Date.now();
    for (let attempt = 0; attempt < 24; attempt++) { // the console runs one command at a time: wait out any job still finishing from an earlier step
      await click('#make-machine');
      await until(`!!document.querySelector('.machine-stage video') || /Another command/.test(document.querySelector('.machine-stage .note.bad')?.textContent ?? '')`, 'machine result', 900_000);
      if (await read(`!!document.querySelector('.machine-stage video')`)) break;
      await delay(5000);
    }
    await until(`!!document.querySelector('.machine-stage video')`, 'machine video', 60_000);
    result.machine.exportSeconds = Math.round((Date.now() - t) / 1000);
    result.machine.video = await read(`(async () => { const v = document.querySelector('.machine-stage video'); await new Promise((r) => (v.readyState >= 1 ? r() : v.addEventListener('loadedmetadata', r))); return { duration: v.duration, width: v.videoWidth, height: v.videoHeight }; })()`);
    await shot('12-machine-ready');
  });

  // accessibility and permission probes (automated only)
  await section('a11y', async () => {
    await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'cards');
    let focusedMenu = false;
    for (let i = 0; i < 6 && !focusedMenu; i++) { await key('Tab'); focusedMenu = await read(`document.activeElement?.matches('.tools summary')`); }
    result.a11y.tabReachesWorkspace = focusedMenu;
    await key('Enter'); await delay(200); result.a11y.enterOpens = await read(`document.querySelector('.tools').open`);
    await key('Tab'); result.a11y.tabEntersMenu = await read(`!!document.activeElement?.closest('.tools-pop')`);
    await key('Escape'); await delay(200);
    result.a11y.escapeCloses = !(await read(`document.querySelector('.tools').open`)); result.a11y.escapeReturnsFocus = await read(`document.activeElement?.matches('.tools summary')`);
    const small = `(() => [...document.querySelectorAll('a[href],button,input,select,textarea,summary')].filter((e) => { const r = e.getBoundingClientRect(); const box = e.matches('input[type=radio],input[type=checkbox]') ? (e.closest('label')?.getBoundingClientRect() ?? r) : e.closest('.purpose') ? e.closest('.purpose').getBoundingClientRect() : r; return r.width > 0 && r.height > 0 && (box.height < 44 || box.width < 44) && !e.matches('.sr,.skip') && getComputedStyle(e).visibility !== 'hidden'; }).map((e) => (e.textContent || e.id || e.name || e.tagName).trim().slice(0, 30) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)))()`;
    result.a11y.smallTargets = { home: await read(small) };
    await browser.navigate(`${origin}/create/education`); await until(`!!document.querySelector('#say')`, 'quick'); result.a11y.smallTargets.quick = await read(small);
    await browser.resize(640, 450);   // 1280 CSS px at 200% zoom
    for (const href of ['/', '/create/education', '/create/engineering']) { await browser.navigate(`${origin}${href}`); await delay(900); (result.a11y.zoom200 ??= {})[href] = await read(`({ overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth, makeVisible: !!document.querySelector('#make') || document.querySelectorAll('.purpose').length === 9 })`); }
    await browser.resize(1280, 900);
    result.a11y.pageLangAndLandmarks = await read(`({ lang: document.documentElement.lang, main: !!document.querySelector('main#main'), skip: !!document.querySelector('a.skip'), h1: document.querySelectorAll('h1').length })`);
    result.a11y.unlabelledControls = await read(`[...document.querySelectorAll('input,select,textarea')].filter((e) => !e.labels?.length && !e.getAttribute('aria-label')).map((e) => e.id || e.name)`);
  });
  await section('permissions', async () => {
    await browser.navigate(`${origin}/`); await until(`document.querySelectorAll('.purpose').length === 9`, 'home');
    result.permissions = { ...result.permissions, ...(await read(`(async () => { const t = document.querySelector('meta[name=vession-api-token]').content; const code = async (u, h) => (await fetch(u, { headers: h })).status;
      return { c35NoToken: await code('/api/c35/projects'), c35WrongToken: await code('/api/c35/projects', { 'x-console-token': 'x' }), c35Token: await code('/api/c35/projects', { 'x-console-token': t }), c04FileNoToken: await code('/api/c04/file?project=a&job=b&name=c.mp4'), intelNoToken: await code('/api/intel/hub'), apiRunNoToken: (await fetch('/api/run', { method: 'POST', body: '{}' })).status }; })()`)) };
  });
} catch (error) { result.ok = false; result.error = String(error.message ?? error); } finally {
  writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2)); await browser.close().catch(() => {}); server.kill();
}
console.log(JSON.stringify(result, null, 2)); process.exit(result.ok ? 0 : 1);
