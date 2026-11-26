import { describe, expect, it } from 'vitest';
import { InteractionMode, Op, type IrEvent, type IrLesson } from '@vession/protocol';
import { PlaybackController, PlayerStatus, stateAtTick } from '@vession/runtime';
import { circle, ev, oneScene } from '@vession/test-fixtures';

/**
 * H05 and H06 for Object-First Interaction: the authored clock stops at a blocking cue, resumes
 * exactly once, and every lifecycle exit (seek, restart, destroy) leaves no blocking state behind.
 *
 * The controller is DOM-free, so this exercises real behaviour with a fake clock and no sleeps.
 * Pointer gestures themselves need a browser and are not covered here.
 */

const BLOCKING = 1;

const interact = (tick: number, id = 1, flags = BLOCKING, mode = InteractionMode.TAP_SELECT, object = 1): IrEvent =>
  ev(tick, Op.INTERACT, [id, mode, object, 0, 0, flags, 0, [], 0, 0] as never);

/** Tick n of the single scene is n * 100 ms on the controller's clock. */
const ms = (tick: number): number => tick * 100;

const lessonWith = (events: IrEvent[], durationTicks = 100): IrLesson => {
  const l = oneScene([circle(0, 1), ...events], durationTicks);
  l.metadata.requiredCapabilities = [...l.metadata.requiredCapabilities, 'interaction'].sort();
  return l;
};

describe('H02 reducer records interactions', () => {
  it('captures every authored field in scene state', () => {
    const l = lessonWith([ev(2, Op.INTERACT, [5, InteractionMode.DRAG_MOVE, 1, 0, 0, 2, 0, [1, 2, 3, 4], 0, 0] as never)]);
    expect(stateAtTick(l, 1, 5).interactions).toEqual([{
      id: 5, mode: InteractionMode.DRAG_MOVE, objectId: 1, targetId: 0, promptStringId: 0,
      flags: 2, snapRadius: 0, bounds: [1, 2, 3, 4], successStringId: 0, retryStringId: 0, tick: 2,
    }]);
  });

  it('does not expose an interaction before its cue tick', () => {
    const l = lessonWith([interact(5)]);
    expect(stateAtTick(l, 1, 4).interactions).toEqual([]);
    expect(stateAtTick(l, 1, 5).interactions).toHaveLength(1);
  });

  it('keeps the bounds array independent of the lesson event', () => {
    const l = lessonWith([ev(0, Op.INTERACT, [1, InteractionMode.DRAG_MOVE, 1, 0, 0, 0, 0, [0, 0, 10, 10], 0, 0] as never)]);
    const state = stateAtTick(l, 1, 1);
    state.interactions[0]!.bounds[0] = 999;
    expect((l.scenes[0]!.events.at(-1)!.fields[7] as number[])[0]).toBe(0);
  });
});

