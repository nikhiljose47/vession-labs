// @vitest-environment jsdom
/* global document, window, history, location, sessionStorage, localStorage, File, setTimeout */
// Teacher V4 wizard pages in jsdom. jsdom cannot hit-test or lay out: this checks structure, semantics, navigation and saved state only.
// Touch, real layout at 320/390/430 px, screen readers and zoom are NOT RUN here (see docs/teacher-v4/studio.md).
import { beforeEach, describe, expect, it } from 'vitest';
import { lessonId, viewTeacher } from '../teacher-flow.js';

const announced = [];
let main;
const go = (url) => { history.pushState({}, '', url); render(); };
const render = () => { main.replaceChildren(viewTeacher({ go, announce: (t) => announced.push(t) })); };
const at = (url) => { history.replaceState({}, '', url); render(); };
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
const button = (text) => [...main.querySelectorAll('button, a.btn')].find((b) => b.textContent.trim() === text);
const type = (id, value) => { const el = main.querySelector(`#${id}`); el.value = value; el.dispatchEvent(new window.Event('input', { bubbles: true })); };

// jsdom has no modal dialogs: opened and closed are enough here
window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); announced.length = 0; main = document.createElement('main'); document.body.replaceChildren(main); });

const DRAFT = 'vession.teacher.v4.draft', WORK = 'vession-explain-draft';
const stored = () => JSON.parse(sessionStorage.getItem(DRAFT));
const pop = () => [...document.querySelectorAll('dialog')].at(-1);
const inPop = (text) => [...pop().querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const chip = (key) => main.querySelector(`.tf-bar #${key}`);
const change = (key, value) => { click(chip(key)); const r = pop().querySelector(`input[value="${value}"]`); r.checked = true; r.dispatchEvent(new window.Event('change', { bubbles: true })); };
const submit = () => pop().querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
const start = (card = 'problem') => { at('/create/explanation/teacher'); click(main.querySelector(`[data-card=${card}]`)); };
const complete = () => { start(); type('subject', 'Physics'); type('content', 'Near point 1 m. Find the lens power.'); at('/create/explanation/teacher?step=content'); };

describe('home page', () => {
  it('has four large cards and nothing to go back to', () => {
    at('/create/explanation/teacher');
    expect(main.querySelector('h1').textContent).toBe('What would you like to teach?');
    expect([...main.querySelectorAll('.tf-big strong')].map((t) => t.textContent)).toEqual(['Teach a concept', 'Solve a problem', 'Teach a chapter', 'Practice & revision']);
    expect(main.querySelectorAll('a')).toHaveLength(0); expect(main.querySelectorAll('button')).toHaveLength(4); expect(main.querySelector('.tf-bar')).toBeNull();
  });
  it('one press opens the material page with the bar filled in and School chosen; the bar fills only then', () => {
    start();
    expect(location.search).toBe('?step=content');
    expect([...main.querySelectorAll('.tf-bar small')].map((x) => x.textContent)).toEqual(['Lesson', 'Learners', 'Style', 'Activities', 'Visual tutor', 'Extra examples', 'More options', 'Step 2 of 3']);
    expect(chip('aud').textContent).toBe('LearnersSchool'); expect(main.querySelector('.tf-bar.fill')).not.toBeNull();
    render(); expect(main.querySelector('.tf-bar.fill')).toBeNull();
  });
  it('is the plain address even with a draft, which can be continued or cleared', () => {
    complete(); at('/create/explanation/teacher');
    expect(main.querySelectorAll('.tf-big')).toHaveLength(4); expect(main.querySelector('.tf-resume')).not.toBeNull();
    click(button('Start again')); expect(main.querySelector('.tf-resume')).toBeNull();
  });
});

describe('settings pop-ups', () => {
  it('save a choice into the draft and the bar, and Cancel changes nothing', () => {
    start(); change('style', 'coloured'); click(inPop('Cancel')); expect(stored().style).toBeNull();
    change('style', 'coloured'); submit(); expect(stored().style).toBe('coloured'); expect(chip('style').textContent).toBe('StyleColoured');
    change('interactive', 'no'); submit(); change('character', 'none'); submit(); change('extras', 'no'); submit(); change('card', 'chapter'); submit();
    expect(stored()).toMatchObject({ card: 'chapter', interactive: false, character: 'none', extras: false });
    expect(document.querySelectorAll('dialog')).toHaveLength(0);
  });
  it('the class is on the page, for School only', () => {
    start(); expect(main.querySelector('.tf-line3 #aud-class').value).toBe('10');
    change('aud', 'engineering'); expect(pop().querySelector('#aud-class')).toBeNull(); expect(pop().querySelector('#aud-disc option[value=civil]')).not.toBeNull();
    submit(); expect(stored().aud.kind).toBe('engineering'); expect(chip('aud').textContent).toMatch(/engineering/i); expect(main.querySelector('#aud-class')).toBeNull();
  });
  it('keep what was typed, and remember choices for new lessons only when asked', () => {
    start(); type('subject', 'Physics'); change('style', 'coloured'); submit();
    expect(main.querySelector('#subject').value).toBe('Physics'); expect(localStorage.getItem('vession.teacher.v4.prefs')).toBeNull();
    change('style', 'coloured'); pop().querySelector('#remember').checked = true; submit();
    expect(JSON.parse(localStorage.getItem('vession.teacher.v4.prefs'))).toMatchObject({ style: 'coloured' });
    sessionStorage.clear(); start('concept'); expect(chip('style').textContent).toBe('StyleColoured');
  });
  it('ask before a change that makes copied instructions or a reply useless, and only then', () => {
    complete(); const id = lessonId(stored()); expect(id).toMatch(/^rq-/);
    localStorage.setItem(WORK, JSON.stringify({ v4Id: id, copied: true }));
    change('style', 'whiteboard'); submit(); // what the policy had chosen already: the instructions are the same
    expect(document.querySelectorAll('dialog')).toHaveLength(0); expect(localStorage.getItem(WORK)).not.toBeNull();
    change('style', 'coloured'); submit();
    expect(pop().getAttribute('aria-label')).toBe('Start this lesson again?'); expect(stored().style).toBe('whiteboard');
    click(inPop('Keep my lesson')); expect(stored().style).toBe('whiteboard'); expect(localStorage.getItem(WORK)).not.toBeNull();
    change('style', 'coloured'); submit(); click(inPop('Change and start again'));
    expect(stored().style).toBe('coloured'); expect(localStorage.getItem(WORK)).toBeNull();
  });
  it('ask in the same way when the material was changed, and Keep puts the old material back', () => {
    complete(); localStorage.setItem(WORK, JSON.stringify({ v4Id: lessonId(stored()), reply: '{}' }));
    type('content', 'Another question.'); click(button('Next')); expect(location.search).toBe('?step=content');
    click(inPop('Keep my lesson')); expect(stored().content).toBe('Near point 1 m. Find the lens power.'); expect(location.search).toBe('?teacher=4');
  });
});

describe('material page', () => {
  it('puts class, subject and topic in one row and fills them in', () => {
    start(); const row = main.querySelector('.tf-line3');
    expect([...row.querySelectorAll('label')].map((x) => x.textContent)).toEqual(['Class', 'Subject', 'Topic']); expect(row.querySelector('#subject').value).toBe('Mathematics');
    type('content', 'Lens power\nmore'); expect(row.querySelector('#topic').value).toBe('Lens power'); expect(stored().topic).toBe('');
    type('topic', 'Lenses'); type('content', 'Other text'); expect(row.querySelector('#topic').value).toBe('Lenses');
    type('subject', 'Physics'); const c = main.querySelector('#aud-class'); c.value = '8'; c.dispatchEvent(new window.Event('change')); click(button('Next'));
    sessionStorage.clear(); start('concept'); expect(main.querySelector('#subject').value).toBe('Physics'); expect(main.querySelector('#aud-class').value).toBe('8'); expect(main.querySelector('#topic').value).toBe('');
    expect(localStorage.getItem('vession.teacher.v4.last')).not.toMatch(/Other text|Lenses/);
  });
  it('offers no kind of picture: it says which one the workspace has chosen', () => {
    localStorage.setItem('vession.nav.kind', 'layered'); start();
    expect(main.querySelector('#drawing')).toBeNull(); expect(chip('step-info').textContent).toMatch(/^Step 2 of 3/);
    expect(main.querySelector('h1').className).toBe('sr'); click(chip('step-info')); expect(pop().textContent).toMatch(/only what you give here/);
  });
  it('lists every missing field with a link and next to the field, and never truncates the question', () => {
    start(); type('subject', ''); expect(main.querySelectorAll('.tf-error, [role=alert]:not([hidden])')).toHaveLength(0);
    click(button('Next'));
    expect([...main.querySelectorAll('[role=alert] a')].map((a) => a.textContent)).toEqual(['Write the subject, for example Physics.', 'Paste or type the question.']);
    const subject = main.querySelector('#subject'); expect(subject.getAttribute('aria-invalid')).toBe('true'); expect(subject.getAttribute('aria-describedby')).toBe('subject-err');
    type('subject', 'Physics'); expect(main.querySelector('#subject-err')).toBeNull();
    const long = 'Q'.repeat(5000); type('content', long); expect(stored().content).toBe(long);
    click(button('Next')); expect(location.pathname + location.search).toBe('/create/explanation?teacher=4');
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

describe('old addresses', () => {
  it('opens the card with the goal mapped and never shows the goal page', () => {
    at('/create/explanation/teacher?card=problem&goal=difficult');
    expect(main.querySelector('h1').textContent).toBe('What is the question?');
    expect(location.search).toBe('?step=content');
    expect(main.querySelector('.note').textContent).toMatch(/difficult/);
    expect(chip('more').textContent).toBe('More options1 changed'); click(chip('more')); expect(pop().querySelector('#adv-difficulty').value).toBe('harder');
  });
  it('keeps the typed topic when an old keep link is opened', () => {
    at('/create/explanation/teacher?card=problem'); type('subject', 'Physics');
    at('/create/explanation/teacher?card=concept&goal=understand&keep=1');
    expect(main.querySelector('#subject').value).toBe('Physics');
  });
});
