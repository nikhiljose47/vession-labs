import { describe, expect, it } from 'vitest';
import { Op, type IrSimulation } from '@vession/protocol';
import { PlaybackController, PlayerStatus } from '@vession/runtime';
import { circle, ev, oneScene } from '@vession/test-fixtures';

const simulation: IrSimulation = {
  id: 1, templateId: 1, descriptionStringId: 0,
  variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 2000, stepMilli: 1000, initialMilli: 1000 }],
  bindings: [{ objectId: 1, propertyId: 3, expr: [2, [0, 1000], [1, 1]] }],
};

function controller(policy: number): PlaybackController {
  const lesson = oneScene([circle(0, 1), ev(0, Op.SIM_START, [1, policy])], 100);
  lesson.simulations = [simulation];
  return new PlaybackController(lesson);
}

describe('C01 simulation playback policies', () => {
  it('policy 1 pauses once at activation and stays playing after Continue', () => {
    const player = controller(1);
    player.play(0);
    expect(player.frame(0).status).toBe(PlayerStatus.INTERACTION_PAUSED);
    player.continueMain(0);
    expect(player.frame(0).status).toBe(PlayerStatus.PLAYING);
  });

  it('policy 2 pauses on the first learner change and resumes normally', () => {
    const player = controller(2);
    player.play(0);
    expect(player.frame(0).status).toBe(PlayerStatus.PLAYING);
    expect(player.setSimulationVariable(1, 1, 2000, 10)).toBe(true);
    expect(player.status).toBe(PlayerStatus.INTERACTION_PAUSED);
    player.continueMain(10);
    expect(player.frame(10).status).toBe(PlayerStatus.PLAYING);
    expect(player.setSimulationVariable(1, 1, 1000, 20)).toBe(true);
    expect(player.status).toBe(PlayerStatus.PLAYING);
  });

  it('commits bound geometry into the playback state', () => {
    const player = controller(0);
    player.frame(0);
    expect(player.frame(0).state.objects.get(1)?.geom).toEqual([500, 350, 2]);
  });

  it('rebuilds learner-edited values from authored events after seeking', async () => {
    const player = controller(2);
    player.play(0);
    player.frame(0);
    expect(player.setSimulationVariable(1, 1, 2000, 1)).toBe(true);
    expect(player.frame(1).state.simulations.get(1)?.values.get(1)).toBe(2000);

    const frame = await player.seek(50, () => 10);
    expect(frame.state.simulations.get(1)?.values.get(1)).toBe(1000);
    expect(frame.state.objects.get(1)?.geom).toEqual([500, 350, 2]);
  });
});
