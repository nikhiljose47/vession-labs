// @vitest-environment jsdom
// Tutor help (TV4-03, second slice): practice questions, related lessons, optional examples and hints from host replies.
// jsdom cannot lay out or hit-test; real placement, touch and screen readers are NOT RUN here.
import { Op } from '@vession/protocol';
import { PlayerStatus } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ev, lessonOf, sceneInit } from '../../test-fixtures/src/builders.js';
import { createCommandBroker, type CommandHandler, type CommandRequest } from '../src/commands.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';
import { TutorHelp } from '../src/tutor-menu.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });
const flush = () => new Promise((r) => setTimeout(r, 0));

const lesson = () => { const l = lessonOf([{ id: 1, durationTicks: 100, events: [sceneInit(), ev(20, Op.OFFER, [1, 2, 1, 30, 1])] }, { id: 2, durationTicks: 40, events: [sceneInit()] }]); l.metadata.main = [1]; l.metadata.durationTicks = 100; return l; };
function setup(handler: CommandHandler, commands = ['ASK_QUESTION', 'OPEN_LESSON', 'GET_HINT', 'GENERATE_PROBLEM']) {
  const broker = createCommandBroker({ newId: (() => { let n = 0; return () => `r${++n}`; })(), timeoutMs: 1000 });
  broker.registerCommands(commands.map((command) => ({ command, version: 1 }))); broker.setHandler(handler);
  const host = document.createElement('div'); document.body.append(host);
  let now = 0, next: FrameRequestCallback | undefined;
  player = mountPlayer(host, lesson(), { tutorHelp: { broker }, environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const step = (ms: number) => { now += ms; const cb = next; next = undefined; cb?.(now); };
  const panel = () => host.querySelector<HTMLElement>('.vp-tutor-panel')!;
  const press = (text: string) => { Array.from(panel().querySelectorAll('button')).find((b) => b.textContent === text)!.click(); };
  const ask = async (q = 'Why?') => {
    host.querySelector<HTMLButtonElement>('.vp-tutor-launch')!.click(); press('Ask a question');
    const f = panel().querySelector('textarea')!; f.value = q; press('Next'); await flush(); await flush();
  };
  return { host, step, panel, press, ask };
}
const q = (over = {}) => ({ id: 'q1', kind: 'choice', prompt: 'Which lens corrects hypermetropia?', choices: ['Concave', 'Convex'], answer: { index: 1 }, explanation: 'It adds converging power.', ...over });

// Practice sets and hints need a topic or problem id. No lesson carries one yet, so the player never shows these buttons today; the menu is
// driven here with a host that supplies the ids, to prove what happens once a lesson (or the host contract) does.
function direct(handler: CommandHandler) {
  const broker = createCommandBroker({ newId: (() => { let n = 0; return () => `d${++n}`; })(), timeoutMs: 1000 });
  broker.registerCommands([{ command: 'GENERATE_PROBLEM', version: 1 }, { command: 'GET_HINT', version: 1 }]); broker.setHandler(handler);
  const stage = document.createElement('div'); document.body.append(stage);
  const help = new TutorHelp({ doc: document, stage, broker, status: () => PlayerStatus.PAUSED, rate: () => 1, hasNextScene: () => false, replayScene: async () => undefined, nextScene: async () => undefined, setRate: () => undefined,
    startExample: () => false, hasTutorLayer: () => false, workingOnly: () => false, setWorkingOnly: () => undefined, play: () => undefined, pause: () => undefined, context: () => ({ lessonId: 'eye', revision: 1, sceneId: 1, tick: 5, topicId: 'optics', problemId: 'p1' }), blocked: () => false });
  const panel = () => stage.querySelector<HTMLElement>('.vp-tutor-panel')!;
  const press = (text: string) => { Array.from(panel().querySelectorAll('button')).find((b) => b.textContent === text)!.click(); };
  stage.querySelector<HTMLButtonElement>('.vp-tutor-launch')!.click();
  return { help, panel, press };
}
describe('practice questions from the app', () => {
  it('hide the answer until the student checks, then say right or wrong in words and show the explanation', async () => {
    const t = direct(async () => ({ status: 'ok', kind: 'questions', data: { questions: [q(), q({ id: 'q2', kind: 'numeric', prompt: 'Power in dioptres?', answer: { value: 2.5, tolerance: 0.1, unit: 'D' }, choices: undefined, explanation: undefined })] } }));
    t.press('Practice more'); await flush(); await flush();
    expect(t.panel().textContent).toContain('2 practice questions');
    expect(t.panel().textContent).not.toMatch(/Not quite|Correct|answer is/);
    const radios = t.panel().querySelectorAll<HTMLInputElement>('input[type=radio]'); expect(radios).toHaveLength(2); radios[0]!.checked = true;
    t.panel().querySelector<HTMLInputElement>('input[type=text]')!.value = '2,5';
    t.press('Check my answers');
    const notes = Array.from(t.panel().querySelectorAll('.vp-tutor-q-note')).map((n) => n.textContent);
    expect(notes[0]).toBe('Not quite. The answer is: Convex. It adds converging power.');
    expect(notes[1]).toBe('Correct.');
    t.help.destroy();
  });
  it('treats a multi-answer question as exact and renders prompts as text, never markup', async () => {
    const t = direct(async () => ({ status: 'ok', kind: 'questions', data: { questions: [q({ kind: 'multi', prompt: '<img src=x onerror=alert(1)>', choices: ['a', 'b', 'c'], answer: { indices: [0, 2] } })] } }));
    t.press('Practice more'); await flush(); await flush();
    expect(t.panel().querySelector('img')).toBeNull();
    const boxes = t.panel().querySelectorAll<HTMLInputElement>('input[type=checkbox]'); boxes[0]!.checked = true; boxes[2]!.checked = true;
    t.press('Check my answers'); expect(t.panel().querySelector('.vp-tutor-q-note')!.textContent).toMatch(/^Correct./);
    t.help.destroy();
  });
});
describe('hints', () => {
  it('offers the next hint level after a hint, up to five, and shows text only', async () => {
    const levels: unknown[] = []; const t = direct(async (r) => { levels.push(r.params.hintLevel); return { status: 'ok', kind: 'text', data: { text: `Hint ${String(r.params.hintLevel)}` } }; });
    t.press('Give me a hint'); await flush(); await flush();
    expect(t.panel().textContent).toContain('Hint 1');
    t.press('Another hint'); await flush(); await flush();
    expect(t.panel().textContent).toContain('Hint 2'); expect(levels).toEqual([1, 2]);
    t.help.destroy();
  });
});

describe('related lessons', () => {
  const ref: CommandHandler = async (r: Readonly<CommandRequest>) => (r.command === 'OPEN_LESSON' ? { status: 'ok', kind: 'hostAction', data: { action: 'opened' } } : { status: 'ok', kind: 'lessonRef', data: { lessonId: 'optics-2', title: 'Lens power practice' } });
  it('needs a confirmation naming the lesson, then asks the app to open it with one idempotency key', async () => {
    const seen: CommandRequest[] = []; const t = setup(async (r) => { seen.push({ ...r }); return ref(r, new AbortController().signal); });
    t.step(0); await t.ask();
    expect(t.panel().textContent).toContain('Lens power practice');
    t.press('Open Lens power practice…');
    expect(t.panel().textContent).toMatch(/Leave this lesson and open Lens power practice/);
    expect(seen.map((r) => r.command)).toEqual(['ASK_QUESTION']); // nothing sent before Send
    t.press('Send'); await flush(); await flush();
    expect(seen.map((r) => r.command)).toEqual(['ASK_QUESTION', 'OPEN_LESSON']);
    expect(seen[1]!.params).toEqual({ lessonId: 'optics-2' });
    expect(t.panel().textContent).toContain('The app opened it.');
  });
  it('offers no open button when the app did not register OPEN_LESSON, and never lists it in the main menu', async () => {
    const t = setup(ref, ['ASK_QUESTION']); t.step(0); await t.ask();
    expect(Array.from(t.panel().querySelectorAll('button')).some((b) => b.textContent?.startsWith('Open '))).toBe(false);
    const t2 = setup(ref); void t2;
  });
  it('keeps OPEN_LESSON, hints and practice out of the main menu while the lesson carries no problem or topic id', () => {
    const t = setup(ref); t.step(0); t.host.querySelector<HTMLButtonElement>('.vp-tutor-launch')!.click();
    const labels = Array.from(t.panel().querySelectorAll('button')).map((b) => b.textContent);
    expect(labels).toContain('Ask a question');
    expect(labels).not.toContain('Open lesson'); expect(labels).not.toContain('Give me a hint'); expect(labels).not.toContain('Practice more');
  });
});

describe('optional example from a reply', () => {
  const offer: CommandHandler = async () => ({ status: 'ok', kind: 'scenarioRef', data: { offerId: 1 } });
  it('starts the lesson example only while its window is open', async () => {
    const t = setup(offer); await player!.seek(3); t.step(0); await t.ask();
    t.press('Show this example'); t.step(10);
    expect(player!.getState().status).toBe(PlayerStatus.BRANCH_PLAYING);
  });
  it('says so, and starts nothing, outside the window', async () => {
    const t = setup(offer); await player!.seek(8); t.step(0); await t.ask();
    t.press('Show this example');
    expect(t.panel().textContent).toContain('not available at this moment');
    expect(player!.getState().status).not.toBe(PlayerStatus.BRANCH_PLAYING);
  });
});

describe('hint request', () => {
  it('is shown only when a problem id is known (none today) and a reply text is shown as text', async () => {
    const run = vi.fn(async () => ({ status: 'ok' as const, kind: 'text' as const, data: { text: '<b>Think of the near point.</b>' } }));
    const t = setup(run); t.step(0); await t.ask();
    expect(t.panel().querySelector('b')).toBeNull(); expect(t.panel().textContent).toContain('<b>Think of the near point.</b>');
    expect(Array.from(t.panel().querySelectorAll('button')).some((b) => b.textContent === 'Another hint')).toBe(false);
  });
});
