// Builds the 30 s Vession Automotive Showcase into local/showcase (git-ignored): lesson source and hashed assets.
//   node tools/assets/prepare.mjs tools/assets/recipes/car-concept.json && node tools/assets/road.mjs
//   node lessons/catalog/build-automotive-showcase.mjs
//   npm run vession -- compile local/showcase/automotive-showcase.json --out local/showcase/automotive-showcase.ves
//   npm run video -- local/showcase/automotive-showcase.ves --preset final --renderer gpu --silent
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { roadPoint } from '../../tools/assets/road-path.mjs';
import { driveTracks, pathByDistance, speedProfile } from './vehicle-motion.mjs';

const UM = 1_000_000;
const um = (v) => Math.round(v * UM);
const um3 = (v) => v.map(um);
const OUT = 'local/showcase';
await mkdir(`${OUT}/assets`, { recursive: true });
const car = JSON.parse(await readFile('local/assets-prepared/car-concept/parts.json', 'utf8'));
const road = JSON.parse(await readFile('local/assets-prepared/road/parts.json', 'utf8'));

const assets = [];
const position = {};
async function addAsset(id, folder, part, kind, mime, extra = {}) {
  await copyFile(`local/assets-prepared/${folder}/${part.file}`, `${OUT}/assets/${part.sha256}`);
  assets.push({ id, kind, sha256: part.sha256, sizeBytes: part.bytes, mime, width: 0, height: 0, durationTicks: 0, alt: null, ...extra });
  position[id] = assets.length;
}
for (const [name, part] of Object.entries(car.parts)) await addAsset(name, 'car-concept', part, 3, 'model/gltf-binary');
await addAsset('road', 'road', road.parts.road, 3, 'model/gltf-binary');
await addAsset('sky', 'road', road.sky, 1, 'image/jpeg', { width: road.sky.width, height: road.sky.height, alt: 'Open sky over a rural road' });

const events = [];
const object = (id, generator, params, parent = null, at = [0, 0, 0], rotate = [0, 0, 0], version = 1) =>
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: [...um3(at), ...rotate.map((d) => Math.round(d * 10)), 1000, 1000, 1000] });
const model = (id, name, part, parent, at) => object(id, 'MODEL', [position[name], um(part.fit), part.triangles], parent, at, [0, 0, 0], 2);
const paint = (id, preset, rgb, finish) => events.push({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish });

events.push({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um3([8, 3, -70]), lookAt: um3([-2, 0.6, -80]), lens: 360 });
events.push({ tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'DAYLIGHT', sky: 'sky', settings: [920, 0] });
model('road', 'road', road.parts.road, null, road.parts.road.centre);

const RADIUS = car.parts.wheelRearL.max[1] / 2 - car.parts.wheelRearL.min[1] / 2;
const wheelbase = car.parts.wheelFrontL.centre[2] - car.parts.wheelRearL.centre[2];
const path = pathByDistance(roadPoint, -80, -1.9);
const start = path(0);
object('car', 'GROUP', [], null, [start.x, 0, start.z]);
object('chassis', 'GROUP', [], 'car');
model('body', 'body', car.parts.body, 'chassis', car.parts.body.centre);
model('shell', 'shell', car.parts.shell, 'chassis', car.parts.shell.centre);
model('engine', 'engine', car.parts.engine, 'chassis', car.parts.engine.centre);
model('axles', 'axles', car.parts.axles, 'chassis', car.parts.axles.centre);
const spins = [], steers = [];
for (const name of ['wheelFrontL', 'wheelFrontR', 'wheelRearL', 'wheelRearR']) {
  const part = car.parts[name];
  object(`${name}-hub`, 'GROUP', [], 'car', part.centre);
  object(`${name}-spin`, 'GROUP', [], `${name}-hub`);
  model(name, name, part, `${name}-spin`, [0, 0, 0]);
  spins.push(`${name}-spin`);
  if (name.includes('Front')) steers.push(`${name}-hub`);
}

