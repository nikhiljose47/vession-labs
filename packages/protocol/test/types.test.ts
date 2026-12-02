/**
 * H3: unit arithmetic over the 14-op expression language, expected units per bindable
 * property, and the bounded DAG / cycle-detection primitive. All pure; no wire data.
 */
import { describe, it, expect } from 'vitest';
import {
  UNITS, isUnit, PROPERTY_EXPECTED_UNITS, combineAdd, combineMul, combineDiv,
  inferExpressionUnit, topologicalOrder, MAX_DAG_NODES, type Unit,
} from '../src/types.js';
import { BindableProperty } from '../src/objects.js';

describe('UNITS', () => {
  it('is a frozen, distinct, non-empty set', () => {
    expect(UNITS.length).toBeGreaterThan(0);
    expect(new Set(UNITS).size).toBe(UNITS.length);
    expect(Object.isFrozen(UNITS)).toBe(true);
  });

  it('isUnit identifies declared units and rejects strings outside the set', () => {
    expect(isUnit('length-mm')).toBe(true);
    expect(isUnit('m')).toBe(false);
    expect(isUnit(42)).toBe(false);
    expect(isUnit(undefined)).toBe(false);
  });
});

describe('independent H-B typed dimensions and bounded graphs', () => {
  it('dimensional identities compose without mixing Hz and inverse milliseconds', () => {
    expect(combineMul('velocity-mm-per-ms', 'time-ms')).toBe('length-mm');
    expect(combineMul('time-ms', 'acceleration-mm-per-ms2')).toBe('velocity-mm-per-ms');
    expect(combineDiv('dimensionless', 'time-ms')).toBe('frequency-per-ms');
    expect(combineDiv('length-mm', 'angle-deg')).toBeNull();
    expect(combineAdd('invented' as Unit, 'invented' as Unit)).toBeNull();
    expect(combineMul('ratio', 'length-mm')).toBe('length-mm');
    expect(inferExpressionUnit([6, [0, 4000]], new Map())).toEqual({ ok: true, unit: 'dimensionless' });
    expect(inferExpressionUnit([7, [1, 1]], new Map([[1, 'length-mm']])).ok).toBe(false);
    expect(inferExpressionUnit([1, 1], new Map([[1, 'bogus' as Unit]])).ok).toBe(false);
  });
  it('checks exact arity, safe constants/ids and every trig subtree', () => {
    for (const malformed of [[0], [0, NaN], [0, Infinity], [0, 1.5], [0, 1, 2],
      [1, Infinity], [1, 1.5], [12, 1], [7], [8, [99]], [2, [0, 1]], [14], [2.5]]) {
      expect(inferExpressionUnit(malformed, new Map()).ok).toBe(false);
    }
    let deep: unknown = [0, 1];
    for (let i = 0; i < 17; i++) deep = [7, deep];
    expect(inferExpressionUnit(deep as never, new Map()).ok).toBe(false);
    const tree = (leaves: number): never => (leaves === 1 ? [0, 1]
      : [2, tree(Math.floor(leaves / 2)), tree(Math.ceil(leaves / 2))]) as never;
    expect(inferExpressionUnit(tree(64), new Map()).ok).toBe(true); //127 nodes
    expect(inferExpressionUnit(tree(65), new Map()).ok).toBe(false); //129 nodes
    const cyclic: unknown[] = [11]; cyclic.push(cyclic);
    expect(inferExpressionUnit(cyclic as never, new Map()).ok).toBe(false);
  });
  it('dependency order supports one-pass evaluation, including reversed input order', () => {
    const nodes = ['total', 'right', 'left', 'input'];
    const deps = new Map([['total', ['left', 'right']], ['left', ['input']], ['right', ['input']], ['input', []]]);
    let calls = 0;
    const r = topologicalOrder(nodes, k => { calls++; return deps.get(k)!; });
    expect(r.ok).toBe(true); expect(calls).toBe(4);
    if (!r.ok) return;
    const values = new Map<string, number>();
    for (const k of r.order) {
      for (const d of deps.get(k)!) expect(values.has(d)).toBe(true);
      values.set(k, k === 'input' ? 3 : k === 'left' ? values.get('input')! * 2
        : k === 'right' ? values.get('input')! + 5 : values.get('left')! + values.get('right')!);
    }
    expect(values.get('total')).toBe(14);
    expect(topologicalOrder(nodes, k => deps.get(k)!)).toEqual(r);
  });
  it('bounds deep graphs, rejects duplicate/missing keys, invalid limits and callback failures', () => {
    const nodes = Array.from({ length: MAX_DAG_NODES }, (_, i) => i);
    const r = topologicalOrder(nodes, k => k + 1 < nodes.length ? [k + 1] : []);
    expect(r.ok && r.order).toEqual([...nodes].reverse());
    expect(topologicalOrder([...nodes, nodes.length], () => []).ok).toBe(false);
    expect(topologicalOrder(['a', 'a'], () => []).ok).toBe(false);
    expect(topologicalOrder(['a'], () => ['ghost']).ok).toBe(false);
    expect(topologicalOrder(['a'], () => ['a'])).toEqual({ ok: false, cycle: ['a', 'a'] });
    for (const cap of [NaN, Infinity, -1, 0.5, 129]) expect(topologicalOrder(['a'], () => [], cap).ok).toBe(false);
    expect(topologicalOrder(['a'], () => { throw new Error('bad callback'); }).ok).toBe(false);
    expect(topologicalOrder(['a'], () => null as never).ok).toBe(false);
  });
});

