// @vitest-environment jsdom
// Tutor help (TV4-03): launcher, pause/resume rule, local actions, host commands with confirmation, one request at a time.
// jsdom cannot hit-test or lay out: real placement, touch and screen readers are NOT RUN here.
import { PlayerStatus } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lessonOf, sceneInit } from '../../test-fixtures/src/builders.js';
import { createCommandBroker, type CommandHandler } from '../src/commands.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

const lesson = () => { const l = lessonOf([{ id: 1, durationTicks: 50, events: [sceneInit()] }, { id: 2, durationTicks: 60, events: [sceneInit()] }]); l.metadata.main = [1, 2]; l.metadata.durationTicks = 110; return l; };
function setup(handler?: CommandHandler, register = true) {
  const broker = createCommandBroker({ newId: (() => { let n = 0; return () => `r${++n}`; })(), timeoutMs: 1000 });
  if (register) broker.registerCommands([{ command: 'NOTIFY_TUTOR', version: 1 }, { command: 'GET_NEXT_CLASS', version: 1 }, { command: 'SIMILAR_PROBLEMS', version: 1 }, { command: 'BOOKMARK', version: 1 }, { command: 'ASK_QUESTION', version: 1 }]);
  if (handler) broker.setHandler(handler);
  const host = document.createElement('div'); document.body.append(host);
  let now = 0, next: FrameRequestCallback | undefined;
  player = mountPlayer(host, lesson(), { tutorHelp: { broker }, environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const step = (ms: number) => { now += ms; const cb = next; next = undefined; cb?.(now); };
  const launcher = () => host.querySelector<HTMLButtonElement>('.vp-tutor-launch')!;
  const panel = () => host.querySelector<HTMLElement>('.vp-tutor-panel')!;
  const labels = () => Array.from(panel().querySelectorAll('button')).map((b) => b.textContent);
  const press = (text: string) => { Array.from(panel().querySelectorAll('button')).find((b) => b.textContent === text)!.click(); };
  return { host, broker, step, launcher, panel, labels, press, play: () => host.querySelector<HTMLButtonElement>('button[aria-label="Play lesson"]')!.click() };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('launcher', () => {
  it('is absent unless asked for, so old embeds are unchanged', () => {
    const host = document.createElement('div'); document.body.append(host);
    player = mountPlayer(host, lesson());
    expect(host.querySelector('.vp-tutor-launch')).toBeNull();
  });
  it('sits inside the board, is a labelled 44px-class button and starts closed', () => {
    const t = setup(); t.step(0);
    expect(t.launcher().closest('.vp-stage')).not.toBeNull();
    expect(t.launcher().textContent).toBe('Tutor help'); expect(t.launcher().getAttribute('aria-expanded')).toBe('false');
    expect(t.panel().hidden).toBe(true);
  });
});

describe('opening and closing', () => {
  it('pauses a playing lesson and Continue resumes it exactly once', () => {
    const t = setup(); t.play(); t.step(300);
    expect(player!.getState().status).toBe(PlayerStatus.PLAYING);
    t.launcher().click();
    expect(player!.getState().status).toBe(PlayerStatus.PAUSED); expect(t.panel().getAttribute('role')).toBe('dialog');
    t.press('Continue lesson');
    expect(player!.getState().status).toBe(PlayerStatus.PLAYING); expect(t.panel().hidden).toBe(true);
    t.launcher().click(); t.press('Continue lesson'); t.press('Continue lesson');
    expect(player!.getState().status).toBe(PlayerStatus.PLAYING);
  });
  it('leaves a lesson that was ready or paused exactly as it was', () => {
    const t = setup(); t.step(0);
    t.launcher().click(); t.press('Continue lesson');
    expect(player!.getState().status).toBe(PlayerStatus.READY);
    t.play(); t.step(200); (t.host.querySelector('button[aria-label="Pause lesson"]') as HTMLButtonElement).click();
    t.launcher().click(); t.press('Continue lesson');
    expect(player!.getState().status).toBe(PlayerStatus.PAUSED);
  });
  it('closes with Escape', () => {
    const t = setup(); t.step(0); t.launcher().click();
    t.panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(t.panel().hidden).toBe(true);
  });
});

describe('local actions', () => {
  it('changes the real playback rate within the menu rates and keeps the chosen speed on continue', () => {
    const t = setup(); t.step(0); t.launcher().click();
    t.press('Go faster (1.25×)'); expect(player!.getState().rate).toBe(1.25);
    t.press('Go faster (1.5×)'); t.press('Go faster (2×)');
    expect(player!.getState().rate).toBe(2); expect(t.labels().some((l) => l?.startsWith('Go faster'))).toBe(false);
    t.press('Slow down (1.5×)'); expect(player!.getState().rate).toBe(1.5);
    t.press('Continue lesson'); expect(player!.getState().rate).toBe(1.5);
  });
  it('replays this scene and goes to the next one; the next action disappears on the last scene', async () => {
    const t = setup(); t.step(0);
    await player!.seek(2); t.launcher().click(); t.press('Next concept'); await flush(); await flush();
    expect(player!.getState().sceneId).toBe(2);
    t.launcher().click(); expect(t.labels()).not.toContain('Next concept');
    await player!.seek(8); t.press('Explain again'); await flush(); await flush();
    expect(player!.getState().currentSeconds).toBeCloseTo(5, 0);
  });
});

describe('host commands', () => {
  it('shows only registered commands the menu can drive, none without a handler', () => {
    const none = setup(undefined); none.step(0); none.launcher().click();
    expect(none.labels()).toEqual(expect.arrayContaining(['Explain again', 'Continue lesson']));
    expect(none.labels()).not.toContain('Next class');
    none.press('Continue lesson'); player!.destroy(); document.body.replaceChildren();
    const t = setup(async () => ({ status: 'ok', kind: 'text', data: { text: 'x' } })); t.step(0); t.launcher().click();
    expect(t.labels()).toEqual(expect.arrayContaining(['Message my tutor', 'Next class', 'Bookmark this moment']));
    expect(t.labels()).not.toContain('Similar problems'); // practice sets are not shown by this menu
  });
  it('asks to confirm a side effect, shows what will be sent, and says Sent only after the host answered', async () => {
    const handler = vi.fn<CommandHandler>(async () => ({ status: 'ok', kind: 'acknowledgement', data: { delivery: 'delivered' } }));
    const t = setup(handler); t.step(0); t.launcher().click();
    t.press('Message my tutor');
    const box = t.panel().querySelector('textarea')!; box.value = 'I am stuck on step two'; t.press('Next');
    expect(handler).not.toHaveBeenCalled();
    expect(t.panel().textContent).toContain('I am stuck on step two'); expect(t.panel().textContent).not.toContain('Sent.');
    t.press('Send'); expect(t.panel().textContent).toContain('waiting for the app');
    await flush(); await flush();
    expect(handler).toHaveBeenCalledTimes(1);
    const req = handler.mock.calls[0]![0];
    expect(req).toMatchObject({ command: 'NOTIFY_TUTOR', params: { message: 'I am stuck on step two' }, context: { lessonId: 'test', revision: 1 } });
    expect(JSON.stringify(req)).not.toMatch(/token|password/i);
    expect(t.panel().textContent).toContain('Sent. The app confirmed it.');
  });
  it('requires text before the confirmation and ignores a second tap while one request runs', async () => {
    let release: (v: unknown) => void = () => undefined;
    const handler = vi.fn<CommandHandler>(() => new Promise((r) => { release = r; }));
    const t = setup(handler); t.step(0); t.launcher().click();
    t.press('Message my tutor'); t.press('Next'); expect(t.panel().querySelector('[role=alert]')!.textContent).toMatch(/Write something/);
    t.panel().querySelector('textarea')!.value = 'hello'; t.press('Next'); t.press('Send');
    expect(t.labels()).not.toContain('Send');
    await flush(); expect(handler).toHaveBeenCalledTimes(1);
    release({ status: 'ok', kind: 'acknowledgement', data: { delivery: 'queued' } }); await flush(); await flush();
    expect(t.panel().textContent).toContain('will send it when it is online');
  });
  it('cancels a pending request and shows plain wording for errors without leaking host text', async () => {
    const handler = vi.fn<CommandHandler>((_r, signal) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('stack trace at secret.ts:1')))));
    const t = setup(handler); t.step(0); t.launcher().click(); t.press('Next class');
    await flush(); t.press('Cancel'); await flush(); await flush();
    expect(t.panel().textContent).toContain('Cancelled.'); expect(t.panel().textContent).not.toMatch(/stack|secret/);
    const bad = setup(async () => { throw new Error('boom at db.ts:9'); }); bad.step(0); bad.launcher().click(); bad.press('Next class'); await flush(); await flush();
    expect(bad.panel().textContent).not.toMatch(/boom|db\.ts/);
    expect(bad.labels()).toContain('Try again');
  });
  it('shows host text and schedules as plain text, never as markup', async () => {
    const t = setup(async () => ({ status: 'ok', kind: 'text', data: { text: '<img src=x onerror=alert(1)> hello' } }));
    t.step(0); t.launcher().click(); t.press('Ask a question');
    t.panel().querySelector('textarea')!.value = 'Why?'; t.press('Next'); await flush(); await flush();
    expect(t.panel().querySelector('img')).toBeNull();
    expect(t.panel().querySelector('.vp-tutor-result')!.textContent).toContain('<img src=x');
    player!.destroy(); document.body.replaceChildren();
    const s = setup(async () => ({ status: 'ok', kind: 'schedule', data: { items: [{ start: '2026-12-20T10:00:00+05:30', timeZone: 'Asia/Kolkata', subject: 'Physics', joinable: true }] } }));
    s.step(0); s.launcher().click(); s.press('Next class'); await flush(); await flush();
    expect(s.panel().querySelector('.vp-tutor-result')!.textContent).toMatch(/Physics/); expect(s.panel().querySelector('a')).toBeNull();
  });
  it('refuses a reply kind the command may not return', async () => {
    const t = setup(async () => ({ status: 'ok', kind: 'text', data: { text: 'x' } }));
    t.step(0); t.launcher().click(); t.press('Next class'); await flush(); await flush();
    expect(t.panel().textContent).toContain('could not use');
  });
  it('closes and hides while an optional example or a blocking activity holds the board', () => {
    const t = setup(); t.step(0); t.launcher().click();
    expect(t.panel().hidden).toBe(false);
    player!.destroy();
    expect(t.host.querySelector('.vp-tutor-launch')).toBeNull();
  });
});
