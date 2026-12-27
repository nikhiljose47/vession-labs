// @vitest-environment jsdom
/* global document, window, history, location, sessionStorage, localStorage */
// Quick Experiment: its page, its own draft, and the shared Teacher path behind it. jsdom does no layout or hit-testing; no AI is called.
import { cwd } from 'node:process';
import { beforeEach, describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { viewExperiment } from '../experiment.js';
import { EXPERIMENT_KEY, EXPERIMENT_MAKE, PARTS, STARTERS, checkExperiment, emptyExperiment, experimentDraft, experimentReady, fromStarter, sanitizeExperiment } from '../experiment.mjs';
import { viewExplain } from '../explain.js';
import { DRAFT_KEY, emptyDraft, sanitizeDraft, toRequest } from '../teacher-flow.mjs';
import { APPROACHES, resolveTeaching } from '../teaching-policy.mjs';
import { prepareCoachLesson, teacherBrief } from '../teacher.mjs';
import { buildAuthoringPrompt } from '../../console/quality.mjs';

const briefOf = (e) => { const r = resolveTeaching(toRequest(experimentDraft(e))); expect(r.errors ?? []).toEqual([]); return teacherBrief({ resolved: r.resolved }); };

describe('the experiment instructions', () => {
  for (const s of STARTERS) it(`${s.id}: is complete, and the whole prompt carries its words, the experiment order and rules`, () => {
    const e = fromStarter(s.id); expect(experimentReady(e)).toBe(true); for (const p of PARTS) expect(e[p.id]).toBe(s[p.id]);
    const { text, warnings } = buildAuthoringPrompt(cwd(), briefOf(e)); expect(warnings).toEqual([]);
    for (const p of PARTS) expect(text).toContain(s[p.id]);
    expect(text).toContain(APPROACHES.experiment.rule); expect(text).toContain(APPROACHES.experiment.sequence); expect(text).not.toContain('one example and one non-example'); expect(text).toContain('example-spring-experiment');
  });
  for (const level of ['3', '9', 'degree']) for (const ask of [false, true]) it(`the example reply passes every check and compiles (${level}, question ${ask})`, () => {
    const b = briefOf({ ...fromStarter('spring'), level, ask }), r = prepareCoachLesson(JSON.parse(b.example), b.settings); expect(r.errors).toEqual([]);
    expect(compile(JSON.stringify(r.lesson)).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const s = r.lesson.scenes.find((x) => x.id === 'do'), top = s.events.find((x) => x.op === 'ADD' && x.id === 'b-w').geom[1], ends = s.events.filter((x) => x.op === 'MORPH' && x.id === 'b-spring').map((x) => x.geom[0].at(-1)[2]), drops = s.events.filter((x) => x.op === 'ANIMATE' && x.id === 'b-w').map((x) => top + x.to[1]);
    expect(ends).toHaveLength(2); ends.forEach((y, i) => expect(Math.abs(y - drops[i])).toBeLessThanOrEqual(1)); // the weight stays on the spring
    expect(Math.abs((ends[1] - top) - 2 * (ends[0] - top))).toBeLessThanOrEqual(2); // 10 cm is drawn twice as long as 5 cm
  });
  it('leaves every other request as it was', () => {
    const plain = toRequest({ ...emptyDraft(), card: 'concept', subject: 'Physics', content: 'x', aud: { ...emptyDraft().aud, kind: 'school' } }); expect(plain.preferences).not.toHaveProperty('approach');
    const r = resolveTeaching(plain).resolved; expect(r).not.toHaveProperty('example'); expect(r.plan.join()).toContain('one example and one non-example');
    expect(sanitizeDraft({ approach: 'nonsense' }).approach).toBeNull();
  });
});

describe('the experiment draft', () => {
  it('needs all four parts, so that no result is made up', () => {
    expect(checkExperiment(emptyExperiment()).map((x) => x.field)).toEqual(['xp-question', 'xp-apparatus', 'xp-steps', 'xp-result']);
    expect(experimentReady({ ...fromStarter('spring'), result: '  ' })).toBe(false);
  });
  it('reads damaged stored data safely', () => { expect(sanitizeExperiment({ level: '99', subject: '<b>', question: 5, ask: 'yes', extra: 1 })).toEqual(emptyExperiment()); expect(sanitizeExperiment(null)).toEqual(emptyExperiment()); });
});

describe('the page', () => {
  let main; const go = (u) => history.pushState({}, '', u), announce = () => {};
  const button = (t) => [...main.querySelectorAll('button')].find((b) => b.textContent === t), click = (t) => button(t).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  const show = (url, view) => { history.replaceState({}, '', url); main.replaceChildren(view({ go, announce })); };
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); main = document.createElement('main'); document.body.replaceChildren(main); });
  it('names what is missing beside each field and stays on the page', () => {
    show('/create/experiment', viewExperiment); click('Create experiment video');
    expect(location.pathname).toBe('/create/experiment'); expect(main.querySelectorAll('[aria-invalid=true]')).toHaveLength(4); expect(main.querySelector('#xp-result-err').textContent).toMatch(/does not make up results/);
    click('Stretching a spring'); expect(main.querySelectorAll('[aria-invalid=true]')).toHaveLength(0); expect(main.querySelector('[role=alert]').hidden).toBe(true);
  });
  it('opens the shared workspace from an example, without touching the Quick Teacher draft', () => {
    const teacher = JSON.stringify({ ...emptyDraft(), card: 'problem', content: 'My own question' }); sessionStorage.setItem(DRAFT_KEY, teacher);
    show('/create/experiment', viewExperiment); click('Stretching a spring'); click('Create experiment video');
    expect(location.pathname + location.search).toBe(EXPERIMENT_MAKE); expect(sessionStorage.getItem(DRAFT_KEY)).toBe(teacher); expect(JSON.parse(sessionStorage.getItem(EXPERIMENT_KEY)).question).toBe(STARTERS[0].question);
    show(EXPERIMENT_MAKE, viewExplain); expect(main.querySelector('h1').textContent).toBe('Create your experiment video'); expect(main.textContent).toContain(STARTERS[0].question); expect(button('Copy instructions')).toBeTruthy();
    expect([...main.querySelectorAll('a')].map((a) => a.getAttribute('href')).filter((x) => x?.includes('explanation/teacher'))).toEqual([]);
  });
  it('sends an unfinished experiment back to its own page', () => { show(EXPERIMENT_MAKE, viewExplain); expect(location.pathname).toBe('/create/experiment'); expect(main.querySelector('h1').textContent).toBe('Quick Experiment'); });
});
