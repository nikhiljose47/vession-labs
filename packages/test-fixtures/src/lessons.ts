import { ObjectType as T, Op, type CborValue, type IrEvent, type IrLesson, type IrScene } from '@vession/protocol';
import type { Rng } from './prng.js';

/**
 * The minimal golden lesson: one scene, every required section present.
 *
 * Geometry is the reference circle from spec 09: centre (500,350), radius 200, with a
 * horizontal chord at y=230 whose endpoints x=340 and x=660 satisfy 160² + 120² = 200².
 */
export function minimalLesson(): IrLesson {
  return {
    metadata: {
      lessonId: 'minimal', revision: 1, title: 'Minimal', locale: 'en-IN', classLevel: 9,
      subject: 'Mathematics', chapter: 'Circles', division: 'A', durationTicks: 60, main: [1],
      requiredCapabilities: ['core2d', 'responsive'], objectives: ['Identify a chord'], layout: 0,
      sourceRefs: ['Original Vession reference example'],
    },
    strings: ['A circle', 'A chord joins any two points on the circle.'],
    scenes: [{
      id: 1, durationTicks: 60, events: [
        { tick: 0, opcode: Op.SCENE_INIT, fields: [0, 0, 1000, 750] },
        { tick: 0, opcode: Op.ADD, styleFlags: 0, fields: [1, T.CIRCLE, 0, 0, [500, 350, 200], []] },
        { tick: 0, opcode: Op.REVEAL, fields: [1, 10, 0] },
        // chord: colour = palette green (4), width = 4 -> flags 0x01 | 0x04
        { tick: 20, opcode: Op.ADD, styleFlags: 0x05, fields: [2, T.LINE, 0, 0, [340, 230, 660, 230], [4, 4]] },
        { tick: 20, opcode: Op.ADD, styleFlags: 0, fields: [3, T.REFLOW_TEXT, 0, 0, [2, 0, 1], []] },
        { tick: 50, opcode: Op.CLEAR, fields: [0] },
      ],
    }],
    questions: [], assets: [], simulations: [], narration: [],
  };
}

const freehand = (dy: number): CborValue => [[
  [0, 100, 600 + dy], [1, 150, 620 - dy], [2, 200, 640 + dy, 250, 600 + dy],
  [3, 300, 560 + dy, 350, 640 + dy, 400, 600 + dy], [4],
]];

/**
 * The features golden lesson: small, but touching every encoding path spec 02 section 9
 * asks a golden to cover — a full branch scene, multilingual UTF-8 (including RTL), custom
 * RGB, every style flag (0xFF), PATCH null reset, same-tick ordering, anchors, morph,
 * a bound simulation, narration, a blocking question and a scoped CLEAR.
 */
