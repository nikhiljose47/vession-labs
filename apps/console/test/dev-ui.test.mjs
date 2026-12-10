// @vitest-environment jsdom
/* global document, Element, HTMLDialogElement */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const DEV_HTML_PATH = resolve(ROOT, 'dev/index.html');

const mockMountPlayer = vi.fn((host) => {
  host.innerHTML = '<div class="vp-controls"><input class="vp-seek" type="range" min="0" max="100" value="0" /></div>';
  return {
    destroy: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    coupledInputs: () => [],
    setCoupledInput: () => ({ ok: true }),
  };
});
const mockPrepareLesson = vi.fn(async () => {});
const mockEnsureSimulationModule = vi.fn(async () => {});
const mockDecodeLessonStrict = vi.fn(() => ({
  metadata: {
    lessonId: 'smoke-circle-starter',
    revision: 1,
    requiredCapabilities: ['core2d', 'physics1'],
  },
  assets: [{ id: 1, kind: 9, sha256: new Uint8Array(32).fill(1) }],
  scenes: [],
}));

vi.mock('@vession/player', () => ({
  ensureSimulationModule: mockEnsureSimulationModule,
  prepareLesson: mockPrepareLesson,
  mountPlayer: mockMountPlayer,
}));

vi.mock('@vession/codec', () => ({
  decodeLessonStrict: mockDecodeLessonStrict,
}));

vi.mock('@vession/gpu3d', () => ({}));
vi.mock('@vession/runtime/physics', () => ({}));
vi.mock('@dimforge/rapier3d-deterministic-compat', () => ({}));

async function flush(turns = 8) {
  for (let i = 0; i < turns; i++) {
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe('dev console HTML and runtime regressions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockMountPlayer.mockClear();
    mockPrepareLesson.mockClear();
    mockEnsureSimulationModule.mockClear();
    mockDecodeLessonStrict.mockClear();
  });

  it('keeps dev/index.html valid JSON importmap inside <head> with nothing after </html>', () => {
    const html = readFileSync(DEV_HTML_PATH, 'utf8');
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
    const match = html.match(/<script type="importmap">\s*([\s\S]*?)\s*<\/script>/);
    expect(match).not.toBeNull();
    const map = JSON.parse(match[1]);
    for (const key of [
      '@vession/gpu3d',
      '@vession/runtime/deform',
      '@vession/runtime/cloth',
      '@vession/runtime/particles',
      '@vession/runtime/coupling',
      '@vession/runtime/physics',
      '@vession/runtime/regions',
      '@dimforge/rapier3d-deterministic-compat',
      'meshoptimizer',
      'three',
    ]) {
      expect(typeof map.imports[key]).toBe('string');
      expect(map.imports[key].length).toBeGreaterThan(0);
    }
  });

  it('wires async mountPreview capability loaders and seeks the moved #win-foot .vp-seek via Show me', async () => {
    const html = readFileSync(DEV_HTML_PATH, 'utf8');
    document.documentElement.innerHTML = html.replace(/<!doctype html>\s*<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
    HTMLDialogElement.prototype.showModal ??= function showModal() { this.open = true; };
    HTMLDialogElement.prototype.close ??= function close() { this.open = false; };
    Element.prototype.scrollIntoView ??= () => {};

    const reportPayload = {
      timingMs: 8,
      history: [],
      compared: null,
      report: {
        sourceHash: 'abc12345',
        promptHash: 'def67890',
        rubricVersion: '1',
        registryHash: '98765432',
        blocking: [],
        staleRatings: [],
        weakest: [],
        stages: [{ id: 'compile', label: 'Compile', issues: 1, pointsLost: 5, checksUnchecked: 0 }],
        scores: [{
          kind: 'VQS',
          status: 'complete',
          value: 85,
          provisionalValue: null,
          advisoryValue: null,
          coverage: 100,
          parts: { earned: 85, lost: 15, unchecked: 0 },
          criteria: [],
        }],
        diagnostics: [{
          id: 'd-seek',
          kind: 'VQS',
          criterionId: 'vqs.pacing',
          stage: 'compile',
          severity: 'suggestion',
          simpleMessage: 'Check pacing at tick 20',
          hint: 'Open the preview at tick 20.',
          action: { type: 'seek', tick: 20 },
        }],
        indicators: {
          instructionSize: null,
          assets: { count: 0, bytes: 0 },
          narrationCues: 0,
          previewStatus: 'ready',
        },
        cusCounts: {},
      },
    };

    const jsonRes = (data, status = 200) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
    });

    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      const target = String(url);
      if (target === '/api/lessons') {
        return jsonRes({ lessons: [{ ref: 'examples/smoke-circle-starter', label: 'Circle starter' }] });
      }
      if (target.startsWith('/api/lesson?')) {
        return jsonRes({ ref: 'examples/smoke-circle-starter', text: '{"schemaVersion":1}', notes: [] });
      }
      if (target.startsWith('/api/audio-plan')) return jsonRes({ error: 'none' }, 404);
      if (target.startsWith('/api/audio-status')) return jsonRes({ hasPlan: false, hasAudio: false, hasBundle: false });
      if (target.startsWith('/api/feedback?')) return jsonRes({ items: [] });
      if (target.startsWith('/api/reviews?')) return jsonRes({ items: [] });
      if (target === '/api/about') return jsonRes({ console: 'dev', caretaker: 'ready' });
      if (target === '/api/ai-status') return jsonRes({ configured: false, note: 'Off' });
      if (target === '/apps/console/prompt-kit/index.json') return jsonRes({ subjects: [] });
      if (target === '/api/run' && init?.method === 'POST') {
        return jsonRes({ id: 'job-1', status: 'done', exitCode: 0, log: ['Compiled'], runId: null });
      }
      if (target.startsWith('/api/output?') && target.includes('kind=ves')) {
        return {
          ok: true,
          status: 200,
          blob: async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }),
        };
      }
      if (target === '/api/quality-report') return jsonRes(reportPayload);
      return jsonRes({});
    }));

    await import('../dev/console.js');
    await flush();

    const cplay = document.getElementById('cplay');
    cplay.click();
    await flush(12);

    expect(mockEnsureSimulationModule).toHaveBeenCalledTimes(1);
    expect(mockPrepareLesson).toHaveBeenCalledTimes(1);
    expect(mockMountPlayer).toHaveBeenCalledTimes(1);
    const [, , opts] = mockMountPlayer.mock.calls[0];
    expect(typeof opts.resolveImageAsset).toBe('function');
    expect(typeof opts.resolveModelAsset).toBe('function');
    expect(typeof opts.loadGpu).toBe('function');
    expect(typeof opts.loadPhysics).toBe('function');
    expect(typeof opts.loadRapier).toBe('function');
    expect(opts.annotation).toBe(true);
    expect(opts.fullscreenTarget).toBe(document.getElementById('player-window'));

    document.getElementById('q-recheck').click();
    await flush();

    const showBtn = Array.from(document.querySelectorAll('#q-detail-host button')).find((b) => b.textContent === 'Show me');
    expect(showBtn).toBeDefined();
    showBtn.click();
    await flush();

    const seekBar = document.querySelector('#win-foot .vp-seek');
    expect(seekBar).not.toBeNull();
    expect(seekBar.value).toBe('20');
  });
});
