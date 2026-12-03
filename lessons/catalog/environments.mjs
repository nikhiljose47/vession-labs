// Reusable Pure 3D surroundings (authoring only): laboratory, workshop, factory and classroom, plus the plain
// white teaching preset. Each returns ordinary schemaVersion 1 events built from existing generators and materials,
// so nothing here is a new format. Units are metres; the floor top is y = 0 and the open side faces +Z.
//   node lessons/catalog/environments.mjs   writes local/lessons/env-<kind>-demo.json for each kind
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const UM = 1_000_000;
const um = (v) => Math.round(v * UM);

export const ENVIRONMENT_KINDS = ['teaching', 'laboratory', 'workshop', 'factory', 'classroom'];

/** { events } for one room. `size` scales the floor (3..12 m), `prefix` keeps object ids unique. */
export function environmentKit(kind, { size = 6, prefix = 'env-' } = {}) {
  if (!ENVIRONMENT_KINDS.includes(kind)) throw new RangeError(`unknown environment ${kind}`);
  if (!(size >= 3 && size <= 12)) throw new RangeError('size must be 3..12 m');
  // The white teaching preset is no environment at all: white board, black drawing.
  if (kind === 'teaching') return { events: [] };
  const events = [{ tick: 0, op: 'SPATIAL_ENVIRONMENT', environment: 'INDOOR', settings: [1000, 0] }];
  let count = 0;
  const add = (generator, params, at, rgb, { preset = 'MATTE', rough = 800, metal = 0, opacity = 1000, rotate = [0, 0, 0] } = {}) => {
    const id = `${prefix}${++count}`;
    events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator, version: 1, params, transform: [...at.map(um), ...rotate.map((d) => d * 10), 1000, 1000, 1000] });
    events.push({ tick: 0, op: 'SPATIAL_MATERIAL', id, preset, rgb, finish: [rough, metal, opacity] });
  };
  const box = (w, h, d, at, rgb, finish) => add('BOX', [um(w), um(h), um(d)], at, rgb, finish);
  const tube = (r, h, at, rgb, finish) => add('CYLINDER', [um(r), um(h), 24], at, rgb, finish);
  const table = (x, z, w, d, height, top, leg) => {
    box(w, 0.06, d, [x, height - 0.03, z], top, { preset: 'PLASTIC', rough: 450 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.07, height - 0.06, 0.07, [x + sx * (w / 2 - 0.08), (height - 0.06) / 2, z + sz * (d / 2 - 0.08)], leg, { preset: 'METAL', rough: 400, metal: 800 });
  };
  const half = size / 2;
  const floor = { laboratory: 0xd9dee3, workshop: 0x8c8377, factory: 0x767b80, classroom: 0xb58a5c }[kind];
  const wall = { laboratory: 0xf1f4f6, workshop: 0xd8d2c6, factory: 0xc7ccd1, classroom: 0xf3ead7 }[kind];
  box(size, 0.1, size, [0, -0.05, 0], floor, { rough: 700 });
  box(size, 2.8, 0.1, [0, 1.4, -half], wall);
  box(0.1, 2.8, size, [-half, 1.4, 0], wall);

  if (kind === 'laboratory') {
    table(0, -half + 0.6, size * 0.7, 0.8, 0.9, 0x2f3b45, 0xaeb6bf);
    for (const [i, rgb] of [0x4aa3df, 0x7ccf8a, 0xe08a4a].entries()) {
      tube(0.09, 0.24, [-0.7 + i * 0.5, 1.02, -half + 0.6], 0xdff3ff, { preset: 'GLASS', rough: 50, opacity: 350 });
      tube(0.075, 0.1, [-0.7 + i * 0.5, 0.96, -half + 0.6], rgb, { preset: 'GLASS', rough: 100, opacity: 800 });
    }
    box(0.5, 0.4, 0.4, [size * 0.25, 1.1, -half + 0.55], 0xe9edf0, { preset: 'PAINT', rough: 300 });
    box(size * 0.5, 0.06, 0.3, [0, 1.9, -half + 0.2], 0xc9d0d6, { preset: 'METAL', metal: 600, rough: 350 });
  } else if (kind === 'workshop') {
    table(0, -half + 0.6, size * 0.6, 0.8, 0.92, 0x8a5a32, 0x4b5058);
    box(size * 0.6, 1, 0.05, [0, 1.8, -half + 0.08], 0x9a7b55);
    for (let i = 0; i < 6; i++) box(0.08, 0.4 + (i % 3) * 0.1, 0.05, [-1 + i * 0.4, 1.8, -half + 0.13], 0x555c66, { preset: 'METAL', metal: 900, rough: 300 });
    box(0.7, 1.1, 0.5, [-half + 0.45, 0.55, 0.4], 0xb3261e, { preset: 'PAINT', rough: 300 });
    box(0.45, 0.22, 0.25, [0.6, 1.03, -half + 0.6], 0x2f6fb0, { preset: 'PAINT', rough: 300 });
  } else if (kind === 'factory') {
    box(size * 0.8, 0.14, 0.7, [0, 0.7, -half + 1], 0x33383d, { rough: 900 });
    for (let i = 0; i < 8; i++) tube(0.08, 0.76, [-size * 0.36 + (i * size * 0.72) / 7, 0.58, -half + 1], 0xaeb6bf, { preset: 'METAL', metal: 900, rough: 300, rotate: [90, 0, 0] });
    for (const x of [-size * 0.36, size * 0.36]) box(0.12, 0.63, 0.6, [x, 0.32, -half + 1], 0xe0a100, { preset: 'PAINT', rough: 350 });
    for (let i = 0; i < 3; i++) box(0.4, 0.35, 0.4, [-1.4 + i * 1.4, 0.95, -half + 1], 0xc49a63);
    for (const x of [-half + 0.4, half - 0.4]) box(0.2, 2.8, 0.2, [x, 1.4, -half + 0.25], 0xe0a100, { preset: 'PAINT', rough: 350 });
    tube(0.12, size, [0, 2.45, -half + 0.3], 0x9aa3ad, { preset: 'METAL', metal: 900, rough: 250, rotate: [0, 0, 90] });
  } else {
    box(size * 0.55, 1.1, 0.04, [0, 1.6, -half + 0.08], 0x1f4a3a, { rough: 900 });
    box(size * 0.57, 0.05, 0.08, [0, 1.02, -half + 0.1], 0x8a5a32);
    table(half - 1.1, -half + 0.9, 1.2, 0.6, 0.78, 0x8a5a32, 0x4b5058);
    for (const x of [-1.3, 0.1]) for (const z of [0.2, 1.4]) {
      if (z < half - 0.3) { table(x, z, 0.9, 0.5, 0.72, 0xd6b07c, 0x6d7580); box(0.42, 0.05, 0.4, [x, 0.45, z + 0.45], 0x2f6fb0, { preset: 'PLASTIC', rough: 450 }); }
    }
  }
  return { events };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await mkdir('local/lessons', { recursive: true });
  for (const kind of ENVIRONMENT_KINDS.filter((k) => k !== 'teaching')) {
    const camera = { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: [um(4), um(3.1), um(5.6)], lookAt: [0, um(0.8), um(-0.8)], lens: 450 };
    const lesson = {
      schemaVersion: 1,
      metadata: { lessonId: `env-${kind}-demo`, revision: 1, title: `Environment: ${kind}`, locale: 'en-IN', classLevel: 9, subject: 'Science', chapter: 'Demo', division: 'A',
        objectives: [`Show the ${kind} surroundings`], sourceRefs: ['Original shapes; illustrative, not a safety or equipment reference.'], layout: 0 },
      main: ['room'], scenes: [{ id: 'room', title: kind, durationTicks: 50, view: [1280, 720], events: [camera, ...environmentKit(kind).events] }],
      questions: [], assets: [], simulations: [], narration: [],
    };
    await writeFile(`local/lessons/env-${kind}-demo.json`, JSON.stringify(lesson) + '\n');
    console.log(`wrote local/lessons/env-${kind}-demo.json`);
  }
}
