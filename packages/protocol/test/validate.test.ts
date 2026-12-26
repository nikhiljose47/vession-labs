import { describe, expect, it } from 'vitest';
import {
  CAPABILITIES, PROTOCOL_SUPPORT, checkCompatibility, hasErrors, LIMITS, Op, validateLesson, deriveCapabilities,
  type CborValue, type IrEvent, type IrLesson, type IrScene,
} from '../src/index.js';
import {
  circle, errorsOf as errs, ev, hasError as has, lessonOf as lesson, line, oneScene as one, sceneInit as init,
} from '@vession/test-fixtures';

describe('valid lessons', () => {
  it('accepts a minimal scene', () => {
    expect(errs(one([circle(0, 1)]))).toEqual([]);
  });
  it('accepts add, group child, delete, clear', () => {
    const g = ev(0, Op.ADD, [1, 11, 0, 0, [0, 0, 500, 500, 0, 1000, 750], []], 0);
    expect(errs(one([g, circle(1, 2, 1), ev(2, Op.DELETE, [2]), ev(3, Op.CLEAR, [0])]))).toEqual([]);
  });
  it('accepts non-reused ids after CLEAR only with fresh ids', () => {
    expect(has(one([circle(0, 1), ev(1, Op.CLEAR, [0]), circle(2, 1)]), /already used/)).toBe(true);
  });
});

describe('scene structure and limits', () => {
  it('requires SCENE_INIT first and once', () => {
    const l = lesson([{ id: 1, durationTicks: 10, events: [circle(0, 1)] }]);
    expect(has(l, /SCENE_INIT/)).toBe(true);
    expect(has(one([init()]), /only once/)).toBe(true);
  });
  it('rejects ticks outside duration and unordered ticks', () => {
    expect(has(one([circle(100, 1)]), /outside scene duration/)).toBe(true);
    expect(has(one([circle(5, 1), circle(4, 2)]), /ordered by tick/)).toBe(true);
  });
  it('needs longlesson1 for more than 15 minutes, and nothing new up to 15 minutes', () => {
    expect(deriveCapabilities(lesson([{ id: 1, durationTicks: 9000, events: [init()] }]))).not.toContain('longlesson1');
    const long = lesson([{ id: 1, durationTicks: 15_000, events: [init()] }]); expect(deriveCapabilities(long)).toContain('longlesson1');
    expect(has({ ...long, metadata: { ...long.metadata, requiredCapabilities: ['core2d', 'responsive'] } }, /uses longlesson1 but does not declare it/)).toBe(true);
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: deriveCapabilities(long) }, { ...PROTOCOL_SUPPORT, capabilities: CAPABILITIES.filter((c) => c !== 'longlesson1') })).toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: ['longlesson1'] });
  });
  it('enforces main duration cap and metadata sum', () => {
    const big = lesson([{ id: 1, durationTicks: 15_001, events: [init()] }]);
    expect(has(big, /exceeds 15000/)).toBe(true);
    const l = one([]);
    l.metadata.durationTicks = 5;
    expect(has(l, /durationTicks/)).toBe(true);
  });
  it('enforces END last and object-per-scene cap', () => {
    expect(has(one([ev(1, Op.END, []), circle(2, 1)]), /END must be the last/)).toBe(true);
    const many = Array.from({ length: LIMITS.maxObjectsPerScene + 1 }, (_, i) => circle(0, i + 1));
    expect(has(one(many), /too many active objects/)).toBe(true);
  });
  it('reports multiple independent errors with paths', () => {
    const d = errs(one([ev(0, Op.ADD, [1, 1, 0, 0, [0, 0, -5], []], 0), ev(0, Op.DELETE, [99])]));
    expect(d.length).toBeGreaterThanOrEqual(2);
    expect(d[0]!.path).toBe('/scenes/0/events/1/fields/4/2');
  });
});

