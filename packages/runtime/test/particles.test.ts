import { describe, expect, it } from 'vitest';
import { AnimProperty, ClearScope, Op, type CborValue, type IrEvent, type IrLesson } from '@vession/protocol';
import {
  buildRenderPlan, cloneSceneState, particlesAt, PARTICLE_BUDGET_LOW_TIER, PARTICLE_NODE_ID_BASE,
  stateAtTick, type ParticleGroup,
} from '@vession/runtime';
import { circle, ev, lessonOf, sceneInit } from '@vession/test-fixtures';

/**
 * ADR 0038. The particle layer is derived, never stored: every assertion here rests on
 * `particlesAt(state, tick)` being a pure function of the emitters in scene state and the one
 * scene clock. No test may need a fake timer or a seeded global, because there is no randomness
 * and no wall clock anywhere in the layer.
 */

/** Dust from object 1: 6 particles a tick for 12 ticks, each living 20 ticks, drifting left. */
const emit = (tick: number, overrides: Partial<Record<number, CborValue>> = {}): IrEvent => {
  const fields: CborValue[] = [
    1, 1, 1, 12, 7, 6000, 20, 40,
    [1800, 300, 4000, 1500],
    [3000, 8000, 700, 0, 5],
  ];
  for (const [i, v] of Object.entries(overrides)) fields[Number(i)] = v as CborValue;
  return ev(tick, Op.EMIT, fields);
};

function lesson(events: IrEvent[], durationTicks = 100): IrLesson {
  const l = lessonOf([{ id: 1, durationTicks, events: [sceneInit(), circle(0, 1), ...events] }]);
  l.metadata.requiredCapabilities = ['core2d', 'environment', 'responsive'];
  return l;
}

const groupsAt = (l: IrLesson, tick: number, budget?: number): ParticleGroup[] =>
  particlesAt(stateAtTick(l, 1, tick), tick, budget === undefined ? {} : { budget });

const countAt = (l: IrLesson, tick: number, budget?: number): number =>
  groupsAt(l, tick, budget).reduce((n, g) => n + g.particles.length, 0);

describe('ADR 0038 determinism', () => {
  const l = lesson([emit(2)]);

  it('gives the identical frame for the same tick, every time', () => {
    expect(groupsAt(l, 9)).toEqual(groupsAt(l, 9));
    expect(groupsAt(l, 9.37)).toEqual(groupsAt(l, 9.37));
  });

  it('agrees after a seek: replaying to a tick and jumping to it draw the same particles', () => {
    // Playback: advance through the scene, keeping the state. Seek: a fresh replay to one tick.
    const played = stateAtTick(l, 1, 9);
    for (const tick of [3, 5, 7, 9]) void particlesAt(played, tick);
    expect(particlesAt(played, 9)).toEqual(groupsAt(l, 9));
  });

  it('survives a snapshot round trip, which is what a seek restores from', () => {
    const snapshot = cloneSceneState(stateAtTick(l, 1, 9));
    expect(particlesAt(snapshot, 9)).toEqual(groupsAt(l, 9));
  });

  it('changes with the seed and with nothing else', () => {
    const other = lesson([emit(2, { 4: 8 })]);
    expect(countAt(other, 9)).toBe(countAt(l, 9));
    expect(groupsAt(other, 9)).not.toEqual(groupsAt(l, 9));
  });

  it('uses no wall clock and no Math.random', () => {
    const source = particlesAt.toString();
    expect(source).not.toMatch(/Math\.random|Date\.now|performance\.now/);
  });
});

describe('ADR 0038 emission window and lifetime', () => {
  const l = lesson([emit(2)]);

  it('shows nothing before the emitter starts', () => {
    expect(countAt(l, 1)).toBe(0);
    expect(countAt(l, 2)).toBe(1); // the first particle exists at the start tick
  });

  it('grows while emitting and thins out after emission stops', () => {
    const during = countAt(l, 10);
    const afterStop = countAt(l, 20);
    const nearlyGone = countAt(l, 32);
    expect(during).toBeGreaterThan(0);
    expect(afterStop).toBeGreaterThan(0);
    expect(nearlyGone).toBeLessThan(afterStop);
    expect(countAt(l, 34)).toBe(0); // emission ends at 14, the last particle dies at 34
  });

  it('stops dead when a later emitter of the same id has duration zero', () => {
    const stopped = lesson([emit(2), emit(6, { 3: 0 })]);
    expect(countAt(stopped, 10)).toBe(0);
  });
});

describe('ADR 0038 caps and reduced motion', () => {
  const l = lesson([emit(2)]);

  it('never exceeds the emitter cap, whatever the rate asks for', () => {
    // 6 a tick for 20 ticks of life would be 120 particles; the wire cap is 40.
    for (const tick of [8, 10, 12, 14]) expect(countAt(l, tick)).toBeLessThanOrEqual(40);
    expect(countAt(l, 14)).toBe(40);
  });

  it('honours a low-tier budget', () => {
    expect(countAt(l, 14, PARTICLE_BUDGET_LOW_TIER)).toBe(PARTICLE_BUDGET_LOW_TIER);
    expect(countAt(l, 14, 12)).toBe(12);
    expect(countAt(l, 14, 0)).toBe(0);
  });

  it('shares one budget across several emitters rather than starving the later ones', () => {
    const two = lesson([emit(2), emit(2, { 0: 2, 4: 9 })]);
    const groups = groupsAt(two, 14, 40);
    expect(groups.map((g) => g.emitterId)).toEqual([1, 2]);
    expect(groups.every((g) => g.particles.length === 20)).toBe(true);
  });

  it('draws nothing at all under reduced motion', () => {
    const state = stateAtTick(l, 1, 10);
    expect(particlesAt(state, 10, { reducedMotion: true })).toEqual([]);
  });
});

