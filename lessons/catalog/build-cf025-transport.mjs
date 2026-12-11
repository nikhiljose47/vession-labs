// CF02.5 F025H demos: a train leaving a station into a curve, and a light aircraft that taxies, takes off, banks and lands.
// Illustrative kinematics. Also writes the workshop take over the clean floor (F025F).
//   npm run build && node lessons/catalog/build-cf025-assets.mjs && node lessons/catalog/build-cf025-transport.mjs
//   sh lessons/catalog/export-cf025-transport.sh
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { roadPoint } from '../../tools/assets/road-path.mjs';
import { arcPath, flightTracks, hillHeight, speedProfile, stationTrack, trainTracks } from './transport-motion.mjs';
import { driveTracks, pathByDistance } from './vehicle-motion.mjs';

const OUT = 'local/cf025t';
await mkdir(`${OUT}/demos`, { recursive: true });
const parts = JSON.parse(await readFile(`${OUT}/parts.json`, 'utf8'));
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = 0) => [...um(p), 0, Math.round(turn * 10), 0, 1000, 1000, 1000];

function world() {
  const assets = [], events = [], index = new Map();
  const asset = (part, alt) => {
    if (!index.has(part.sha256)) {
      assets.push({ id: `a${assets.length + 1}`, kind: 3, sha256: part.sha256, sizeBytes: part.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt });
      index.set(part.sha256, assets.length);
    }
    return index.get(part.sha256);
  };
  const object = (id, generator, params, at, parent = null, turn = 0, version = 1) =>
    events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version, params, parent, transform: place(at, turn) });
  const group = (id, at, parent, turn) => object(id, 'GROUP', [], at, parent, turn);
  const model = (id, part, at, parent, alt) => object(id, 'MODEL', [asset(part, alt), um([part.fit])[0], part.triangles], at, parent, 0, 2);
  return { assets, events, group, model };
}

/** One 30 fps scene written straight to the authoring format: the follow cameras are tracks, so no shot composer. */
async function write(name, w, durationTicks, credit) {
  const events = [...w.events,
    { tick: 0, op: 'ADD', id: 'credit', kind: 'diagramText', layer: 5, geom: [24, 700, `${credit} · illustrative motion`, 0], style: { fontSize: [1, 16] } },
    { tick: 0, op: 'REVEAL', id: 'credit', mode: 2, duration: 0 }].sort((a, b) => a.tick - b.tick);
  const lesson = {
    schemaVersion: 1,
    metadata: {
      lessonId: `cf025-${name}`, revision: 1, title: `CF02.5 ${name} motion`, locale: 'en-IN', classLevel: 9, subject: 'Science', chapter: 'Motion', division: 'A',
      objectives: ['See how the position, heading and wheel turn of a moving machine follow its path and speed'],
      sourceRefs: [credit, 'Illustrative demonstration; no textbook source; subject review pending.'], layout: 0,
    },
    main: ['story'], scenes: [{ id: 'story', title: name, durationTicks, view: [1280, 720], events }],
    questions: [], assets: w.assets, simulations: [], narration: [],
  };
  await writeFile(`${OUT}/demos/${name}.json`, JSON.stringify(lesson));
}
const sky = { tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'DAYLIGHT', settings: [950, 0] };
/** Follow `target` from a direction given relative to a fixed compass heading. */
const follow = (target, tick, duration, [x, y, z], distance, fov, height) => {
  const longest = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  return { tick, op: 'SPATIAL_TRACK', id: target, track: 'CAMERA_FOCUS', duration,
    params: [0, um([height])[0], 0, ...[x, y, z].map((v) => Math.round((v / longest) * 1000)), um([distance])[0], Math.round(fov * 10), 1] };
};