export function featuresLesson(): IrLesson {
  const strings = [
    'Feature tour',                                  // 0  scene 1 title
    'वृत्त · 円 · Círculo · دائرة',                    // 1  multilingual label, includes RTL
    'r = ',                                          // 2  numeric label prefix
    ' cm',                                           // 3  numeric label suffix
    'A chord joins two points on a circle.',         // 4  caption and narration cue text
    'Which is the longest chord?',                   // 5  question prompt
    'Diameter',                                      // 6  option
    'Radius',                                        // 7  option
    'The diameter passes through the centre.',       // 8  explanation
    'parts-of-circle',                               // 9  concept and checkpoint
    'radius',                                        // 10 simulation variable name
    'Circle and chord explorer',                     // 11 simulation description
    'Look again',                                    // 12 branch scene title
    'L = 2\\sqrt{r^2-d^2}',                          // 13 formula
    'The diameter goes through the centre O.',       // 14 branch explanation
  ];

  const all8: CborValue[] = [
    Uint8Array.from([0x12, 0x34, 0x56]), // 0x01 colour: custom RGB
    1,                                   // 0x02 fill: palette white
    3,                                   // 0x04 width
    900,                                 // 0x08 opacity permille
    450,                                 // 0x10 rotation, tenths of a degree
    [12, 6],                             // 0x20 dash
    [0, 6],                              // 0x40 font size: token "equation"
    new Map<number, CborValue>([[1, 600], [4, 1]]), // 0x80 extended: weight 600, round caps
  ];

  const main: IrScene = {
    id: 1, durationTicks: 100, events: [
      { tick: 0, opcode: Op.SCENE_INIT, fields: [0, 0, 1000, 750] },
      { tick: 0, opcode: Op.ADD, styleFlags: 0xff, fields: [1, T.CIRCLE, 0, 0, [500, 350, 200], all8] },
      { tick: 0, opcode: Op.REVEAL, fields: [1, 10, 0] },
      { tick: 10, opcode: Op.ADD, styleFlags: 0x05, fields: [2, T.LINE, 0, 0, [340, 230, 660, 230], [4, 4]] },
      { tick: 10, opcode: Op.ADD, styleFlags: 0x40, fields: [3, T.DIAGRAM_TEXT, 0, 0, [500, 205, 1, 1], [[1, 27]]] },
      { tick: 10, opcode: Op.ANCHOR, fields: [3, 1, [2, 4, 0, 0, -25]] },
      { tick: 10, opcode: Op.ADD, styleFlags: 0, fields: [4, T.REFLOW_TEXT, 0, 0, [2, 0, 4], []] },
      { tick: 10, opcode: Op.NARRATE, fields: [1] },
      { tick: 20, opcode: Op.HIGHLIGHT, fields: [2, 5, 6, 10] },
      { tick: 20, opcode: Op.ANIMATE, fields: [1, 4, 600, 10, 0] },
      { tick: 30, opcode: Op.ADD, styleFlags: 0, fields: [5, T.NUMERIC_LABEL, 0, 0, [700, 380, 200000, 1, 2, 3], []] },
      { tick: 30, opcode: Op.ADD, styleFlags: 0x21, fields: [6, T.PATH, 0, 0, freehand(0), [6, []]] },
      { tick: 35, opcode: Op.MORPH, fields: [6, freehand(20), 10, 2] },
      { tick: 40, opcode: Op.SIM_START, fields: [1, 2] },
      { tick: 45, opcode: Op.SET_VAR, fields: [1, 1, 150000] },
      { tick: 50, opcode: Op.SIM_END, fields: [1, true] },
      { tick: 55, opcode: Op.QUESTION_SHOW, fields: [1, 1] },
      { tick: 55, opcode: Op.BRANCH, fields: [1, 2, 2] },
      { tick: 60, opcode: Op.ADD, styleFlags: 0, fields: [7, T.FORMULA, 0, 0, [3, 0, 13], []] },
      { tick: 70, opcode: Op.CLEAR, fields: [2] }, // removes caption (region 2) and formula (region 3)
      { tick: 71, opcode: Op.PATCH_STYLE, styleFlags: 0x02, fields: [1, [null]] }, // circle survived; reset fill
      { tick: 80, opcode: Op.CHECKPOINT, fields: [9] },
      { tick: 99, opcode: Op.END, fields: [] },
    ],
  };

  const branch: IrScene = {
    id: 2, durationTicks: 30, events: [
      { tick: 0, opcode: Op.SCENE_INIT, fields: [12, 0, 1000, 750] },
      { tick: 0, opcode: Op.ADD, styleFlags: 0, fields: [1, T.CIRCLE, 0, 0, [500, 350, 200], []] },
      { tick: 0, opcode: Op.ADD, styleFlags: 0x01, fields: [2, T.LINE, 0, 0, [300, 350, 700, 350], [3]] },
      { tick: 5, opcode: Op.ADD, styleFlags: 0, fields: [3, T.REFLOW_TEXT, 0, 0, [2, 0, 14], []] },
      { tick: 10, opcode: Op.FOCUS, fields: [2, 10, 600] },
      { tick: 25, opcode: Op.FOCUS, fields: [0, 0, 0] },
    ],
  };

  return {
    metadata: {
      lessonId: 'features', revision: 1, title: 'Feature tour', locale: 'hi-IN', classLevel: 9,
      subject: 'Mathematics', chapter: 'Circles', division: 'A', durationTicks: 100, main: [1],
      requiredCapabilities: ['assessment', 'branches', 'core2d', 'focus', 'math', 'morph', 'responsive', 'simulations'],
      objectives: ['Exercise every v1 encoding path in one small lesson'], layout: 0,
      sourceRefs: ['Original Vession test fixture'],
    },
    strings,
    scenes: [main, branch],
    questions: [{ id: 1, kind: 1, promptStringId: 5, optionStringIds: [6, 7], correct: 0, explanationStringId: 8, conceptStringId: 9 }],
    assets: [],
    simulations: [{
      id: 1, templateId: 1, descriptionStringId: 11,
      variables: [{ varId: 1, nameStringId: 10, minMilli: 10000, maxMilli: 200000, stepMilli: 1000, initialMilli: 39000 }],
      bindings: [
        { objectId: 1, propertyId: 3, expr: [1, 1] },  // circle radius = r
        { objectId: 5, propertyId: 13, expr: [1, 1] }, // numeric readout = r
      ],
    }],
    narration: [{ cueId: 1, sceneId: 1, startTick: 10, durationTicks: 20, textStringId: 4, audioAssetId: null, offsetTicks: 0 }],
  };
}