describe('geometry and styles', () => {
  it('rejects bad geometry', () => {
    const add = (type: number, geom: CborValue) => one([ev(0, Op.ADD, [1, type, 0, 0, geom, []], 0)]);
    expect(has(add(1, [0, 0, 0]), /positive/)).toBe(true);
    expect(has(add(1, [40000, 0, 5]), /coordinate/)).toBe(true);
    expect(has(add(1, [0, 0]), /needs 3/)).toBe(true);
    expect(has(add(5, [[[1, 0, 0]]]), /first path command/)).toBe(true);
    expect(has(add(7, [0, 0, 99, 0]), /string id/)).toBe(true);
    expect(has(add(10, [1, 0, 0, 10, 10, 0]), /asset/)).toBe(true);
    expect(has(add(99, []), /object type/)).toBe(true);
    expect(has(add(14, [0, 0, 10, 10, 5, 1, 0, 1, 1, 1, []]), /ranges/)).toBe(true);
    expect(has(add(15, [0, 0, 10, 10, 5, [[[0, 0, 0, 5, 0]], [[0, 0]]]]), /bond/)).toBe(true);
  });
  it('rejects style flag/value mismatch and bad values', () => {
    expect(has(one([ev(0, Op.ADD, [1, 1, 0, 0, [0, 0, 5], []], 0x01)]), /count/)).toBe(true);
    expect(has(one([ev(0, Op.ADD, [1, 1, 0, 0, [0, 0, 5], [9]], 0x01)]), /palette/)).toBe(true);
  });
  it('rejects parent that is not a group and reflow text inside group', () => {
    expect(has(one([circle(0, 1), circle(1, 2, 1)]), /existing group/)).toBe(true);
    const g = ev(0, Op.ADD, [1, 11, 0, 0, [0, 0, 5, 5, 0, 100, 100], []], 0);
    expect(has(one([g, ev(1, Op.ADD, [2, 8, 1, 0, [2, 0, 1], []], 0)]), /root object/)).toBe(true);
  });
});

describe('references, delete, reparent, anchors', () => {
  it('rejects dangling references after delete', () => {
    expect(has(one([circle(0, 1), ev(1, Op.DELETE, [1]), ev(2, Op.SET_VISIBLE, [1, true])]), /was deleted/)).toBe(true);
  });
  it('delete removes descendants', () => {
    const g = ev(0, Op.ADD, [1, 11, 0, 0, [0, 0, 5, 5, 0, 100, 100], []], 0);
    expect(has(one([g, circle(1, 2, 1), ev(2, Op.DELETE, [1]), ev(3, Op.SET_LAYER, [2, 1])]), /deleted/)).toBe(true);
  });
  it('rejects reparent cycles', () => {
    const g = (id: number, parent: number) => ev(0, Op.ADD, [id, 11, parent, 0, [0, 0, 5, 5, 0, 100, 100], []], 0);
    expect(has(one([g(1, 0), g(2, 1), ev(1, Op.REPARENT, [1, 2, 0])]), /cycle/)).toBe(true);
  });
  it('anchors: valid, cyclic, cross-parent', () => {
    const a = (id: number, src: number) => ev(1, Op.ANCHOR, [id, 1, [src, 4, 0, 0, -25]]);
    expect(errs(one([line(0, 1), line(0, 2), a(2, 1)]))).toEqual([]);
    expect(has(one([line(0, 1), line(0, 2), a(2, 1), a(1, 2)]), /anchor cycle/)).toBe(true);
    const g = ev(0, Op.ADD, [3, 11, 0, 0, [0, 0, 5, 5, 0, 100, 100], []], 0);
    expect(has(one([g, line(0, 1), line(1, 2, 3), a(2, 1)]), /share a parent/)).toBe(true);
    expect(has(one([circle(0, 1), line(0, 2), ev(1, Op.ANCHOR, [2, 1, [1, 4, 0, 0, 0]])]), /midpoint|line or arrow/)).toBe(true);
  });
});

describe('animation rules', () => {
  const anim = (t: number, id: number, prop: number, to: CborValue, dur: number) => ev(t, Op.ANIMATE, [id, prop, to, dur, 0]);
  it('rejects overlap on same property but allows different properties', () => {
    expect(has(one([circle(0, 1), anim(0, 1, 2, 900, 20), anim(10, 1, 2, 0, 20)]), /overlapping/)).toBe(true);
    expect(errs(one([circle(0, 1), anim(0, 1, 2, 900, 20), anim(10, 1, 4, 500, 20)]))).toEqual([]);
    expect(errs(one([circle(0, 1), anim(0, 1, 2, 900, 20), anim(20, 1, 2, 0, 20)]))).toEqual([]);
  });
  it('rejects animations past scene end and bad targets', () => {
    expect(has(one([circle(0, 1), anim(90, 1, 2, 900, 20)]), /beyond scene end/)).toBe(true);
    expect(has(one([circle(0, 1), anim(0, 1, 3, 0, 5)]), /target/)).toBe(true);
    expect(has(one([circle(0, 1), anim(0, 1, 5, [1, 2], 5)]), /3D/)).toBe(true);
  });
  it('REVEAL / HIGHLIGHT / FOCUS / CAMERA limits', () => {
    expect(has(one([circle(0, 1), ev(95, Op.REVEAL, [1, 10, 0])]), /beyond/)).toBe(true);
    expect(has(one([circle(0, 1), ev(0, Op.HIGHLIGHT, [1, 3, 4, 0])]), /duration/)).toBe(true);
    expect(has(one([ev(0, Op.CAMERA, [0, 0, 0, 500, 0, 0])]), /zoom/)).toBe(true);
    expect(has(one([ev(0, Op.FOCUS, [5, 0, 500])]), /reset requires id 0/)).toBe(true);
  });
  it('MORPH requires morphable type', () => {
    const t = ev(0, Op.ADD, [1, 7, 0, 0, [0, 0, 0, 0], []], 0);
    expect(has(one([t, ev(1, Op.MORPH, [1, [0, 0, 0, 0], 5, 0])]), /cannot morph/)).toBe(true);
  });
});

