// @vitest-environment jsdom
// TV4-03 amended (ADR 0145): problem/topic ids reach the menu from the lesson or the host, and Working only hides exactly the author-marked tutor layer.
// jsdom cannot lay out or hit-test: real appearance is checked in a browser, not here.
import { coachMarksSourceRefs, teachingIdsSourceRef } from '@vession/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { circle, lessonOf, sceneInit } from '../../test-fixtures/src/builders.js';
import { createCommandBroker, type CommandHandler } from '../src/commands.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });
const flush = () => new Promise((r) => setTimeout(r, 0));

// scene 1: object 1 = working (unmarked), 2 and 3 = tutor layer (marked)
function make(refs: string[], extraEvents = [circle(0, 1), circle(0, 2), circle(0, 3)]) {
  const l = lessonOf([{ id: 1, durationTicks: 100, events: [sceneInit(), ...extraEvents] }]); l.metadata.sourceRefs = ['x', ...refs]; return l;
}
function setup(lesson = make([...coachMarksSourceRefs(1, [2, 3])]), handler?: CommandHandler, commands: string[] = ['GET_HINT', 'GENERATE_PROBLEM', 'ASK_QUESTION']) {
  const broker = createCommandBroker({ newId: (() => { let n = 0; return () => `r${++n}`; })(), timeoutMs: 1000 });
  broker.registerCommands(commands.map((command) => ({ command, version: 1 }))); if (handler) broker.setHandler(handler);
  const host = document.createElement('div'); document.body.append(host);
  let now = 0, next: FrameRequestCallback | undefined;
  player = mountPlayer(host, lesson, { tutorHelp: { broker }, environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const step = (ms: number) => { now += ms; const cb = next; next = undefined; cb?.(now); };
  const panel = () => host.querySelector<HTMLElement>('.vp-tutor-panel')!;
  const labels = () => Array.from(panel().querySelectorAll('button')).map((b) => b.textContent);
  const press = (text: string) => { Array.from(panel().querySelectorAll('button')).find((b) => b.textContent === text)!.click(); };
  const open = () => host.querySelector<HTMLButtonElement>('.vp-tutor-launch')!.click();
  const rules = () => host.querySelector<HTMLStyleElement>('.vp-stage style')?.textContent ?? '';
  return { host, broker, step, panel, labels, press, open, rules };
}

describe('ids from the lesson and the host', () => {
  it('shows hint and practice only when an id is known, and sends the lesson id in the request', async () => {
    const without = setup(make([]), async () => ({ status: 'ok', kind: 'text', data: { text: 't' } })); without.step(0); without.open();
    expect(without.labels()).not.toContain('Give me a hint'); expect(without.labels()).not.toContain('Practice more');
    player!.destroy(); document.body.replaceChildren();
    const seen: unknown[] = [];
    const withIds = setup(make([teachingIdsSourceRef({ problemId: 'p-eye-01', topicId: 'optics' })!]), async (r) => { seen.push(r.context, r.params); return { status: 'ok', kind: 'text', data: { text: 'Think of the near point.' } }; });
    withIds.step(0); withIds.open();
    expect(withIds.labels()).toContain('Give me a hint'); expect(withIds.labels()).toContain('Practice more');
    withIds.press('Give me a hint'); await flush(); await flush();
    expect(seen[0]).toMatchObject({ problemId: 'p-eye-01', topicId: 'optics' }); expect(seen[1]).toEqual({ problemId: 'p-eye-01', hintLevel: 1 });
    expect(withIds.panel().textContent).toContain('Think of the near point.');
  });
  it('lets the host supply ids for a lesson that has none, and the host wins over the lesson', () => {
    const t = setup(make([]), async () => ({ status: 'ok', kind: 'text', data: { text: 't' } }));
    t.broker.setHostContext({ problemId: 'host-p1', topicId: '<bad id>' }); t.step(0); t.open();
    expect(t.labels()).toContain('Give me a hint'); expect(t.labels()).not.toContain('Practice more'); // the malformed topic id was refused
  });
  it('sends the host id, not the lesson id, when both exist', async () => {
    const seen: unknown[] = [];
    const t = setup(make([teachingIdsSourceRef({ problemId: 'lesson-p' })!]), async (r) => { seen.push(r.params); return { status: 'ok', kind: 'text', data: { text: 'ok' } }; });
    t.broker.setHostContext({ problemId: 'host-p1' }); t.step(0); t.open(); t.press('Give me a hint'); await flush(); await flush();
    expect(seen[0]).toEqual({ problemId: 'host-p1', hintLevel: 1 });
  });
});

describe('Working only', () => {
  it('is offered only when the lesson has an authored tutor layer', () => {
    const none = setup(make([])); none.step(0); none.open();
    expect(none.labels()).not.toContain('Working only');
    player!.destroy(); document.body.replaceChildren();
    const some = setup(); some.step(0); some.open();
    expect(some.labels()).toContain('Working only');
  });
  it('hides exactly the marked objects, keeps the rest, shows them again, and never changes the clock or the lesson', () => {
    const t = setup(); t.step(0); t.open();
    const before = player!.getState();
    t.press('Working only'); t.step(0);
    expect(t.rules()).toContain('[data-object-id="2"]'); expect(t.rules()).toContain('[data-object-id="3"]'); expect(t.rules()).not.toContain('[data-object-id="1"]');
    expect(t.rules()).toContain('display:none');
    expect(t.host.querySelector('.vp-stage')!.hasAttribute('data-working-only')).toBe(true);
    expect(player!.getState().currentSeconds).toBe(before.currentSeconds); expect(player!.getState().sceneId).toBe(before.sceneId);
    t.press('Show tutor again'); t.step(0);
    expect(t.host.querySelector('.vp-stage style')).toBeNull(); expect(t.host.querySelector('.vp-stage')!.hasAttribute('data-working-only')).toBe(false);
  });
  it('is a pressed-state button that says what it does', () => {
    const t = setup(); t.step(0); t.open();
    const b = Array.from(t.panel().querySelectorAll('button')).find((x) => x.textContent === 'Working only')!;
    expect(b.getAttribute('aria-pressed')).toBe('false'); b.click();
    expect(Array.from(t.panel().querySelectorAll('button')).find((x) => x.textContent === 'Show tutor again')!.getAttribute('aria-pressed')).toBe('true');
  });
  it('never hides everything: with only marked objects on the board it does nothing', () => {
    const t = setup(make([...coachMarksSourceRefs(1, [1, 2, 3])])); t.step(0); t.open(); t.press('Working only'); t.step(0);
    expect(t.rules()).toBe('');
  });
  it('ignores markers for another scene and malformed ones', () => {
    const t = setup(make([...coachMarksSourceRefs(5, [1]), 'vession:coach/1 {nope'])); t.step(0); t.open();
    expect(t.labels()).toContain('Working only'); // scene 5 exists in the reference, so the lesson "has" a layer
    t.press('Working only'); t.step(0); expect(t.rules()).toBe(''); // but nothing on this scene is marked
  });
});
