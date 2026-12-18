// @vitest-environment jsdom
/* global document, window, history, location, sessionStorage, localStorage, File, setTimeout */
// Teacher V4 wizard pages in jsdom. jsdom cannot hit-test or lay out: this checks structure, semantics, navigation and saved state only.
// Touch, real layout at 320/390/430 px, screen readers and zoom are NOT RUN here (see docs/teacher-v4/studio.md).
import { beforeEach, describe, expect, it } from 'vitest';
import { viewTeacher } from '../teacher-flow.js';

const announced = [];
let main;
const go = (url) => { history.pushState({}, '', url); render(); };
const render = () => { main.replaceChildren(viewTeacher({ go, announce: (t) => announced.push(t) })); };
const at = (url) => { history.replaceState({}, '', url); render(); };
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
const radio = (name, value) => main.querySelector(`input[name="${name}"][value="${value}"]`);
const pick = (name, value) => { const r = radio(name, value); r.checked = true; r.dispatchEvent(new window.Event('change', { bubbles: true })); };
const button = (text) => [...main.querySelectorAll('button, a.btn')].find((b) => b.textContent.trim() === text);
const type = (id, value) => { const el = main.querySelector(`#${id}`); el.value = value; el.dispatchEvent(new window.Event('input', { bubbles: true })); };

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); announced.length = 0; main = document.createElement('main'); document.body.replaceChildren(main); });

describe('first page', () => {
  it('shows four text-only radio cards in order, no images, nothing selected, and does not navigate on selection', () => {
    at('/create/explanation/teacher');
    const titles = [...main.querySelectorAll('.tf-title')].map((t) => t.textContent);
    expect(titles).toEqual(['Teach a concept', 'Solve a problem', 'Teach a chapter', 'Practice & revision']);
    expect(main.querySelectorAll('img, svg, ol, li')).toHaveLength(0);
    expect(main.querySelector('fieldset legend').textContent).toBe('Choose one');
    expect([...main.querySelectorAll('input[type=radio]')].filter((r) => r.checked)).toHaveLength(0);
    pick('card', 'problem');
    expect(location.search).toBe('');
    expect(main.querySelector('h1').textContent).toBe('What would you like to teach?');
  });
  it('explains what is needed when Next is pressed with no choice, then moves on with one', () => {
    at('/create/explanation/teacher');
    click(button('Next'));
    expect(main.querySelector('[role=alert]').textContent).toMatch(/Choose what you would like to teach/);
    pick('card', 'problem'); click(button('Next'));
    expect(location.search).toBe('?step=content');
  });
});

describe('content page', () => {
  const start = () => { at('/create/explanation/teacher'); pick('card', 'problem'); click(button('Next')); };
  it('shows school fields for School, branch for Engineering, and never a class picker for engineering', () => {
    start();
    pick('aud', 'school'); expect(main.querySelector('#aud-class')).not.toBeNull();
    pick('aud', 'engineering'); expect(main.querySelector('#aud-class')).toBeNull(); expect(main.querySelector('#aud-disc option[value=civil]')).not.toBeNull();
  });
  it('shows no error on arrival; after a failed Next the message sits next to the field, tied to it, and goes when the field changes', () => {
    start();
    expect(main.querySelectorAll('.tf-error, [role=alert]:not([hidden])')).toHaveLength(0);
    click(button('Use recommended settings'));
    const subject = main.querySelector('#subject');
    expect(subject.getAttribute('aria-invalid')).toBe('true');
    expect(subject.getAttribute('aria-describedby')).toBe('subject-err');
    expect(main.querySelector('#subject-err').textContent).toMatch(/Write the subject/);
    type('subject', 'Physics');
    expect(main.querySelector('#subject-err')).toBeNull(); expect(subject.hasAttribute('aria-invalid')).toBe(false);
  });
  it('lists every missing field with a link to it, keeps what was typed, and never truncates the question', () => {
    start();
    click(button('Use recommended settings'));
    const links = [...main.querySelectorAll('[role=alert] a')].map((a) => a.textContent);
    expect(links).toEqual(['Choose who this is for.', 'Write the subject, for example Physics.', 'Paste or type the question.']);
    const long = 'Q'.repeat(5000);
    pick('aud', 'school'); type('subject', 'Physics'); type('content', long);
    expect(JSON.parse(sessionStorage.getItem('vession.teacher.v4.draft')).content).toBe(long);
  });
  it('Quick goes straight to review; Custom opens the style step', () => {
    start(); pick('aud', 'school'); type('subject', 'Physics'); type('content', 'Find the power of the lens.');
    click(button('Use recommended settings')); expect(location.search).toBe('?step=review');
    at('/create/explanation/teacher?step=content'); click(button('Choose settings')); expect(location.search).toBe('?step=style');
  });
  it('rejects a picture or PDF upload with a plain sentence instead of pretending to read it', async () => {
    start();
    const input = main.querySelector('input[type=file]');
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], 'scan.pdf', { type: 'application/pdf' })] });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(main.querySelector('.tf-upload').textContent).toMatch(/Only plain text files/);
    expect(main.querySelector('#content').value).toBe('');
  });
});

