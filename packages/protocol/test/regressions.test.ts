import { describe, expect, it } from 'vitest';
import {
  AssetKind, decodeCbor, encodeCbor, encodeEventPayload, ObjectType as T, Op, validateLesson,
  type CborValue, type IrLesson,
} from '../src/index.js';
import {
  circle, ev, errorsOf, group, hasError, isValid, line, lessonOf, oneScene, oneScene as baseScene, reflow, warningsOf,
} from '@vession/test-fixtures';

const fromHex = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));

/** Each block pins a defect found in review, so it cannot silently return. */

describe('CBOR: negative integers must stay safe', () => {
  it('rejects -2^53, which decoded to an unsafe number that could not be re-encoded', () => {
    expect(() => decodeCbor(fromHex('3b001fffffffffffff'))).toThrow(/safe range/);
  });
  it('still accepts the most negative safe integer and round-trips it', () => {
    const b = fromHex('3b001ffffffffffffe');
    expect(decodeCbor(b)).toBe(-Number.MAX_SAFE_INTEGER);
    expect(Buffer.from(encodeCbor(decodeCbor(b)))).toEqual(Buffer.from(b));
  });
});

describe('event payloads: style flags are never silently altered', () => {
  const add = (styleFlags: number) => () =>
    encodeEventPayload({ opcode: Op.ADD, styleFlags, fields: [1, 1, 0, 0, [0, 0, 5], []] });
  it('rejects flags outside a byte instead of wrapping 256 to 0', () => {
    expect(add(256)).toThrow(/must be a byte/);
    expect(add(-1)).toThrow(/must be a byte/);
  });
  it('rejects style flags on an opcode that has no flag byte', () => {
    expect(() => encodeEventPayload({ opcode: Op.DELETE, styleFlags: 5, fields: [1] })).toThrow(/does not carry/);
  });
  it('validator also rejects style flags on a non-style opcode in IR', () => {
    expect(hasError(oneScene([circle(0, 1), ev(1, Op.DELETE, [1], 3)]), /only ADD and PATCH_STYLE/)).toBe(true);
  });
  it('validator rejects a wrong field count instead of reading undefined', () => {
    expect(hasError(oneScene([circle(0, 1), ev(1, Op.SET_VISIBLE, [1])]), /needs 2 fields/)).toBe(true);
  });
});

describe('CLEAR scopes follow layout regions (spec 02 section 6)', () => {
  // root circle (diagram), title text (region 1), caption (2), example (3), compare group (5) + child
  const board = (scope: number) => oneScene([
    circle(0, 1), reflow(0, 2, 1), reflow(0, 3, 2), reflow(0, 4, 3), group(0, 5, 0, 5), circle(0, 6, 5),
    ev(10, Op.CLEAR, [scope]),
  ]);
  const survives = (scope: number, id: number) => {
    const l = board(scope);
    l.scenes[0]!.events.push(ev(20, Op.SET_VISIBLE, [id, true]));
    return isValid(l);
  };

  it('scope 0 removes everything', () => {
    for (const id of [1, 2, 3, 4, 5, 6]) expect(survives(0, id), `id ${id}`).toBe(false);
  });
  it('scope 1 removes diagram objects only', () => {
    expect(survives(1, 1)).toBe(false);
    for (const id of [2, 3, 4, 5, 6]) expect(survives(1, id), `id ${id}`).toBe(true);
  });
  it('scope 2 removes content, example and caption text, but not the title or diagram', () => {
    expect(survives(2, 3)).toBe(false);
    expect(survives(2, 4)).toBe(false);
    for (const id of [1, 2, 5, 6]) expect(survives(2, id), `id ${id}`).toBe(true);
  });
  it('scope 3 removes compare-region groups with their children', () => {
    expect(survives(3, 5)).toBe(false);
    expect(survives(3, 6)).toBe(false);
    for (const id of [1, 2, 3, 4]) expect(survives(3, id), `id ${id}`).toBe(true);
  });
});

describe('MORPH requires matching topology', () => {
  // Using MORPH requires declaring the `morph` capability.
  const oneScene = (events: Parameters<typeof baseScene>[0]): IrLesson => {
    const l = baseScene(events);
    l.metadata.requiredCapabilities = ['core2d', 'morph', 'responsive'];
    return l;
  };
  const path = (cmds: CborValue[]) => [cmds];
  const addPath = ev(0, Op.ADD, [1, T.PATH, 0, 0, path([[0, 0, 0], [1, 10, 10]]), []], 0);
  const morphTo = (geom: CborValue) => ev(1, Op.MORPH, [1, geom, 5, 0]);

  it('accepts the same command kinds with new coordinates', () => {
    expect(isValid(oneScene([addPath, morphTo(path([[0, 5, 5], [1, 20, 20]]))]))).toBe(true);
  });
  it('rejects different path command kinds', () => {
    expect(hasError(oneScene([addPath, morphTo(path([[0, 5, 5], [2, 1, 1, 20, 20]]))]), /topology/)).toBe(true);
  });
  it('rejects a different polygon point count or closure', () => {
    const poly = (n: number, closed: boolean) => [Array.from({ length: n }, (_, i) => [i, i]), closed];
    const add = ev(0, Op.ADD, [1, T.POLYGON, 0, 0, poly(3, true), []], 0);
    expect(hasError(oneScene([add, morphTo(poly(4, true))]), /topology/)).toBe(true);
    expect(hasError(oneScene([add, morphTo(poly(3, false))]), /topology/)).toBe(true);
    expect(isValid(oneScene([add, morphTo(poly(3, true))]))).toBe(true);
  });
  it('rejects flipping an arc between sector and plain arc', () => {
    const add = ev(0, Op.ADD, [1, T.ARC, 0, 0, [0, 0, 10, 0, 900, true], []], 0);
    expect(hasError(oneScene([add, morphTo([0, 0, 10, 0, 900, false])]), /topology/)).toBe(true);
  });
  it('compares against the geometry left by an earlier MORPH', () => {
    const l = oneScene([addPath, morphTo(path([[0, 5, 5], [1, 20, 20]])), ev(10, Op.MORPH, [1, path([[0, 1, 1], [1, 2, 2]]), 5, 0])]);
    expect(isValid(l)).toBe(true);
  });
});