describe('questions, simulations, narration, branches', () => {
  const q = (over: Partial<IrLesson['questions'][0]> = {}) => ({
    id: 1, kind: 1, promptStringId: 0, optionStringIds: [0, 1], correct: 1 as CborValue,
    explanationStringId: 1, conceptStringId: 0, ...over,
  });
  it('validates question kinds', () => {
    const base = one([]);
    expect(errs({ ...base, questions: [q()], metadata: { ...base.metadata, requiredCapabilities: ['assessment', 'core2d', 'responsive'] } })).toEqual([]);
    const bad = (x: Partial<ReturnType<typeof q>>) => errs({ ...base, questions: [q(x)] }).some((d) => d.path.startsWith('/questions'));
    expect(bad({ correct: 2 })).toBe(true);
    expect(bad({ kind: 2, correct: [1, 0] })).toBe(true);
    expect(bad({ kind: 3, optionStringIds: [], correct: [1000, -1] })).toBe(true);
    expect(bad({ optionStringIds: [0] })).toBe(true);
    expect(bad({ explanationStringId: 77 })).toBe(true);
  });
  const sim = (): IrLesson['simulations'][0] => ({
    id: 1, templateId: 1, descriptionStringId: 0,
    variables: [{ varId: 1, nameStringId: 0, minMilli: 10000, maxMilli: 200000, stepMilli: 1000, initialMilli: 39000 }],
    bindings: [{ objectId: 1, propertyId: 3, expr: [1, 1] }],
  });
  const withSim = (events: IrEvent[], s = sim()) => {
    const l = one(events);
    l.simulations = [s];
    l.metadata.requiredCapabilities = ['core2d', 'responsive', 'simulations'];
    return l;
  };
  it('accepts a bound simulation and SET_VAR on grid', () => {
    expect(errs(withSim([circle(0, 1), ev(1, Op.SIM_START, [1, 2]), ev(2, Op.SET_VAR, [1, 1, 50000]), ev(3, Op.SIM_END, [1, true])]))).toEqual([]);
  });
  it('rejects bad sim definitions and usage', () => {
    const s = sim();
    s.variables[0]!.initialMilli = 39500;
    expect(has(withSim([circle(0, 1), ev(1, Op.SIM_START, [1, 0])], s), /grid/)).toBe(true);
    const s2 = sim();
    s2.bindings[0]!.expr = [1, 9];
    expect(has(withSim([circle(0, 1), ev(1, Op.SIM_START, [1, 0])], s2), /variable/)).toBe(true);
    const s3 = sim();
    s3.bindings[0]!.expr = [6, [1, 1], [1, 1]];
    expect(has(withSim([circle(0, 1), ev(1, Op.SIM_START, [1, 0])], s3), /operand/)).toBe(true);
    expect(has(withSim([circle(0, 1)]), /exactly one scene/)).toBe(true);
    expect(has(withSim([ev(1, Op.SIM_START, [1, 0])]), /binding target/)).toBe(true);
    expect(has(withSim([circle(0, 1), ev(1, Op.SIM_START, [1, 0]), ev(2, Op.SET_VAR, [1, 1, 5])]), /range/)).toBe(true);
  });
  it('rejects too-deep expressions', () => {
    let e: CborValue = [1, 1];
    for (let i = 0; i < 20; i++) e = [11, e];
    const s = sim();
    s.bindings[0]!.expr = e;
    expect(has(withSim([circle(0, 1), ev(1, Op.SIM_START, [1, 0])], s), /too deep/)).toBe(true);
  });
  it('validates narration overlap and NARRATE matching', () => {
    const cue = (cueId: number, start: number, dur: number) => ({ cueId, sceneId: 1, startTick: start, durationTicks: dur, textStringId: 1, audioAssetId: null, offsetTicks: 0 });
    const l = one([ev(0, Op.NARRATE, [1])]);
    l.narration = [cue(1, 0, 20)];
    expect(errs(l)).toEqual([]);
    l.narration = [cue(1, 0, 20), cue(2, 10, 20)];
    expect(has(l, /overlapping/)).toBe(true);
    l.narration = [cue(1, 5, 20)];
    expect(has(l, /startTick/)).toBe(true);
    l.narration = [cue(1, 0, 20), cue(2, 30, 10)];
    expect(has(l, /no NARRATE/)).toBe(true);
    expect(has(one([ev(1, Op.STOP_NARRATION, [])]), /no active cue/)).toBe(true);
  });
  it('validates branches', () => {
    const base = (): IrLesson => {
      const main: IrScene = { id: 1, durationTicks: 50, events: [init(), ev(10, Op.QUESTION_SHOW, [1, 1]), ev(10, Op.BRANCH, [1, 2, 2])] };
      const br: IrScene = { id: 2, durationTicks: 30, events: [init(), circle(0, 1)] };
      const l = lesson([main, br]);
      l.questions = [q()];
      l.metadata.requiredCapabilities = ['assessment', 'branches', 'core2d', 'responsive'];
      return l;
    };
    expect(errs(base())).toEqual([]);
    const a = base(); a.scenes[0]!.events[2]!.fields[2] = 4;
    expect(has(a, /maxVisits/)).toBe(true);
    const b = base(); b.scenes[0]!.events[1]!.fields[1] = 0;
    expect(has(b, /immediately follow/)).toBe(true);
    const c = base(); c.scenes[1]!.events.push(ev(5, Op.BRANCH, [1, 2, 1]));
    expect(has(c, /recursively|contains a BRANCH/)).toBe(true);
    const d = base(); d.metadata.main = [1, 2]; d.metadata.durationTicks = 80;
    expect(has(d, /main playlist/)).toBe(true);
    const e = base(); e.scenes[0]!.events[2]!.fields[1] = 9;
    expect(has(e, /not found/)).toBe(true);
  });
});