// ---- the train: 3 vehicles, standing, accelerating into a 75 m curve, braking ----
{
  const w = world();
  const path = stationTrack();
  w.model('railway', parts.railway, parts.railway.centre, null, 'a curved railway with a station platform');
  const consist = [
    { name: 'loco', kind: 'loco', length: 17.86, spacing: 9.2 },
    { name: 'coach1', kind: 'coach', length: 20.04, spacing: 13.2 },
    { name: 'coach2', kind: 'coach', length: 20.04, spacing: 13.2 },
  ];
  const cars = consist.map((c) => ({ body: c.name, bogies: [`${c.name}-bf`, `${c.name}-br`], spins: [[`${c.name}-w1`, `${c.name}-w2`], [`${c.name}-w3`, `${c.name}-w4`]], length: c.length, spacing: c.spacing }));
  const moved = trainTracks({
    cars, path, profile: speedProfile([[0, 0], [2, 0], [10, 8], [15, 8], [20, 2]]), startMetres: 62, coupling: 0.7,
    wheelRadius: 0.49, railHeight: 0.4, endTick: 200,
  });
  consist.forEach((c, i) => {
    const p = parts.vehicles[c.kind], car = cars[i], start = (id) => moved.initial[id];
    w.group(car.body, start(car.body).position, null, start(car.body).headingDegrees);
    w.model(`${c.name}-body`, p.body, p.body.centre, car.body, c.kind === 'loco' ? 'an electric locomotive (vinish.dev, CC BY 4.0)' : 'a passenger coach (vinish.dev, CC BY 4.0)');
    [['bogieFront', 'front'], ['bogieRear', 'rear']].forEach(([frame, end], b) => {
      const id = car.bogies[b], origin = [0, 0, p[frame].centre[2]];
      w.group(id, start(id).position, null, start(id).headingDegrees);
      w.model(`${id}-frame`, p[frame], p[frame].centre.map((v, k) => v - origin[k]), id, 'a bogie');
      car.spins[b].forEach((spin, n) => {
        const wheels = p[`${end}${n + 1}`];
        w.group(spin, wheels.centre.map((v, k) => v - origin[k]), id);
        w.model(`${spin}-m`, wheels, [0, 0, 0], spin, 'a wheelset');
      });
    });
  });
  w.events.unshift({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um([14, 4, -20]), lookAt: um([0, 2, -45]), lens: 400 }, sky);
  w.events.push(...moved.events,
    follow('loco', 0, 1, [0.75, 0.2, 0.63], 26, 36, 2),     // front three-quarter at the platform
    follow('loco', 2, 68, [1, 0.28, 0.25], 28, 36, 2),      // departure from the side
    follow('coach1-bf', 90, 1, [-1, 0.12, 0.35], 8, 34, 0.8), // close on wheels and bogie, from the side away from the platform
    follow('coach1', 130, 1, [-0.55, 0.9, -0.45], 62, 42, 0)); // from above: the consist on the curve
  await write('train', w, 200, '"Electric Locomotive", "Passenger Coach", "Railway Track" by vinish.dev, CC BY 4.0, modified');
  console.log('train', JSON.stringify(moved.metrics));
}

// ---- the aircraft: taxi, take-off roll, climbing 180 degree turn, descent and landing ----
{
  const w = world();
  w.model('airfield', parts.airfield, parts.airfield.centre, null, 'an airfield with two runways');
  // Departure runway x = -120 heading +Z, a half circle of radius 120 about (0, 70), arrival x = +120 heading -Z.
  const straight = 252, turn = Math.PI * 120, total = straight * 2 + turn;
  const ease = (a, b, s) => { const t = Math.min(1, Math.max(0, (s - a) / (b - a))); return t * t * (3 - 2 * t); };
  const path = arcPath((u) => {
    const s = u * total;
    const y = 24 * (ease(150, 330, s) - ease(straight + turn - 90, straight + turn + 150, s));
    if (s < straight) return [-120, y, -182 + s];
    if (s < straight + turn) { const a = (s - straight) / 120; return [-120 * Math.cos(a), y, 70 + 120 * Math.sin(a)]; }
    return [120, y, 70 - (s - straight - turn)];
  });
  const moved = flightTracks({
    root: 'plane', pitch: 'plane-pitch', roll: 'plane-roll', spins: ['plane-wl', 'plane-wr', 'plane-wn'],
    path, profile: speedProfile([[0, 0], [1, 0], [4, 6], [7, 6], [13, 27], [30, 27], [38, 18], [44, 0]]),
    wheelRadius: 0.27, gearHeight: 0, endTick: 440,
  });
  // Object positions stop at 100 m, so the flight is shared equally between nested carriers.
  const carriers = ['plane-x', 'plane-y'];
  const share = (v) => v.map((c) => c / 2);
  const start = moved.initial;
  w.group(carriers[0], share(start.position), null);
  w.group(carriers[1], share(start.position), carriers[0]);
  const events = moved.events.flatMap((e) => (e.id === 'plane' && e.track === 'MOVE'
    ? carriers.map((id) => ({ ...e, id, params: e.params.map((c) => Math.round(c / 2)) })) : [e]));
  const pivot = [0, 0, -0.25], at = (c) => c.map((v, i) => v - pivot[i]);
  w.group('plane', [0, 0, 0], carriers[1], start.headingDegrees);
  w.group('plane-pitch', pivot, 'plane');
  w.group('plane-roll', [0, 0, 0], 'plane-pitch');
  const p = parts.vehicles.plane;
  w.model('plane-body', p.body, at(p.body.centre), 'plane-roll', 'a light aircraft (vinish.dev, CC BY 4.0)');
  w.model('plane-ng', p.noseGear, at(p.noseGear.centre), 'plane-roll', 'nose gear');
  for (const [id, part] of [['plane-wl', p.wheelL], ['plane-wr', p.wheelR], ['plane-wn', p.noseWheel], ['plane-prop', p.propeller]]) {
    w.group(id, at(part.centre), 'plane-roll');
    w.model(`${id}-m`, part, [0, 0, 0], id, 'a wheel or propeller');
  }
  // The propeller turns about the nose axis; 900 rpm reads as turning at 30 frames a second without strobing to a stop.
  events.push({ tick: 0, op: 'SPATIAL_TRACK', id: 'plane-prop', track: 'SPIN', duration: 440, params: [0, 0, 1000, 905_000] });
  w.events.unshift({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um([-99, 4, -174]), lookAt: um([-100, 2, -172]), lens: 400 }, sky);
  w.events.push(...events,
    follow('plane', 0, 1, [0.8, 0.22, 0.55], 15, 38, 1.2),    // taxi, front quarter
    follow('plane', 70, 1, [1, 0.12, -0.1], 18, 38, 1.2),     // roll and rotation from the side
    follow('plane', 140, 1, [0.35, 0.3, -1], 22, 44, 1),      // climb from behind
    follow('plane', 200, 1, [0.1, 0.9, 1], 40, 44, 0),        // the banked turn
    follow('plane', 310, 1, [-1, 0.18, 0.3], 20, 40, 1.2));   // descent and landing
  await write('aircraft', w, 440, '"Light Plane" by vinish.dev, CC BY 4.0, modified');
  console.log('aircraft', JSON.stringify(moved.metrics));
}

