import { describe, expect, it } from 'vitest';
import { ObjectType as T, Op, STYLE_DEFAULTS, VessionError, type IrEvent, type IrLesson } from '@vession/protocol';
import {
  advance, applyEvent, cameraAt, cloneSceneState, createSceneState, drawOrder, findScene, stateAtTick,
  type SceneState,
} from '@vession/runtime';
import { circle, ev, featuresLesson, group, line, oneScene, reflow } from '@vession/test-fixtures';

/** State of the single scene of `l` at `tick`. */
const at = (l: IrLesson, tick: number): SceneState => stateAtTick(l, 1, tick);
const lessonOf = (events: IrEvent[], durationTicks = 100) => oneScene(events, durationTicks);
const ids = (s: SceneState) => [...s.objects.keys()].sort((a, b) => a - b);

describe('scene start and ADD', () => {
  it('records title and view from SCENE_INIT', () => {
    const s = at(lessonOf([]), 0);
    expect(s).toMatchObject({ sceneId: 1, titleStringId: 0, view: [1000, 750], layoutProfile: 0, tick: 0 });
  });

  it('creates objects with fully resolved default style, visible, at the root', () => {
    const o = at(lessonOf([circle(0, 1)]), 0).objects.get(1)!;
    expect(o).toMatchObject({ id: 1, type: T.CIRCLE, parent: 0, layer: 0, visible: true, geom: [500, 350, 200], children: [] });
    expect(o.style).toEqual(STYLE_DEFAULTS);
  });

  it('applies authored style over the defaults', () => {
    const o = at(lessonOf([ev(0, Op.ADD, [1, T.LINE, 0, 0, [0, 0, 1, 1], [2, 4]], 0x05)]), 0).objects.get(1)!;
    expect(o.style).toMatchObject({ color: 2, width: 4, opacity: 1000, fill: null });
  });

  it('overlays: a new object is added on top and the earlier one is kept (spec 04 acceptance)', () => {
    const s = at(lessonOf([circle(0, 1), line(5, 2)]), 5);
    expect(ids(s)).toEqual([1, 2]);
    expect(drawOrder(s).map((o) => o.id)).toEqual([1, 2]);
  });
});

describe('layers and drawing order', () => {
  it('orders by layer, then creation order', () => {
    const l = lessonOf([circle(0, 1), circle(0, 2), circle(0, 3), ev(1, Op.SET_LAYER, [1, 5]), ev(1, Op.SET_LAYER, [3, -1])]);
    expect(drawOrder(at(l, 1)).map((o) => o.id)).toEqual([3, 2, 1]);
  });
  it('orders a group\'s children independently', () => {
    const l = lessonOf([group(0, 1), circle(0, 2, 1), circle(0, 3, 1), ev(1, Op.SET_LAYER, [2, 1])]);
    expect(drawOrder(at(l, 1), 1).map((o) => o.id)).toEqual([3, 2]);
  });
});

describe('PATCH_STYLE', () => {
  const add = ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [3, 5, [10, 5]]], 0x25); // red, width 5, dash
  it('changes only the patched properties', () => {
    const s = at(lessonOf([add, ev(1, Op.PATCH_STYLE, [1, [2]], 0x01)]), 1);
    expect(s.objects.get(1)!.style).toMatchObject({ color: 2, width: 5, dash: [10, 5] });
  });
  it('resets a property to its default on null', () => {
    const s = at(lessonOf([add, ev(1, Op.PATCH_STYLE, [1, [null, null]], 0x24)]), 1);
    expect(s.objects.get(1)!.style).toMatchObject({ color: 3, width: 2, dash: [] });
  });
  it('replaces the extended style as a whole; omitted keys take their defaults (ADR 0007)', () => {
    const l = lessonOf([
      ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [new Map([[1, 700], [2, 1]])]], 0x80),
      ev(1, Op.PATCH_STYLE, [1, [new Map([[4, 1]])]], 0x80),
    ]);
    expect(at(l, 0).objects.get(1)!.style).toMatchObject({ fontWeight: 700, fontRole: 1, lineCap: 0 });
    expect(at(l, 1).objects.get(1)!.style).toMatchObject({ fontWeight: 400, fontRole: 0, lineCap: 1 });
  });
});

