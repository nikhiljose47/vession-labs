#!/usr/bin/env node
/* global AbortSignal, fetch */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { BrowserSession, findBrowser } from '../caretaker/dist/cdp.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const loopback = '127.0.0.1';
const executable = findBrowser();
if (!executable) throw new Error('Install Chrome or Edge, or set VESSION_BROWSER, to run browser checks.');

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, label, timeout = 20_000) {
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + label);
}

async function withServer(file, portVariable, run) {
  const reserve = createServer().listen(0, loopback);
  await once(reserve, 'listening');
  const { port } = reserve.address();
  await new Promise((resolve, reject) => reserve.close(error => error ? reject(error) : resolve()));
  const origin = 'http://' + loopback + ':' + port;
  const child = spawn(process.execPath, [file], {
    cwd: root, env: { ...process.env, [portVariable]: String(port) },
    stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true,
  });
  let startError;
  child.on('error', error => { startError = error; });
  const stopped = once(child, 'close').catch(() => {});
  try {
    await waitFor(async () => {
      if (startError) throw startError;
      if (child.exitCode !== null) throw new Error(file + ' exited with ' + child.exitCode);
      try { return (await fetch(origin, { signal: AbortSignal.timeout(1000) })).ok; }
      catch { return false; }
    }, file + ' to listen');
    await run(origin);
  } finally {
    child.kill();
    await stopped;
  }
}

const browser = new BrowserSession(executable);
const read = (expression) => browser.evaluate(expression);
const until = (expression, label, timeout) => waitFor(() => read(expression), label, timeout);
function click(selector) {
  return read('document.querySelector(' + JSON.stringify(selector) + ').click()');
}

async function openConsoleLesson(ref) {
  await read('document.querySelector("#lessons").value = ' + JSON.stringify(ref));
  await click('#load');
  await until('document.querySelector("#current").textContent === ' + JSON.stringify(ref), 'Console lesson ' + ref);
}

try {
  await browser.start();
  await browser.resize(1280, 900);
  await withServer('apps/console/server.mjs', 'VESSION_CONSOLE_PORT', async (origin) => {
    await browser.navigate(origin + '/dev'); // the full-tools layout holds the controls this check drives
    await until('!!document.querySelector("#lessons option[value=\\"examples/smoke-circle-starter\\"]")', 'Console fixtures');
    await openConsoleLesson('examples/smoke-circle-starter');
    await click('#cplay');
    await until('document.querySelector("#player-dialog").open && !!document.querySelector("#win-foot .vp-controls")', 'compiled Console preview');
    assert.equal(await read('document.activeElement === document.querySelector("#player .vession-player")'), true);
    await read('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))');
    await until('Number(document.querySelector(".vp-seek").value) > 0', 'Console keyboard seek');
    await read('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))');
    await until('Number(document.querySelector(".vp-seek").value) === 0', 'Console keyboard seek back');
    await read('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }))');
    await until('document.querySelector("#player .vp-status").textContent === "Playing"', 'Console playback');
    await click('#review');
    await until('!document.querySelector("#load").disabled && document.querySelector("#shot").naturalWidth > 0', 'review screenshots', 120_000);
    await openConsoleLesson('examples/inside-an-aircraft-jet-engine-from-factory-assembly-to-flight');
    assert.equal(await read('document.querySelector("#open-player").disabled'), true);
    assert.equal(await read('document.querySelector("#player").childElementCount'), 0);
    assert.deepEqual(browser.drainErrors(), []);
    console.log('PASS Console compile, keyboard seek and play, review screenshots, and preview cleanup on lesson change.');
    await browser.navigate(origin + '/');
    await until('!!document.querySelector("#main h1")', 'Site home route');
    await browser.navigate(origin + '/create/video?template=illustrated-story&step=1');
    await until('!!document.querySelector("#purpose-creator") && !!document.querySelector("#script")', 'Site create flow');
    assert.deepEqual(browser.drainErrors(), []);
    console.log('PASS Site home and create flow load without runtime errors.');
  });
  await withServer('apps/studio/server.mjs', 'VESSION_STUDIO_PORT', async (origin) => {
    await browser.navigate(origin + '/');
    await until('document.querySelector("#status").textContent.startsWith("Valid")', 'initial Studio preview');
    await read(`(() => {
      const host = document.querySelector('#player');
      const add = host.addEventListener.bind(host);
      window.previewListeners = 0;
      host.addEventListener = (...args) => { window.previewListeners++; return add(...args); };
      const picker = document.querySelector('#source-select');
      picker.value = 'examples/inside-an-aircraft-jet-engine-from-factory-assembly-to-flight.json';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until('document.querySelector("#player .vp-title").textContent === "Inside an Aircraft Jet Engine: From Factory Assembly to Flight"', 'new Studio preview');
    assert.equal(await read('window.previewListeners'), 0);
    assert.deepEqual(browser.drainErrors(), []);
    console.log('PASS Studio lesson switch without re-registering preview listeners.');
  });
} finally {
  await browser.close();
}
