// @vitest-environment jsdom
// Question popup, countdown, results card and learner-facing errors. jsdom has no layout: appearance is checked in a real browser separately.
import { Op, QuestionKind, VessionError, type IrLesson, type IrQuestion } from '@vession/protocol';
import { PlayerStatus } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ev, oneScene, sceneInit } from '../../test-fixtures/src/builders.js';
import { createPlayer } from '../src/client.js';
import { friendlyLoadError, friendlyNarration, narrationFailed } from '../src/friendly-error.js';
import { mountPlayer, type PlayerOptions, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

const STRINGS = ['Title', 'hello', 'What is 2 + 2?', 'Four', 'Five', 'Two pairs make four.', 'Type 2.5'];
const mcq = (id: number): IrQuestion => ({ id, kind: QuestionKind.MCQ, promptStringId: 2, optionStringIds: [3, 4], correct: 0, explanationStringId: 5, conceptStringId: 0 });
function ask(policy: number, ids = [7], extra: Partial<IrLesson> = {}): IrLesson {
  const lesson = oneScene(ids.map((id) => ev(1, Op.QUESTION_SHOW, [id, policy])), 100);
  return { ...lesson, strings: STRINGS, questions: ids.map(mcq), ...extra };
}
function setup(lesson: IrLesson, options: PlayerOptions = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  let now = 0;
  let next: FrameRequestCallback | undefined;
  const p = player = mountPlayer(host, lesson, { ...options, environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const button = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  return {
    host, p, button,
    press: (name: string) => { const b = button(name); if (!b) throw new Error(`no button ${name}`); b.click(); },
    pick: (index: number) => host.querySelector<HTMLInputElement>(`.vp-popup input[value="${index}"]`)!.click(),
    step: (ms: number) => { now += ms; const cb = next; next = undefined; cb?.(now); },
    status: () => p.getState().status,
    popup: () => host.querySelector('.vp-popup'),
    marks: () => Array.from(host.querySelectorAll('.vp-marks i')).map((m) => m.className),
  };
}

describe('question popup', () => {
  it('right answer: the lesson waits, Continue works and the popup closes', () => {
    const t = setup(ask(1));
    t.p.play(); t.step(200);
    expect(t.status()).toBe(PlayerStatus.INTERACTION_PAUSED);
    t.pick(0); t.press('Check answer');
    expect(t.status()).toBe(PlayerStatus.INTERACTION_PAUSED); // it used to resume behind the popup
    expect(t.host.querySelector('.vq-result')!.textContent).toContain('Correct! Well done.');
    expect(t.host.querySelector('.vq-result')!.textContent).toContain('Two pairs make four.');
    expect(t.button('Continue')!.disabled).toBe(false);
    expect(document.activeElement).toBe(t.button('Continue'));
    t.press('Continue');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
    expect(t.popup()).toBeNull();
    t.step(500);
    expect(t.popup()).toBeNull();
    expect(t.marks()).toEqual(['is-right']);
  });

  it('continues by itself once the countdown ends; activity restarts it', () => {
    const t = setup(ask(1));
    t.p.play(); t.step(200); t.pick(0); t.press('Check answer');
    t.step(0);
    for (let i = 0; i < 5; i++) t.step(1000);
    expect(t.host.querySelector('.vq-ring-count')!.textContent).toBe('1');
    t.host.querySelector('.vp-assessment')!.dispatchEvent(new Event('pointerdown'));
    for (let i = 0; i < 5; i++) t.step(1000);
    expect(t.popup()).not.toBeNull();
    t.step(1000);
    expect(t.popup()).toBeNull();
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });

  it('a long gap (hidden tab) does not skip the countdown; Stay here and autoContinue:false stop it', () => {
    const t = setup(ask(1));
    t.p.play(); t.step(200); t.pick(0); t.press('Check answer');
    t.step(0); t.step(600_000);
    expect(t.popup()).not.toBeNull();
    t.press('Stay here');
    for (let i = 0; i < 30; i++) t.step(1000);
    expect(t.popup()).not.toBeNull();
    expect(t.host.querySelector('.vq-ring')).toBeNull();
    t.press('Continue');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
    t.p.destroy();
    const off = setup(ask(1), { autoContinue: false });
    off.p.play(); off.step(200); off.pick(0); off.press('Check answer');
    expect(off.host.querySelector('.vq-ring')).toBeNull();
    expect(off.button('Stay here')).toBeNull();
  });

  it('wrong answer: says what was chosen and why, never continues alone, and shows the answer after a second miss', () => {
    const t = setup(ask(1));
    t.p.play(); t.step(200); t.pick(1); t.press('Check answer');
    const result = () => t.host.querySelector('.vq-result')!.textContent!;
    expect(result()).toContain('Not quite');
    expect(result()).toContain('You answeredFive');
    expect(result()).not.toContain('Correct answer');
    expect(t.host.querySelector('.vq-option.is-wrong')!.textContent).toContain('Your answer');
    expect(t.host.querySelector('.vq-option.is-right')).toBeNull();
    for (let i = 0; i < 30; i++) t.step(1000);
    expect(t.popup()).not.toBeNull();
    expect(t.marks()).toEqual(['is-wrong']);
    t.press('Try again');
    expect(t.host.querySelectorAll('.vp-popup input:checked')).toHaveLength(0);
    t.pick(1); t.press('Check answer');
    expect(result()).toContain('Correct answerFour');
    t.press('Continue');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });

  it('checking with nothing chosen gives a hint, not an attempt', () => {
    const t = setup(ask(1));
    t.p.play(); t.step(200); t.press('Check answer');
    expect(t.host.querySelector('.vq-hint')!.textContent).toBe('Choose an answer first.');
    expect(t.marks()).toEqual(['']);
    t.press('Skip for now');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });

  it('after an explanation the question can be answered and continued, and reviewed again while visits remain', () => {
    const lesson = ask(1);
    lesson.scenes[0]!.events.push(ev(1, Op.BRANCH, [7, 2, 2]));
    lesson.scenes.push({ id: 2, durationTicks: 5, events: [sceneInit()] });
    const t = setup(lesson);
    t.p.play(); t.step(200);
    for (let visit = 0; visit < 2; visit++) {
      t.pick(1); t.press('Check answer'); t.press('Review explanation');
      expect(t.popup()).toBeNull();
      t.step(600); t.press('Return to question');
      expect(t.popup()).not.toBeNull();
    }
    t.pick(1); t.press('Check answer');
    expect(t.button('Review explanation')).toBeNull();
    t.press('Try again'); t.pick(0); t.press('Check answer');
    t.press('Continue'); // was dead here: the lesson is paused, not interaction-paused
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });

  it('a non-blocking question pauses, closes, resumes once and stays closed; it can be reopened', () => {
    const t = setup(ask(0));
    t.p.play(); t.step(200);
    expect(t.popup()).not.toBeNull();
    expect(t.status()).toBe(PlayerStatus.PAUSED);
    t.press('Close question');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
    t.p.pause(); expect(t.popup()).toBeNull(); // used to come back on every pause
    t.p.play(); t.step(100); expect(t.popup()).toBeNull();
    t.press('Answer question');
    expect(t.popup()).not.toBeNull();
    expect(t.status()).toBe(PlayerStatus.PAUSED);
  });

  it('asks several questions one at a time and resumes after the last', () => {
    const t = setup(ask(1, [7, 8]));
    t.p.play(); t.step(200);
    for (let i = 0; i < 2; i++) {
      expect(t.host.querySelectorAll('.vq-card')).toHaveLength(1);
      expect(t.host.querySelector('.vq-count')!.textContent).toBe(`Question ${i + 1} of 2`);
      t.pick(0); t.press('Check answer'); t.press('Continue');
    }
    expect(t.status()).toBe(PlayerStatus.PLAYING);
    t.step(300);
    expect(t.popup()).toBeNull();
  });

  it.each([0, 1])('a later question never appears below an earlier one that was skipped (policy %i)', (policy) => {
    const lesson = ask(policy, [7]);
    lesson.scenes[0]!.events.push(ev(20, Op.QUESTION_SHOW, [8, policy]));
    lesson.questions.push(mcq(8));
    const t = setup(lesson);
    t.p.play(); t.step(200);
    expect(t.host.querySelector('.vq-count')!.textContent).toBe('Question 1 of 2');
    t.press(policy === 1 ? 'Skip for now' : 'Close question');
    t.step(0); t.step(2100);
    expect(t.host.querySelectorAll('.vq-card')).toHaveLength(1);
    expect(t.host.querySelector('.vq-count')!.textContent).toBe('Question 2 of 2');
  });

  it('a question answered after a seek is not held a second time', async () => {
    const t = setup(ask(1));
    await t.p.seek(1);
    t.pick(0); t.press('Check answer'); t.press('Continue');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
    t.step(100);
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });

  it('checks a numeric answer', () => {
    const numeric: IrQuestion = { id: 7, kind: QuestionKind.NUMERIC, promptStringId: 6, optionStringIds: [], correct: [2500, 0], explanationStringId: 5, conceptStringId: 0 };
    const t = setup(ask(1, [7], { questions: [numeric] }));
    t.p.play(); t.step(200);
    const input = t.host.querySelector<HTMLInputElement>('input[data-numeric]')!;
    input.value = '2.5'; input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(t.host.querySelector('.vq-result.is-right')).not.toBeNull();
  });
});

describe('results card', () => {
  it('counts the learner’s own answers, returns to a missed question, and a replay asks again', async () => {
    const t = setup(ask(1, [7, 8]));
    t.p.play(); t.step(200);
    t.pick(0); t.press('Check answer'); t.press('Continue'); t.press('Skip for now');
    t.step(20_000);
    expect(t.status()).toBe(PlayerStatus.ENDED);
    expect(t.popup()!.textContent).toContain('You got 1 of 2 right');
    expect(t.popup()!.textContent).toContain('Not answered');
    t.press('Retry question');
    await vi.waitFor(() => expect(t.host.querySelector('.vq-card.is-ask')).not.toBeNull());
    t.p.restart();
    expect(t.marks()).toEqual(['', '']);
  });
  it('is not shown for a lesson without questions', () => {
    const t = setup(oneScene([], 10));
    t.p.play(); t.step(2000);
    expect(t.status()).toBe(PlayerStatus.ENDED);
    expect(t.popup()).toBeNull();
  });
});

describe('errors a learner can read', () => {
  it('maps codes to plain words and never repeats the raw text', () => {
    for (const code of ['NETWORK_FAILED', 'ORIGIN_REJECTED', 'INTEGRITY_MISMATCH', 'UNSUPPORTED_CAPABILITY', 'SEMANTIC_INVALID'] as const) {
      const shown = friendlyLoadError(new VessionError(code, '/scenes/0', 'raw @offset 0x14'));
      expect(`${shown.title} ${shown.message}`).not.toMatch(/raw|0x|_|\//);
    }
    expect(friendlyLoadError(new Error('x'), false).title).toBe('You are offline');
    expect(narrationFailed('Recording signature does not match its MIME type. Choose Text only to continue.')).toBe(true);
    expect(narrationFailed('Narration is buffering. Choose Text only to continue without audio.')).toBe(false);
    expect(friendlyNarration('Recording signature does not match its MIME type.')).not.toMatch(/MIME|signature/);
  });

  it('a failing frame pauses the lesson and offers a way on; the host still gets the original message', () => {
    const t = setup(oneScene([], 100));
    const heard = vi.fn();
    t.host.addEventListener('error', (e) => heard((e as unknown as CustomEvent<{ message: string }>).detail.message));
    t.p.play();
    const spy = vi.spyOn(t.p.controller, 'frame').mockImplementationOnce(() => { throw new Error('TypeError 0xDEAD at /scenes/3'); });
    t.step(100);
    spy.mockRestore();
    expect(heard).toHaveBeenCalledWith('TypeError 0xDEAD at /scenes/3');
    expect(t.host.textContent).not.toContain('0xDEAD');
    expect(t.status()).toBe(PlayerStatus.PAUSED);
    t.press('Try again');
    expect(t.status()).toBe(PlayerStatus.PLAYING);
  });

  it('an unreadable lesson shows a card with Try again', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const handle = createPlayer(host, { approvedOrigins: [], showAdvancedControls: false });
    await expect(handle.load({ bytes: new Uint8Array([1, 2, 3]) })).rejects.toThrow();
    expect(host.querySelector('[role="status"]')!.textContent).toMatch(/damaged|could not be opened/);
    expect(host.querySelector('button')!.textContent).toBe('Try again');
    handle.destroy();
  });
});
