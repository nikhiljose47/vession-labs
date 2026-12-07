// @vitest-environment jsdom
/* global document, window, DOMParser, Event */
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { TextEncoder } from 'node:util';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const sample = 'samples/test-sample';
const fixture = 'fixtures/test-fixture';
const byId = id => document.getElementById(id);
const bundleLesson = new Uint8Array([1, 2, 3]);
const bundleManifest = new TextEncoder().encode(JSON.stringify({
  canonical: { sha256: createHash('sha256').update(bundleLesson).digest('hex'), sizeBytes: bundleLesson.byteLength },
  assets: [],
}));
const createObjectURL = vi.fn(() => 'blob:http://127.0.0.1:4175/console');
let sampleHasBundle = false;
const { destroy, mountPlayer } = vi.hoisted(() => {
  const destroy = vi.fn();
  const mountPlayer = vi.fn((host) => {
    const board = host.ownerDocument.createElement('section');
    board.className = 'vession-player';
    board.tabIndex = 0;
    host.append(board);
    return { destroy: () => { board.remove(); destroy(); }, pause() {}, setVoiceMode() {} };
  });
  return { destroy, mountPlayer };
});
vi.mock('@vession/player', () => ({ mountPlayer, ensureSimulationModule: async () => {}, prepareLesson: async () => {} }));
vi.mock('@vession/codec', () => ({ decodeLessonStrict: () => ({}) }));

const routes = vi.fn(async (target, options) => {
  const url = new URL(target, 'http://127.0.0.1:4175');
  let payload;
  if (url.pathname.startsWith('/apps/console/prompt-kit/') || url.pathname.startsWith('/docs/external-authoring/')) {
    const body = url.pathname.endsWith('index.json') ? JSON.stringify({ subjects: [{ name: 'Physics', file: '01-physics.md', topic: 'Projectile motion' }] }) : `TEXT:${url.pathname}`;
    return { ok: true, status: 200, text: async () => body };
  }
  switch (url.pathname) {
    case '/api/spatial-prompt': payload = { text: 'spatial prompt' }; break;
    case '/api/authoring-prompt': payload = { text: 'normal prompt' }; break;
    case '/api/lessons': payload = { lessons: [
      { ref: sample, id: 'test-sample', dir: 'samples' },
      { ref: fixture, id: 'test-fixture', dir: 'fixtures' },
    ] }; break;
    case '/api/lesson': payload = { text: '{}' }; break;
    case '/api/audio-status': payload = {
      planExists: true, cueCount: 1, bundleExists: sampleHasBundle && url.searchParams.get('ref') === sample,
    }; break;
    case '/api/audio-bundle': {
      const bytes = url.searchParams.get('file') === 'manifest.json' ? bundleManifest : bundleLesson;
      return { ok: true, arrayBuffer: async () => bytes.buffer };
    }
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
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL() {}
  });
  const dialog = byId('player-dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  byId('output').scrollIntoView = vi.fn();
  await import('../console.js');
  await vi.waitFor(() => expect(byId('lessons').options).toHaveLength(3));
});

it('loads the console script without duplicate top-level audio declarations', async () => {
  const source = readFileSync('apps/console/console.js', 'utf8');
  expect((source.match(/\blet audio = null;/g) ?? [])).toHaveLength(1);
  expect((source.match(/\blet audioRef = null;/g) ?? [])).toHaveLength(1);
  expect(byId('prompt-folder').href).toBe('https://drive.google.com/drive/folders/1eOpLPHqU5cZouj30hQi1YA8DD3veiCQf');
  expect(byId('load').hidden).toBe(true);
  expect(byId('h-audio').textContent).toContain('Add audio');
  expect(byId('analyze')).toBeTruthy();
});

it('switches between the two activity tabs with the keyboard', () => {
  const tabs = byId('output').querySelectorAll('[role="tab"]');
  expect([...tabs].map(tab => tab.id)).toEqual(['tab-msgs', 'tab-out']);
  byId('tab-msgs').dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: 'ArrowRight' }));
  expect(byId('panel-out').hidden).toBe(false);
  expect(document.activeElement).toBe(byId('tab-out'));
  byId('tab-out').dispatchEvent(new document.defaultView.KeyboardEvent('keydown', { key: 'Home' }));
  expect(byId('panel-msgs').hidden).toBe(false);
  expect(byId('tab-msgs').tabIndex).toBe(0);
});

