// @vitest-environment jsdom
/* global document, Event */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { initBriefPlan, objectiveLines, serializePlan } from '../brief-plan.js';
import { appendFeedback, fixesAsFeedback, initQualityPanel } from '../quality-ui.js';
import { buildAuthoringPrompt } from '../quality.mjs';
import { buildReport } from '../scoring.mjs';
import { loadRegistry, loadRubric } from '../quality-store.mjs';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const rubric = loadRubric(ROOT);
const registry = loadRegistry(ROOT, 'test');
const text = readFileSync(join(ROOT, 'lessons/templates/interactive/select-diagram-component.json'), 'utf8');
const html = readFileSync(join(ROOT, 'apps/console/index.html'), 'utf8');
const byId = (id) => document.getElementById(id);
const make = (over = {}) => buildReport({ source: JSON.parse(text), sourceText: text, compile: { ok: true, errors: [], canonicalBytes: 1, gzipBytes: 1 }, registry, rubric, now: 'x', ...over });
const withOverlap = () => {
  const src = JSON.parse(text);
  src.scenes[0].events.push({ tick: 60, op: 'ADD', id: 'a', kind: 'diagramText', geom: [100, 100, 'Radius', 1], style: { fontSize: [1, 30] } },
    { tick: 60, op: 'ADD', id: 'b', kind: 'diagramText', geom: [110, 104, 'Diameter', 1], style: { fontSize: [1, 30] } });
  return make({ source: src, sourceText: JSON.stringify(src) });
};
const type = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };

describe('plan serialisation', () => {
  it('lists objectives without blanks and caps them', () => {
    expect(objectiveLines('a\n\n  b  \n')).toEqual(['a', 'b']);
    expect(objectiveLines(Array.from({ length: 40 }, (_, i) => `o${i}`).join('\n'))).toHaveLength(20);
  });
  it('writes only filled parts, in a fixed order, and nothing when empty', () => {
    expect(serializePlan(['Chords', 'Radius'], [{ try: 'drag an end', draw: 'a circle' }, {}])).toBe('Objective 1: Chords\n  Draw: a circle\n  Learner tries: drag an end');
    expect(serializePlan(['Chords'], [])).toBe('');
  });
});

describe('plan template in the page', () => {
  const mount = () => {
    document.body.innerHTML = '<textarea id="canon-objectives"></textarea><div id="plan-host"></div><textarea id="canon-plan"></textarea>';
    initBriefPlan({ $: byId });
  };
  it('makes one group per objective line and keeps typed values when objectives change', () => {
    mount();
    type(byId('canon-objectives'), 'Chords\nRadius');
    expect(document.querySelectorAll('.plan-row')).toHaveLength(2);
    type(byId('plan-0-try'), 'drag an end');
    expect(byId('canon-plan').value).toContain('Objective 1: Chords');
    expect(byId('canon-plan').value).toContain('Learner tries: drag an end');
    type(byId('canon-objectives'), 'Chords (renamed)\nRadius\nDiameter');
    expect(document.querySelectorAll('.plan-row')).toHaveLength(3);
    expect(byId('plan-0-try').value).toBe('drag an end');
    expect(byId('canon-plan').value).toContain('Objective 1: Chords (renamed)');
  });
  it('tells the quality check when the plan changes', () => {
    mount();
    const seen = vi.fn(); byId('canon-plan').addEventListener('input', seen);
    type(byId('canon-objectives'), 'Chords');
    type(byId('plan-0-move'), 'chord slides');
    expect(seen).toHaveBeenCalled();
  });
  it('the page has the hidden field, the template and a multi-line feedback box', () => {
    expect(html).toMatch(/id="canon-plan"/);
    expect(html).toMatch(/id="plan-host"/);
    expect(html).toMatch(/<textarea id="canon-feedback"/);
  });
});

