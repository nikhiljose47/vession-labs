// npm run build && node --test lessons/reference/statics-authoring.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { authorBeam, BEAM_EXAMPLE, BeamAuthoringError } from './statics-authoring.mjs';
import { buildBeamExample } from './build-statics-authoring.mjs';
import { compile } from '../../packages/authoring/dist/index.js';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';

test('worked example matches independent force/moment balance and every diagram vertex', () => {
  // RB=(12*2+4*6)/8=6; RA=16-6=10 kN.
  // V=10,-2,-6; integrate to M=0,20,12,0 kN m.
  const b = authorBeam(BEAM_EXAMPLE);
  assert.equal(b.reactionLeftKn, 10);
  assert.equal(b.reactionRightKn, 6);
  assert.deepEqual(b.peakMoment, { xM: 2, knM: 20 });
  assert.deepEqual(b.shear, [[0, 0], [0, 10], [2, 10], [2, -2], [6, -2], [6, -6], [8, -6], [8, 0]]);
  assert.deepEqual(b.moment, [[0, 0], [2, 20], [6, 12], [8, 0]]);
  assert.deepEqual(b.shearGraph.points, [[100, 300], [100, 170], [250, 170], [250, 326], [550, 326], [550, 378], [700, 378], [700, 300]]);
  assert.deepEqual(b.momentGraph.points, [[100, 300], [250, 170], [550, 222], [700, 300]]);
});

test('coincident and support loads have exact combined jumps; empty beam is finite', () => {
  const b = authorBeam({ spanM: 8, supports: 'end-pin-roller', pointLoads: [
    { xM: 0, downKn: 3 }, { xM: 2, downKn: 5 }, { xM: 2, downKn: 7 }, { xM: 8, downKn: 4 },
  ] });
  // Interior 12 kN at 2m gives RA=9,RB=3, plus loads directly at supports.
  assert.equal(b.reactionLeftKn, 12); assert.equal(b.reactionRightKn, 7);
  assert.deepEqual(b.shear, [[0, 0], [0, 9], [2, 9], [2, -3], [8, -3], [8, 0]]);
  assert.deepEqual(b.moment, [[0, 0], [2, 18], [8, 0]]);
  const empty = authorBeam({ spanM: 1, supports: 'end-pin-roller', pointLoads: [] });
  assert.deepEqual(empty.momentGraph.points, [[100, 300], [700, 300]]);
  assert.equal(empty.shearGraph.unitsPerPixel, 1);
});

test('refuses malformed, unbounded, unstable and unsupported models clearly', () => {
  for (const bad of [null, {}, { ...BEAM_EXAMPLE, spanM: 0 }, { ...BEAM_EXAMPLE, spanM: NaN },
    { ...BEAM_EXAMPLE, spanM: 51 }, { ...BEAM_EXAMPLE, spanM: 8.00001 },
    { ...BEAM_EXAMPLE, supports: 'roller-roller' }, { ...BEAM_EXAMPLE, distributedLoads: [] },
    { ...BEAM_EXAMPLE, pointLoads: {} }, { ...BEAM_EXAMPLE, pointLoads: Array(1) },
    { ...BEAM_EXAMPLE, pointLoads: Array(9).fill({ xM: 2, downKn: 1 }) },
    ...[{ xM: 9, downKn: 1 }, { xM: -1, downKn: 1 }, { xM: 1, downKn: Infinity },
      { xM: 1, downKn: -1 }, { xM: 1, downKn: 1001 }, { xM: 1, downKn: 0 },
      { xM: 1.00001, downKn: 1 }, { xM: 1, downKn: 1, torque: 20 }, null]
      .map(p => ({ ...BEAM_EXAMPLE, pointLoads: [p] })),
  ]) assert.throws(() => authorBeam(bad), BeamAuthoringError);
  assert.throws(() => authorBeam({ ...BEAM_EXAMPLE, supports: 'none' }), /unstable/);
});

test('upper bounds and input ordering preserve finite bounded geometry', () => {
  const input = { spanM: 50, supports: 'end-pin-roller', pointLoads: Array.from({ length: 8 }, (_, i) => ({ xM: i * 7, downKn: 1000 })) };
  const b = authorBeam(input);
  assert.deepEqual(authorBeam({ ...input, pointLoads: [...input.pointLoads].reverse() }), b);
  assert.ok(b.moment.length <= 10); assert.ok(b.shear.length <= 20);
  for (const graph of [b.shearGraph, b.momentGraph]) for (const [x, y] of graph.points) {
    assert.ok(x >= 100 && x <= 700); assert.ok(y >= 170 && y <= 430);
  }
});

test('draft uses only existing passive primitives and the verified plot vertices', () => {
  const source = buildBeamExample();
  assert.equal(source.schemaVersion, 1);
  assert.equal(source.metadata.lessonId, 'statics-authoring-beam');
  assert.deepEqual(source.simulations, []);
  const momentLines = source.scenes.find(s => s.id === 'moment').events.filter(e => e.id?.startsWith('segment-') && e.op === 'ADD');
  assert.deepEqual(momentLines.map(e => e.geom), [[100, 300, 250, 170], [250, 170, 550, 222], [550, 222, 700, 300]]);
  const shearLines = source.scenes.find(s => s.id === 'shear').events.filter(e => e.id?.startsWith('segment-') && e.op === 'ADD');
  assert.deepEqual(shearLines.map(e => e.geom), [
    [100, 300, 100, 170], [100, 170, 250, 170], [250, 170, 250, 326],
    [250, 326, 550, 326], [550, 326, 550, 378], [550, 378, 700, 378], [700, 378, 700, 300],
  ]);
  for (const scene of source.scenes) for (const event of scene.events) {
    assert.ok(['ADD', 'SET_TEXT', 'REVEAL'].includes(event.op));
    assert.ok(event.tick < scene.durationTicks);
    if (event.op === 'ADD') assert.ok(['line', 'arrow', 'polygon', 'circle', 'diagramText', 'reflowText'].includes(event.kind));
  }
});

test('existing compiler accepts and decoder validates the passive demo without a statics capability', () => {
  const result = compile(JSON.stringify(buildBeamExample()));
  assert.ok(result.bytes, JSON.stringify(result.diagnostics));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.stats.capabilities, ['core2d', 'responsive']);
  assert.equal(result.stats.durationTicks, 900);
  const decoded = decodeLessonStrict(result.bytes);
  assert.equal(decoded.scenes.length, 3);
});