describe('capabilities and robustness', () => {
  it('derives and enforces capabilities', () => {
    const l = one([ev(0, Op.ADD, [1, 9, 0, 0, [2, 0, 1], []], 0)]);
    expect(deriveCapabilities(l)).toContain('math');
    expect(has(l, /uses math but does not declare/)).toBe(true);
    const m = one([]);
    m.metadata.requiredCapabilities = ['responsive'];
    expect(has(m, /mandatory/)).toBe(true);
    m.metadata.requiredCapabilities = ['core2d', 'responsive', 'teleport'];
    expect(has(m, /unknown capability/)).toBe(true);
  });
  it('never throws on 1000 mutated/garbage inputs', () => {
    let x = 99;
    const rnd = () => (x = (x * 1103515245 + 12345) >>> 0);
    const junk = (): CborValue => {
      const k = rnd() % 7;
      return k === 0 ? null : k === 1 ? rnd() % 3000 - 1000 : k === 2 ? 'x' : k === 3 ? true : k === 4 ? [] : k === 5 ? [rnd() % 20, rnd() % 100] : -1;
    };
    for (let i = 0; i < 1000; i++) {
      const events = Array.from({ length: 1 + (rnd() % 6) }, () =>
        ev(rnd() % 120, rnd() % 40, Array.from({ length: rnd() % 7 }, junk), rnd() % 3 === 0 ? rnd() % 256 : undefined));
      expect(() => validateLesson(one(events))).not.toThrow();
    }
  });
  it('accepts 1000 generated valid scenes', () => {
    let x = 5;
    const rnd = () => (x = (x * 1103515245 + 12345) >>> 0);
    for (let i = 0; i < 1000; i++) {
      const events: IrEvent[] = [];
      const live: number[] = [];
      let next = 1;
      let t = 0;
      for (let k = 0; k < 1 + (rnd() % 12); k++) {
        t = Math.min(99, t + (rnd() % 5));
        const r = rnd() % 4;
        if (r === 0 || live.length === 0) { events.push(circle(t, next)); live.push(next++); }
        else if (r === 1) events.push(ev(t, Op.SET_VISIBLE, [live[rnd() % live.length]!, rnd() % 2 === 0]));
        else if (r === 2) events.push(ev(t, Op.SET_GEOM, [live[rnd() % live.length]!, [rnd() % 1000, rnd() % 700, 1 + (rnd() % 300)]]));
        else events.push(ev(t, Op.DELETE, [live.splice(rnd() % live.length, 1)[0]!]));
      }
      expect(errs(one(events))).toEqual([]);
    }
  });
  it('hasErrors ignores warnings', () => {
    expect(hasErrors([{ code: 'SEMANTIC_INVALID', severity: 'warning', path: '', message: '' }])).toBe(false);
    expect(hasErrors([{ code: 'SEMANTIC_INVALID', severity: 'error', path: '', message: '' }])).toBe(true);
  });
});
