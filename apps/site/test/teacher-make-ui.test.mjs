// @vitest-environment jsdom
/* global document, history, location, sessionStorage, localStorage */
// The Teacher V4 lesson workspace (?teacher=4) in jsdom: what is shown before any AI reply exists, and where old addresses go.
// Compiling, playing and the real AI reply are covered by the benchmark runs in docs/teacher-v4 (NOT RUN here: no browser, no provider).
import { beforeEach, describe, expect, it } from 'vitest';
import { viewExplain } from '../explain.js';
import { emptyDraft } from '../teacher-flow.mjs';

let main; const seen = [];
const go = (u) => { history.pushState({}, '', u); };
const show = (url) => { history.replaceState({}, '', url); main.replaceChildren(viewExplain({ announce: (t) => seen.push(t), go })); };
const draft = (o = {}) => ({ ...emptyDraft(), card: 'problem', path: 'quick', subject: 'Physics', content: 'Near point 1 m. Find the lens power.', aud: { ...emptyDraft().aud, kind: 'school', class: 10 }, ...o });
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); seen.length = 0; main = document.createElement('main'); document.body.replaceChildren(main); });

describe('lesson workspace', () => {
  it('shows the choices with Change links, plain steps and no JSON or V3 fields', () => {
    sessionStorage.setItem('vession.teacher.v4.draft', JSON.stringify(draft({ style: 'coloured' })));
    show('/create/explanation?teacher=4');
    expect(main.querySelector('h1').textContent).toBe('Create your lesson');
    const rows = Object.fromEntries([...main.querySelectorAll('.tf-review-row')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent]));
    expect(rows).toMatchObject({ Teaching: 'Solve a problem', Style: 'Coloured', Activities: 'On' });
    expect(main.querySelector('a[aria-label="Change Style"]').getAttribute('href')).toBe('/create/explanation/teacher?step=style&return=review');
    expect([...main.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['1. Create using your AI tool', '2. Your main lesson']);
    expect(main.textContent).toMatch(/Vession does not write the lesson in this version/);
    expect(main.querySelector('#ex-brief')).toBeNull();
    expect([...main.querySelectorAll('button')].map((b) => b.textContent)).toContain('Copy instructions');
  });
  it('sends an incomplete draft back to the wizard instead of showing a broken page', () => {
    show('/create/explanation?teacher=4');
    expect(location.search).toBe('?step=type');
    expect(main.querySelector('h1').textContent).toBe('What would you like to teach?');
    sessionStorage.setItem('vession.teacher.v4.draft', JSON.stringify(draft({ content: '' })));
    show('/create/explanation?teacher=4');
    expect(location.search).toBe('?step=content');
  });
  it('opens an old V3 generation address in the wizard on the same card and keeps the old typed text', () => {
    localStorage.setItem('vession-explain-draft', JSON.stringify({ brief: 'Old question text', audience: 'Class 9' }));
    show('/create/explanation?format=problem&variant=steps&goal=difficult&style=steps');
    expect(location.pathname).toBe('/create/explanation/teacher');
    expect(main.querySelector('h1').textContent).toBe('Who is this for, and what is the material?');
    expect(main.querySelector('#content').value).toBe('Old question text');
    expect(main.querySelector('#adv-diff').value).toBe('harder');
  });
  it('leaves the plain Quick Explanation page unchanged', () => {
    show('/create/explanation');
    expect(main.querySelector('h1').textContent).toBe('Quick Explanation');
    expect(main.querySelector('#ex-brief')).not.toBeNull();
  });
});
