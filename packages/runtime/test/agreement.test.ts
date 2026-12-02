import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, semanticTimeline } from '@vession/authoring';
import { ObjectType as T, Op, type IrEvent, type IrLesson } from '@vession/protocol';
import { advance, cloneSceneState, createSceneState, stateAtTick, type SceneState } from '@vession/runtime';
import { circle, createRng, ev, featuresLesson, group, oneScene, randomValidLesson } from '@vession/test-fixtures';

/**
 * The runtime reducer and the authoring optimizer's verifier (packages/authoring/src/equivalence.ts)
 * are separate implementations of the same spec 02 state semantics. Here they must agree, after
 * every tick batch, on which objects exist and on each object's type, parent, layer, creation
 * order, visibility and geometry (text resolved). Style is excluded: the verifier normalises
 * colours to RGB, which this reducer deliberately does not.
 */
const TEXT_POSITIONS: Readonly<Record<number, readonly number[]>> = {
  [T.DIAGRAM_TEXT]: [2], [T.REFLOW_TEXT]: [2], [T.FORMULA]: [2], [T.NUMERIC_LABEL]: [4, 5],
};

type Row = [number, { type: number; parent: number; layer: number; order: number; visible: boolean; geom: unknown }];

/** Object rows from the verifier's timeline: one array per tick batch, scenes in order. */
function verifierRows(lesson: IrLesson): Row[][] {
  const out: Row[][] = [];
  for (const line of semanticTimeline(lesson)) {
    if (line.startsWith('scene ')) continue;
    // "t<tick> <state JSON> | <actions>": try each " | " until the prefix parses as JSON.
    const body = line.slice(line.indexOf(' ') + 1);
    for (let i = body.indexOf(' | '); i >= 0; i = body.indexOf(' | ', i + 1)) {
      try {
        const rows = JSON.parse(body.slice(0, i)) as [number, Row[1] & { style: unknown }][];
        out.push(rows.map(([id, o]) => [id, { type: o.type, parent: o.parent, layer: o.layer, order: o.order, visible: o.visible, geom: o.geom }]));
        break;
      } catch { /* the separator was inside text; keep looking */ }
    }
  }
  return out;
}

/** The same rows from the runtime reducer, advancing batch by batch. */
function reducerRows(lesson: IrLesson): Row[][] {
  const out: Row[][] = [];
  for (const scene of lesson.scenes) {
    const state: SceneState = createSceneState(scene);
    const ticks = [...new Set(scene.events.map((e) => e.tick))];
    for (const tick of ticks) {
      advance(state, scene, tick, { lesson });
      const rows: Row[] = [...state.objects.values()].sort((a, b) => a.id - b.id).map((o) => {
        let geom: unknown = o.geom;
        if (Array.isArray(o.geom)) {
          const g: unknown[] = [...o.geom];
          for (const p of TEXT_POSITIONS[o.type] ?? []) if (typeof g[p] === 'number') g[p] = { text: lesson.strings[g[p] as number] };
          geom = g;
        }
        return [o.id, { type: o.type, parent: o.parent, layer: o.layer, order: o.order, visible: o.visible, geom }];
      });
      out.push(rows);
    }
  }
  return out;
}

const starter = compile(readFileSync(fileURLToPath(new URL('../../../lessons/templates/concept-demonstration.json', import.meta.url)), 'utf8')).lesson!;

describe('runtime reducer agrees with the independent authoring verifier', () => {
  it.each([['features golden', featuresLesson()], ['compiled concept template', starter]])('on the %s', (_name, lesson) => {
    // The verifier knows nothing of simulations (ADR 0010), so geometry of simulation-bound
    // objects is simulated by the runtime and not comparable; everything else must match.
    const bound = new Set(lesson.simulations.flatMap((sim) => sim.bindings.map((b) => b.objectId)));
    const mask = (batches: Row[][]): Row[][] => batches.map((rows) =>
      rows.map(([id, o]): Row => (bound.has(id) ? [id, { ...o, geom: null }] : [id, o])));
    expect(mask(reducerRows(lesson))).toEqual(mask(verifierRows(lesson)));
  });

  it('on groups, reparenting, layers and text replacement', () => {
    const events: IrEvent[] = [
      group(0, 1), circle(0, 2, 1), circle(0, 3),
      ev(0, Op.ADD, [4, T.REFLOW_TEXT, 0, 0, [2, 0, 1], []], 0),
      ev(1, Op.REPARENT, [3, 1, 4]), ev(1, Op.SET_LAYER, [2, -2]), ev(2, Op.SET_TEXT, [4, 0]),
      ev(3, Op.SET_VISIBLE, [1, false]), ev(4, Op.DELETE, [1]), ev(5, Op.CLEAR, [2]),
    ];
    const lesson = oneScene(events);
    expect(reducerRows(lesson)).toEqual(verifierRows(lesson));
  });

  it('on 500 generated lessons', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const lesson = randomValidLesson(createRng(seed));
      expect(reducerRows(lesson), `seed ${seed}`).toEqual(verifierRows(lesson));
    }
  });
});

describe('property: snapshot replay equals straight replay (spec 05 section 2)', () => {
  it('holds for 300 generated lessons at a random split tick', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = createRng(seed);
      const lesson = randomValidLesson(rng);
      for (const scene of lesson.scenes) {
        const split = rng.int(scene.durationTicks);
        const end = scene.durationTicks - 1;
        const snapshot = cloneSceneState(stateAtTick(lesson, scene.id, split));
        const resumed = advance(snapshot, scene, end, { lesson });
        expect(resumed, `seed ${seed} scene ${scene.id} split ${split}`).toEqual(stateAtTick(lesson, scene.id, end));
      }
    }
  });
});

describe('cost', () => {
  it('reduces ~50,000 events over 2,000 objects in linear time', () => {
    const events: IrEvent[] = [group(0, 1)];
    for (let id = 2; id <= 2000; id++) events.push(circle(0, id, 1));
    for (let k = 0; events.length < 49_000; k++) events.push(ev(1, Op.SET_VISIBLE, [2 + (k % 1999), k % 2 === 0]));
    events.push(ev(2, Op.DELETE, [1]));
    const lesson = oneScene(events);
    const start = performance.now();
    const s = stateAtTick(lesson, 1, 99);
    const ms = performance.now() - start;
    expect(s.objects.size).toBe(0);
    expect(s.retired.size).toBe(2000);
    expect(ms).toBeLessThan(1500); // regression guard, not a benchmark
  });
});
