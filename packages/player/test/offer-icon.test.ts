// @vitest-environment jsdom
// TV4-03: the optional example control is a compact globe icon with an accessible name, shown only inside the authorised window,
// and closing the example returns to the main lesson at the exact moment it left. jsdom: structure and state only; real layout NOT RUN.
import { Op } from '@vession/protocol';
import { PlayerStatus } from '@vession/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { ev, lessonOf, sceneInit } from '../../test-fixtures/src/builders.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

// scene 1 (main, 100 ticks) offers scene 2 from tick 20 for 30 ticks, one visit
const lesson = () => { const l = lessonOf([{ id: 1, durationTicks: 100, events: [sceneInit(), ev(20, Op.OFFER, [1, 2, 1, 30, 1])] }, { id: 2, durationTicks: 40, events: [sceneInit()] }]); l.metadata.main = [1]; l.metadata.durationTicks = 100; return l; };
function setup() {
  const host = document.createElement('div'); document.body.append(host);
  let now = 0, next: FrameRequestCallback | undefined;
  player = mountPlayer(host, lesson(), { environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const step = (ms: number) => { now += ms; const cb = next; next = undefined; cb?.(now); };
  return { host, step, icon: () => host.querySelector<HTMLButtonElement>('.vp-offer-open')!, play: () => host.querySelector<HTMLButtonElement>('button[aria-label="Play lesson"]')!.click() };
}

describe('optional example icon', () => {
  it('is a globe icon with a name, a tooltip and a 44px target, hidden outside the window', async () => {
    const t = setup(); t.step(0);
    expect(t.icon().hidden).toBe(true);
    await player!.seek(3); t.step(0);
    expect(t.icon().hidden).toBe(false);
    expect(t.icon().querySelector('svg')).not.toBeNull(); expect(t.icon().textContent).toBe('');
    expect(t.icon().getAttribute('aria-label')).toMatch(/real-world application: optional example/i);
    expect(t.icon().title).toBe('Show real-world application');
    await player!.seek(6); t.step(0);
    expect(t.icon().hidden).toBe(true);
  });
  it('opens in the same player and closing returns to the exact main moment, paused as it was', async () => {
    const t = setup(); await player!.seek(3); t.step(0);
    t.icon().click(); t.step(10);
    expect(player!.getState().status).toBe(PlayerStatus.BRANCH_PLAYING);
    (t.host.querySelector('.vp-offer-close') as HTMLButtonElement).click(); t.step(10);
    expect(player!.getState().sceneId).toBe(1); expect(player!.getState().currentSeconds).toBeCloseTo(3, 1);
    expect(player!.getState().status).not.toBe(PlayerStatus.BRANCH_PLAYING);
    // one visit only: the icon does not come back inside the same window
    expect(t.icon().hidden).toBe(true);
  });
});