describe('ADR 0038 cleanup', () => {
  it('drops an emitter when its anchor is deleted', () => {
    const l = lesson([emit(2), ev(6, Op.DELETE, [1])]);
    expect(stateAtTick(l, 1, 8).emitters).toEqual([]);
    expect(countAt(l, 8)).toBe(0);
  });

  it('drops every emitter when the board is cleared', () => {
    const l = lesson([emit(2, { 2: 0 }), ev(6, Op.CLEAR, [ClearScope.ALL])]);
    expect(stateAtTick(l, 1, 8).emitters).toEqual([]);
  });

  it('prunes an emitter from state once its last particle has died', () => {
    const l = lesson([emit(2), ev(40, Op.CHECKPOINT, [1])]);
    // Emission ends at 14, the last particle dies at 34; the event at 40 prunes the emitter.
    expect(stateAtTick(l, 1, 30).emitters).toHaveLength(1);
    expect(stateAtTick(l, 1, 40).emitters).toEqual([]);
  });
});

describe('ADR 0038 the car-side acceptance: dust only while the wheels move, on dirt', () => {
  /*
   * A wheel at x = 100 rolls to x = 400 between ticks 10 and 40. The dust emitter is declared
   * at the same tick as the motion, after it, and lasts exactly as long, so the cloud exists
   * only while the wheel turns. The authored surface decides whether there is an emitter at
   * all: a tarmac revision of the same lesson simply omits the EMIT event.
   */
  const dirt = lesson([
    ev(10, Op.ANIMATE, [1, AnimProperty.TRANSLATION, [300, 0], 30, 0]),
    emit(10, { 3: 30, 6: 10 }),
  ], 120);
  const tarmac = lesson([ev(10, Op.ANIMATE, [1, AnimProperty.TRANSLATION, [300, 0], 30, 0])], 120);

  it('raises no dust before the wheel moves and none on a hard surface', () => {
    expect(countAt(dirt, 9)).toBe(0);
    expect(countAt(tarmac, 25)).toBe(0);
  });

  it('raises dust while the wheel moves', () => {
    expect(countAt(dirt, 25)).toBeGreaterThan(0);
  });

  it('settles once the wheel stops, within one particle lifetime', () => {
    expect(countAt(dirt, 40)).toBeGreaterThan(0); // the last puff is still in the air
    expect(countAt(dirt, 51)).toBe(0);
  });

  it('leaves the dust behind the wheel instead of carrying it along', () => {
    // Each particle is born where the wheel was, so the oldest is furthest back.
    const particles = groupsAt(dirt, 30)[0]!.particles;
    expect(particles.length).toBeGreaterThan(1);
    expect(particles[0]!.x).toBeLessThan(particles[particles.length - 1]!.x);
  });

  it('still knows where a particle was born after the wheel track has been pruned', () => {
    /*
     * The reducer drops a finished track at the next event, so reading live tracks would freeze
     * every particle at the wheel's final position. The emitter snapshots the anchor's motion,
     * as PATH_FOLLOW snapshots its path, so the trail stays spread out behind the wheel.
     */
    const pruned = lesson([
      ev(10, Op.ANIMATE, [1, AnimProperty.TRANSLATION, [300, 0], 30, 0]),
      emit(10, { 3: 30, 6: 10 }),
      ev(41, Op.CHECKPOINT, [1]),
    ], 120);
    const state = stateAtTick(pruned, 1, 45);
    expect(state.tracks).toEqual([]); // the motion track really is gone
    const xs = particlesAt(state, 45)[0]!.particles.map((p) => p.x);
    expect(xs.length).toBeGreaterThan(1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(20);
  });

  it('draws into the diagram viewport as one non-interactive group', () => {
    const state = stateAtTick(dirt, 1, 25);
    const plan = buildRenderPlan(state, { width: 800, height: 600, strings: ['T', 'hello'] });
    const node = plan.viewports[0]!.nodes.find((n) => n.id === PARTICLE_NODE_ID_BASE + 1);
    expect(node).toBeDefined();
    expect(node!.element!.tag).toBe('g');
    expect(node!.element!.attrs['pointer-events']).toBe('none');
    expect(node!.element!.children!.length).toBe(groupsAt(dirt, 25)[0]!.particles.length);
    expect(node!.element!.children![0]!.tag).toBe('circle');
  });

  it('draws no particle group under reduced motion', () => {
    const state = stateAtTick(dirt, 1, 25);
    const plan = buildRenderPlan(state, { width: 800, height: 600, strings: ['T', 'hello'], reducedMotion: true });
    expect(plan.viewports[0]!.nodes.some((n) => n.id >= PARTICLE_NODE_ID_BASE)).toBe(false);
  });
});
