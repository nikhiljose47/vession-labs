import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiate } from './instantiate.mjs';
import { rollingWheelEvents } from './motion.mjs';
import { compile } from '@vession/authoring';
import { sampleObject, stateAtTick } from '@vession/runtime';
import * as zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { importRasterPng } from './raster-import.mjs';
import { collision1dEvents } from './collision.mjs';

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

test('rolling recipe compiles to shared-clock motion and reproduces forward, reverse and stopped states', () => {
  for (const distance of [300, -300, 0]) {
    const events = rollingWheelEvents({ parts: ['body', 'wheel'], wheels: ['wheel'], distance, radius: 30, startTick: 0, duration: 50 });
    const source = { schemaVersion: 1, metadata: { lessonId: 'wheel-test', revision: 1, title: 'Wheel', locale: 'en', classLevel: 9,
      subject: 'Science', chapter: 'Motion', division: 'A', objectives: [], sourceRefs: ['test'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'Wheel', durationTicks: 60, events: [
      { tick: 0, op: 'ADD', id: 'body', kind: 'rect', geom: [0, 0, 30, 10, 0] },
      { tick: 0, op: 'ADD', id: 'wheel', kind: 'circle', geom: [15, 15, 5] }, ...events,
    ] }] };
    const result = compile(JSON.stringify(source));
    assert.ok(result.lesson, JSON.stringify(result.diagnostics));
    for (const tick of [0, 25, 50, 25]) {
      const state = stateAtTick(result.lesson, 1, tick);
      const body = sampleObject(state, state.objects.get(1), tick);
      const wheel = sampleObject(state, state.objects.get(2), tick);
      assert.equal(body.motion.translate[0], distance * tick / 50 || 0);
      assert.equal(wheel.motion.translate[0], body.motion.translate[0]);
      assert.equal(wheel.motion.rotation, Math.round(distance / 30 * 1800 / Math.PI) * tick / 50 || 0);
    }
  }
});

