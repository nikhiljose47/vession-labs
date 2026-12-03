#!/usr/bin/env node
// Hybrid scene demo (B01): a 3D gear drive with a glass back plate and a cut-open bearing housing, a flat 2D overlay
// (title, arrow, speed diagram, raster chart), an equation, an imported GLB model and authored camera moves.
// The raster image and the model are generated here, so there are no rights to clear.
//   npm run build && node lessons/catalog/build-hybrid-camera-demo.mjs
//   npm run vession -- compile local/lessons/hybrid-camera-demo.json --out local/audio/export/hybrid-camera/lesson.ves --manifest local/audio/export/hybrid-camera/manifest.json
//   npm run demo, then open localhost:4173/?bundle=hybrid-camera
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { cameraFocus, cameraMove, cutaway, labelPart, orbitTrack, pinLabel, spinTrack, viewCamera } from '../../packages/authoring/dist/index.js';

const um = (m) => Math.round(m * 1e6);
const object = (id, generator, params, at, rotate = [0, 0, 0], parent = null) => ({
  tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, parent,
  transform: [um(at[0]), um(at[1]), um(at[2]), ...rotate.map((d) => d * 10), 1000, 1000, 1000],
});
const material = (id, preset, rgb, opacity = 1000) => ({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish: [350, preset === 'METAL' ? 900 : 100, opacity] });
const style = (color, extra = {}) => ({ color, ...extra });

// Pitch radius = module x teeth / 2 = 0.9 m and 0.45 m, so the centres are 1.35 m apart.
/** A 220x150 chart as a PNG: teeth (24, 12) against turns per minute (5, 10). */
function chartPng(w = 220, h = 150) {
  const raw = Buffer.alloc((w * 3 + 1) * h, 255);
  const fill = (x0, y0, x1, y1, rgb) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3); };
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  fill(20, 130, 205, 133, [0, 0, 0]); fill(20, 15, 23, 133, [0, 0, 0]);
  fill(50, 80, 95, 130, [47, 111, 176]); fill(130, 30, 175, 130, [213, 101, 14]);
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** An eight-triangle pointer (octahedron) as a minimal GLB with one coloured material. */
function pointerGlb() {
  const x = [0.6, 0, 0], y = [0, 1, 0], z = [0, 0, 0.6], neg = (v) => v.map((c) => -c || 0);
  const faces = [[x, y, z], [z, y, neg(x)], [neg(x), y, neg(z)], [neg(z), y, x], [z, neg(y), x], [neg(x), neg(y), z], [neg(z), neg(y), neg(x)], [x, neg(y), neg(z)]];
  const bin = Buffer.from(new Float32Array(faces.flat(2)).buffer);
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.05, 0.45, 0.25, 1], metallicFactor: 0.4, roughnessFactor: 0.35 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-0.6, -1, -0.6], max: [0.6, 1, 0.6] }],
    bufferViews: [{ buffer: 0, byteLength: bin.length }], buffers: [{ byteLength: bin.length }],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const words = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((n, i) => b.writeUInt32LE(n, i * 4)); return b; };
  return Buffer.concat([words(0x46546c67, 2, 28 + json.length + bin.length), words(json.length, 0x4e4f534a), json, words(bin.length, 0x004e4942), bin]);
}

const png = chartPng(), glb = pointerGlb();
const sha = (b) => createHash('sha256').update(b).digest('hex');
const asset = (id, kind, bytes, mime, width, height, alt) => ({ id, kind, sha256: sha(bytes), sizeBytes: bytes.length, mime, width, height, durationTicks: 0, alt });
const assets = [
  asset('chart', 1, png, 'image/png', 220, 150, 'Bar chart: the 12 tooth gear turns twice as fast as the 24 tooth gear'),
  asset('pointer', 3, glb, 'model/gltf-binary', 0, 0, 'Green pointer marking the output'),
];

