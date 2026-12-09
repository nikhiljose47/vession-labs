// @vitest-environment jsdom
import { InteractionMode, Op, QuestionKind, SimTemplate, type IrLesson } from '@vession/protocol';
import { PlayerStatus } from '@vession/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { circle, ev, lessonOf, oneScene, sceneInit } from '../../test-fixtures/src/builders.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;

afterEach(() => {
  player?.destroy();
  player = undefined;
  document.body.replaceChildren();
});

function setup(lesson: IrLesson) {
  const host = document.createElement('div');
  document.body.append(host);
  let now = 0;
  let nextFrame: FrameRequestCallback | undefined;
  const current = mountPlayer(host, lesson, {
    environment: {
      now: () => now,
      requestFrame: (callback) => { nextFrame = callback; return 1; },
      cancelFrame: () => { nextFrame = undefined; },
    },
  });
  player = current;
  return {
    host,
    player: current,
    button: (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!,
    step: (milliseconds: number) => {
      now += milliseconds;
      const callback = nextFrame;
      nextFrame = undefined;
      callback?.(now);
    },
  };
}

describe('playback controls', () => {
  it('hands control to a blocking simulation and enables Pause after Continue lesson', () => {
    const lesson = oneScene([ev(0, Op.SIM_START, [1, 1])]);
    lesson.simulations = [{
      id: 1, templateId: SimTemplate.GRAPH, descriptionStringId: 0, bindings: [],
      variables: [
        { varId: 0, nameStringId: 0, minMilli: -10000, maxMilli: 10000, stepMilli: 1000, initialMilli: 2000 },
        { varId: 1, nameStringId: 1, minMilli: -10000, maxMilli: 10000, stepMilli: 1000, initialMilli: -2000 },
      ],
    }];
    const { button, host, player, step } = setup(lesson);

    button('Play lesson').click();
    step(100);
    expect(player.getState().status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(button('Play lesson').disabled).toBe(true);
    expect(host.querySelector('.vp-status')?.textContent).toContain('Use the activity controls');
    host.querySelector('.vession-player')!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(player.getState().status).toBe(PlayerStatus.INTERACTION_PAUSED);

    host.querySelector<HTMLButtonElement>('[data-simulation-continue]')!.click();
    expect(player.getState().status).toBe(PlayerStatus.PLAYING);
    expect(button('Pause lesson').disabled).toBe(false);
  });

  it('lets the student skip a board interaction and resume playback', () => {
    const lesson = oneScene([
      circle(0, 1),
      ev(1, Op.INTERACT, [1, InteractionMode.TAP_SELECT, 1, 0, 0, 1, 0, [], 1, 0]),
    ]);
    const { button, host, player, step } = setup(lesson);
    button('Play lesson').click();
    step(100);

    expect(button('Play lesson').disabled).toBe(true);
    host.querySelector<HTMLButtonElement>('.vp-interaction button')!.click();
    expect(player.getState().status).toBe(PlayerStatus.PLAYING);
    expect(button('Pause lesson').disabled).toBe(false);
  });

  it('resumes a paused explanation but uses Return to question after it finishes', () => {
    const lesson = oneScene([ev(1, Op.QUESTION_SHOW, [7, 1]), ev(1, Op.BRANCH, [7, 2, 1])]);
    lesson.scenes.push({ id: 2, durationTicks: 5, events: [sceneInit()] });
    lesson.questions = [{
      id: 7, kind: QuestionKind.MCQ, promptStringId: 0, optionStringIds: [0, 1],
      correct: 0, explanationStringId: 1, conceptStringId: 0,
    }];
    const { button, host, player, step } = setup(lesson);
    button('Play lesson').click();
    step(100);
    expect(button('Play lesson').disabled).toBe(true);
    host.querySelector<HTMLInputElement>('input[type="radio"][value="1"]')!.click();
    button('Submit answer for question: Title').click();
    button('Start remediation for question 7').click();

    button('Pause lesson').click();
    expect(button('Play lesson').disabled).toBe(false);
    button('Play lesson').click();
    expect(player.getState().status).toBe(PlayerStatus.BRANCH_PLAYING);
    step(500);
    expect(button('Play lesson').disabled).toBe(true);
    button('Stop remediation and return to the question').click();
    expect(player.getState().sceneId).toBe(1);
  });

  it('keeps boundary navigation from moving playback when there is no destination', async () => {
    const lesson = lessonOf([
      { id: 1, durationTicks: 50, events: [sceneInit()] },
      { id: 2, durationTicks: 60, events: [sceneInit()] },
    ]);
    lesson.metadata.main = [1, 2];
    lesson.metadata.durationTicks = 110;
    const { button, player } = setup(lesson);
    expect(button('Go to previous scene').disabled).toBe(true);
    expect(button('Go to next scene').disabled).toBe(false);

    await player.seek(8);
    expect(button('Go to previous scene').disabled).toBe(false);
    expect(button('Go to next scene').disabled).toBe(true);
    button('Go to next scene').click();
    expect(player.getState().currentSeconds).toBe(8);

  });

  it('shows the everyday buttons and keeps the rest in a collapsed Settings panel', () => {
    const { button, host } = setup(oneScene([], 10));
    for (const label of ['Go to previous scene', 'Play lesson', 'Go to next scene', 'Mute narration', 'Toggle full screen']) {
      expect(button(label).closest('.vp-main')).not.toBeNull();
    }
    for (const label of ['Restart lesson', 'Go back ten seconds', 'Go forward ten seconds']) {
      expect(host.querySelector(`button[aria-label="${label}"]`)).toBeNull();
    }
    const panel = host.querySelector<HTMLElement>('.vp-advanced')!;
    expect(panel.hidden).toBe(true);
    expect(panel.querySelector('select[aria-label="Playback speed"]')).not.toBeNull();
    expect(panel.querySelector('button[aria-label="Zoom diagram in"]')).not.toBeNull();
    const toggle = button('Show advanced settings');
    toggle.click();
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe('Hide advanced settings');
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
    toggle.click();
    host.ownerDocument.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(panel.hidden).toBe(true);
  });

  it('emits one completion per full playback when replaying with Play', () => {
    const { button, host, step } = setup(oneScene([], 10));
    const complete = vi.fn();
    host.addEventListener('complete', complete);

    button('Play lesson').click();
    step(1000);
    expect(complete).toHaveBeenCalledTimes(1);

    button('Play lesson').click();
    step(1000);
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('leaves Space on a native disclosure to the browser', () => {
    const { host, player } = setup(oneScene([]));
    for (const summary of Array.from(host.querySelectorAll('summary'))) {
      const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      summary.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(player.getState().status).toBe(PlayerStatus.READY);
    }
  });
});
