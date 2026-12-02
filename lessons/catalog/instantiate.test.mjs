import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiate } from './instantiate.mjs';

const entry = {
  parts: [
    { id: 'dot', kind: 'circle', geom: [10, 0, 5], layer: 1, style: {} },
    { id: 'box', kind: 'rect', geom: [0, 0, 20, 10, 0], layer: 1, style: { rotation: 100 } },
    { id: 'rod', kind: 'line', geom: [0, 0, 10, 0], layer: 1, style: {} },
    { id: 'curve', kind: 'path', geom: [[[0, 0, 0], [3, 10, 0, 20, 0, 30, 0]]], layer: 1, style: {} },
    { id: 'oval', kind: 'ellipse', geom: [10, 0, 8, 4], layer: 1, style: {} },
  ],
  ports: { tip: [10, 0] },
};
const part = (r, id) => r.parts.find((p) => p.id === id);

test('rotate 90 degrees clockwise on screen: (10,0) goes to (0,10)', () => {
  const r = instantiate(entry, { rotate: 90 });
  assert.deepEqual(part(r, 'dot').geom, [0, 10, 5]);
  assert.deepEqual(r.ports.tip, [0, 10]);
  assert.deepEqual(part(r, 'rod').geom, [0, 0, 0, 10]);
});

test('rotate 180 about a pivot, then scale and offset', () => {
  const r = instantiate(entry, { rotate: 180, pivot: [10, 0], scale: 2, ox: 100, oy: 50 });
  assert.deepEqual(part(r, 'dot').geom, [100 + 10 * 2, 50, 10]); // the dot sits on the pivot, so it stays put
  assert.deepEqual(part(r, 'rod').geom, [100 + 40, 50, 100 + 20, 50]); // (0,0)->(20,0), (10,0)->(10,0) before scale
});

test('flipX mirrors across the vertical line through the pivot', () => {
  const r = instantiate(entry, { flipX: true, pivot: [100, 0] });
  assert.deepEqual(part(r, 'dot').geom, [190, 0, 5]);
  assert.deepEqual(r.ports.tip, [190, 0]);
});

test('flipY mirrors top to bottom', () => {
  const r = instantiate({ parts: [{ id: 'c', kind: 'circle', geom: [3, 8, 1], layer: 1, style: {} }] }, { flipY: true, pivot: [0, 5] });
  assert.deepEqual(r.parts[0].geom, [3, 2, 1]);
});

test('a rect keeps its size and turns through style.rotation; a flip negates the existing turn', () => {
  const turned = part(instantiate(entry, { rotate: 90 }), 'box');
  assert.deepEqual(turned.geom, [-15, 5, 20, 10, 0]); // centre (10,5) -> (-5,10)
  assert.equal(turned.style.rotation, 1000); // 100 + 900 tenths
  const flipped = part(instantiate(entry, { flipX: true }), 'box');
  assert.equal(flipped.style.rotation, 3500); // -100 wraps to 3500
  assert.deepEqual(flipped.geom, [-20, 0, 20, 10, 0]);
});

test('path coordinates rotate as pairs and the command kinds are kept', () => {
  const r = instantiate(entry, { rotate: 90 });
  assert.deepEqual(part(r, 'curve').geom, [[[0, 0, 0], [3, 0, 10, 0, 20, 0, 30]]]);
});

test('an ellipse keeps its radii and turns through style.rotation', () => {
  const o = part(instantiate(entry, { rotate: 90 }), 'oval');
  assert.deepEqual(o.geom, [0, 10, 8, 4]);
  assert.equal(o.style.rotation, 900);
});

test('no placement options leaves the output exactly as before (rect, no rotation key added)', () => {
  const r = instantiate(entry, { scale: 2, ox: 5, oy: 6 });
  assert.deepEqual(part(r, 'box').geom, [5, 6, 40, 20, 0]);
  assert.equal(part(r, 'box').style.rotation, 100);
  assert.equal('rotation' in part(r, 'dot').style, false);
});