describe('PROPERTY_EXPECTED_UNITS', () => {
  it('names a unit for every bindable property the runtime currently exposes', () => {
    const covered = Object.keys(PROPERTY_EXPECTED_UNITS).map(Number);
    for (const prop of Object.values(BindableProperty) as number[]) {
      expect(covered).toContain(prop);
    }
  });

  it('maps expression input units: lengths and degrees before the binding adapter', () => {
    expect(PROPERTY_EXPECTED_UNITS[BindableProperty.X]).toBe('length-mm');
    expect(PROPERTY_EXPECTED_UNITS[BindableProperty.RADIUS]).toBe('length-mm');
    expect(PROPERTY_EXPECTED_UNITS[BindableProperty.ROTATION_TENTHS]).toBe('angle-deg');
  });
});

describe('unit combinators', () => {
  it('add requires matching units (angle-tenths != angle-deg)', () => {
    expect(combineAdd('length-mm', 'length-mm')).toBe('length-mm');
    expect(combineAdd('angle-deg', 'angle-tenths')).toBeNull();
    expect(combineAdd('length-mm', 'time-ms')).toBeNull();
  });

  it('mul dimensionless times x is x', () => {
    expect(combineMul('dimensionless', 'length-mm')).toBe('length-mm');
    expect(combineMul('length-mm', 'dimensionless')).toBe('length-mm');
  });

  it('div of same unit is dimensionless', () => {
    expect(combineDiv('length-mm', 'length-mm')).toBe('dimensionless');
  });

  it('length / time is velocity, velocity / time is acceleration', () => {
    expect(combineDiv('length-mm', 'time-ms')).toBe('velocity-mm-per-ms');
    expect(combineDiv('velocity-mm-per-ms', 'time-ms')).toBe('acceleration-mm-per-ms2');
  });

  it('length * reciprocal ms is velocity; Hz needs an explicit scale conversion', () => {
    expect(combineMul('length-mm', 'frequency-per-ms')).toBe('velocity-mm-per-ms');
    expect(combineMul('frequency-per-ms', 'length-mm')).toBe('velocity-mm-per-ms');
    expect(combineMul('length-mm', 'frequency-hz')).toBeNull();
  });
});

