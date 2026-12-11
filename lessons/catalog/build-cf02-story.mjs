// CF02 demonstrations, landscape and portrait, through the ordinary Production composer.
//   node lessons/catalog/build-cf02-benchmark.mjs && node lessons/catalog/build-cf02-pack.mjs maya room street
//   node lessons/catalog/build-cf02-story.mjs      -> local/cf02/demos/{room,street,workshop}-{16x9,9x16}.json
// then for each:  vession compile, and  npm run video -- <ves> --assets local/cf02/assets --surfaces local/cf02/<profile> --aspect <a>
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';

const local = (p) => fileURLToPath(new URL(`../../local/cf02/${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(p, 'utf8'));
await mkdir(local('demos'), { recursive: true });
const packed = await json(local('packed.json'));
const models = await json(local('models.json'));
const rig = await json(fileURLToPath(new URL('../../knowledge/characters/character-ubc-female-dressed.asset.json', import.meta.url)));
const rigBytes = await readFile(new URL(`../../${rig.file}`, import.meta.url));

// Two picture profiles: painted art shown as painted, and a daylight street under its own sky.
for (const [name, hdr, extra] of [['flat', 'surfaces/environment.hdr', { flat: true }], ['sky', 'assets-src/sky/sky.hdr', { sky: true, key: { direction: [0.45, 0.72, 0.52], intensity: 2.6, color: '#fff0d8', softness: 4, fill: 0.75 }, exposure: 0.9 }]]) {
  await mkdir(local(name), { recursive: true });
  await copyFile(local(hdr), local(`${name}/environment.hdr`));
  await writeFile(local(`${name}/surfaces.json`), JSON.stringify({ hdr: 'environment.hdr', surfaces: {}, ...extra }));
}

const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = [0, 0, 0]) => [...um(p), ...turn.map((d) => d * 10), 1000, 1000, 1000];
const asset = (id, a, alt) => ({ id, kind: 3, sha256: a.sha256, sizeBytes: a.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt });
const centre = (a) => a.min.map((v, i) => (v + a.max[i]) / 2);
const largest = (a) => Math.max(...a.max.map((v, i) => v - a.min[i]));
const object = (id, version, params, at, turn) => ({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'MODEL', version, params, parent: null, transform: place(at, turn) });
const scenery = (id, n, a) => object(id, 2, [n, um([largest(a)])[0], a.triangles], centre(a));
const track = (id, tick, name, duration, params) => ({ tick, op: 'SPATIAL_TRACK', id, track: name, duration, params });

/** The same shot for a tall frame: a little farther back with a taller lens, so the sides are not lost. */
const tall = (c) => {
  const f = (frame) => ({ ...frame, eye: frame.target.map((t, i) => +(t + (frame.eye[i] - t) * 1.12).toFixed(3)), fov: Math.min(80, +((2 * Math.atan(Math.tan((frame.fov * Math.PI) / 360) * 1.5) * 180) / Math.PI).toFixed(1)) });
  return { ...f(c), ...(c.to ? { to: f(c.to) } : {}) };
};

async function emit(name, production) {
  for (const aspect of ['16:9', '9:16']) {
    const p = structuredClone(production);
    p.id = `${production.id}-${aspect.replace(':', 'x')}`.slice(0, 40);
    p.output = { aspect };
    if (aspect === '9:16') for (const scene of p.scenes) for (const shot of scene.shots) shot.camera = tall(shot.tall ?? shot.camera);
    const made = composeProduction(p);
    if (!made.ok) { console.error(name, made.diagnostics); process.exit(1); }
    await writeFile(local(`demos/${name}-${aspect.replace(':', 'x')}.json`), JSON.stringify(made.lesson));
    await writeFile(local(`demos/${name}-${aspect.replace(':', 'x')}.production.json`), JSON.stringify(p, null, 1));
  }
}
const production = (id, title, assets, events, motion, shots, source) => ({
  production: 1, id, revision: 1, title, output: { aspect: '16:9' }, assets,
  facts: [{ text: 'Illustrative and fictional.', source }],
  worlds: [{ id: 'set', mode: '3d', events, motion }],
  scenes: [{ id: 'story', worldId: 'set', purpose: title, shots }],
});

// ---- the illustrated room: Maya looks for her notebook, finds it, picks it up ----
const maya = packed.maya;
await emit('room', production('cf02-room', 'Maya finds her notebook',
  [asset('room', packed.room, 'an illustrated study room'), asset('maya', maya, 'Maya, a student (VRoid sample, CC0)')],
  [scenery('room', 1, packed.room), object('maya', 3, [2, um([largest(maya)])[0], maya.triangles, maya.joints], centre(maya))],
  [track('maya', 0, 'CLIP', 120, [0, 1000, 0, 0])],
  [
    { id: 'enter', source: [0, 33], camera: { eye: [0.55, 1.5, 2.55], target: [0.35, 0.92, -0.5], fov: 40, to: { eye: [0.35, 1.48, 2.3], target: [0.2, 0.95, -0.5], fov: 39 } },
      // A tall frame sees over the walls unless it looks down.
      tall: { eye: [0.55, 2.3, 2.55], target: [0.35, 0.55, -0.5], fov: 40, to: { eye: [0.35, 2.25, 2.3], target: [0.2, 0.55, -0.5], fov: 39 } } },
    { id: 'search', source: [33, 58], camera: { eye: [-0.42, 1.42, 1.15], target: [0.02, 1.17, -0.43], fov: 32 } },
    { id: 'reach', source: [58, 87], camera: { eye: [-1.05, 1.42, 0.8], target: [-0.05, 0.92, -0.2], fov: 32, to: { eye: [-0.9, 1.36, 0.72], target: [-0.08, 0.92, -0.18], fov: 30 } } },
    { id: 'relief', source: [87, 120], camera: { eye: [0.3, 1.36, 1.2], target: [0.02, 1.12, -0.42], fov: 30, to: { eye: [0.16, 1.37, 0.72], target: [0.02, 1.2, -0.42], fov: 28 } } },
  ],
  'Fictional student and room; assets listed in docs/creator/cf02-assets.json'));

// ---- the fictional street: a car waits while someone crosses ----
const car = models.sedan_car, bike = models.road_motorcycle, height = rig.fitMetres ?? 1.8;
const move = (id, tick, duration, to) => track(id, tick, 'MOVE', duration, um(to));
const label = (shot, text) => ({ ...shot, text });
await emit('street', production('cf02-street', 'At the crossing',
  [
    asset('street', packed.street, 'a fictional city street'),
    asset('car', { sha256: car.sha256, sizeBytes: car.sizeBytes }, 'a generic car (Innerscene, CC0)'),
    asset('bike', { sha256: bike.sha256, sizeBytes: bike.sizeBytes }, 'a generic motorcycle (Innerscene, CC0)'),
    asset('walker', { sha256: rig.sha256, sizeBytes: rigBytes.length }, 'a pedestrian (Quaternius, CC0)'),
  ],
  [
    scenery('street', 1, packed.street),
    object('car', 2, [2, um([4.696])[0], car.triangles], [-1.75, 0.74, -23]),
    object('bike', 2, [3, um([2.124])[0], bike.triangles], [1.75, 0.683, 2]),
    object('walker', 3, [4, um([height])[0], rig.triangles, rig.joints], [-4.6, height / 2, -7.2], [0, 90, 0]),
  ],
  [
    move('bike', 0, 90, [1.75, 0.683, -21]),
    // The car slows in three steps and stops short of the crossing.
    move('car', 0, 40, [-1.75, 0.74, -16]), move('car', 40, 20, [-1.75, 0.74, -13]), move('car', 60, 20, [-1.75, 0.74, -11.4]),
    track('walker', 0, 'CLIP', 50, [0, 1000, 1, 0]),
    track('walker', 50, 'CLIP', 74, [1, 1000, 1, 0]), move('walker', 50, 74, [4.7, height / 2, -7.2]),
    track('walker', 124, 'CLIP', 56, [0, 1000, 1, 0]),
    move('car', 130, 50, [-1.75, 0.74, 1]),
  ],
  [
    label({ id: 'establish', source: [0, 55], camera: { eye: [2.9, 3.1, 5.5], target: [-0.6, 1.2, -9], fov: 44, to: { eye: [2.6, 2.6, 3.2], target: [-0.8, 1.1, -10], fov: 42 } } }, 'Illustrative reconstruction · fictional street'),
    label({ id: 'waits', source: [55, 95], camera: { eye: [3.3, 1.7, -2.6], target: [-1.6, 0.9, -9.5], fov: 40 } }, 'The car stops at the crossing'),
    label({ id: 'crosses', source: [95, 130], camera: { eye: [0.4, 1.45, -1.8], target: [2.4, 1.0, -7.3], fov: 42, to: { eye: [0.7, 1.4, -2.4], target: [3.2, 1.0, -7.3], fov: 40 } } }, 'A pedestrian crosses'),
    label({ id: 'above', source: [130, 180], camera: { eye: [5.6, 8.6, 1.5], target: [-0.5, 0.2, -8], fov: 44 } }, 'Seen from above: the car moves on'),
  ],
  'Fictional scene; no real event, place or person. Assets listed in docs/creator/cf02-assets.json'));

// ---- the workshop take in a tall frame ----
const workshop = await json(local('acting.production.json'));
workshop.id = 'cf02-workshop';
await emit('workshop', workshop);

for (const id of ['maya', 'room', 'street']) await copyFile(local(`assets/${packed[id].sha256}`), local(`demos/${id}.glb`));
await writeFile(local(`assets/${rig.sha256}`), rigBytes);
console.log('cf02 demos composed');