describe('hide, show, delete, clear', () => {
  it('hidden objects keep their identity: the same record is updated in place', () => {
    const l = lessonOf([circle(0, 1), ev(1, Op.SET_VISIBLE, [1, false]), ev(2, Op.SET_VISIBLE, [1, true])]);
    const scene = findScene(l, 1);
    const s = advance(createSceneState(scene), scene, 0, { lesson: l });
    const record = s.objects.get(1)!;
    advance(s, scene, 1, { lesson: l });
    expect(s.objects.get(1)).toBe(record);
    expect(record.visible).toBe(false);
    advance(s, scene, 2, { lesson: l });
    expect(record.visible).toBe(true);
  });

  it('deletes recursively and retires every id', () => {
    const l = lessonOf([group(0, 1), group(0, 2, 1), circle(0, 3, 2), circle(0, 4), ev(1, Op.DELETE, [1])]);
    const s = at(l, 1);
    expect(ids(s)).toEqual([4]);
    expect([...s.retired].sort()).toEqual([1, 2, 3]);
    expect(s.rootIds).toEqual([4]);
  });

  it('erases one object and keeps the rest (spec 04 acceptance: "individual erase")', () => {
    const s = at(lessonOf([circle(0, 1), line(0, 2), circle(0, 3), ev(1, Op.DELETE, [2])]), 1);
    expect(ids(s)).toEqual([1, 3]);
    expect(s.rootIds).toEqual([1, 3]);
  });

  it('refuses references to deleted objects and reuse of retired ids', () => {
    expect(() => at(lessonOf([circle(0, 1), ev(1, Op.DELETE, [1]), ev(2, Op.SET_VISIBLE, [1, true])]), 2)).toThrow(/was deleted/);
    expect(() => at(lessonOf([circle(0, 1), ev(1, Op.DELETE, [1]), circle(2, 1)]), 2)).toThrow(/already used/);
  });

  it('clears by scope, by layout region', () => {
    const board = (scope: number) => lessonOf([
      circle(0, 1), reflow(0, 2, 1), reflow(0, 3, 2), reflow(0, 4, 3), group(0, 5, 0, 5), circle(0, 6, 5), ev(10, Op.CLEAR, [scope]),
    ]);
    expect(ids(at(board(0), 10))).toEqual([]);
    expect(ids(at(board(1), 10))).toEqual([2, 3, 4, 5, 6]);
    expect(ids(at(board(2), 10))).toEqual([1, 2, 5, 6]);
    expect(ids(at(board(3), 10))).toEqual([1, 2, 3, 4]);
  });

  it('cancels everything that referred to a removed object', () => {
    const l = lessonOf([
      line(0, 1), line(0, 2),
      ev(1, Op.ANCHOR, [2, 1, [1, 4, 0, 0, 0]]),
      ev(1, Op.ANIMATE, [1, 4, 500, 50, 0]),
      ev(1, Op.HIGHLIGHT, [1, 3, 4, 50]),
      ev(1, Op.FOCUS, [1, 10, 600]),
      ev(1, Op.EXPLAIN, [1, 1]),
      ev(2, Op.DELETE, [1]),
    ]);
    const before = at(l, 1);
    expect([before.anchors.size, before.tracks.length, before.highlights.length, before.explanations.size]).toEqual([1, 1, 1, 1]);
    expect(before.focus).not.toBeNull();
    const after = at(l, 2);
    expect([after.anchors.size, after.tracks.length, after.highlights.length, after.explanations.size]).toEqual([0, 0, 0, 0]);
    expect(after.focus).toBeNull();
    expect(ids(after)).toEqual([2]);
  });
});

describe('groups and reparenting', () => {
  it('moves an object between parents, keeping its local geometry', () => {
    const l = lessonOf([group(0, 1), circle(0, 2), ev(1, Op.REPARENT, [2, 1, 3])]);
    const s = at(l, 1);
    expect(s.rootIds).toEqual([1]);
    expect(s.objects.get(1)!.children).toEqual([2]);
    expect(s.objects.get(2)).toMatchObject({ parent: 1, layer: 3, geom: [500, 350, 200] });
  });
  it('refuses to make a group its own ancestor', () => {
    expect(() => at(lessonOf([group(0, 1), group(0, 2, 1), ev(1, Op.REPARENT, [1, 2, 0])]), 1)).toThrow(/own ancestor/);
  });
  it('a fresh scene starts empty: no state leaks between scenes', () => {
    const l = featuresLesson();
    const s2 = stateAtTick(l, 2, 0);
    expect(ids(s2)).toEqual([1, 2]);
    expect(s2.objects.get(1)!.style.fill).toBeNull(); // scene 1's circle had fill white; this is a new object
    expect(s2.titleStringId).toBe(12);
  });
});

describe('text replacement', () => {
  it('changes the existing caption rather than adding new ones (spec 04)', () => {
    const l = lessonOf([reflow(0, 1, 2), ev(5, Op.SET_TEXT, [1, 0])]);
    const s = at(l, 5);
    expect(ids(s)).toEqual([1]);
    expect(s.objects.get(1)!.geom).toEqual([2, 0, 0]);
  });
  it('never mutates the lesson it reads', () => {
    const l = lessonOf([reflow(0, 1, 2), ev(5, Op.SET_TEXT, [1, 0]), ev(6, Op.SET_GEOM, [1, [3, 0, 1]])]);
    const snapshot = structuredClone(l);
    at(l, 99);
    expect(l).toEqual(snapshot);
  });
});