it('shows one workspace, keeps the current brief, and tracks completed content points', () => {
  const visible = () => [...document.querySelectorAll('[data-panel]')].filter(panel => !panel.hidden).map(panel => panel.id);
  expect(visible()).toEqual(['step-0']);
  expect(byId('create-box')).toBeNull();
  const steps = [...document.querySelectorAll('#workflow ol > li > button')];
  const sidebar = byId('workspace-sidebar');
  expect(sidebar.contains(byId('output'))).toBe(true);
  byId('sidebar-toggle').click();
  expect(sidebar.classList.contains('sidebar-open')).toBe(true);
  byId('sidebar-close').click();
  expect(byId('sidebar-toggle').getAttribute('aria-expanded')).toBe('false');
  expect(steps.map(step => step.querySelector('.step-number').textContent)).toEqual(['1', '2', '3', '4']);
  byId('spatial-topic').value = 'Turbines';
  const point = byId('spatial-points').querySelector('input');
  point.value = 'Show the rotor';
  point.dispatchEvent(new Event('input', { bubbles: true }));
  for (const id of ['brief-name', 'current-line', 'focus-main', 'step-prev', 'step-next']) expect(byId(id)).toBeNull();
  document.querySelector('[data-step="1"]').click();
  expect(visible()).toEqual(['step-1']);
  expect(byId('brief-progress').value).toBe(1);
  document.querySelector('[data-step="3"]').click();
  expect(visible()).toEqual(['step-3']);
  expect(document.querySelector('[aria-current="step"]').dataset.step).toBe('3');
  document.querySelector('[data-step="2"]').click();
  expect(visible()).toEqual(['step-2']);
  const savedLink = document.querySelector('a[href="#lessons"]');
  savedLink.addEventListener('click', event => event.preventDefault(), { once: true });
  savedLink.click();
  expect(visible()).toEqual(['step-0']);
  expect(byId('entry-library').hidden).toBe(false);
  document.querySelector('[data-step="0"]').click();
  expect(byId('entry-library').hidden).toBe(true);
  expect(byId('spatial-topic').value).toBe('Turbines');
});

it('starts untitled, marks no step done by visiting it, and New lesson asks before discarding', () => {
  expect(byId('lesson-title').textContent).toBe('Untitled lesson');
  for (const step of document.querySelectorAll('[data-step]')) step.click();
  expect([...document.querySelectorAll('[data-step]')].map(step => step.dataset.status)).toEqual(['idle', 'idle', 'idle', 'idle']);
  const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  byId('entry-new').click();
  expect(byId('spatial-topic').value).toBe('Turbines');
  byId('entry-new').click();
  expect(byId('spatial-topic').value).toBe('');
  expect([...byId('spatial-points').querySelectorAll('input')].every(input => input.value === '')).toBe(true);
  ask.mockRestore();
});

it('keeps the brief across modes and invalidates the previous prompt', async () => {
  byId('spatial-topic').value = 'Gear ratios';
  [...byId('spatial-points').querySelectorAll('input')].forEach((input, i) => { input.value = `point ${i + 1}`; });
  byId('spatial-prompt').click();
  await vi.waitFor(() => expect(byId('spatial-prompt-text').value).toBe('normal prompt'));
  byId('visual-mode').value = 'PURE_3D';
  byId('visual-mode').dispatchEvent(new Event('change'));
  expect(byId('spatial-topic').value).toBe('Gear ratios');
  expect(byId('spatial-prompt-text').value).toBe('');
  expect(byId('spatial-import').hidden).toBe(false);
  byId('spatial-prompt').click();
  await vi.waitFor(() => expect(byId('spatial-prompt-text').value).toBe('spatial prompt'));
  byId('visual-mode').value = 'NORMAL';
  byId('visual-mode').dispatchEvent(new Event('change'));
  expect(byId('spatial-import').hidden).toBe(true);
  expect(byId('spatial-prompt-text').value).toBe('');
});

it('offers subject prompts and keeps the file and lesson pickers', async () => {
  await vi.waitFor(() => expect(byId('kit-subject').options).toHaveLength(2));
  expect(byId('file')).toBeTruthy();
  expect(byId('lessons')).toBeTruthy();
  byId('kit-subject').value = '01-physics.md';
  byId('kit-subject').dispatchEvent(new Event('change'));
  expect(byId('kit-topic').value).toBe('Projectile motion');
  createObjectURL.mockClear();
  byId('kit-dl-all').click();
  await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalledOnce());
  const [blob] = createObjectURL.mock.calls[0];
  const saved = await blob.text();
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
  await vi.waitFor(() => expect(byId('cplay-name').title).toBe(ref));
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
  expect(mountPlayer).toHaveBeenLastCalledWith(byId('player'), {}, { resolveImageAsset: expect.any(Function), resolveModelAsset: expect.any(Function), annotation: true, loadGpu: expect.any(Function), fullscreenTarget: byId('player-window') });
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

it('downloads the exact narrated lesson and manifest from the preview, then clears them on lesson switch', async () => {
  sampleHasBundle = true;
  const anchorClick = vi.spyOn(document.defaultView.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    await select(sample);
    await compilePreview();
    expect(document.activeElement).toBe(byId('player').querySelector('.vession-player'));
    routes.mockClear();
    createObjectURL.mockClear();
    byId('dl-ves').click();
    byId('dl-manifest').click();
    expect(routes).not.toHaveBeenCalled();
    expect(anchorClick).toHaveBeenCalledTimes(2);
    const [lesson, manifest] = createObjectURL.mock.calls.map(([blob]) => blob);
    expect(new Uint8Array(await lesson.arrayBuffer())).toEqual(bundleLesson);
    expect([...new Uint8Array(await manifest.arrayBuffer())]).toEqual([...bundleManifest]);

    await select(fixture);
    await compilePreview();
    routes.mockClear();
    byId('dl-ves').click();
    expect(routes).toHaveBeenCalledWith(`/api/output?ref=${encodeURIComponent(fixture)}&kind=ves`, expect.anything());
    await vi.waitFor(() => expect(anchorClick).toHaveBeenCalledTimes(3));
  } finally {
    sampleHasBundle = false;
    anchorClick.mockRestore();
  }
});