describe('H05 blocking cue pauses and resumes the authored clock', () => {
  it('holds the clock at the cue and reports the active interaction', () => {
    const player = new PlaybackController(lessonWith([interact(3)]));
    player.play(0);
    expect(player.frame(ms(1)).status).toBe(PlayerStatus.PLAYING);
    const frame = player.frame(ms(4));
    expect(frame.status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(player.activeInteractionId).toBe(1);
    // Student wall-clock time must not advance authored time while they explore.
    expect(player.frame(ms(40)).globalTick).toBe(frame.globalTick);
  });

  it('resumes exactly once and does not re-arm the same cue', () => {
    const player = new PlaybackController(lessonWith([interact(3)]));
    player.play(0);
    const held = player.frame(ms(4)).globalTick;
    expect(player.finishInteraction(ms(40))).toBe(true);
    expect(player.status).toBe(PlayerStatus.PLAYING);
    expect(player.activeInteractionId).toBeNull();
    // A second call is a no-op, so a skip racing a completion cannot resume twice.
    expect(player.finishInteraction(ms(41))).toBe(false);
    const after = player.frame(ms(50));
    expect(after.status).toBe(PlayerStatus.PLAYING);
    expect(after.globalTick).toBeGreaterThan(held);
  });

  it('never pauses for a non-blocking interaction', () => {
    const player = new PlaybackController(lessonWith([interact(3, 1, 0)]));
    player.play(0);
    expect(player.frame(ms(5)).status).toBe(PlayerStatus.PLAYING);
    expect(player.activeInteractionId).toBeNull();
    expect(player.frame(ms(5)).state.interactions).toHaveLength(1);
  });

  it('ignores a cue whose object is not on the board', () => {
    const player = new PlaybackController(lessonWith([ev(1, Op.DELETE, [1]), interact(3)]));
    player.play(0);
    expect(player.frame(ms(5)).status).toBe(PlayerStatus.PLAYING);
  });

  it('holds only the first of several blocking cues at the same tick', () => {
    const player = new PlaybackController(lessonWith([interact(3, 1), interact(3, 2)]));
    player.play(0);
    expect(player.frame(ms(4)).status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(player.activeInteractionId).toBe(1);
    player.finishInteraction(ms(5));
    expect(player.frame(ms(6)).status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(player.activeInteractionId).toBe(2);
  });
});

describe('H06 lifecycle leaves no blocking state behind', () => {
  it('seeking forward past a cue does not trap playback', async () => {
    const player = new PlaybackController(lessonWith([interact(3)]));
    player.play(0);
    expect(player.frame(ms(4)).status).toBe(PlayerStatus.INTERACTION_PAUSED);
    const frame = await player.seek(50, () => ms(60));
    // Seeking out of a hold lands paused, not playing: the pre-seek status was INTERACTION_PAUSED,
    // so the controller restores a paused player. This is the same behaviour a blocking question
    // already had. Nothing is stuck - the hold is released and play() works normally.
    expect(frame.status).toBe(PlayerStatus.PAUSED);
    expect(player.activeInteractionId).toBeNull();
    player.play(ms(61));
    expect(player.frame(ms(62)).status).toBe(PlayerStatus.PLAYING);
  });

  it('seeking backwards re-arms a cue that is crossed again', async () => {
    const player = new PlaybackController(lessonWith([interact(3)]));
    player.play(0);
    player.frame(ms(4));
    player.finishInteraction(ms(5));
    await player.seek(0, () => ms(10));
    expect(player.activeInteractionId).toBeNull();
    expect(player.frame(ms(14)).status).toBe(PlayerStatus.INTERACTION_PAUSED);
    expect(player.activeInteractionId).toBe(1);
  });

  it('restart clears the hold and offers the cue again', () => {
    const player = new PlaybackController(lessonWith([interact(3)]));
    player.play(0);
    expect(player.frame(ms(4)).status).toBe(PlayerStatus.INTERACTION_PAUSED);
    player.restart(ms(5));
    expect(player.activeInteractionId).toBeNull();
    player.play(ms(5));
    expect(player.frame(ms(9)).status).toBe(PlayerStatus.INTERACTION_PAUSED);
  });

  it('finishing after a seek cleared the hold does not resume anything', async () => {
    const player = new PlaybackController(lessonWith([interact(3)]));
    player.play(0);
    player.frame(ms(4));
    await player.seek(50, () => ms(60));
    expect(player.finishInteraction(ms(61))).toBe(false);
  });

  it('a lesson with no interactions behaves exactly as before', () => {
    const player = new PlaybackController(oneScene([circle(0, 1), ev(1, Op.HIGHLIGHT, [1, 0, 4, 10])], 100));
    player.play(0);
    expect(player.frame(ms(5)).status).toBe(PlayerStatus.PLAYING);
    expect(player.activeInteractionId).toBeNull();
    expect(player.frame(ms(5)).state.interactions).toEqual([]);
  });
});