describe('plan reaches the prompt and the prompt score', () => {
  const plan = 'Objective 1: Chords\n  Move: the chord slides\n  Learner tries: drag one end';
  it('adds a fenced plan section only when a plan exists', () => {
    const withPlan = buildAuthoringPrompt(ROOT, { grade: 'Class 8', objectives: 'Chords', plan }).text;
    expect(withPlan).toContain('Lesson plan per objective');
    expect(withPlan).toContain('Learner tries: drag one end');
    expect(buildAuthoringPrompt(ROOT, { grade: 'Class 8', objectives: 'Chords' }).text).not.toContain('Lesson plan per objective');
  });
  it('a concrete plan raises the movement-and-interaction estimate; it never counts as verified', () => {
    const brief = { grade: 'Class 8', objectives: 'Understand the idea', minutes: '5' };
    const motion = (b) => make({ brief: b, promptText: buildAuthoringPrompt(ROOT, b).text }).scores[1].criteria.find((c) => c.id === 'pqs.motion');
    const without = motion(brief); const withPlan = motion({ ...brief, plan });
    expect(withPlan.estimate).toBeGreaterThan(without.estimate);
    expect(withPlan.verification).toBe('estimate');
  });
});

describe('fixes become feedback for the next draft', () => {
  it('includes lesson problems and engine limits, never brief problems or review prompts', () => {
    const lines = fixesAsFeedback(withOverlap());
    expect(lines.some((l) => l.includes('Diameter') && l.startsWith('- '))).toBe(true);
    expect(lines.some((l) => /Nobody has checked/.test(l))).toBe(false);
    const gap = make({ source: { ...JSON.parse(text), metadata: { ...JSON.parse(text).metadata, objectives: ['Let students rearrange the equation by dragging terms'] } }, sourceText: text.replace('Circles', 'X') });
    expect(fixesAsFeedback(gap).some((l) => l.startsWith('- Do not rely on'))).toBe(true);
    expect(fixesAsFeedback(null)).toEqual([]);
    const brief = { grade: 'Class 8' };
    expect(fixesAsFeedback(make({ brief, promptText: buildAuthoringPrompt(ROOT, brief).text })).some((l) => /brief is missing/.test(l))).toBe(false);
  });
  it('appends under one header, keeps the teachers text, and never duplicates', () => {
    const first = appendFeedback('Use simple words.', ['- Fix A', '- Fix B']);
    expect(first.added).toBe(2);
    expect(first.text.startsWith('Use simple words.')).toBe(true);
    expect(first.text.match(/Fix these in the lesson/g)).toHaveLength(1);
    const second = appendFeedback(first.text, ['- Fix B', '- Fix C']);
    expect(second.added).toBe(1);
    expect(second.text.match(/Fix these in the lesson/g)).toHaveLength(1);
    expect(second.text).toContain('Use simple words.');
    expect(appendFeedback(second.text, ['- Fix C']).added).toBe(0);
    expect(appendFeedback('', ['- X']).text).toBe('Fix these in the lesson (from the quality check):\n- X');
    expect(appendFeedback('', ['- ' + 'z'.repeat(9000)]).text.length).toBeLessThanOrEqual(3800);
  });
  it('the panel button fills Teacher feedback once and says so when asked again', async () => {
    const section = /<section id="qscore"[\s\S]*?<\/section>/.exec(html)[0];
    document.body.innerHTML = `${section}<textarea id="canon-feedback"></textarea><div id="player"></div>`;
    const report = withOverlap();
    const panel = initQualityPanel({ $: byId, api: vi.fn(async () => ({ report, history: [], compared: null, timingMs: 1 })), getRef: () => 'examples/x', getPlayer: () => null, openPlayer() {} });
    await panel.refresh('t', { immediate: true });
    const seen = vi.fn(); byId('canon-feedback').addEventListener('input', seen);
    byId('q-to-feedback').click();
    expect(byId('canon-feedback').value).toContain('Diameter');
    expect(seen).toHaveBeenCalled();
    expect(byId('q-status').textContent).toMatch(/Added \d+ fix/);
    byId('q-to-feedback').click();
    expect(byId('q-status').textContent).toMatch(/already in Teacher feedback/);
  });
});
