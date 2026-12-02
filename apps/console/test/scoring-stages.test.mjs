// @vitest-environment jsdom
/* global document */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { STAGES, buildReport } from '../scoring.mjs';
import { loadRegistry, loadRubric } from '../quality-store.mjs';
import { initQualityPanel } from '../quality-ui.js';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const rubric = loadRubric(ROOT);
const registry = loadRegistry(ROOT, 'test');
const text = readFileSync(join(ROOT, 'lessons/templates/interactive/select-diagram-component.json'), 'utf8');
const make = (over = {}) => buildReport({ source: JSON.parse(text), sourceText: text, compile: { ok: true, errors: [], canonicalBytes: 1, gzipBytes: 1 }, registry, rubric, now: 'x', ...over });
const kind = (r, k) => r.scores.find((s) => s.kind === k);

describe('where the points are lost', () => {
  it('splits every score into earned, room to improve and not checked, always summing to 100', () => {
    const r = make({ brief: { grade: 'Class 8', objectives: 'a', minutes: '5' }, promptText: 'x' });
    for (const s of r.scores) {
      const { earned, lost, unchecked } = s.parts;
      expect(earned + lost + unchecked).toBe(100);
    }
  });
  it('a verified rating of 4 earns all of its weight; an unrated check is not checked, never lost', () => {
    const base = make();
    const ratings = [{ id: 'r', at: 'x', kind: 'VQS', criterionId: 'vqs.correctness', rating: 4, note: 'ok', reviewer: 'T', boundHash: base.sourceHash }];
    const rated = kind(make({ ratings }), 'VQS').criteria.find((c) => c.id === 'vqs.correctness');
    expect(rated.earned).toBeCloseTo(25 / 100 * 100 / (100 / 100), 0);
    expect(rated.lost).toBe(0);
    const unrated = kind(base, 'VQS').criteria.find((c) => c.id === 'vqs.correctness');
    expect(unrated).toMatchObject({ earned: 0, lost: 0 });
    expect(unrated.unchecked).toBeGreaterThan(0);
  });
  it('N/A criteria carry no points', () => {
    const base = make();
    const ratings = [{ id: 'n', at: 'x', kind: 'VQS', criterionId: 'vqs.motion', notApplicable: true, note: 'static', reviewer: 'T', boundHash: base.sourceHash }];
    const c = kind(make({ ratings }), 'VQS').criteria.find((x) => x.id === 'vqs.motion');
    expect([c.earned, c.lost, c.unchecked]).toEqual([0, 0, 0]);
  });
  it('tags each problem with its workflow stage', () => {
    const src = JSON.parse(text);
    src.metadata.objectives = ['Let students rearrange the equation by dragging terms'];
    src.scenes[0].events.push({ tick: 60, op: 'ADD', id: 'a', kind: 'diagramText', geom: [100, 100, 'Radius', 1], style: { fontSize: [1, 30] } },
      { tick: 60, op: 'ADD', id: 'b', kind: 'diagramText', geom: [110, 104, 'Diameter', 1], style: { fontSize: [1, 30] } });
    const brief = { grade: 'Class 8', objectives: 'Use freehand drawing', minutes: '5' };
    const r = make({ source: src, sourceText: JSON.stringify(src), brief, promptText: 'Default sequence\nIMPLEMENTED' });
    const stageOf = (re) => r.diagnostics.find((d) => re.test(d.id))?.stage;
    expect(stageOf(/text-overlap/)).toBe('lesson');
    expect(stageOf(/^pqs\.compat\.unsupported/)).toBe('brief');
    expect(stageOf(/^cus\.gap/)).toBe('engine');
    expect(stageOf(/^vqs\.correctness\.review/)).toBe('review');
  });
  it('summarises the workflow in order and names the weakest parts', () => {
    const r = make({ brief: { grade: 'Class 8', objectives: 'a', minutes: '5' }, promptText: 'x' });
    expect(r.stages.map((s) => s.id)).toEqual(STAGES.map((s) => s.id));
    expect(r.stages[3].checksUnchecked).toBeGreaterThan(0);
    expect(r.weakest.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < r.weakest.length; i += 1) expect(r.weakest[i - 1].lost).toBeGreaterThanOrEqual(r.weakest[i].lost);
  });
});

describe('gauges and workflow in the panel', () => {
  const html = readFileSync(join(ROOT, 'apps/console/index.html'), 'utf8');
  const section = /<section id="qscore"[\s\S]*?<\/section>/.exec(html)[0];
  const byId = (id) => document.getElementById(id);
  const mount = (report) => {
    document.body.innerHTML = `${section}<div id="player"></div>`;
    return initQualityPanel({ $: byId, api: vi.fn(async () => ({ report, history: [], compared: null, timingMs: 1 })), getRef: () => 'examples/x', getPlayer: () => null, openPlayer() {} });
  };
  it('draws three circular gauges whose accessible name repeats the numbers', async () => {
    const r = make();
    await mount(r).refresh('t', { immediate: true });
    const gauges = document.querySelectorAll('#q-cards svg.q-gauge');
    expect(gauges).toHaveLength(3);
    const label = gauges[0].getAttribute('aria-label');
    const p = r.scores[0].parts;
    expect(label).toContain(`${p.earned} earned`);
    expect(label).toContain(`${p.unchecked} not checked`);
    expect(document.querySelectorAll('#q-cards .q-arc-earned, #q-cards .q-arc-unchecked').length).toBeGreaterThan(0);
  });
  it('shows the four stages in order and filters problems when one is chosen', async () => {
    const r = make();
    await mount(r).refresh('t', { immediate: true });
    const names = [...document.querySelectorAll('.q-flow li .q-flow-n')].map((n) => n.textContent);
    expect(names).toEqual(['1. Your brief', '2. Lesson file', '3. Engine', '4. Needs a person']);
    [...document.querySelectorAll('.q-flow button')][3].click();
    expect(byId('q-detail').textContent).toContain('Problems from: Needs a person');
    expect(byId('q-detail').textContent).toContain('Watch the lesson in the player');
  });
  it('lists weakest parts with where each one comes from', async () => {
    const r = make();
    await mount(r).refresh('t', { immediate: true });
    const rows = document.querySelectorAll('.q-weak-row');
    expect(rows.length).toBe(r.weakest.length);
    if (rows.length) expect(rows[0].textContent).toMatch(/Comes from: (Your brief|Lesson file|Engine)/);
  });
});