// Illustrative drivetrain inside the body, hidden until the cutaway.
const drivetrain = [];
const schematic = (id, generator, params, at, rotate, preset, rgb, finish) => {
  object(id, generator, params, 'chassis', at, rotate);
  paint(id, preset, rgb, finish);
  drivetrain.push(id);
};
schematic('motor', 'BOX', um3([0.7, 0.34, 0.55]), [0, 0.52, -1.15], [0, 0, 0], 'METAL', 0xd2691e, [350, 700, 1000]);
schematic('shaft', 'CYLINDER', [um(0.05), um(2.5), 20], [0, 0.36, 0.1], [90, 0, 0], 'METAL', 0x2f7de1, [250, 900, 1000]);
schematic('differential', 'SPHERE', [um(0.17), 24], [0, 0.38, -1.3], [0, 0, 0], 'METAL', 0x2f9e5b, [350, 700, 1000]);
schematic('gearbox', 'CYLINDER', [um(0.19), um(0.5), 24], [0, 0.4, 1.15], [90, 0, 0], 'METAL', 0x8a5cc2, [350, 700, 1000]);
for (const [i, [x, z]] of [[0.72, 1.49], [-0.72, 1.49], [0.72, -1.31], [-0.72, -1.31]].entries()) {
  // HELIX: [radius, pitch, turns x1000, wire radius, segments]
  schematic(`spring-${i}`, 'HELIX', [um(0.11), um(0.08), 4500, um(0.022), 90], [x, 0.62, z], [0, 0, 0], 'PAINT', 0xe8b400, [300, 300, 1000]);
}
for (const id of drivetrain) events.push({ tick: 0, op: 'SPATIAL_TRACK', id, track: 'HIDE', duration: 0, params: [] });
for (const id of drivetrain) {
  events.push({ tick: 153, op: 'SPATIAL_TRACK', id, track: 'SHOW', duration: 0, params: [] });
  events.push({ tick: 197, op: 'SPATIAL_TRACK', id, track: 'HIDE', duration: 0, params: [] });
}

// 0-5 s standing, 5-10 s accelerate, 10-20 s ease off through the S bend, 21-25 s brake to rest.
const profile = speedProfile([[0, 0], [5, 0], [10, 14], [15, 9], [17, 6], [21, 6], [25, 0]]);
events.push(...driveTracks({ ids: { car: 'car', chassis: 'chassis', spins, steers }, path, profile, wheelRadius: RADIUS, wheelbase, endTick: 250 }));

// Cameras. A focus direction is in the world, so it is turned by the car's heading at the time of the shot.
const look = (tick, duration, [right, up, ahead], distance, fov, height = 0.65) => {
  const { heading } = path(profile.distance((tick + duration) / 10));
  const dir = [Math.cos(heading) * right + Math.sin(heading) * ahead, up, -Math.sin(heading) * right + Math.cos(heading) * ahead];
  const longest = Math.max(...dir.map(Math.abs));
  events.push({ tick, op: 'SPATIAL_TRACK', id: 'car', track: 'CAMERA_FOCUS', duration,
    params: [0, um(height), 0, ...dir.map((v) => Math.round((v / longest) * 1000)), um(distance), Math.round(fov * 10), 1] });
};
look(0, 1, [-0.55, 0.12, 0.83], 7.2, 32);      // reveal: low front three-quarter
look(2, 46, [-1, 0.2, 0.28], 6.6, 32);         // glide round to the flank
look(50, 20, [-0.35, 0.28, -0.92], 8.5, 40);   // rear follow while accelerating
look(100, 18, [-1, 0.14, 0.05], 7.5, 36);      // side tracking
look(150, 15, [-0.8, 0.75, 0.15], 6.2, 36, 0.5); // mechanical cutaway
look(172, 25, [-0.5, 0.95, -0.55], 6.4, 36, 0.5);
look(200, 14, [-0.25, 0.18, 0.95], 8, 34);     // braking, seen from the front
look(226, 22, [-0.2, 1, -0.35], 17, 42, 0);    // aerial

// The cutaway lifts off the outer shell: clipping a large textured model is too heavy to draw reliably.
events.push({ tick: 156, op: 'SPATIAL_TRACK', id: 'shell', track: 'HIDE', duration: 0, params: [] });
events.push({ tick: 197, op: 'SPATIAL_TRACK', id: 'shell', track: 'SHOW', duration: 0, params: [] });
for (const [id, text] of [['motor', 'Motor (illustrative)'], ['shaft', 'Drive shaft'], ['differential', 'Differential'], ['spring-0', 'Suspension spring']]) {
  events.push({ tick: 162, op: 'SPATIAL_LABEL', id, text, duration: 30 });
}