describe('animations, morph, focus, camera (recorded for the timeline)', () => {
  it('samples ANIMATE start values from the current value and keeps the end value', () => {
    const l = lessonOf([circle(0, 1), ev(0, Op.ANIMATE, [1, 1, [10, 20], 10, 0]), ev(20, Op.ANIMATE, [1, 1, [0, 0], 10, 3])]);
    const s = at(l, 20);
    expect(s.objects.get(1)!.motion.translate).toEqual([0, 0]);
    expect(s.tracks).toEqual([{ objectId: 1, kind: 'animate', property: 1, from: [10, 20], to: [0, 0], startTick: 20, durationTicks: 10, easing: 3 }]);
  });

  it('animates rotation and opacity from the style value; an explicit style value then takes over', () => {
    const l = lessonOf([
      ev(0, Op.ADD, [1, T.CIRCLE, 0, 0, [1, 1, 1], [500, 900]], 0x18),
      ev(1, Op.ANIMATE, [1, 4, 100, 10, 0]),
      ev(2, Op.PATCH_STYLE, [1, [700]], 0x08),
    ]);
    expect(at(l, 1).tracks[0]).toMatchObject({ property: 4, from: 500, to: 100 });
    const s = at(l, 2);
    expect(s.objects.get(1)!.motion.opacity).toBeNull();
    expect(s.objects.get(1)!.style.opacity).toBe(700);
    expect(s.tracks).toEqual([]);
  });

  it('drops finished tracks while keeping their end values', () => {
    const l = lessonOf([circle(0, 1), ev(0, Op.ANIMATE, [1, 3, 2000, 10, 0]), ev(30, Op.SET_VISIBLE, [1, true])]);
    expect(at(l, 9).tracks).toHaveLength(1);
    const s = at(l, 30);
    expect(s.tracks).toHaveLength(0);
    expect(s.objects.get(1)!.motion.scale).toBe(2000);
  });

  it('records MORPH from/to geometry; a later SET_GEOM cancels the morph', () => {
    const l = lessonOf([circle(0, 1), ev(1, Op.MORPH, [1, [100, 100, 50], 20, 2]), ev(5, Op.SET_GEOM, [1, [9, 9, 9]])]);
    expect(at(l, 1).tracks[0]).toMatchObject({ kind: 'morph', from: [500, 350, 200], to: [100, 100, 50] });
    expect(at(l, 1).objects.get(1)!.geom).toEqual([100, 100, 50]);
    expect(at(l, 5).tracks).toEqual([]);
    expect(at(l, 5).objects.get(1)!.geom).toEqual([9, 9, 9]);
  });

  it('records REVEAL on the object', () => {
    expect(at(lessonOf([circle(0, 1), ev(2, Op.REVEAL, [1, 10, 0])]), 2).objects.get(1)!.reveal).toEqual({ mode: 0, startTick: 2, durationTicks: 10 });
  });

  it('starts a camera move from wherever an unfinished move has reached', () => {
    const l = lessonOf([ev(0, Op.CAMERA, [0, 700, 375, 2000, 10, 0]), ev(5, Op.CAMERA, [0, 500, 375, 1000, 10, 0])]);
    const s = at(l, 5);
    expect(s.cameras.get(0)!.from).toEqual({ cx: 600, cy: 375, zoomPermille: 1500 });
    expect(cameraAt(s, 0, 15)).toEqual({ cx: 500, cy: 375, zoomPermille: 1000 });
    expect(cameraAt(at(lessonOf([ev(0, Op.RESET_CAMERA, [0])]), 0), 0, 0)).toBeNull();
  });

  it('resets focus with duration 0', () => {
    const l = lessonOf([circle(0, 1), ev(1, Op.FOCUS, [1, 5, 600]), ev(9, Op.FOCUS, [0, 0, 0])]);
    expect(at(l, 1).focus).toEqual({ objectId: 1, dimPermille: 600, startTick: 1, durationTicks: 5 });
    expect(at(l, 9).focus).toBeNull();
  });
});

describe('exact ticks', () => {
  const l = lessonOf([circle(0, 1), ev(5, Op.SET_GEOM, [1, [1, 1, 10]]), ev(5, Op.SET_GEOM, [1, [2, 2, 20]]), ev(6, Op.DELETE, [1])]);
  it('includes events at the tick and excludes later ones', () => {
    expect(at(l, 4).objects.get(1)!.geom).toEqual([500, 350, 200]);
    expect(at(l, 6).objects.size).toBe(0);
  });
  it('applies same-tick events in stream order', () => {
    expect(at(l, 5).objects.get(1)!.geom).toEqual([2, 2, 20]);
  });
  it('refuses to move backwards; earlier states come from snapshots', () => {
    const scene = findScene(l, 1);
    const s = advance(createSceneState(scene), scene, 5, { lesson: l });
    expect(() => advance(s, scene, 4, { lesson: l })).toThrow(VessionError);
    expect(() => applyEvent(s, ev(1, Op.SET_VISIBLE, [1, true]), { lesson: l })).toThrow(/arrives after/);
  });
});