/**
 * A random but always-valid lesson, for property tests: 1-3 main scenes of adds, edits,
 * non-overlapping animations, deletes and scoped clears. Every generated lesson must pass
 * validation and survive an encode/decode round trip unchanged.
 */
export function randomValidLesson(rng: Rng): IrLesson {
  const sceneCount = rng.range(1, 3);
  const strings: string[] = [];
  const scenes: IrScene[] = [];

  for (let s = 0; s < sceneCount; s++) {
    const titleId = strings.push(`Scene ${s + 1}`) - 1;
    const captionId = strings.push(`Caption ${s + 1}`) - 1;
    const durationTicks = rng.range(20, 200);
    const events: IrEvent[] = [{ tick: 0, opcode: Op.SCENE_INIT, fields: [titleId, 0, 1000, 750] }];
    const live = new Map<number, number>(); // id -> type
    const busyUntil = new Map<number, number>(); // id -> end of opacity animation
    let nextId = 1;
    let tick = 0;
    let captionUsed = false;

    const shape = (type: number): CborValue =>
      type === T.CIRCLE ? [rng.range(-500, 1500), rng.range(-500, 1200), rng.range(1, 400)]
        : type === T.LINE ? [rng.range(0, 1000), rng.range(0, 750), rng.range(0, 1000), rng.range(0, 750)]
          : type === T.RECT ? [rng.range(0, 900), rng.range(0, 700), rng.range(1, 300), rng.range(1, 300), rng.range(0, 20)]
            : [rng.range(2, 4), rng.range(0, 10), captionId];

    for (let k = rng.range(1, 15); k > 0; k--) {
      tick = Math.min(durationTicks - 1, tick + rng.int(4));
      const ids = [...live.keys()];
      const roll = rng.int(8);

      if (roll <= 2 || ids.length === 0) {
        const type = rng.pick([T.CIRCLE, T.LINE, T.RECT, T.REFLOW_TEXT]);
        if (type === T.REFLOW_TEXT) captionUsed = true;
        const colored = rng.chance(0.5);
        events.push({
          tick, opcode: Op.ADD, styleFlags: colored ? 0x01 : 0,
          fields: [nextId, type, 0, rng.range(-5, 5), shape(type), colored ? [rng.int(8)] : []],
        });
        live.set(nextId++, type);
        continue;
      }

      const id = rng.pick(ids);
      const type = live.get(id)!;
      switch (roll) {
        case 3:
          if (type === T.REFLOW_TEXT) captionUsed = true;
          events.push({ tick, opcode: Op.SET_GEOM, fields: [id, shape(type)] });
          break;
        case 4:
          events.push({ tick, opcode: Op.SET_VISIBLE, fields: [id, rng.chance(0.5)] });
          break;
        case 5:
          events.push({ tick, opcode: Op.PATCH_STYLE, styleFlags: 0x08, fields: [id, [rng.range(0, 1000)]] });
          break;
        case 6: {
          const free = (busyUntil.get(id) ?? 0) <= tick;
          const room = durationTicks - tick;
          if (free && room >= 1) {
            const d = rng.range(1, Math.min(room, 30));
            events.push({ tick, opcode: Op.ANIMATE, fields: [id, 4, rng.range(0, 1000), d, rng.int(4)] });
            busyUntil.set(id, tick + d);
          }
          break;
        }
        default:
          if (rng.chance(0.2)) {
            events.push({ tick, opcode: Op.CLEAR, fields: [0] });
            live.clear();
          } else {
            events.push({ tick, opcode: Op.DELETE, fields: [id] });
            live.delete(id);
          }
      }
    }
    if (!captionUsed) strings.pop(); // keep the dictionary free of unreferenced strings
    scenes.push({ id: s + 1, durationTicks, events });
  }

  return {
    metadata: {
      lessonId: 'random', revision: 1, title: 'Random', locale: 'en', classLevel: 1, subject: 's',
      chapter: 'c', division: 'd', durationTicks: scenes.reduce((n, s) => n + s.durationTicks, 0),
      main: scenes.map((s) => s.id), requiredCapabilities: ['core2d', 'responsive'], objectives: [],
      layout: 0, sourceRefs: ['generated'],
    },
    strings, scenes, questions: [], assets: [], simulations: [], narration: [],
  };
}
