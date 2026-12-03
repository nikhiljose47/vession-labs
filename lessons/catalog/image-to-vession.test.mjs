import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { compile } from '../../packages/authoring/dist/index.js';
import { convertImage, importIntoLesson } from './image-to-vession.mjs';

/** A white RGB PNG; `ink(x, y)` marks black pixels. */
function png(ink, rgb = () => [0, 0, 0], W = 400, H = 250) {
  const rows = Buffer.alloc((W * 3 + 1) * H, 255);
  for (let y = 0; y < H; y++) {
    rows[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++) if (ink(x, y)) Buffer.from(rgb(x, y)).copy(rows, y * (W * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length); tail.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const box = (x, y) => x >= 30 && x <= 150 && y >= 40 && y <= 160 && (x < 33 || x > 147 || y < 43 || y > 157);
const ring = (x, y) => Math.abs(Math.hypot(x - 280, y - 100) - 60) <= 1.5;
const drawing = png((x, y) => box(x, y) || ring(x, y) || (x >= 200 && x < 206 && y >= 200 && y < 207));
const compiles = (lesson) => {
  const out = compile(JSON.stringify(lesson));
  assert.ok(out.bytes, JSON.stringify(out.diagnostics));
};
const kinds = (lesson) => lesson.scenes.at(-1).events.filter((e) => e.op === 'ADD').map((e) => e.kind);

test('hybrid: shapes are recovered, small marks stay as picture, original is kept hidden', async () => {
  const { lesson, result, files } = await convertImage(drawing, { alt: 'a square and a circle' });
  assert.equal(result.applied, 'hybrid');
  assert.deepEqual(result.candidates.map((c) => c.kind).sort(), ['circle', 'rect']);
  assert.equal(result.residualRaster, true);
  assert.equal(files.size, 2);
  assert.ok(lesson.scenes[0].events.some((e) => e.op === 'SET_VISIBLE' && e.id === 'reference' && e.visible === false));
  compiles(lesson);
});

test('faithful, colour fallback and manual labels', async () => {
  const faithful = await convertImage(drawing, { alt: 'x', mode: 'faithful' });
  assert.deepEqual(kinds(faithful.lesson), ['image']);
  compiles(faithful.lesson);
  const colour = await convertImage(png((x) => x < 200, () => [220, 30, 30]), { alt: 'x' });
  assert.equal(colour.result.applied, 'faithful');
  const labelled = await convertImage(drawing, { alt: 'x', texts: [{ text: 'Side a', box: [40, 170, 60, 20] }] });
  assert.ok(kinds(labelled.lesson).includes('diagramText'));
  assert.deepEqual(labelled.result.hints.recognizedLabels, ['Side a']);
  compiles(labelled.lesson);
});

test('import appends scenes without changing the target or duplicating assets', async () => {
  const { lesson } = await convertImage(drawing, { alt: 'x' });
  const before = JSON.stringify(lesson);
  const twice = importIntoLesson(importIntoLesson(lesson, lesson), lesson);
  assert.equal(JSON.stringify(lesson), before);
  assert.deepEqual(twice.main, ['imported', 'imported-1', 'imported-2']);
  assert.equal(twice.assets.length, lesson.assets.length);
  compiles(twice);
});

test('bad input is refused', async () => {
  await assert.rejects(convertImage(Buffer.alloc(100), { alt: 'x' }), /only PNG and JPEG/);
  await assert.rejects(convertImage(drawing, {}), /alt text/);
  await assert.rejects(convertImage(Buffer.from([0xff, 0xd8, ...Buffer.alloc(60)]), { alt: 'x' }), /JPEG/);
  await assert.rejects(convertImage(drawing, { alt: 'x', threshold: 999 }), /threshold/);
});
