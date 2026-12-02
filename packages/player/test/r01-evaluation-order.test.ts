// @vitest-environment jsdom
/**
 * R01 stabilization. These go through the mounted player (not just helper functions): a
 * time-driven simulation binding must reach the drawn element, group opacity must composite once,
 * and group highlight / focus must not double-apply. jsdom cannot hit-test, so pointer behaviour is
 * NOT covered here (see docs/9plus/R01-stabilization.md).
 */
import { Op, type IrEvent, type IrLesson } from '@vession/protocol';
import { buildRenderPlan, sampleObject, stateAtTick, type DiagramNode } from '@vession/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { circle, ev, group, oneScene } from '../../test-fixtures/src/builders.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

function setup(lesson: IrLesson) {
  const host = document.createElement('div');
  document.body.append(host);
  let now = 0;
  let nextFrame: FrameRequestCallback | undefined;
  player = mountPlayer(host, lesson, {
    environment: {
      now: () => now,
      requestFrame: (callback) => { nextFrame = callback; return 1; },
      cancelFrame: () => { nextFrame = undefined; },
    },
  });
  return {
    host, player,
    step: (ms: number) => { now += ms; const cb = nextFrame; nextFrame = undefined; cb?.(now); },
    el: (id: number) => host.querySelector(`[data-object-id="${id}"]`),
  };
}

/** radius(t) = 10 + t (scene units), the same time-driven binding b01-scene-time proves in isolation. */
function timeDrivenRadius(): IrLesson {
  const lesson = oneScene([circle(0, 1), ev(1, Op.SIM_START, [1, 2])] as IrEvent[], 200);
  lesson.simulations = [{
    id: 1, templateId: 1, descriptionStringId: 0,
    variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 100_000, stepMilli: 1000, initialMilli: 10_000 }],
    bindings: [{ objectId: 1, propertyId: 3, expr: [2, [1, 1], [5, [12], [0, 1000]]] }],
  }];
  return lesson;
}

describe('R01 time-driven geometry reaches the real player', () => {
  it('draws the derived radius at start, middle and end, and reproduces it after a backward seek', async () => {
    const { el, step, player } = setup(timeDrivenRadius());
    const radius = () => Number(el(1)!.getAttribute('r'));
    player.play();
    step(100);   // tick 1 (SIM_START)
    step(2000);  // tick 21
    const mid = radius();
    step(8000);  // tick 101
    const late = radius();
    expect(mid).toBeCloseTo(10 + 21, 0);
    expect(late).toBeCloseTo(10 + 101, 0);
    expect(late).toBeGreaterThan(mid);
    // The authored radius is 200; if the player dropped the binding it would still read 200.
    expect(mid).not.toBe(200);
    player.pause();
    await player.seek(2.1);
    expect(radius()).toBeCloseTo(mid, 0);
  });
});

const style = (opacity: number): IrEvent => ev(0, Op.ANIMATE, [2, 4, opacity, 10, 0]);

describe('R01 group opacity, highlight and focus', () => {
  it('applies an animated group opacity once, to the group layer only', () => {
    const lesson = oneScene([group(0, 2), circle(0, 3, 2), style(500)]);
    const state = stateAtTick(lesson, 1, 10);
    const plan = buildRenderPlan(state, { width: 800, height: 600, strings: lesson.strings });
    const node = plan.viewports[0]!.nodes.find((n) => n.id === 2)!;
    expect(node.opacity).toBe(0.5);
    // The child's own alpha is untouched, so the composite is 0.5, not 0.25.
    expect(node.children[0]!.element!.attrs.opacity).not.toBeCloseTo(0.5, 3);
    const { el, step, player } = setup(lesson);
    player.play(); step(1000);
    expect(el(2)!.getAttribute('opacity')).toBe('0.5');
    expect(el(3)!.getAttribute('opacity')).not.toBe('0.5');
  });

  it('composes nested group opacity multiplicatively through isolated layers', () => {
    const lesson = oneScene([
      group(0, 2), group(0, 3, 2), circle(0, 4, 3),
      ev(0, Op.ANIMATE, [2, 4, 500, 10, 0]), ev(0, Op.ANIMATE, [3, 4, 500, 10, 0]),
    ]);
    const plan = buildRenderPlan(stateAtTick(lesson, 1, 10), { width: 800, height: 600, strings: lesson.strings });
    const outer = plan.viewports[0]!.nodes.find((n) => n.id === 2)!;
    expect(outer.opacity).toBe(0.5);
    expect(outer.children[0]!.opacity).toBe(0.5); // SVG multiplies the two layers: 0.25 once
  });

  it('highlights a group by outlining each descendant once, and not an invisible one', () => {
    const lesson = oneScene([
      group(0, 2), circle(0, 3, 2), circle(0, 4, 2), ev(0, Op.SET_VISIBLE, [4, 0]),
      ev(0, Op.HIGHLIGHT, [2, 3, 5, 10]),
    ]);
    const { host, step, player } = setup(lesson);
    player.play(); step(500);
    // Overlays carry no object id; they are the circles drawn with the highlight stroke width.
    const outlines = Array.from(host.querySelectorAll('circle')).filter((c) => c.getAttribute('stroke-width') === '5');
    expect(outlines).toHaveLength(2);
    expect(outlines.filter((c) => c.getAttribute('display') === 'none')).toHaveLength(1); // the hidden child's
    const plan = buildRenderPlan(stateAtTick(lesson, 1, 5), { width: 800, height: 600, strings: lesson.strings });
    const kids = plan.viewports[0]!.nodes.find((n) => n.id === 2)!.children;
    expect(kids.map((k) => k.highlight?.width)).toEqual([5, 5]);
    expect(kids[1]!.visible).toBeFalsy(); // renderer hides its overlay with it
  });

  it('focusing a group dims only what is outside it; focusing a child spares its ancestors', () => {
    const lesson = oneScene([
      group(0, 2), circle(0, 3, 2), circle(0, 5, 2), circle(0, 6),
      ev(0, Op.FOCUS, [2, 10, 400]),
    ]);
    const state = stateAtTick(lesson, 1, 5);
    const dimmed = (id: number) => sampleObject(state, state.objects.get(id)!, 5).dimmed;
    expect([2, 3, 5].map(dimmed)).toEqual([false, false, false]); // the group's own children stay clear
    expect(dimmed(6)).toBe(true);

    const child = oneScene([
      group(0, 2), circle(0, 3, 2), circle(0, 5, 2), circle(0, 6),
      ev(0, Op.FOCUS, [3, 10, 400]),
    ]);
    const s2 = stateAtTick(child, 1, 5);
    const d2 = (id: number) => sampleObject(s2, s2.objects.get(id)!, 5).dimmed;
    expect(d2(2)).toBe(false); // ancestor group not dimmed, or the focused child would be dimmed too
    expect(d2(3)).toBe(false);
    expect(d2(5)).toBe(true);  // sibling inside the ancestor
    expect(d2(6)).toBe(true);
  });

  it('dims an unrelated group once, through the group layer, not again on its children', () => {
    const lesson = oneScene([
      group(0, 2), circle(0, 3, 2), circle(0, 6), ev(0, Op.FOCUS, [6, 10, 400]),
    ]);
    const state = stateAtTick(lesson, 1, 5);
    const plan = buildRenderPlan(state, { width: 800, height: 600, strings: lesson.strings });
    const g = plan.viewports[0]!.nodes.find((n) => n.id === 2) as DiagramNode;
    expect(g.opacity).toBeCloseTo(0.4, 3);
    expect(g.children[0]!.element!.attrs.opacity).toBeUndefined(); // child keeps full alpha
  });
});

