// @vitest-environment jsdom
/* global document, Event */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildReport, snapshotOf } from '../scoring.mjs';
import { loadRegistry, loadRubric } from '../quality-store.mjs';
import { initQualityPanel } from '../quality-ui.js';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const rubric = loadRubric(ROOT);
const registry = loadRegistry(ROOT, 'test');
const text = readFileSync(join(ROOT, 'lessons/examples/class8-maths-circles-intro-01.json'), 'utf8');
const html = readFileSync(join(ROOT, 'apps/console/index.html'), 'utf8');
const section = /<section id="qscore"[\s\S]*?<\/section>/.exec(html)[0];
const byId = (id) => document.getElementById(id);
const make = (over = {}) => buildReport({ source: JSON.parse(text), sourceText: text, compile: { ok: true, errors: [], canonicalBytes: 2000, gzipBytes: 900 }, registry, rubric, now: '2026-12-02T00:00:00.000Z', ...over });
const settle = () => new Promise((r) => setTimeout(r, 0));
const reply = (report, extra = {}) => ({ report, history: [], compared: null, timingMs: 1, ...extra });
const withOverlap = () => {
  const src = JSON.parse(text);
  src.scenes[0].events.push(
    { tick: 60, op: 'ADD', id: 'a-label', kind: 'diagramText', geom: [100, 100, 'Radius', 1], style: { fontSize: [1, 30] } },
    { tick: 60, op: 'ADD', id: 'b-label', kind: 'diagramText', geom: [110, 104, 'Diameter', 1], style: { fontSize: [1, 30] } },
  );
  return make({ source: src, sourceText: JSON.stringify(src) });
};

function mount(api, extra = {}) {
  document.body.innerHTML = `${section}<input id="canon-grade"><input id="canon-locale"><input id="canon-minutes"><textarea id="canon-objectives"></textarea><textarea id="canon-chapter"></textarea><input id="canon-feedback"><div id="player"></div>`;
  return initQualityPanel({ $: byId, api, getRef: () => 'examples/x', getPlayer: () => extra.player ?? null, openPlayer: extra.openPlayer ?? (() => {}) });
}
const button = (root, label) => [...root.querySelectorAll('button')].find((b) => b.textContent === label);
const findIssue = (needle) => { for (let i = 0; i < 8 && !byId('q-detail').textContent.includes(needle); i += 1) byId('q-next').click(); };