describe('simulation bindings must suit the target object', () => {
  const withBinding = (target: CborValue, propertyId: number, addTarget = circle(0, 1)): IrLesson => {
    const l = oneScene([addTarget, ev(1, Op.SIM_START, [1, 0])]);
    l.simulations = [{
      id: 1, templateId: 1, descriptionStringId: 0,
      variables: [{ varId: 1, nameStringId: 1, minMilli: 0, maxMilli: 1000, stepMilli: 1, initialMilli: 0 }],
      bindings: [{ objectId: target as number, propertyId, expr: [1, 1] }],
    }];
    l.metadata.requiredCapabilities = ['core2d', 'responsive', 'simulations'];
    return l;
  };
  it('accepts radius on a circle and endpoints on a line', () => {
    expect(isValid(withBinding(1, 3))).toBe(true);
    expect(isValid(withBinding(1, 4, line(0, 1)))).toBe(true);
  });
  it('rejects radius on a line and a numeric value on a circle', () => {
    expect(hasError(withBinding(1, 3, line(0, 1)), /cannot bind/)).toBe(true);
    expect(hasError(withBinding(1, 13), /cannot bind/)).toBe(true);
  });
});

describe('anchors and reparenting', () => {
  it('rejects anchoring reflowable text', () => {
    expect(hasError(oneScene([line(0, 1), reflow(0, 2, 2), ev(1, Op.ANCHOR, [2, 1, [1, 4, 0, 0, 0]])]), /cannot be anchored/)).toBe(true);
  });
  it('rejects a reparent that separates anchored objects', () => {
    const l = oneScene([group(0, 9), line(0, 1), line(0, 2), ev(1, Op.ANCHOR, [2, 1, [1, 4, 0, 0, 0]]), ev(2, Op.REPARENT, [2, 9, 0])]);
    expect(hasError(l, /separates anchored objects/)).toBe(true);
  });
  it('cancels an anchor when its source is deleted, so the target stays usable', () => {
    const l = oneScene([line(0, 1), line(0, 2), ev(1, Op.ANCHOR, [2, 1, [1, 4, 0, 0, 0]]), ev(2, Op.DELETE, [1]), ev(3, Op.SET_VISIBLE, [2, true])]);
    expect(isValid(l)).toBe(true);
  });
});

describe('lesson-level checks', () => {
  it('requires unused asset dimensions to be zero', () => {
    const l = oneScene([]);
    l.strings.push('audio/opus');
    l.assets = [{ id: 1, kind: AssetKind.AUDIO, sha256: new Uint8Array(32), sizeBytes: 10, mimeStringId: 2, width: 5, height: 0, durationTicks: 10, altStringId: null }];
    expect(hasError(l, /width must be 0/)).toBe(true);
  });
  it('rejects a malformed BCP-47 locale', () => {
    const l = oneScene([]);
    l.metadata.locale = 'english_india';
    expect(hasError(l, /BCP-47/)).toBe(true);
  });
  it('warns, but does not fail, on an unreferenced string', () => {
    const l = oneScene([]);
    expect(errorsOf(l)).toEqual([]);
    expect(warningsOf(l).some((d) => d.path === '/strings/1' && /never referenced/.test(d.message))).toBe(true);
  });
  it('warns when a capability is declared but never used', () => {
    const l = oneScene([]);
    l.metadata.requiredCapabilities = ['core2d', 'graph', 'responsive'];
    expect(warningsOf(l).some((d) => /graph is declared but never used/.test(d.message))).toBe(true);
  });
  it('does not treat a graph as needing the math typesetter', () => {
    const graph = ev(0, Op.ADD, [1, T.GRAPH, 0, 0, [0, 0, 500, 400, -5000, 5000, -5000, 5000, 1000, 1000, []], []], 0);
    const l = oneScene([graph]);
    l.metadata.requiredCapabilities = ['core2d', 'graph', 'responsive'];
    expect(validateLesson(l).filter((d) => d.code === 'UNSUPPORTED_CAPABILITY')).toEqual([]);
  });
});

describe('validator cost stays bounded at the limits', () => {
  it('dry-runs ~50,000 events over 2,000 objects quickly', () => {
    const events = [group(0, 1)];
    for (let id = 2; id <= 2000; id++) events.push(circle(0, id, 1));
    for (let k = 0; events.length < 49_000; k++) events.push(ev(1, Op.SET_VISIBLE, [2 + (k % 1999), k % 2 === 0]));
    events.push(ev(2, Op.DELETE, [1]));
    const l = lessonOf([{ id: 1, durationTicks: 100, events: [ev(0, Op.SCENE_INIT, [0, 0, 1000, 750]), ...events] }]);

    const start = performance.now();
    const errors = errorsOf(l);
    const ms = performance.now() - start;
    expect(errors).toEqual([]);
    // A regression guard, not a benchmark: the old quadratic bookkeeping took far longer.
    expect(ms).toBeLessThan(3000);
  });
});
