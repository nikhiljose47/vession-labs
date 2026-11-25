import { describe, expect, it } from 'vitest';
import { Op, type IrEvent } from '@vession/protocol';
import { stateAtTick } from '@vession/runtime';
import { circle, ev, oneScene } from '@vession/test-fixtures';

/**
 * What an object bound to a simulation looks like once the simulation ends (ADR 0010, "SIM_END").
 * Decision: geometry keeps the last simulated value; it is never rolled back to the authored
 * geometry from before the simulation. With reset, the variables return to their initial values
 * first, so "last value" is the bound result of those initial values.
 */
const INITIAL_RADIUS = 39;

function lessonWith(events: IrEvent[]) {
  const lesson = oneScene([circle(0, 1), ...events]); // the circle is authored with radius 200
  lesson.simulations = [{
    id: 1, templateId: 1, descriptionStringId: 0,
    variables: [{ varId: 1, nameStringId: 1, minMilli: 10000, maxMilli: 200000, stepMilli: 1000, initialMilli: INITIAL_RADIUS * 1000 }],
    bindings: [{ objectId: 1, propertyId: 3, expr: [1, 1] }], // radius = r
  }];
  return lesson;
}
const radius = (l: ReturnType<typeof lessonWith>, tick: number): unknown => (stateAtTick(l, 1, tick).objects.get(1)!.geom as number[])[2];

describe('after SIM_END, geometry keeps the last simulated value', () => {
  const run = (reset: boolean) => lessonWith([
    ev(1, Op.SIM_START, [1, 2]),
    ev(2, Op.SET_VAR, [1, 1, 150000]),
    ev(3, Op.SIM_END, [1, reset]),
  ]);

  it('drives the object while the simulation runs', () => {
    expect(radius(run(false), 1)).toBe(INITIAL_RADIUS);
    expect(radius(run(false), 2)).toBe(150);
  });

  it('without reset, freezes at the last value set', () => {
    expect(radius(run(false), 3)).toBe(150);
    expect(radius(run(false), 99)).toBe(150);
  });

  it('with reset, freezes at the result of the initial values — not at the authored 200', () => {
    expect(radius(run(true), 3)).toBe(INITIAL_RADIUS);
    expect(radius(run(true), 99)).toBe(INITIAL_RADIUS);
  });

  it('releases the object: later authored changes apply normally', () => {
    const l = lessonWith([ev(1, Op.SIM_START, [1, 0]), ev(2, Op.SIM_END, [1, false]), ev(3, Op.SET_GEOM, [1, [500, 350, 77]])]);
    expect(radius(l, 2)).toBe(INITIAL_RADIUS);
    expect(radius(l, 3)).toBe(77);
    expect(stateAtTick(l, 1, 3).simulationBaselines.size).toBe(0);
  });

  it('a later activation starts from the frozen geometry, not the original', () => {
    const l = lessonWith([
      ev(1, Op.SIM_START, [1, 0]), ev(2, Op.SET_VAR, [1, 1, 150000]), ev(3, Op.SIM_END, [1, false]),
      ev(4, Op.SIM_START, [1, 0]),
    ]);
    expect(stateAtTick(l, 1, 4).simulationBaselines.get(1)!.geom).toEqual([500, 350, 150]);
  });
});