describe('quality panel', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('shows three independent cards with plain words and no combined score', async () => {
    const panel = mount(vi.fn(async () => reply(make())));
    await panel.refresh('t', { immediate: true });
    const cards = document.querySelectorAll('#q-cards article');
    expect([...cards].map((c) => c.querySelector('h3').textContent)).toEqual(['Lesson quality', 'Prompt quality', 'Use of Vession tools']);
    expect(byId('q-cards').textContent).toContain('Not checked yet');
    expect(byId('q-cards').textContent).toContain('Source-only estimate');
    expect(byId('q-cards').textContent).not.toMatch(/combined|overall/i);
  });

  it('asks the user to choose a lesson, and a blocking error is announced as an alert', async () => {
    const empty = buildReport({ source: null, sourceText: '', compile: null, registry, rubric, now: 'x' });
    const panel = mount(vi.fn(async () => reply(empty)));
    await panel.refresh('t', { immediate: true });
    expect(byId('q-empty').hidden).toBe(false);
    expect(byId('q-empty').textContent).toContain('Choose a lesson to check its quality');
    const bad = make({ compile: { ok: false, errors: [{ path: '/x', message: 'broken' }], canonicalBytes: 0 } });
    const p2 = mount(vi.fn(async () => reply(bad)));
    await p2.refresh('t', { immediate: true });
    expect(byId('q-blocking').hidden).toBe(false);
    expect(byId('q-blocking').getAttribute('role')).toBe('alert');
    expect(byId('q-blocking').textContent).toContain('/x: broken');
  });

  it('ignores a stale response that finishes after a newer one', async () => {
    let release;
    const slow = new Promise((r) => { release = r; });
    const older = make({ sourceText: text.replace('Circles', 'OLD') });
    const newer = make();
    let n = 0;
    const api = vi.fn(async () => { n += 1; if (n === 1) { await slow; return reply(older); } return reply(newer); });
    const panel = mount(api);
    const first = panel.refresh('a', { immediate: true });
    await settle();
    await panel.refresh('b', { immediate: true });
    release(); await first; await settle();
    expect(byId('qscore').getAttribute('aria-busy')).toBe('false');
    expect(byId('q-detail-host').textContent).toContain(newer.sourceHash.slice(0, 8));
    expect(byId('q-detail-host').textContent).not.toContain(older.sourceHash.slice(0, 8));
  });

  it('Show me seeks the existing player seek bar, or says to run the lesson first', async () => {
    const api = vi.fn(async () => reply(withOverlap()));
    const open = vi.fn();
    const panel = mount(api, { player: {}, openPlayer: open });
    document.getElementById('player').innerHTML = '<input class="vp-seek" type="range" min="0" max="9000" step="0.1">';
    const seen = [];
    document.querySelector('.vp-seek').addEventListener('input', (e) => seen.push(e.target.value));
    await panel.refresh('t', { immediate: true });
    button(byId('q-cards'), 'Improve lesson').click();
    findIssue('Radius');
    button(byId('q-detail'), 'Show me').click();
    expect(open).toHaveBeenCalled();
    expect(seen).toHaveLength(1);
    expect(byId('q-status').textContent).toMatch(/Moved the player to/);

    const lonely = mount(api, { player: null });
    await lonely.refresh('t', { immediate: true });
    findIssue('Radius');
    button(byId('q-detail'), 'Show me').click();
    expect(byId('q-status').textContent).toMatch(/Run the lesson first/);
  });

  it('Mark reviewed opens a form that needs a note and posts the persons own rating', async () => {
    const report = make();
    const api = vi.fn(async (path) => (path === '/api/quality-rating' ? { saved: {} } : reply(report)));
    const panel = mount(api);
    await panel.refresh('t', { immediate: true });
    button(byId('q-detail'), 'Mark reviewed').click();
    const form = byId('q-detail').querySelector('form');
    expect(form.querySelector('#q-form-note').required).toBe(true);
    expect(form.querySelector('select[name=rating]').value).toBe('3');
    form.elements.note.value = 'Watched all scenes'; form.elements.reviewer.value = 'Teacher'; form.elements.rating.value = '2';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await settle();
    const call = api.mock.calls.find((c) => c[0] === '/api/quality-rating');
    expect(call[1]).toMatchObject({ rating: 2, note: 'Watched all scenes', reviewer: 'Teacher', notApplicable: false });
  });

  it('editing a prompt field requests a fresh report once, after the debounce', async () => {
    vi.useFakeTimers();
    const api = vi.fn(async () => reply(make()));
    mount(api);
    const f = byId('canon-objectives');
    for (const v of ['a', 'ab', 'abc']) { f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); }
    expect(api).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(450);
    expect(api).toHaveBeenCalledTimes(1);
    expect(api.mock.calls[0][1].brief.objectives).toBe('abc');
    vi.useRealTimers();
  });

  it('shows a comparison only when the server says it is comparable', async () => {
    const report = make();
    const compared = {
      VQS: { comparable: false, reason: 'The scoring rules changed between these two checks, so the numbers are not comparable.' },
      PQS: { comparable: true, scoreDelta: 5, coverageDelta: 10 }, CUS: { comparable: false, reason: 'x' },
    };
    const panel = mount(vi.fn(async () => reply(report, { history: [snapshotOf(report)], compared })));
    await panel.refresh('t', { immediate: true });
    expect(byId('q-cards').textContent).toContain('not comparable');
    expect(byId('q-cards').textContent).toContain('+5 points, +10% checked');
  });
});
