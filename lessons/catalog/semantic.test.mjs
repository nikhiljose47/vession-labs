// High-level tests for the semantic catalog, asset import and CLI (A04). Needs `npm run build`.
//   node --test lessons/catalog/semantic.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { OBJECTS, describe, instantiateObject, listObjects, lookup } from './semantic.mjs';
import { importAsset, instantiateAsset, searchAssets } from './asset-store.mjs';
import { main } from '../../tools/build/dist/main.js';

const dir = mkdtempSync(join(tmpdir(), 'vession-a04-'));
const store = join(dir, 'store');
after(() => rmSync(dir, { recursive: true, force: true }));
const file = (name, data) => { const path = join(dir, name); writeFileSync(path, data); return path; };

async function validates(events, assets = []) {
  const path = file('lesson.json', JSON.stringify({
    schemaVersion: 1,
    metadata: { lessonId: 't', revision: 1, title: 't', locale: 'en-IN', classLevel: 9, subject: 's', chapter: 'c', division: 'A', objectives: ['o'], sourceRefs: ['r'], layout: 0 },
    main: ['s1'], scenes: [{ id: 's1', title: 't', durationTicks: 10, view: [700, 420], events }],
    questions: [], assets, simulations: [], narration: [],
  }));
  let output = '';
  const code = await main(['validate', path], { out: (t) => { output += t; }, err: (t) => { output += t; } });
  assert.equal(code, 0, output);
}

test('every object instantiates into a valid lesson with stable part paths', async () => {
  for (const { id } of OBJECTS) {
    const a = instantiateObject(id, { prefix: 'a-' });
    const b = instantiateObject(id, { prefix: 'b-', params: { scale: 0.5 } });
    assert.deepEqual(a.parts.map((p) => p.path), b.parts.map((p) => p.path), id);
    assert.ok(a.events.length > 0 && describe(id).parts.length === a.events.length, id);
    await validates([...a.events, ...b.events]);
  }
});

test('lookup, filtering and bounded parameters', async () => {
  assert.equal(lookup('automobile').id, 'car-side');
  assert.equal(lookup('nothing'), undefined);
  assert.ok(listObjects({ category: 'vehicles' }).length === 2);
  for (const params of [{ wheelRadius: 99 }, { wheelRadius: 30.5 }, { colour: 1 }, { scale: Number.NaN }]) {
    assert.throws(() => instantiateObject('car', { params }), RangeError);
  }
  for (const [id, params] of [['car', { wheelRadius: 24 }], ['piston', { crankRadius: 60, rodLength: 110, crankAngleDeg: 270 }], ['fan', { blades: 12 }]]) {
    await validates(instantiateObject(id, { params }).events);
  }
});

test('piston wrist pin stays one rod length from the crank pin', () => {
  for (const crankAngleDeg of [0, 90, 180, 300]) {
    const { ports } = instantiateObject('piston', { params: { crankAngleDeg } });
    const length = Math.hypot(ports.crankPin[0] - ports.wristPin[0], ports.crankPin[1] - ports.wristPin[1]);
    assert.ok(Math.abs(length - 140) <= 1.5, `${crankAngleDeg}: ${length}`);
  }
});

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const png = () => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.alloc(7))), chunk('IEND', Buffer.alloc(0))]);
};
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8"/></svg>';
const rights = { alt: 'sample', source: 'made for this test', licence: 'CC0-1.0', store };

test('SVG, PNG and GLB import, deduplicate and place as valid lesson data', async () => {
  const inputs = [['svg', file('a.svg', SVG)], ['png', file('a.png', png())],
    ['glb', fileURLToPath(new URL('../../assets/models/piston-rod.glb', import.meta.url))]];
  for (const [kind, path] of inputs) {
    const first = await importAsset({ ...rights, kind, path, id: `x-${kind}` });
    assert.ok(first.ok, first.reason);
    assert.equal(first.asset.distributable, true);
    assert.ok(!JSON.stringify(first.asset).includes(dir.slice(3)), 'no local path in the record');
    const again = await importAsset({ ...rights, kind: 'external', path, id: `y-${kind}` });
    assert.equal(again.deduplicated, true);
    assert.equal(again.asset.id, `x-${kind}`);
    const placed = instantiateAsset(`x-${kind}`, { store });
    await validates(placed.events, placed.assets);
  }
  assert.equal(searchAssets({ store }).length, 3);
  assert.equal(searchAssets({ store, kind: 'image' }).length, 1);
});

test('unknown rights are not distributable; unsafe input is refused with alternatives', async () => {
  const unknown = await importAsset({ store, kind: 'svg', path: file('b.svg', SVG.replace('8"', '7"')), id: 'unknown', alt: 'x' });
  assert.equal(unknown.asset.distributable, false);
  assert.equal(unknown.asset.rightsStatus, 'unknown');
  const refused = [
    { kind: 'svg', path: file('c.svg', '<svg><script>1</script></svg>') },
    { kind: 'png', path: file('c.png', 'not a png') },
    { kind: 'glb', path: file('c.glb', 'not a model') },
    { kind: 'external', path: file('c.blend', 'x') },
    { kind: 'png', path: file('d.png', png()), source: 'C:\\Users\\someone\\d.png' },
    { kind: 'png', path: join(dir, 'missing.png') },
  ];
  for (const input of refused) {
    const result = await importAsset({ store, alt: 'x', id: 'bad', ...input });
    assert.equal(result.ok, false, input.path);
    assert.ok(result.alternatives.length > 0);
    assert.ok(!result.reason.includes(dir), result.reason);
  }
});

test('CLI lists and instantiates, and fails cleanly', () => {
  const cli = fileURLToPath(new URL('./objects.mjs', import.meta.url));
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' }));
  assert.equal(run('list').length, OBJECTS.length);
  assert.equal(run('show', 'car').id, 'car-side');
  assert.equal(run('instantiate', 'car', '--set', 'wheelRadius=32').params.wheelRadius, 32);
  assert.throws(() => execFileSync(process.execPath, [cli, 'show', 'nothing'], { stdio: 'pipe' }));
});