describe('C01 simulations and atomic bindings', () => {
  const validSimulation = {
    id: 1, templateId: 1, descriptionStringId: 0,
    variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 5000, stepMilli: 1000, initialMilli: 2000 }],
    bindings: [{ objectId: 1, propertyId: 3, expr: [2, [0, 1000], [1, 1]] as never }],
  };
  const invalidSimulation = {
    ...validSimulation,
    variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 2000, stepMilli: 1000, initialMilli: 0 }],
    bindings: [{ objectId: 1, propertyId: 3, expr: [6, [3, [0, 1000], [1, 1]]] as never }],
  };
  const lesson = (events: IrEvent[]) => oneScene([circle(0, 1), ev(0, Op.SIM_START, [1, 2]), ...events], 20);

  it('evaluates initial and updated values, snapping inputs to the authored grid', () => {
    const l = lesson([ev(1, Op.SET_VAR, [1, 1, 3800])]);
    l.simulations = [validSimulation];
    const state = at(l, 1);
    expect(state.simulations.get(1)?.values.get(1)).toBe(4000);
    expect(state.objects.get(1)?.geom).toEqual([500, 350, 5]);
  });

  it('retains the last valid value and geometry when any bound result is invalid', () => {
    const l = lesson([ev(1, Op.SET_VAR, [1, 1, 2000])]);
    l.simulations = [invalidSimulation];
    const state = at(l, 1);
    expect(state.simulations.get(1)?.values.get(1)).toBe(0);
    expect(state.objects.get(1)?.geom).toEqual([500, 350, 1]);
    expect(state.simulationError).toMatch(/nonnegative/);
  });

  it('restores all initial values and bound outputs on reset', () => {
    const l = lesson([ev(1, Op.SET_VAR, [1, 1, 4000]), ev(2, Op.SIM_END, [1, true])]);
    l.simulations = [validSimulation];
    const state = at(l, 2);
    expect(state.simulations.has(1)).toBe(false);
    expect(state.endedSimulations.get(1)?.get(1)).toBe(2000);
    expect(state.objects.get(1)?.geom).toEqual([500, 350, 3]);
  });
});

describe('every opcode is handled (spec 02 section 6: never silently ignore)', () => {
  it('reduces the features golden, which uses every kind of command, to the expected state', () => {
    const l = featuresLesson();
    const s = stateAtTick(l, 1, 99);
    expect(s.ended).toBe(true);
    expect(s.narration).toEqual({ cueId: 1, startTick: 10 });
    expect(s.shownQuestions).toEqual([{ questionId: 1, policy: 1, tick: 55 }]);
    expect(s.branchPoints).toEqual([{ questionId: 1, wrongSceneId: 2, maxVisits: 2, tick: 55 }]);
    expect(s.checkpoints).toEqual([{ conceptStringId: 9, tick: 80 }]);
    expect(s.simulations.size).toBe(0);
    expect([...s.endedSimulations.get(1)!.entries()]).toEqual([[1, 39000]]); // reset restores the initial value
    expect(ids(s)).toEqual([1, 2, 3, 5, 6]); // CLEAR scope 2 removed the caption (4) and the formula (7)
    expect(s.objects.get(1)!.style.fill).toBeNull(); // PATCH_STYLE null reset
    expect(s.anchors.get(3)!.get(1)).toEqual([2, 4, 0, 0, -25]);
    expect(s.objects.get(6)!.geom).toEqual((l.scenes[0]!.events[12]!.fields[1])); // morph end geometry
  });

  it('refuses an unknown opcode', () => {
    const l = lessonOf([]);
    const s = createSceneState(findScene(l, 1));
    expect(() => applyEvent(s, { tick: 0, opcode: 0x7f, fields: [] }, { lesson: l })).toThrow(/unknown opcode/);
  });
});

describe('snapshots are independent', () => {
  it('a clone advanced further leaves the original untouched', () => {
    const l = featuresLesson();
    const scene = findScene(l, 1);
    const base = advance(createSceneState(scene), scene, 30, { lesson: l });
    const frozen = cloneSceneState(base);
    const fork = cloneSceneState(base);
    advance(fork, scene, 99, { lesson: l });
    expect(base).toEqual(frozen);
    expect(fork).toEqual(stateAtTick(l, 1, 99));
  });
});
