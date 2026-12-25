// @vitest-environment jsdom
// ADR 0148: option-specific feedback, hints, learning events, saved progress, the revision screen, theme and sounds.
import { Op, QuestionKind, questionSourceRef, type IrLesson, type IrQuestion, type QuestionDetails } from '@vession/protocol';
import { PlayerStatus } from '@vession/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ev, oneScene } from '../../test-fixtures/src/builders.js';
import type { LearningEvent, LessonProgress, ProgressStore } from '../src/learning-api.js';
import { createLocalProgressStore, readProgress } from '../src/learning.js';
import { mountPlayer, type PlayerOptions, type VessionPlayer } from '../src/player.js';
import { contrast } from '../src/theme.js';

let player: VessionPlayer | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); vi.unstubAllGlobals(); });

const STRINGS = ['circle-area', 'x', 'Area for r = 7?', '154', '44', 'General: 22/7 × 49 = 154.', 'second-idea'];
const WHY: QuestionDetails = { why: [null, 'That is the circumference.'], hints: ['Think of square units.', 'Use πr².'], level: 'easy', id: 'q.area', concept: 'circle.area', at: { sceneId: 1, tick: 5 } };
/** Two questions, at ticks 20 and 60 of a 100-tick scene. */
function lesson(details: QuestionDetails | null = WHY, policy = 1): IrLesson {
  const l = oneScene([ev(20, Op.QUESTION_SHOW, [1, policy]), ev(60, Op.QUESTION_SHOW, [2, policy])], 100);
  const q = (id: number, concept: number): IrQuestion => ({ id, kind: QuestionKind.MCQ, promptStringId: 2, optionStringIds: [3, 4], correct: 0, explanationStringId: 5, conceptStringId: concept });
  const ref = details && questionSourceRef(1, details);
  return { ...l, strings: STRINGS, questions: [q(1, 0), q(2, 6)], metadata: { ...l.metadata, sourceRefs: ['test', ...(ref ? [ref] : [])] } };
}
function setup(l: IrLesson, options: PlayerOptions = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const events: LearningEvent[] = [];
  host.addEventListener('learning', (e) => events.push((e as CustomEvent<LearningEvent>).detail));
  let now = 0;
  let next: FrameRequestCallback | undefined;
  const p = player = mountPlayer(host, l, { ...options, environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const button = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  const press = (name: string): void => { const b = button(name); if (!b) throw new Error(`no button ${name}`); b.click(); };
  const pick = (i: number): void => host.querySelector<HTMLInputElement>(`.vp-popup input[value="${i}"]`)!.click();
  return {
    host, p, events, button, press, pick,
    answer: (i: number) => { pick(i); press('Check answer'); },
    step: (ms: number) => { now += ms; const cb = next; next = undefined; cb?.(now); },
    status: () => p.getState().status,
    popup: () => host.querySelector('.vp-popup'),
    text: () => host.querySelector('.vp-popup')?.textContent ?? '',
    names: () => events.map((e) => e.name),
  };
}
const memory = (initial: LessonProgress | null = null) => {
  const s = { value: initial, saves: 0, load: () => s.value, save: (_: string, p: LessonProgress) => { s.value = structuredClone(p); s.saves++; } };
  return s satisfies ProgressStore;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('option-specific feedback and hints', () => {
  it('names the mistake first and keeps the general explanation until the answer is shown', () => {
    const t = setup(lesson());
    t.p.play(); t.step(2000); t.answer(1);
    expect(t.text()).toContain('That is the circumference.');
    expect(t.text()).not.toContain('General:');
    t.press('Try again'); t.answer(1);
    expect(t.text()).toContain('General: 22/7 × 49 = 154.');
  });
  it('a lesson without details still shows its general explanation, and offers no hint', () => {
    const t = setup(lesson(null));
    t.p.play(); t.step(2000);
    expect(t.button('Hint')).toBeNull();
    t.answer(1);
    expect(t.text()).toContain('General:');
    expect(t.button('Explain again')).toBeNull();
  });
  it('gives hints one at a time, keeps the choice, and a hint means the concept is not yet "understood"', () => {
    const t = setup(lesson());
    t.p.play(); t.step(2000); t.pick(0); t.press('Hint');
    expect(t.text()).toContain('Think of square units.');
    expect(t.text()).not.toContain('Use πr².');
    t.press('Hint');
    expect(t.button('Hint')).toBeNull();
    t.press('Check answer');
    expect(t.events.find((e) => e.name === 'concept_status')).toMatchObject({ concept: 'circle.area', status: 'improving' });
  });
  it('"Explain again" plays the authored moment and the question asks again', async () => {
    const t = setup(lesson());
    t.p.play(); t.step(2000); t.answer(1); t.press('Explain again');
    await vi.waitFor(() => expect(t.status()).toBe(PlayerStatus.PLAYING));
    expect(t.popup()).toBeNull();
    expect(t.p.getProgress().positionSeconds).toBeCloseTo(0.5, 1);
    t.step(0); t.step(1600);
    expect(t.host.querySelector('.vq-card.is-ask')).not.toBeNull();
  });
});

describe('learning events', () => {
  it('reports the whole path once each, with the authored ids', () => {
    const t = setup(lesson());
    t.p.play(); t.step(2000); t.answer(1); t.press('Try again'); t.answer(0); t.press('Continue');
    t.step(4100); t.press('Skip for now'); t.step(5000);
    expect(t.status()).toBe(PlayerStatus.ENDED);
    expect(t.names().filter((n) => n !== 'video_progress')).toEqual([
      'lesson_started', 'question_shown', 'answer_selected', 'question_attempted', 'concept_status', 'answer_selected', 'question_attempted', 'concept_status',
      'question_shown', 'question_skipped', 'lesson_completed']);
    expect(t.events.filter((e) => e.name === 'question_attempted')).toMatchObject([
      { question: 1, questionId: 'q.area', conceptId: 'circle.area', difficulty: 'easy', answer: { options: [1] }, correct: false, attempt: 1 }, { correct: true, attempt: 2 }]);
    expect(t.events.filter((e) => e.name === 'concept_status').map((e) => (e as { status: string }).status)).toEqual(['needs-revision', 'improving']);
    expect(t.events.at(-1)).toMatchObject({ version: 1, summary: { questions: 2, attempted: 1, firstTry: 0, correct: 1 } });
    expect(JSON.parse(JSON.stringify(t.events))).toEqual(t.events);
  });
  it('seeking to the end is not watching', async () => {
    const t = setup(lesson());
    await t.p.seek(95);
    expect(t.names()).not.toContain('video_progress');
    expect(t.names()).not.toContain('lesson_completed');
  });
});

describe('saved progress', () => {
  it('restores the position and answers after closing, and does not ask an answered question again', async () => {
    const store = memory();
    let t = setup(lesson(), { progress: store });
    await settle();
    t.p.play(); t.step(2000); t.answer(0); t.press('Continue'); t.step(2500);
    t.p.destroy();
    expect(store.value!.positionSeconds).toBeCloseTo(4.5, 1);
    t = setup(lesson(), { progress: store });
    await vi.waitFor(() => expect(t.host.textContent).toContain('Welcome back'));
    expect(t.status()).not.toBe(PlayerStatus.PLAYING); // it waits for the learner
    expect(t.host.querySelector('.vp-marks i')!.className).toBe('is-right');
    expect(t.names()).toEqual(['lesson_resumed']);
    t.p.play(); t.step(0); t.step(1000);
    expect(t.popup()).toBeNull();
    t.step(600);
    expect(t.popup()).not.toBeNull(); // the second question, still unanswered
  });
  it('playing again from before an answered question does not stop for it', async () => {
    const store = memory();
    let t = setup(lesson(), { progress: store });
    await settle();
    t.p.play(); t.step(2000); t.answer(0); t.press('Continue'); t.step(2500); t.p.destroy();
    t = setup(lesson(), { progress: store });
    await vi.waitFor(() => expect(t.host.textContent).toContain('Welcome back'));
    await t.p.seek(10);
    t.p.play(); t.step(0); t.step(1500); t.step(100);
    expect(t.popup()).toBeNull();
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });
  it('a finished lesson opens fresh; an unopened one saves nothing', async () => {
    const store = memory();
    let t = setup(lesson(null, 0), { progress: store });
    await settle(); t.p.destroy();
    expect(store.saves).toBe(0);
    t = setup(oneScene([], 20), { progress: store });
    await settle(); t.p.play(); t.step(3000); t.p.destroy();
    expect(store.value!.completed).toBe(true);
    t = setup(oneScene([], 20), { progress: store });
    await settle();
    expect(t.host.textContent).not.toContain('Welcome back');
  });
  it('a failing or hostile store never disturbs the lesson', async () => {
    const errors = vi.fn();
    for (const store of [
      { load: () => { throw new Error('0xBAD'); }, save: () => { throw new Error('0xBAD'); } },
      { load: () => Promise.reject(new Error('0xBAD')), save: () => Promise.reject(new Error('0xBAD')) },
      { load: () => ({ version: 1, positionSeconds: Infinity }) as unknown as LessonProgress, save: () => undefined },
    ] satisfies ProgressStore[]) {
      const t = setup(lesson(), { progress: store });
      t.host.addEventListener('error', errors);
      await settle();
      t.p.play(); t.step(500); t.p.pause();
      expect(t.status()).toBe(PlayerStatus.PAUSED);
      expect(t.host.textContent).not.toContain('0xBAD');
      t.p.destroy();
    }
    expect(errors).not.toHaveBeenCalled();
  });
  it('a slow store does not overwrite newer progress or pull a playing lesson away', async () => {
    let release!: (p: LessonProgress) => void;
    const save = vi.fn();
    const t = setup(lesson(), { progress: { load: () => new Promise((r) => { release = r; }), save } });
    t.p.play(); t.step(1000);
    t.p.pause();
    expect(save).not.toHaveBeenCalled();
    t.p.play();
    release({ ...t.p.getProgress(), positionSeconds: 8, furthestSeconds: 8 });
    await settle();
    expect(t.p.getProgress().positionSeconds).toBeLessThan(2);
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });
  it('refuses another lesson or revision, and keeps learners on one device apart', () => {
    const l = lesson(), base = setup(l).p.getProgress();
    expect(readProgress(base, l)).toEqual(base);
    expect(readProgress({ ...base, revision: 99 }, l)).toBeNull();
    expect(readProgress({ ...base, questions: { 1: { attempts: -1 }, 77: {} } }, l)!.questions).toEqual({});
    createLocalProgressStore('asha').save('k', base);
    expect(createLocalProgressStore('ravi').load('k')).toBeNull();
    expect(createLocalProgressStore('asha').load('k')).toEqual(base);
  });
});

describe('revision screen', () => {
  const finish = (options: PlayerOptions = {}) => {
    const t = setup(lesson(), options);
    t.p.play(); t.step(2000); t.answer(1); t.press('Continue'); t.step(4100); t.answer(0); t.press('Continue'); t.step(5000);
    expect(t.status()).toBe(PlayerStatus.ENDED);
    return t;
  };
  it('shows counted answers and only the concepts that need revising', () => {
    const t = finish();
    expect(t.text()).toContain('2 of 2');
    expect(t.text()).toContain('1 of 2');
    expect(Array.from(t.host.querySelectorAll('.vq-concepts li')).map((e) => e.textContent)).toEqual(['Circle area']);
  });
  it('retries a missed question without moving the lesson, then shows the new result', () => {
    const t = finish(), at = t.p.getProgress().positionSeconds;
    t.press('Retry question'); t.answer(0); t.press('Continue');
    expect(t.status()).toBe(PlayerStatus.ENDED);
    expect(t.p.getProgress().positionSeconds).toBe(at);
    expect(t.text()).toContain('You got every question right in the end');
    expect(t.host.querySelector('.vq-concepts')).toBeNull();
    expect(t.names().filter((n) => n === 'lesson_completed')).toHaveLength(1);
  });
  it('offers the next lesson only when the host gives one', () => {
    expect(finish().button('Next lesson')).toBeNull();
    player!.destroy();
    const open = vi.fn();
    finish({ nextLesson: { title: 'Sectors', open } }).press('Next: Sectors');
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('theme, countdown length and sounds', () => {
  const root = (options: PlayerOptions) => { const t = setup(lesson(), options); return (t.host.querySelector('.vession-player') ?? t.host.firstElementChild) as HTMLElement; };
  it('is black by default, keeps text readable on any accent, and ignores bad values', () => {
    expect(root({}).style.getPropertyValue('--vp-accent')).toBe('#111111');
    for (const accent of ['#ffe000', '#0a7d33', '#777777', '#000000', '#ffffff']) {
      player!.destroy();
      const style = root({ theme: { accent } }).style;
      expect(contrast(accent, style.getPropertyValue('--vp-on-accent'))).toBeGreaterThanOrEqual(4.2);
      expect(contrast('#ffffff', style.getPropertyValue('--vp-accent-line'))).toBeGreaterThanOrEqual(3);
    }
    player!.destroy();
    const style = root({ theme: { accent: 'red;}', fontFamily: 'x;} body{' } }).style;
    expect(style.getPropertyValue('--vp-accent')).toBe('#111111');
    expect(style.getPropertyValue('--vp-font')).toContain('Inter');
  });
  it('shows a logo from an allowed address only', () => {
    expect(root({ theme: { logo: { src: '/logo.png', alt: 'School' } } }).querySelector<HTMLImageElement>('.vp-logo')!.alt).toBe('School');
    for (const src of ['javascript:alert(1)', '//evil.example/x.png', 'data:image/svg+xml;base64,AA']) {
      player!.destroy();
      expect(root({ theme: { logo: { src, alt: '' } } }).querySelector('.vp-logo')).toBeNull();
    }
  });
  it('uses the host’s number of seconds, and the learner can switch auto-continue off', () => {
    const t = setup(lesson(), { autoContinue: 4 });
    t.p.play(); t.step(2000); t.answer(0); t.step(0);
    expect(t.host.querySelector('.vq-ring-count')!.textContent).toBe('4');
    t.press('Continue');
    const label = Array.from(t.host.querySelectorAll('label')).find((l) => l.textContent!.includes('Continue automatically'))!;
    label.querySelector('input')!.click();
    t.step(4100); t.answer(0);
    expect(t.host.querySelector('.vq-ring')).toBeNull();
  });
  it('makes no sound unless asked', () => {
    const made = vi.fn();
    vi.stubGlobal('AudioContext', class { constructor() { made(); throw new Error('no device'); } });
    let t = setup(lesson());
    t.p.play(); t.step(2000); t.answer(0);
    expect(made).not.toHaveBeenCalled();
    t.p.destroy();
    t = setup(lesson(), { sounds: true });
    t.p.play(); t.step(2000); t.answer(0);
    expect(made).toHaveBeenCalledTimes(1);
    expect(t.text()).toContain('Correct!'); // a broken audio device changes nothing
  });
});

describe('audio interruption', () => {
  it('a pause the player did not ask for is reported once; its own stop and the end of a recording are not', async () => {
    const { Narration } = await import('../src/narration.js');
    const audio = document.createElement('audio'), interrupted = vi.fn();
    const spy = vi.spyOn(document, 'createElement').mockReturnValueOnce(audio);
    const n = new Narration(document, lesson(), undefined, () => undefined, () => undefined, interrupted);
    spy.mockRestore();
    const state = n as unknown as { playing: boolean };
    audio.dispatchEvent(new Event('pause'));
    expect(interrupted).not.toHaveBeenCalled(); // nothing was playing
    state.playing = true;
    audio.dispatchEvent(new Event('pause'));
    expect(interrupted).toHaveBeenCalledTimes(1);
    Object.defineProperty(audio, 'ended', { value: true, configurable: true });
    audio.dispatchEvent(new Event('pause'));
    expect(interrupted).toHaveBeenCalledTimes(1);
  });
});
