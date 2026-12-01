// @vitest-environment jsdom
/* global document, DOMParser, Event */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const sample = 'samples/test-sample';
const fixture = 'fixtures/test-fixture';
const byId = id => document.getElementById(id);
const { destroy, mountPlayer } = vi.hoisted(() => {
  const destroy = vi.fn();
  const mountPlayer = vi.fn((host) => {
    const board = host.ownerDocument.createElement('section');
    board.className = 'vession-player';
    host.append(board);
    return { destroy: () => { board.remove(); destroy(); }, pause() {} };
  });
  return { destroy, mountPlayer };
});
vi.mock('@vession/player', () => ({ mountPlayer }));
vi.mock('@vession/codec', () => ({ decodeLessonStrict: () => ({}) }));

const routes = vi.fn(async (target, options) => {
  const url = new URL(target, 'http://127.0.0.1:4175');
  let payload;
  if (url.pathname.startsWith('/apps/console/prompt-kit/') || url.pathname.startsWith('/docs/external-authoring/')) {
    const body = url.pathname.endsWith('index.json') ? JSON.stringify({ subjects: [{ name: 'Physics', file: '01-physics.md', topic: 'Projectile motion' }] }) : `TEXT:${url.pathname}`;
    return { ok: true, status: 200, text: async () => body };
  }
  switch (url.pathname) {
    case '/api/lessons': payload = { lessons: [
      { ref: sample, id: 'test-sample', dir: 'samples' },
      { ref: fixture, id: 'test-fixture', dir: 'fixtures' },
    ] }; break;
    case '/api/lesson': payload = { text: '{}' }; break;
    case '/api/audio-status': payload = { planExists: true, cueCount: 1 }; break;
    case '/api/audio-plan': payload = {
      plan: { scenes: [{ sceneId: 'intro', cues: [{ id: 'cue-1', fromTick: 0, toTick: 10, text: 'Sample narration' }] }] },
      durations: { intro: 30 }, voices: ['test_voice'],
    }; break;
    case '/api/run': {
      const { action } = JSON.parse(options.body);
      payload = { action, label: action, status: 'done', exitCode: 0, runId: action === 'review' ? 'review-1' : null };
      break;
    }
    case '/api/report': payload = { text: 'Browser review report' }; break;
    case '/api/shots': payload = { files: ['desktop.png', 'mobile.png'] }; break;
    case '/api/shot':
    case '/api/output':
      return { ok: true, blob: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) };
    default: throw new Error('Unexpected route ' + url.pathname);
  }
  return { ok: true, json: async () => payload };
});

beforeAll(async () => {
  const html = new DOMParser().parseFromString(readFileSync('apps/console/index.html', 'utf8'), 'text/html');
  document.documentElement.replaceChildren(html.head, html.body);
  vi.stubGlobal('fetch', routes);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:http://127.0.0.1:4175/screenshot'; }
    static revokeObjectURL() {}
  });
  const dialog = byId('player-dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  byId('output').scrollIntoView = vi.fn();
  await import('../console.js');
  await vi.waitFor(() => expect(byId('lessons').options).toHaveLength(2));
});

it('loads the console script without duplicate top-level audio declarations', async () => {
  const source = readFileSync('apps/console/console.js', 'utf8');
  expect((source.match(/\blet audio = null;/g) ?? [])).toHaveLength(1);
  expect((source.match(/\blet audioRef = null;/g) ?? [])).toHaveLength(1);
  expect(byId('prompt-folder').href).toBe('https://drive.google.com/drive/folders/1eOpLPHqU5cZouj30hQi1YA8DD3veiCQf');
  expect(byId('load').hidden).toBe(true);
  expect(byId('h-audio').textContent).toContain('2. Add audio');
  expect(byId('sample-showcase')).toBeTruthy();
});

it('offers subject prompts and keeps the file and lesson pickers', async () => {
  await vi.waitFor(() => expect(byId('kit-subject').options).toHaveLength(2));
  expect(byId('file')).toBeTruthy();
  expect(byId('lessons')).toBeTruthy();
  byId('kit-subject').value = '01-physics.md';
  byId('kit-subject').dispatchEvent(new Event('change'));
  expect(byId('kit-topic').value).toBe('Projectile motion');
  let saved = '';
  const blobs = [];
  URL.createObjectURL = (blob) => { blobs.push(blob); return 'blob:x'; };
  byId('kit-dl-all').click();
  await vi.waitFor(() => expect(blobs).toHaveLength(1));
  saved = await blobs[0].text();
  for (const part of ['schemaVersion: 1', 'TEXT:/apps/console/prompt-kit/01-UNIVERSAL-PRE-PROMPT.md', 'TEXT:/apps/console/prompt-kit/subjects/01-physics.md', 'TEXT:/docs/external-authoring/authoring-reference.md', 'Generate: Physics']) expect(saved).toContain(part);
  byId('kit-to-paste').click();
  expect(byId('editor').open).toBe(true);
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function select(ref) {
  byId('lessons').value = ref;
  byId('lessons').dispatchEvent(new document.defaultView.Event('change'));
  await vi.waitFor(() => expect(byId('current').textContent).toBe(ref));
}

async function compilePreview() {
  byId('cplay').click();
  await vi.waitFor(() => expect(byId('player-dialog').open, byId('dlg-status').textContent).toBe(true));
}

it('drops the old preview and narration editor when selecting a different lesson', async () => {
  await select(sample);
  await vi.waitFor(() => expect(byId('audio-voice').value).toBe('test_voice'));
  expect(byId('audio-scenes').textContent).toContain('intro');
  await compilePreview();
  expect(mountPlayer).toHaveBeenLastCalledWith(byId('player'), {}, { fullscreenTarget: byId('player-window') });
  expect(byId('open-player').disabled).toBe(false);

  await select(fixture);
  expect(destroy).toHaveBeenCalledOnce();
  expect(byId('player').childElementCount).toBe(0);
  expect(byId('audio-scenes').childElementCount).toBe(0);
  expect(byId('open-player').disabled).toBe(true);
});

it('reads the screenshot list as JSON and renders the selected screenshot as binary', async () => {
  await compilePreview();
  byId('review').click();
  await vi.waitFor(() => expect(byId('shot-pick').options).toHaveLength(2));
  await vi.waitFor(() => expect(byId('shot').src).toMatch(/^blob:/));
  expect(byId('shots').hidden).toBe(false);
});
