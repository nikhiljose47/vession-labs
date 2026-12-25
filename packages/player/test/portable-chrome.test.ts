// @vitest-environment jsdom
// Simple / advanced presentation of the one player (`showAdvancedControls`). jsdom cannot lay out or hit-test, so the
// real-browser pass (desktop, 360px, 200% zoom, screenshots) is a separate manual run; these check DOM gating and state.
import { Op, type IrLesson } from '@vession/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { ev, lessonOf, oneScene, reflow } from '../../test-fixtures/src/builders.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

function lesson(withCues: boolean): IrLesson {
  const base = oneScene([reflow(0, 1, 2), ev(10, Op.SET_TEXT, [1, 1])], 600);
  return lessonOf(base.scenes, withCues ? {
    narration: [
      { cueId: 1, sceneId: 1, startTick: 0, durationTicks: 100, textStringId: 1, audioAssetId: null, offsetTicks: 0 },
      { cueId: 2, sceneId: 1, startTick: 100, durationTicks: 100, textStringId: 9, audioAssetId: null, offsetTicks: 0 },
    ],
  } : {});
}
function mount(l: IrLesson, showAdvancedControls?: boolean) {
  const host = document.createElement('div');
  document.body.append(host);
  player = mountPlayer(host, l, { showAdvancedControls });
  const q = (selector: string) => host.querySelectorAll(selector).length;
  return { host, q };
}

describe('showAdvancedControls', () => {
  it('false: essential controls only; optional panels are not in the DOM', () => {
    const { q } = mount(lesson(true), false);
    expect(q('button[aria-label="Play lesson"]')).toBe(1);
    expect(q('button[aria-label="Restart lesson"]')).toBe(1);
    expect(q('input[aria-label="Lesson position"]')).toBe(1);
    expect(q('button[aria-label="Captions"]')).toBe(1);
    for (const optional of ['.vp-pane', 'details.vp-transcript', 'select[aria-label="Playback speed"]', 'button[aria-label="Transcript"]',
      'button[aria-controls^="vp-advanced"]', 'button[aria-label="Next scene"]', '.vp-title']) expect(q(optional), optional).toBe(0);
  });

  it('true: settings and speed appear, and there is no transcript in any layout', () => {
    const { q } = mount(lesson(true), true);
    expect(q('button[aria-controls^="vp-advanced"]')).toBe(1);
    expect(q('select[aria-label="Playback speed"]')).toBe(1);
    expect(q('.vp-transcript, .vp-pane, button[aria-label="Transcript"]')).toBe(0);
  });

  it('a lesson without caption text gets no CC or sound control (no fake buttons)', () => {
    const { q } = mount(lesson(false), true);
    for (const missing of ['button[aria-label="Captions"]', 'button[aria-label="Narration sound"]']) expect(q(missing), missing).toBe(0);
    expect(q('button[aria-controls^="vp-advanced"]')).toBe(1);
  });

  it('omitted: the earlier layout is unchanged (title, speed select), without a transcript', () => {
    const { q } = mount(lesson(true));
    expect(q('.vp-title')).toBe(1);
    expect(q('details.vp-transcript')).toBe(0);
    expect(q('select[aria-label="Playback speed"]')).toBe(1);
    expect(q('.vp-pro')).toBe(0);
  });

  it('setAdvancedControls switches in place: same root, same time, no remount', async () => {
    const { host, q } = mount(lesson(true), false);
    const root = host.querySelector('.vession-player');
    await player!.seek(20);
    const before = player!.getState();
    player!.setAdvancedControls(true);
    expect(host.querySelector('.vession-player')).toBe(root);
    expect(player!.getState().currentSeconds).toBe(before.currentSeconds);
    expect(q('button[aria-controls^="vp-advanced"]')).toBe(1);
    player!.setAdvancedControls(false);
    expect(q('button[aria-controls^="vp-advanced"]')).toBe(0);
    expect(player!.getState().currentSeconds).toBe(before.currentSeconds);
  });

  it('focus on a panel that disappears moves to a visible control', () => {
    const { host } = mount(lesson(true), true);
    const settings = host.querySelector<HTMLButtonElement>('button[aria-controls^="vp-advanced"]')!;
    settings.focus();
    expect(document.activeElement).toBe(settings);
    player!.setAdvancedControls(false);
    expect(document.activeElement).toBe(host.querySelector('button[aria-label="Play lesson"]'));
  });

  it('play control is an icon button with an accessible name and flips to Pause', () => {
    const { host } = mount(lesson(true), false);
    const play = host.querySelector<HTMLButtonElement>('button[aria-label="Play lesson"]')!;
    expect(play.querySelector('svg')).not.toBeNull();
    expect(play.textContent).toBe('');
    player!.play();
    expect(host.querySelector('button[aria-label="Pause lesson"]')).toBe(play);
  });
});