describe('inferExpressionUnit', () => {
  const noVars = new Map<number, Unit>();
  const vars = new Map<number, Unit>([[1, 'length-mm'], [2, 'time-ms'], [3, 'angle-tenths']]);

  it('a bare constant is dimensionless', () => {
    const r = inferExpressionUnit([0, 42], noVars); // CONST 42
    expect(r.ok && r.unit).toBe('dimensionless');
  });

  it('a variable takes its declared unit; unknown variables fail', () => {
    expect(inferExpressionUnit([1, 1], vars)).toEqual({ ok: true, unit: 'length-mm' });
    expect(inferExpressionUnit([1, 99], vars).ok).toBe(false);
  });

  it('SCENE_TIME is time-ticks', () => {
    expect(inferExpressionUnit([12], noVars)).toEqual({ ok: true, unit: 'time-ticks' });
  });

  it('sin/cos consume degrees and return a dimensionless ratio', () => {
    expect(inferExpressionUnit([7, [1, 3]], vars).ok).toBe(false);
    expect(inferExpressionUnit([7, [1, 4]], new Map([[4, 'angle-deg']]))).toEqual({ ok: true, unit: 'ratio' });
    expect(inferExpressionUnit([8, [0, 1000]], noVars)).toEqual({ ok: true, unit: 'ratio' });
  });

  it('ADD of mixed units fails with a readable reason', () => {
    const r = inferExpressionUnit([2, [1, 1], [1, 2]], vars); // length + time
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/unit mismatch in \+/);
  });

  it('velocity = length / time', () => {
    const r = inferExpressionUnit([5, [1, 1], [1, 2]], vars);
    expect(r).toEqual({ ok: true, unit: 'velocity-mm-per-ms' });
  });

  it('sqrt cannot retain length or time dimensions', () => {
    expect(inferExpressionUnit([6, [1, 1]], vars).ok).toBe(false);
    const r = inferExpressionUnit([6, [1, 2]], vars);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/sqrt/);
  });

  it('min / max / mod require matching units', () => {
    expect(inferExpressionUnit([9, [1, 1], [0, 500]], vars).ok).toBe(false);
    expect(inferExpressionUnit([9, [1, 1], [1, 1]], vars)).toEqual({ ok: true, unit: 'length-mm' });
  });

  it('respects the depth and node caps', () => {
    let deep: unknown = [0, 1];
    for (let i = 0; i < 20; i++) deep = [11, deep]; // ABS nested 20 deep > 16
    const r = inferExpressionUnit(deep as never, noVars);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/structural limits/);
  });
});

describe('topologicalOrder', () => {
  it('orders a DAG deterministically, preserving input tie-breaking', () => {
    const r = topologicalOrder(['a', 'b', 'c', 'd'], (k) =>
      k === 'd' ? ['b', 'c'] : k === 'b' ? ['a'] : k === 'c' ? ['a'] : []);
    expect(r).toEqual({ ok: true, order: ['a', 'b', 'c', 'd'] });
  });

  it('reports a two-node cycle', () => {
    const r = topologicalOrder(['x', 'y'], (k) => k === 'x' ? ['y'] : ['x']);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.cycle).toEqual(['x', 'y', 'x']);
  });

  it('reports a three-node cycle rooted at the entry point', () => {
    const r = topologicalOrder(['a', 'b', 'c'], (k) =>
      k === 'a' ? ['b'] : k === 'b' ? ['c'] : ['a']);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.cycle).toEqual(['a', 'b', 'c', 'a']);
  });

  it('rejects dependencies on unknown keys', () => {
    const r = topologicalOrder(['a'], () => ['ghost']);
    expect(r.ok).toBe(false);
  });

  it('refuses a node whose out-degree exceeds the cap', () => {
    const edges = Array.from({ length: 50 }, (_, i) => `n${i}`);
    const r = topologicalOrder(['root', ...edges], (k) => k === 'root' ? edges : [], 32);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.cycle).toEqual(['root']);
  });
});
