// CF02.5: the CF02 room and street with corrected contact. Same cameras, timing, assets and light; only the motion differs.
//   (after the CF02 build)  npm run build && node lessons/catalog/build-cf025-motion.mjs
//   then compile local/cf025/demos/*.json and export each with --assets local/cf025/assets (see local/cf025/export.sh).
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { fitGrasp } from './cf025-grasp.mjs';
import { fitWalk, streetGround } from './cf025-walk.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
await mkdir(root('local/cf025/demos'), { recursive: true });
await cp(root('local/cf02/assets'), root('local/cf025/assets'), { recursive: true });
const sha = async (file) => {
  const bytes = await readFile(root(file)), sha256 = createHash('sha256').update(bytes).digest('hex');
  await writeFile(root(`local/cf025/assets/${sha256}`), bytes);
  return { sha256, sizeBytes: bytes.length };
};

const packed = await json('local/cf02/packed.json');
const rig = await json('knowledge/characters/character-ubc-female-dressed.asset.json');
const metrics = {};
metrics.book = await fitGrasp(root('local/cf02/demos/maya.glb'), root('local/cf025/maya-grip.glb'));
metrics.thickBook = await fitGrasp(root('local/cf02/demos/maya.glb'), root('local/cf025/maya-grip-thick.glb'), { thicknessScale: 1.8 });
metrics.street = await fitWalk(root(rig.file), root('local/cf025/walker.glb'), { path: [[-4.6, -7.2], [4.7, -7.2]] });
// The second ground for the same recipe: a lower step, and a walk that turns as it crosses it.
metrics.secondStep = await fitWalk(root(rig.file), root('local/cf025/walker-turn.glb'), {
  path: [[-4.6, -7.2], [-2.4, -7.2], [-1.4, -5.8], [-1.4, -3.5]],
  ground: (x) => streetGround(x) > 0.1 ? 0.1 : streetGround(x),
});
await writeFile(root('local/cf025/metrics.json'), JSON.stringify(metrics, null, 1));

const maya = await sha('local/cf025/maya-grip.glb'), walker = await sha('local/cf025/walker.glb');
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const { min, max } = metrics.street;
const centre = min.map((v, i) => (v + max[i]) / 2), size = Math.max(...max.map((v, i) => v - min[i]));

async function compose(name, change) {
  for (const aspect of ['16x9', '9x16']) {
    const p = await json(`local/cf02/demos/${name}-${aspect}.production.json`);
    change(p);
    const made = composeProduction(p);
    if (!made.ok) throw new Error(`${name} ${aspect}: ${JSON.stringify(made.diagnostics)}`);
    await writeFile(root(`local/cf025/demos/${name}-${aspect}.json`), JSON.stringify(made.lesson));
    await writeFile(root(`local/cf025/demos/${name}-${aspect}.production.json`), JSON.stringify(p, null, 1));
  }
}
await compose('room', (p) => Object.assign(p.assets.find((a) => a.id === 'maya'), maya));
await compose('street', (p) => {
  Object.assign(p.assets.find((a) => a.id === 'walker'), walker);
  const world = p.worlds[0];
  const object = world.events.find((e) => e.id === 'walker');
  object.params = [object.params[0], um([size])[0], rig.triangles, rig.joints];
  // The route now lives in the clip, so the object stands where the rig's own space is.
  object.transform = [...um(centre), 0, 0, 0, 1000, 1000, 1000];
  world.motion = [...world.motion.filter((t) => t.id !== 'walker'), { tick: 0, op: 'SPATIAL_TRACK', id: 'walker', track: 'CLIP', duration: 180, params: [0, 1000, 0, 0] }];
});

// Close views of the two defects, before and after, from one camera.
async function close(name, base, source, camera) {
  for (const [state, from] of [['before', 'cf02'], ['after', 'cf025']]) {
    const p = await json(`local/${from}/demos/${base}-16x9.production.json`);
    p.id = `${name}-${state}`;
    p.scenes[0].shots = [{ id: 'close', source, camera }];
    const made = composeProduction(p);
    if (!made.ok) throw new Error(`${p.id}: ${JSON.stringify(made.diagnostics)}`);
    await writeFile(root(`local/cf025/demos/${p.id}-16x9.json`), JSON.stringify(made.lesson));
  }
}
await close('hands', 'room', [60, 95], { eye: [-0.95, 1.12, 0.12], target: [-0.14, 0.85, -0.3], fov: 30 });
await close('curb', 'street', [108, 132], { eye: [2.7, 0.65, -4.9], target: [3.7, 0.4, -7.2], fov: 38 });

