import { describe, expect, it } from 'vitest';
import { Op, ObjectType as T } from '@vession/protocol';
import { buildRenderPlan, sampleObject, stateAtTick, interpolateGeometry, revealedText } from '@vession/runtime';
import { circle, ev, oneScene } from '@vession/test-fixtures';

describe('fractional motion sampling (B03)', () => {
  it('interpolates compatible geometry recursively and keeps discrete values until completion', () => {
    expect(interpolateGeometry([0, [10, 20], true], [10, [30, 40], false], 0.5)).toEqual([5, [20, 30], true]);
    expect(interpolateGeometry([0, 'old'], [10, 'new'], 1)).toEqual([10, 'new']);
  });

  it('samples eased translation and morph at a fractional tick without changing state', () => {
    const lesson = oneScene([
      circle(0, 1),
      ev(0, Op.ANIMATE, [1, 1, [100, 50], 10, 1]),
      ev(0, Op.MORPH, [1, [600, 350, 100], 10, 0]),
    ]);
    const state = stateAtTick(lesson, 1, 5);
    const object = state.objects.get(1)!;
    const before = structuredClone(state);
    const sampled = sampleObject(state, object, 5, lesson.strings);
    expect(sampled.motion.translate).toEqual([12.5, 6.25]); // ease-in: 0.5^3
    expect(sampled.geom).toEqual([550, 350, 150]);
    expect(state).toEqual(before);
  });

  it('samples opacity, stroke reveal, focus, and an active highlight at their boundaries', () => {
    const lesson = oneScene([
      circle(0, 1), circle(0, 2),
      ev(0, Op.ANIMATE, [1, 4, 0, 10, 0]),
      ev(0, Op.REVEAL, [1, 10, 0]),
      ev(0, Op.FOCUS, [1, 10, 500]),
      ev(0, Op.HIGHLIGHT, [1, 3, 5, 10]),
    ]);
    const state = stateAtTick(lesson, 1, 5);
    expect(sampleObject(state, state.objects.get(1)!, 5)).toMatchObject({ opacity: 0.5, revealProgress: 0.5, dimmed: false, highlight: { width: 5 } });
    expect(sampleObject(state, state.objects.get(2)!, 5)).toMatchObject({ opacity: 0.5, dimmed: true, highlight: null });
    expect(sampleObject(state, state.objects.get(1)!, 10).highlight).toBeNull();
  });

  it('reveals extended grapheme clusters without splitting surrogate pairs', () => {
    expect(revealedText('A😀B', 0.5)).toBe('A');
    expect(revealedText('A😀B', 0.67)).toBe('A😀');
  });

  it('feeds sampled geometry and reveal state into a pure render plan', () => {
    const lesson = oneScene([
      ev(0, Op.ADD, [1, T.DIAGRAM_TEXT, 0, 0, [100, 100, 1, 0], []]),
      ev(0, Op.REVEAL, [1, 4, 1]),
      ev(0, Op.ANIMATE, [1, 1, [40, 20], 4, 0]),
    ]);
    lesson.strings[1] = 'ABCD';
    const state = stateAtTick(lesson, 1, 2);
    const plan = buildRenderPlan(state, { width: 800, height: 600, strings: lesson.strings });
    expect(plan.viewports[0]!.nodes[0]!.element!.text).toBe('AB');
    expect(plan.viewports[0]!.nodes[0]!.motionTransform).toEqual({ scale: 1, x: 20, y: 10 });
  });
});
