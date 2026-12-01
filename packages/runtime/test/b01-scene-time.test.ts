import { describe, expect, it } from 'vitest';
import { Op, type IrEvent } from '@vession/protocol';
import { evaluateExpression, sampleSimulations, stateAtTick } from '@vession/runtime';
import { circle, ev, oneScene } from '@vession/test-fixtures';

/**
 * ADR 0036. A binding that reads scene time (expression op 12) is evaluated in a derived pass at
 * sample time and never written into persistent scene state, so a seek to a tick reproduces the
 * same frame as playing to it.
 */
function lessonWithTimeDrivenRadius() {
  const lesson = oneScene([circle(0, 1), ev(1, Op.SIM_START, [1, 2])] as IrEvent[]);
  lesson.simulations = [{
    id: 1, templateId: 1, descriptionStringId: 0,
    variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 100_000, stepMilli: 1000, initialMilli: 10_000 }],
    // radius = base + sceneTimeInTicks, i.e. one unit per tick, from the time op's milli ticks.
    bindings: [{ objectId: 1, propertyId: 3, expr: [2, [1, 1], [5, [12], [0, 1000]]] }],
  }];
  return lesson;
}

const derivedRadius = (tick: number): number => {
  const state = stateAtTick(lessonWithTimeDrivenRadius(), 1, tick);
  const geom = sampleSimulations(state, state.tick).get(1)!.geom as number[];
  return geom[2]!;
};

describe('B01-a scene time in simulation bindings', () => {
  it('evaluates op 12 from the supplied scene time and op 13 as a non-negative remainder', () => {
    expect(evaluateExpression([12], new Map(), 4500)).toBe(4500);
    expect(evaluateExpression([13, [12], [0, 2000]], new Map(), 4500)).toBe(500);
    expect(evaluateExpression([13, [0, -500], [0, 2000]], new Map())).toBe(1500);
    expect(() => evaluateExpression([13, [0, 1000], [0, 0]], new Map())).toThrow(/positive divisor/);
  });

  it('keeps the time-driven value out of persistent state', () => {
    const state = stateAtTick(lessonWithTimeDrivenRadius(), 1, 7);
    // The authored circle radius, untouched by the simulation: nothing tick-dependent was written.
    expect((state.objects.get(1)!.geom as number[])[2]).toBe(200);
  });

  it('samples analytically, including at a fractional tick', () => {
    expect(derivedRadius(1)).toBe(11);
    expect(derivedRadius(7)).toBe(17);
    expect(derivedRadius(7.5)).toBe(18); // 10 + 7.5, rounded by the milli quantisation
  });

  it('reproduces the same frame when the same tick is reached again', () => {
    expect(derivedRadius(7)).toBe(derivedRadius(7));
    expect(derivedRadius(3)).toBeLessThan(derivedRadius(9));
  });
});