// The second ground, built to the same heights the walk was planned on, seen from the side.
{
  const turner = await sha('local/cf025/walker-turn.glb'), box_ = metrics.secondStep;
  const mid = box_.min.map((v, i) => (v + box_.max[i]) / 2), tall = Math.max(...box_.max.map((v, i) => v - box_.min[i]));
  const events = [];
  const box = (id, dims, at, rgb) => events.push({ tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(dims), parent: null, transform: [...um(at), 0, 0, 0, 1000, 1000, 1000] },
    { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'MATTE', rgb, finish: [800, 0, 1000] });
  box('road', [7.2, 0.1, 8], [0, -0.05, -5.5], 0x5c6066);
  box('pavement', [3.1, 0.2, 8], [-5.15, 0, -5.5], 0xb8b2a6);
  events.push({ tick: 0, op: 'SPATIAL_OBJECT', id: 'walker', generator: 'MODEL', version: 3, params: [1, um([tall])[0], rig.triangles, rig.joints], parent: null, transform: [...um(mid), 0, 0, 0, 1000, 1000, 1000] });
  const made = composeProduction({
    production: 1, id: 'cf025-turn', revision: 1, title: 'Down a lower step, then turning', output: { aspect: '16:9' },
    assets: [{ id: 'walker', kind: 3, ...turner, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'a pedestrian (Quaternius, CC0)' }],
    facts: [{ text: 'Illustrative.', source: 'Fictional fixture; Quaternius CC0 character' }],
    worlds: [{ id: 'set', mode: '3d', events, motion: [{ tick: 0, op: 'SPATIAL_TRACK', id: 'walker', track: 'CLIP', duration: 180, params: [0, 1000, 0, 0] }] }],
    scenes: [{ id: 'turn', worldId: 'set', purpose: 'a lower step and a turn', shots: [{ id: 'side', source: [45, 135], camera: { eye: [-1.2, 1.5, -11.2], target: [-2.4, 0.7, -5.8], fov: 44 } }] }],
  });
  if (!made.ok) throw new Error(JSON.stringify(made.diagnostics));
  await writeFile(root('local/cf025/demos/turn-16x9.json'), JSON.stringify(made.lesson));
}

// The same pickup, told two weights.
for (const [name, options] of [['light', { massKg: 0.4 }], ['heavy', { massKg: 6, thicknessScale: 1.8 }]]) {
  metrics[name] = await fitGrasp(root('local/cf02/demos/maya.glb'), root(`local/cf025/maya-${name}.glb`), options);
  const carried = await sha(`local/cf025/maya-${name}.glb`);
  const p = await json('local/cf02/demos/room-16x9.production.json');
  Object.assign(p.assets.find((a) => a.id === 'maya'), carried);
  p.id = `cf025-${name}`;
  p.scenes[0].shots = [{ id: 'lift', source: [60, 120], camera: { eye: [-1.7, 1.5, 0.95], target: [-0.08, 1.12, -0.28], fov: 40 }, text: name === 'light' ? 'About 0.4 kg (illustrative)' : 'About 6 kg (illustrative)' }];
  const made = composeProduction(p);
  if (!made.ok) throw new Error(`${name}: ${JSON.stringify(made.diagnostics)}`);
  await writeFile(root(`local/cf025/demos/${name}-16x9.json`), JSON.stringify(made.lesson));
}
await writeFile(root('local/cf025/metrics.json'), JSON.stringify(metrics, null, 1));

const shown = ({ book, thickBook, street, secondStep }) => ({
  bookPenetrationMm: [book.penetrationBeforeMm.mm, book.penetrationAfterMm.mm], thickBookPenetrationMm: [thickBook.penetrationBeforeMm.mm, thickBook.penetrationAfterMm.mm],
  footPenetrationMm: [street.before.penetrationMm.mm, street.after.penetrationMm.mm], footSlipMm: street.after.slipMm.mm, secondStepFootMm: [secondStep.before.penetrationMm.mm, secondStep.after.penetrationMm.mm, secondStep.after.slipMm.mm, secondStep.after.floatMm.mm],
});
console.log(JSON.stringify(shown(metrics)));