// ---- the car: pull away up a crest, through an S bend, and brake to rest ----
{
  const w = world();
  w.model('road', parts.hillRoad, parts.hillRoad.centre, null, 'a curved road over a gentle hill');
  const car = parts.car.parts;
  const flat = pathByDistance(roadPoint, -75, -1.9);
  const path = (s) => { const p = flat(Math.max(0, s)); return { ...p, y: hillHeight(p.z) }; };
  const profile = speedProfile([[0, 0], [1, 0], [6, 13], [10, 13], [14, 0], [15, 0]]);
  const radius = (car.wheelRearL.max[1] - car.wheelRearL.min[1]) / 2;
  const wheelbase = car.wheelFrontL.centre[2] - car.wheelRearL.centre[2];
  const start = path(0);
  w.group('car', [start.x, start.y, start.z], null);
  w.group('grade', [0, 0, 0], 'car');
  w.group('chassis', [0, 0, 0], 'grade');
  for (const name of ['body', 'shell', 'axles']) w.model(name, { ...car[name], sizeBytes: car[name].bytes }, car[name].centre, 'chassis', 'a concept car (Eric Chadwick, CC BY 4.0)');
  const spins = [], steers = [];
  for (const name of ['wheelFrontL', 'wheelFrontR', 'wheelRearL', 'wheelRearR']) {
    w.group(`${name}-hub`, car[name].centre, 'grade');
    w.group(`${name}-spin`, [0, 0, 0], `${name}-hub`);
    w.model(name, { ...car[name], sizeBytes: car[name].bytes }, [0, 0, 0], `${name}-spin`, 'a wheel');
    spins.push(`${name}-spin`);
    if (name.includes('Front')) steers.push(`${name}-hub`);
  }
  w.events.unshift({ tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um([start.x - 7, 1.6, start.z + 5]), lookAt: um([start.x, 0.7, start.z]), lens: 360 }, sky);
  w.events.push(...driveTracks({ ids: { car: 'car', grade: 'grade', chassis: 'chassis', spins, steers }, path, profile, wheelRadius: radius, wheelbase, endTick: 150 }),
    follow('car', 0, 1, [-1, 0.18, 0.45], 7.5, 34, 0.7),   // pulling away
    follow('car', 40, 20, [-1, 0.14, 0], 9, 36, 0.7),      // beside it up the crest
    follow('car', 85, 20, [-0.5, 0.35, 1], 10, 36, 0.6),   // turning and braking, from ahead
    follow('car', 125, 20, [-1, 0.1, 0.1], 7, 34, 0.5));   // the nose settling
  await write('car', w, 150, '"Car Concept" by Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH, CC BY 4.0, modified; textures Poly Haven, CC0');
}

// ---- the workshop take, tall and wide, with the raised walls (composed by build-cf02-benchmark and build-cf02-story) ----
for (const aspect of ['9x16', '16x9']) await copyFile(`local/cf02/demos/workshop-${aspect}.json`, `${OUT}/demos/workshop-${aspect}.json`);
console.log('cf025 transport demos composed');