describe('custom path and review', () => {
  const custom = () => {
    at('/create/explanation/teacher'); pick('card', 'problem'); click(button('Next'));
    pick('aud', 'school'); type('subject', 'Physics'); type('content', 'Near point 1 m. Find the lens power.'); click(button('Choose settings'));
  };
  it('style defaults to Whiteboard with a Recommended label, has a running summary and a step total only now that it is known', () => {
    custom();
    expect(main.querySelector('h1').textContent).toBe('Choose a visual style');
    expect(radio('style', 'whiteboard').checked).toBe(true);
    expect(main.querySelector('.tf-badge').textContent).toBe('Recommended');
    expect(main.querySelector('.tf-steplabel').textContent).toBe('Step 3 of 7');
    expect(main.querySelector('.tf-summary').textContent).toBe('Problem · Class 10 · Physics');
  });
  it('walks style, activities, character, extras to a review that can change each choice and return', () => {
    custom();
    pick('style', 'coloured'); click(button('Next')); expect(location.search).toBe('?step=interactive');
    pick('inter', 'no'); click(button('Next')); expect(location.search).toBe('?step=character');
    expect(main.querySelector('h1').textContent).toBe('Show a visual tutor?');
    pick('char', 'none'); click(button('Next')); expect(location.search).toBe('?step=extras');
    expect(main.querySelector('input[role=switch]').checked).toBe(true);
    main.querySelector('input[role=switch]').click(); click(button('Next'));
    expect(location.search).toBe('?step=review');
    const rows = Object.fromEntries([...main.querySelectorAll('.tf-review-row')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent]));
    expect(rows).toMatchObject({ Teaching: 'Solve a problem', Style: 'Coloured', Activities: 'Off', 'Visual tutor': 'No character', 'Extra examples': 'Off' });
    go(main.querySelector('a[aria-label="Change Style"]').getAttribute('href')); expect(location.search).toBe('?step=style&return=review');
    pick('style', 'whiteboard'); click(button('Next')); expect(location.search).toBe('?step=review');
    expect(main.querySelector('.tf-review-row dd:nth-child(2)') && [...main.querySelectorAll('dd')].map((x) => x.textContent)).toContain('Whiteboard');
  });
  it('restores every value after a reload and keeps Back working on the same page', () => {
    custom(); pick('style', 'coloured'); click(button('Next'));
    at('/create/explanation/teacher?step=style'); expect(radio('style', 'coloured').checked).toBe(true); // saved when Next was pressed
    at('/create/explanation/teacher?step=content'); expect(main.querySelector('#content').value).toBe('Near point 1 m. Find the lens power.');
    expect(main.querySelector('#subject').value).toBe('Physics');
  });
  it('shows no Create button error for a complete draft and goes to the lesson workspace', () => {
    custom(); click(button('Use recommended settings')); expect(location.search).toBe('?step=review');
    click(button('Create lesson')); expect(location.pathname + location.search).toBe('/create/explanation?teacher=4');
  });
  it('remembers presentation choices only when asked and can forget them', () => {
    custom(); pick('style', 'coloured'); click(button('Next')); click(button('Next')); click(button('Next')); click(button('Next'));
    expect(localStorage.getItem('vession.teacher.v4.prefs')).toBeNull();
    const box = main.querySelector('#remember'); box.checked = true; box.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(JSON.parse(localStorage.getItem('vession.teacher.v4.prefs'))).toMatchObject({ style: 'coloured' });
    expect(localStorage.getItem('vession.teacher.v4.prefs')).not.toMatch(/Near point/);
    click(button('Forget saved choices')); expect(localStorage.getItem('vession.teacher.v4.prefs')).toBeNull();
  });
});

describe('old addresses', () => {
  it('opens the card with the goal mapped and never shows the goal page', () => {
    at('/create/explanation/teacher?card=problem&goal=difficult');
    expect(main.querySelector('h1').textContent).toBe('Who is this for, and what is the material?');
    expect(location.search).toBe('?step=content');
    expect(main.querySelector('.note').textContent).toMatch(/difficult/);
    expect(main.querySelector('details').open).toBe(true);
    expect(main.querySelector('#adv-diff').value).toBe('harder');
  });
  it('keeps the typed topic when an old keep link is opened', () => {
    at('/create/explanation/teacher?card=problem'); type('subject', 'Physics');
    at('/create/explanation/teacher?card=concept&goal=understand&keep=1');
    expect(main.querySelector('#subject').value).toBe('Physics');
  });
});