describe('R01 path-follow through the real player', () => {
  const lesson = () => oneScene([
    ev(0, Op.ADD, [2, 5, 0, 0, [[[0, 100, 100], [1, 900, 100]], false], []], 0), // a straight path
    circle(0, 1),
    ev(0, Op.PATH_FOLLOW, [1, 2, 0, 1000, 100, 0, 0, 1]),
  ], 200);

  const shift = (el: (id: number) => Element | null): number => {
    const m = /matrix\(\S+ 0 0 \S+ (\S+) (\S+)\)/.exec(el(1)!.parentElement!.getAttribute('transform') ?? '');
    return m ? Number(m[1]) : Number.NaN;
  };

  it('moves along the path, and pause, backward seek and restart reproduce the same position', async () => {
    const { el, step, player } = setup(lesson());
    player.play();
    step(5000); // tick 50
    const half = shift(el);
    step(5000); // tick 100
    const end = shift(el);
    expect(Number.isFinite(half) && Number.isFinite(end)).toBe(true);
    expect(end).toBeGreaterThan(half);
    player.pause();
    const paused = shift(el);
    step(3000);
    expect(shift(el)).toBe(paused); // paused: no drift
    await player.seek(5);
    expect(shift(el)).toBeCloseTo(half, 3); // backward seek is exact
    player.restart();
    await player.seek(10);
    expect(shift(el)).toBeCloseTo(end, 3); // restart and replay agree
  });
});

describe('R01 ANIMATE_REPEAT through the real player', () => {
  // Ping-pong scale 1x -> 2x, 10 ticks per leg, 4 legs (even count: rests where it started).
  const lesson = () => oneScene([circle(0, 1), ev(0, Op.ANIMATE_REPEAT, [1, 3, 2000, 10, 0, 4, 1, 0])], 100);
  const scale = (el: (id: number) => Element | null): number => {
    const wrapper = el(1)!.parentElement;
    // At scale 1 no motion wrapper is emitted, so the parent is the viewport group (child of <svg>).
    if (!wrapper || wrapper.parentElement?.tagName.toLowerCase() === 'svg') return 1;
    const m = /matrix\((\S+) 0 0/.exec(wrapper.getAttribute('transform') ?? '');
    return m ? Number(m[1]) : Number.NaN;
  };

  it('is exact at leg boundaries, in the return leg, after the end, and after backward seeks', async () => {
    const { el, step, player } = setup(lesson());
    player.play();
    step(500);  expect(scale(el)).toBeCloseTo(1.5, 3); // tick 5, outbound
    step(500);  expect(scale(el)).toBeCloseTo(2, 3);   // tick 10, peak
    step(500);  expect(scale(el)).toBeCloseTo(1.5, 3); // tick 15, return leg
    step(500);  expect(scale(el)).toBeCloseTo(1, 3);   // tick 20, back at rest
    player.pause();
    await player.seek(1.5); expect(scale(el)).toBeCloseTo(1.5, 3); // backward seek into the return leg
    await player.seek(0.5); expect(scale(el)).toBeCloseTo(1.5, 3); // and into the first leg
    await player.seek(8);   expect(scale(el)).toBeCloseTo(1, 3);   // after all four legs, even count
    player.restart(); await player.seek(1);
    expect(scale(el)).toBeCloseTo(2, 3);                           // restart replays identically
  });
});