const spatial = [
  viewCamera('CLOSE_UP', [0, 0, 0], 2.4),
  object('driver', 'GEAR', [24, um(0.075), um(0.3)], [-0.55, 0, 0]),
  object('driven', 'GEAR', [12, um(0.075), um(0.3)], [0.8, 0, 0], [0, 0, 15]),
  object('shaft', 'CYLINDER', [um(0.12), um(1.1), 24], [-0.55, 0, 0], [90, 0, 0]),
  object('base', 'BOX', [um(3.2), um(0.15), um(1.1)], [0, -1.15, 0]),
  object('back_plate', 'BOX', [um(3.2), um(2.2), um(0.08)], [0, 0, -0.65]),
  object('bearing', 'SPHERE', [um(0.17), 24], [0.8, -0.84, 0]),
  object('housing', 'BOX', [um(0.55), um(0.45), um(0.55)], [0.8, -0.84, 0]),
  object('pointer', 'MODEL', [2 /* second asset */, um(0.4), 8], [1.65, 0, 0]),
  material('bearing', 'METAL', 0xd8dde3), material('housing', 'PLASTIC', 0x3d8f6f),
  material('driver', 'METAL', 0x2f6fb0), material('driven', 'METAL', 0xd5650e), material('shaft', 'METAL', 0x9aa4ae),
  material('base', 'MATTE', 0x6b7480), material('back_plate', 'GLASS', 0xbfd8ee, 300),
  // 24 teeth drive 12 teeth: twice the speed, opposite direction.
  spinTrack('driver', 0, 300, [0, 0, 1], 5), spinTrack('shaft', 0, 300, [0, -1, 0], 5), spinTrack('driven', 0, 300, [0, 0, -1], 10),
];
const timed = [
  cutaway('housing', 20, 40, [0, 0, 1], 0.3, 0),
  // An anchor turns with its object, so on a spinning part it sits on the spin axis.
  pinLabel('driven', 10, [0.72, 0.2], [0, 0, 0.15]),
  // The shaft is mostly hidden behind the driver: point at its visible front end.
  pinLabel('shaft', 121, [0.2, 0.22], [0, 0.55, 0]),
  pinLabel('driven', 201, [0.72, 0.18], [0, 0, 0.15]),
  labelPart('housing', 62, 26, 'Cut open: the bearing'),
  labelPart('driver', 10, 80, 'Driver gear: 24 teeth'),
  labelPart('driven', 10, 80, 'Driven gear: 12 teeth'),
  cameraFocus('driver', 90, 30, { view: 'CLOSE_UP', radius: 1.1, projection: 'PERSPECTIVE' }),
  labelPart('shaft', 122, 38, 'The shaft turns with the driver'),
  cameraFocus('driven', 170, 30, { view: 'ISOMETRIC', radius: 0.7, projection: 'PERSPECTIVE', follow: true }),
  labelPart('driven', 202, 38, 'Half the teeth, twice the speed'),
  cameraMove(245, 30, 'CLOSE_UP', [0, 0, 0], 2.4, 'PERSPECTIVE'),
  orbitTrack(276, 24, 40),
];
const overlay = [
  { tick: 0, op: 'ADD', id: 'speed_chart', kind: 'image', geom: ['chart', 30, 440, 220, 150, 0], style: {} },
  { tick: 0, op: 'ADD', id: 'equation', kind: 'formula', geom: [1, 0, '\\frac{\\omega_2}{\\omega_1}=\\frac{N_1}{N_2}=\\frac{24}{12}=2'] },
  { tick: 0, op: 'ADD', id: 'title', kind: 'diagramText', geom: [500, 50, 'Gear drive: 24 teeth to 12 teeth', 1], style: style('black', { fontSize: [1, 32], fill: 'black' }) },
  { tick: 0, op: 'ADD', id: 'card', kind: 'rect', geom: [30, 620, 360, 105, 10], style: style('black', { width: 2, fill: 'white' }) },
  { tick: 0, op: 'ADD', id: 'ratio', kind: 'diagramText', geom: [50, 660, 'Speed ratio 24 : 12 = 2 : 1', 0], style: style('black', { fontSize: [1, 24], fill: 'black' }) },
  { tick: 0, op: 'ADD', id: 'bar_in', kind: 'line', geom: [50, 685, 190, 685], style: style('blue', { width: 10 }) },
  { tick: 0, op: 'ADD', id: 'bar_out', kind: 'line', geom: [50, 708, 330, 708], style: style('orange', { width: 10 }) },
  { tick: 0, op: 'ADD', id: 'drive_arrow', kind: 'arrow', geom: [780, 660, 940, 660, 18], style: style('black', { width: 4 }) },
  { tick: 0, op: 'ADD', id: 'drive_note', kind: 'diagramText', geom: [860, 700, 'power out', 1], style: style('black', { fontSize: [1, 24], fill: 'black' }) },
];

const lesson = {
  schemaVersion: 1,
  metadata: {
    lessonId: 'hybrid-camera-demo', revision: 1, title: 'Hybrid gear drive', locale: 'en-IN', classLevel: 10, subject: 'Physics',
    chapter: 'Machines', division: 'A', objectives: ['See how tooth counts set the speed ratio of two gears'],
    sourceRefs: ['B01 feature demonstration; not curriculum material'], layout: 0,
  },
  main: ['drive'], assets, narration: [],
  scenes: [{
    id: 'drive', title: 'Gear drive', durationTicks: 300, view: [1000, 750],
    events: [...spatial, ...overlay, ...timed].sort((a, b) => a.tick - b.tick),
  }],
};

const dir = new URL('../../local/lessons/', import.meta.url);
mkdirSync(dir, { recursive: true });
const out = fileURLToPath(new URL('hybrid-camera-demo.json', dir));
writeFileSync(out, `${JSON.stringify(lesson, null, 2)}\n`);
console.log('wrote', out);
const bundle = new URL('../../local/audio/export/hybrid-camera/assets/', import.meta.url);
mkdirSync(bundle, { recursive: true });
for (const bytes of [png, glb]) writeFileSync(new URL(sha(bytes), bundle), bytes);