test('rolling recipe rejects invalid members, bounds and timing', () => {
  const good = { parts: ['body', 'wheel'], wheels: ['wheel'], distance: 100, radius: 30, startTick: 0, duration: 50 };
  for (const invalid of [{ radius: 0 }, { distance: Infinity }, { wheels: ['missing'] }, { parts: ['body', 'body'] },
    { startTick: 8999, duration: 2 }, { parts: ['not a slug'] }, { wheels: [] }]) {
    assert.throws(() => rollingWheelEvents({ ...good, ...invalid }), RangeError);
  }
  const nearTurn = rollingWheelEvents({ ...good, distance: 628, radius: 100 }).find((event) => event.property === 2);
  assert.ok(Math.abs(nearTurn.to - 3600) <= 2); // 628 / 100 is within 0.004 radians of 2 pi.
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP8z8Dwn4GBgQEADQUCAOAHawIAAAAASUVORK5CYII=', 'base64');
const credit = { id: 'art', alt: 'Red pixels', provenance: 'Original test fixture', rights: 'Created for this test' };
const crc32 = zlib.crc32 ?? ((bytes) => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
});
function chunk(type, data) {
  const name = Buffer.from(type), out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length); name.copy(out, 4); data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([name, data])), data.length + 8); return out;
}
function fixture(width, height, raw, extra = []) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([png.subarray(0, 8), chunk('IHDR', header), ...extra, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
test('PNG import verifies bounded bytes and produces the existing asset descriptor', () => {
  const result = importRasterPng(png, credit);
  assert.deepEqual(result.asset, { id: 'art', kind: 1, sha256: createHash('sha256').update(png).digest('hex'), sizeBytes: png.length,
    mime: 'image/png', width: 2, height: 1, durationTicks: 0, alt: 'Red pixels' });
  assert.equal(result.provenance.reviewStatus, 'not reviewed');
  assert.deepEqual(result.bytes, png);
  const withMetadata = fixture(1, 1, Buffer.alloc(5), [chunk('tEXt', Buffer.from('secret'))]);
  const clean = importRasterPng(withMetadata, credit);
  assert.equal(clean.bytes.includes(Buffer.from('secret')), false);
  assert.notEqual(clean.provenance.originalSha256, clean.asset.sha256);
});
test('PNG import rejects missing rights, malformed data, bombs and animated input', () => {
  assert.throws(() => importRasterPng(png, { ...credit, rights: '' }), /rights/);
  assert.throws(() => importRasterPng(Buffer.alloc(5_000_001), credit), /oversized/);
  assert.throws(() => importRasterPng(png.subarray(0, -2), credit), /truncated/);
  const corrupt = Buffer.from(png); corrupt[50] ^= 1;
  assert.throws(() => importRasterPng(corrupt, credit), /checksum/);
  assert.throws(() => importRasterPng(fixture(16385, 1, Buffer.alloc(1)), credit), /dimensions/);
  assert.throws(() => importRasterPng(fixture(1, 1, Buffer.alloc(200)), credit), /oversized/);
  assert.throws(() => importRasterPng(fixture(1, 1, Buffer.from([5, 0, 0, 0, 0])), credit), /filter/);
  assert.throws(() => importRasterPng(fixture(1, 1, Buffer.alloc(5), [chunk('acTL', Buffer.alloc(8))]), credit), /animated/);
  assert.throws(() => importRasterPng(fixture(1, 1, Buffer.alloc(5), [chunk('tRNS', Buffer.alloc(6))]), credit), /transparent/);
  assert.throws(() => importRasterPng(fixture(1, 1, Buffer.alloc(5), [chunk('ABCD', Buffer.alloc(0))]), credit), /critical/);
  const trailingStream = Buffer.concat([png.subarray(0, 8), png.subarray(8, 33),
    chunk('IDAT', Buffer.concat([zlib.deflateSync(Buffer.alloc(9)), Buffer.from([0])])), chunk('IEND', Buffer.alloc(0))]);
  assert.throws(() => importRasterPng(trailingStream, credit), /trailing compressed/);
  assert.throws(() => importRasterPng(Buffer.from('<svg><script/></svg>'), credit), /invalid|PNG/);
});

test('ideal 1D collision conserves momentum and compiles to deterministic native motion', () => {
  const base = { left: 'a', right: 'b', leftMm: 0, rightMm: 1200, leftRadiusMm: 100, rightRadiusMm: 100,
    leftMassKg: 1, rightMassKg: 1, leftVelocityMmPerSec: 1000, rightVelocityMmPerSec: 0,
    restitutionMilli: 1000, unitsPerMeter: 1000, durationTicks: 20 };
  const elastic = collision1dEvents(base);
  assert.equal(elastic.contactTick, 10); assert.equal(elastic.leftAfterMmPerSec, 0); assert.equal(elastic.rightAfterMmPerSec, 1000);
  const sticky = collision1dEvents({ ...base, restitutionMilli: 0 });
  assert.equal(sticky.leftAfterMmPerSec, 500); assert.equal(sticky.rightAfterMmPerSec, 500);
  assert.equal(sticky.leftAfterMmPerSec + sticky.rightAfterMmPerSec, 1000);
  assert.ok(sticky.leftAfterMmPerSec ** 2 + sticky.rightAfterMmPerSec ** 2 < 1000 ** 2);
  const unequal = collision1dEvents({ ...base, rightMm: 2200, leftVelocityMmPerSec: 4000, rightMassKg: 3, restitutionMilli: 500 });
  assert.equal(unequal.contactTick, 5);
  assert.equal(unequal.leftAfterMmPerSec, -500); assert.equal(unequal.rightAfterMmPerSec, 1500);
  assert.equal(unequal.leftAfterMmPerSec + 3 * unequal.rightAfterMmPerSec, 4000);
  assert.equal(unequal.rightAfterMmPerSec - unequal.leftAfterMmPerSec, 2000);
  assert.ok(unequal.leftAfterMmPerSec ** 2 + 3 * unequal.rightAfterMmPerSec ** 2 < 4000 ** 2);
  assert.equal(collision1dEvents({ ...base, leftVelocityMmPerSec: 0 }).contactTick, null);
  const source = { schemaVersion: 1, metadata: { lessonId: 'collision-test', revision: 1, title: 'Collision', locale: 'en', classLevel: 9,
    subject: 'Science', chapter: 'Motion', division: 'A', objectives: [], sourceRefs: ['ideal 1D conservation model'], layout: 0 },
  main: ['s'], scenes: [{ id: 's', title: 'Contact', durationTicks: 30, events: [
    { tick: 0, op: 'ADD', id: 'a', kind: 'circle', geom: [0, 100, 100] },
    { tick: 0, op: 'ADD', id: 'b', kind: 'circle', geom: [1200, 100, 100] }, ...elastic.events,
  ] }] };
  const result = compile(JSON.stringify(source)); assert.ok(result.lesson, JSON.stringify(result.diagnostics));
  for (const [tick, expected] of [[0, [0, 0]], [5, [500, 0]], [10, [1000, 0]], [15, [1000, 500]], [5, [500, 0]]]) {
    const state = stateAtTick(result.lesson, 1, tick);
    assert.deepEqual([1, 2].map((id) => sampleObject(state, state.objects.get(id), tick).motion.translate[0]), expected);
  }
  assert.throws(() => collision1dEvents({ ...base, rightMm: 1250 }), /tick/);
  assert.throws(() => collision1dEvents({ ...base, rightMm: 200 }), /separation/);
  assert.throws(() => collision1dEvents({ ...base, leftMassKg: 0 }), /leftMass/);
  assert.throws(() => collision1dEvents({ ...base, restitutionMilli: 1001 }), /restitution/);
});
