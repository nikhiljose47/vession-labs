// Realistic-slice room scene: Maya (CF02 rig, CF02.5 emotions) reacts to a television showing the launch, then the camera pushes in until the
// picture fills the frame. The picture is a still of the launch scene's first frame (local/f9/video/still.png), so the cut to the launch is seamless.
// Build-time only. Maya stands in for the parent in the story: the project has one realistic rig.
//   (after the CF02 and CF02.5 emotions builds, and build-f9-launch.mjs with the still)  node lessons/catalog/build-f9-room.mjs
//   -> local/f9/demos/room.json ; assets in local/f9/room-assets
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { composeProduction } from '../../apps/site/production.mjs';
import { inspectGlb } from '../../packages/runtime/dist/spatial/index.js';
import { emote } from './cf025-emotion.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
await mkdir(root('local/f9/room-assets'), { recursive: true });
await mkdir(root('local/f9/demos'), { recursive: true });
const um = (v) => v.map((c) => Math.round(c * 1_000_000));
const place = (p, turn = [0, 0, 0]) => [...um(p), ...turn.map((d) => Math.round(d * 10)), 1000, 1000, 1000];

// ---- the television picture: a plane with the launch still, unlit, 2.0 x 1.125 m, facing -z ----
const W = 2.0, H = 1.125;
const io = new NodeIO().registerExtensions([KHRMaterialsUnlit]);
const doc = new Document();
const buffer = doc.createBuffer();
const picture = doc.createTexture('launch').setImage(new Uint8Array(await readFile(root('local/f9/video/still.png')))).setMimeType('image/png');
const unlit = doc.createExtension(KHRMaterialsUnlit);
const material = doc.createMaterial('screen').setBaseColorTexture(picture).setBaseColorFactor([1, 1, 1, 1]).setExtension('KHR_materials_unlit', unlit.createUnlit());
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array([W / 2, -H / 2, 0, -W / 2, -H / 2, 0, -W / 2, H / 2, 0, W / 2, H / 2, 0])).setBuffer(buffer))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1])).setBuffer(buffer))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0])).setBuffer(buffer))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 0, 2, 3])).setBuffer(buffer))
  .setMaterial(material);
const mesh = doc.createMesh('screen').addPrimitive(prim);
doc.createScene('s').addChild(doc.createNode('screen').setMesh(mesh));
const screenBytes = await io.writeBinary(doc);
if (!inspectGlb(screenBytes, { textured: true }).ok) throw new Error('screen model refused');
const screen = { sha256: createHash('sha256').update(screenBytes).digest('hex'), sizeBytes: screenBytes.length, triangles: 2, ...getBounds(doc.getRoot().listScenes()[0]) };
await writeFile(root(`local/f9/room-assets/${screen.sha256}`), screenBytes);

// ---- Maya and the CF02 room, as the CF02.5 emotions demonstration builds them ----
const SECONDS = 6;
const sequence = ['surprised', 'joy', 'joy'].map((emotion) => ({ emotion, seconds: SECONDS }));
const packed = await json('local/cf02/packed.json');
const metrics = await emote(root(`local/cf02/assets/${packed['maya-faces'].sha256}`), root('local/f9/maya-emotions.glb'), { sequence });
const mayaBytes = await readFile(root('local/f9/maya-emotions.glb'));
const mayaSha = createHash('sha256').update(mayaBytes).digest('hex');
await writeFile(root(`local/f9/room-assets/${mayaSha}`), mayaBytes);
await copyFile(root(`local/cf02/assets/${packed.room.sha256}`), root(`local/f9/room-assets/${packed.room.sha256}`));

const p = await json('local/cf02/demos/room-16x9.production.json');
p.id = 'f9-room';
p.title = 'The news';
Object.assign(p.assets.find((a) => a.id === 'maya'), { sha256: mayaSha, sizeBytes: mayaBytes.length });
p.assets.push({ id: 'screen', kind: 3, sha256: screen.sha256, sizeBytes: screen.sizeBytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: 'a television picture: the launch pad' });
const world = p.worlds[0];
const model = world.events.find((e) => e.id === 'maya');
model.params = [model.params[0], model.params[1], packed['maya-faces'].triangles + metrics.addedTriangles, metrics.joints];

// The television stands against the far wall, opposite Maya, who looks towards +z.
const TV = [0.3, 1.2, 2.16];
const box = (id, size, at, rgb) => world.events.push(
  { tick: 0, op: 'SPATIAL_OBJECT', id, generator: 'BOX', version: 1, params: um(size), parent: null, transform: place(at) },
  { tick: 0, op: 'SPATIAL_MATERIAL', id, preset: 'MATTE', rgb, finish: [450, 0, 1000] });
world.events.push({ tick: 0, op: 'SPATIAL_OBJECT', id: 'screen', generator: 'MODEL', version: 2, params: [p.assets.length, um([W])[0], 2], parent: null, transform: place(TV) });
const T = 0.06;
box('tv-top', [W + 2 * T, T, 0.1], [TV[0], TV[1] + H / 2 + T / 2, TV[2] + 0.04], 0x111317);
box('tv-bottom', [W + 2 * T, T, 0.1], [TV[0], TV[1] - H / 2 - T / 2, TV[2] + 0.04], 0x111317);
box('tv-left', [T, H, 0.1], [TV[0] - W / 2 - T / 2, TV[1], TV[2] + 0.04], 0x111317);
box('tv-right', [T, H, 0.1], [TV[0] + W / 2 + T / 2, TV[1], TV[2] + 0.04], 0x111317);
box('tv-back', [W + 2 * T, H + 2 * T, 0.08], [TV[0], TV[1], TV[2] + 0.1], 0x0b0c0e);
box('tv-stand', [2.2, 0.52, 0.5], [TV[0], 0.26 - 0.0, TV[2] - 0.12], 0x4a3524);

world.motion = [{ tick: 0, op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: sequence.length * SECONDS * 10, params: [0, 1000, 0, 0] }];
const HEAD = [0.02, 1.26, -0.43];
// 60 ticks each: she is surprised, then glad, then the camera goes to the screen.
p.scenes = [{ id: 'story', worldId: world.id, purpose: 'react to the news', shots: [
  { id: 'surprised', source: [0, 60], camera: { eye: [0.6, 1.45, 1.55], target: HEAD, fov: 34, to: { eye: [0.42, 1.43, 1.25], target: HEAD, fov: 31 } }, text: 'The news stops her in her tracks' },
  { id: 'glad', source: [60, 120], camera: { eye: [0.28, 1.42, 1.02], target: HEAD, fov: 32, to: { eye: [0.22, 1.4, 0.9], target: [0.02, 1.28, -0.43], fov: 30 } }, text: 'A live launch, today' },
  { id: 'screen', source: [120, 180], camera: { eye: [0.7, 1.4, 0.15], target: [0.3, 1.2, 1.9], fov: 40, to: { eye: TV.map((v, i) => (i === 2 ? v - 1.545 : v)), target: [TV[0], TV[1], 2.16], fov: 40 } } },
] }];
const made = composeProduction(p);
if (!made.ok) throw new Error(JSON.stringify(made.diagnostics));
await writeFile(root('local/f9/demos/room.json'), JSON.stringify(made.lesson));
await writeFile(root('local/f9/demos/room.production.json'), JSON.stringify(p, null, 1));
console.log('room', JSON.stringify({ screen: screen.sha256.slice(0, 8), ...metrics }));