// Illustrative particles; none of them is a fluid or tyre simulation.
let emitter = 0;
const emit = (tick, particle, duration, [rate, life, max, spread, gravity], offset, velocity, [s0, s1, a0, a1, rgb]) => events.push({
  tick, op: 'SPATIAL_EMIT', emitter: ++emitter, particle, follow: 'car', duration, seed: 1000 + emitter,
  motion: [rate, life, max, spread, um(gravity)], offset: um3(offset), velocity: um3(velocity), appearance: [um(s0), um(s1), a0, a1, rgb],
});
emit(10, 'EXHAUST', 130, [2500, 14, 40, 200, -0.2], [-0.45, 0.32, -2.0], [0, 0.15, -1.2], [0.08, 0.5, 260, 0, 0xb9c0c7]);
for (const x of [0.98, -0.98]) {
  emit(52, 'DUST', 38, [3500, 18, 90, 650, 0.4], [x, 0.08, -1.55], [0, 0.9, -2], [0.2, 1.3, 380, 0, 0xb9a78a]);
  emit(212, 'SMOKE', 34, [3500, 16, 80, 600, -0.3], [x, 0.08, -1.45], [0, 0.4, -0.8], [0.18, 1.1, 330, 0, 0xd9dcdf]);
}
emit(102, 'AIRFLOW', 44, [6000, 8, 60, 20, 0], [0, 1.35, 3.4], [0, -0.1, -9], [0.07, 0.05, 700, 0, 0x2f9bff]);
events.sort((a, b) => a.tick - b.tick);

// 25-30 s: the white teaching board, with the same numbers the motion used.
const text = (id, tick, x, y, words, size) => [
  { tick, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [x, y, words, 0], style: { fontSize: [1, size] } },
  { tick, op: 'REVEAL', id, mode: 2, duration: 5 },
];
const brakeDistance = profile.distance(25) - profile.distance(21);
const board = [
  ...text('title', 0, 60, 70, 'What the car just did', 40),
  { tick: 4, op: 'ADD', id: 'axis-x', kind: 'line', geom: [80, 380, 520, 380], layer: 1, style: { width: 3 } },
  { tick: 4, op: 'ADD', id: 'axis-y', kind: 'line', geom: [80, 380, 80, 130], layer: 1, style: { width: 3 } },
  { tick: 8, op: 'ADD', id: 'graph', kind: 'path', layer: 2, geom: [[[0, 80, 380], [1, 164, 380], [1, 248, 142], [1, 332, 227], [1, 366, 278], [1, 433, 278], [1, 500, 380]]], style: { width: 4 } },
  { tick: 8, op: 'REVEAL', id: 'graph', mode: 0, duration: 16 },
  ...text('v', 6, 56, 118, 'speed (m/s)', 20),
  ...text('t', 6, 470, 412, 'time (s)', 20),
  ...text('peak', 20, 235, 128, '14', 20),
  ...text('a1', 24, 560, 160, 'Speed up: 14 m/s in 5 s', 24),
  ...text('a2', 26, 560, 195, 'a = 2.8 m/s²', 24),
  ...text('b1', 30, 560, 260, 'Brake: 6 m/s to rest in 4 s', 24),
  ...text('b2', 32, 560, 295, `a = -1.5 m/s², ${Math.round(brakeDistance)} m`, 24),
  ...text('w', 36, 60, 455, 'Wheel angle = distance / radius', 28),
  ...text('credit', 38, 60, 530, '"Car Concept" © 2024 Darmstadt Graphics Group GmbH, model and textures by Eric Chadwick, CC BY 4.0. Modified.', 15),
  ...text('credit2', 38, 60, 556, 'Road, grass and sky textures: Poly Haven, CC0. Illustrative motion, not a vehicle simulation.', 15),
];

const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'vession-automotive-showcase', revision: 1, title: 'Vession Automotive Showcase', locale: 'en-IN', classLevel: 9,
    subject: 'Science', chapter: 'Motion', division: 'A',
    objectives: ['Relate speed, acceleration and braking to the motion of a car and the turning of its wheels'],
    sourceRefs: [
      `${car.attribution.title} by ${car.attribution.creator}, ${car.attribution.copyright}, ${car.attribution.licence}. ${car.attribution.modifications}`,
      'Poly Haven asphalt_01, leafy_grass, rural_asphalt_road (CC0-1.0).',
      'Illustrative demonstration; no textbook source; subject review pending.',
    ],
    layout: 0,
  },
  main: ['drive', 'board'],
  scenes: [
    { id: 'drive', title: 'On the road', durationTicks: 250, view: [1280, 720], events },
    { id: 'board', title: 'The motion on paper', durationTicks: 50, view: [1000, 600], events: board.sort((a, b) => a.tick - b.tick) },
  ],
  questions: [], assets, simulations: [], narration: [],
};
await writeFile(`${OUT}/automotive-showcase.json`, JSON.stringify(lesson) + '\n');
await writeFile(`${OUT}/CREDITS.txt`, `${lesson.metadata.sourceRefs.join('\n')}\nLicence: ${car.attribution.licenceUrl}\n`);
console.log(`events ${events.length}, assets ${assets.length}, ${(assets.reduce((n, a) => n + a.sizeBytes, 0) / 1e6).toFixed(1)} MB, wheel radius ${RADIUS.toFixed(3)} m, travel ${profile.distance(25).toFixed(1)} m`);
