import { Op, type IrLesson, type IrScene } from '@vession/protocol';
import { PlayerStatus, PlaybackController } from '@vession/runtime';
import { ev, lessonOf, sceneInit } from '@vession/test-fixtures';
import { describe, expect, it } from 'vitest';

function branchLesson(maxVisits = 1): IrLesson {
  const main: IrScene = { id: 1, durationTicks: 20, events: [sceneInit(), ev(3, Op.QUESTION_SHOW, [7, 1]), ev(3, Op.BRANCH, [7, 2, maxVisits])] };
  const branch: IrScene = { id: 2, durationTicks: 5, events: [sceneInit()] };
  const lesson = lessonOf([main]);
  lesson.scenes.push(branch);
  return lesson;
}

describe('B08 branch playback', () => {
  it('pauses at a blocking question tick and restores main state after a timed branch', () => {
    const player = new PlaybackController(branchLesson());
    player.play(0);
    const paused = player.frame(700);
    expect(paused.status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(paused.sceneTick).toBe(7);
    expect(player.startWrongBranch(7, 700)).toBe(true);
    const start = player.frame(700);
    expect(start.branch).toBe(true);
    expect(start.sceneId).toBe(2);
    const done = player.frame(1200);
    expect(done.status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(done.sceneTick).toBe(5);
    const restored = player.exitBranch(1200);
    expect(restored.sceneId).toBe(1);
    expect(restored.sceneTick).toBe(7);
    expect(restored.globalTick).toBe(7);
  });

  it('enforces the authored branch visit limit', () => {
    const player = new PlaybackController(branchLesson(1));
    player.play(0);
    player.frame(300);
    expect(player.startWrongBranch(7, 300)).toBe(true);
    player.frame(800);
    player.exitBranch(800);
    expect(player.startWrongBranch(7, 800)).toBe(false);
  });
});
