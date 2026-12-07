import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEMPLATES, instantiate } from '../../environments/templates.mjs';

const ids = new Set(Object.values(TEMPLATES).flatMap((t) => [...t.placements.map((p) => p[1]), t.lighting.sky]).concat('car-body', 'wheel'));
const manifest = (patch = {}) => ({ assets: [...ids].map((id) => ({ id, kind: id.startsWith('sky') ? 'sky' : 'model', sha256: 'a'.repeat(64), bytes: 10, mime: 'x', triangles: 12, size: [1, 2, 1], fit: 2, centre: [0, 1, 0], state: 'draft', ...patch })) });

test('every template instantiates with unique ids and valid asset positions', () => {
  for (const name of Object.keys(TEMPLATES)) {
    const built = instantiate(name, manifest());
    const objects = built.events.filter((e) => e.op === 'SPATIAL_OBJECT');
    assert.equal(new Set(objects.map((e) => e.id)).size, objects.length);
    for (const e of objects.filter((x) => x.generator === 'MODEL')) assert.ok(built.assets[e.params[0] - 1]);
  }
});

test('draft assets are not delivered publicly and quarantined assets never', () => {
  assert.throws(() => instantiate('room', manifest(), { publicOnly: true }), /only approved/);
  assert.throws(() => instantiate('room', manifest({ state: 'quarantined', quarantine: 'unknown licence' })), /quarantined/);
});
