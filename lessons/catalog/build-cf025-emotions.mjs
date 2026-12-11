// CF02.5 emotions demo: the CF02 room, Maya at her desk, five emotions in turn from one recorded clip.
//   (after the CF02 build)  blender -b --factory-startup -P lessons/catalog/cf02-maya-blender.py -- local/cf02/assets-src local/cf02/maya-faces Angry,A
//   node lessons/catalog/build-cf02-pack.mjs maya-faces && npm run build && node lessons/catalog/build-cf025-emotions.mjs
//   sh local/cf025/export.sh emotions-16x9
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';
import { emote } from './cf025-emotion.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
await mkdir(root('local/cf025/demos'), { recursive: true });

const SECONDS = 6;
const CAPTIONS = { angry: 'Angry', sad: 'Sad', crying: 'Crying', joy: 'Joy', surprised: 'Surprised' };
const sequence = Object.keys(CAPTIONS).map((emotion) => ({ emotion, seconds: SECONDS }));
const packed = await json('local/cf02/packed.json');
const metrics = await emote(root(`local/cf02/assets/${packed['maya-faces'].sha256}`), root('local/cf025/maya-emotions.glb'), { sequence });

const bytes = await readFile(root('local/cf025/maya-emotions.glb')), sha256 = createHash('sha256').update(bytes).digest('hex');
await writeFile(root(`local/cf025/assets/${sha256}`), bytes);
const p = await json('local/cf02/demos/room-16x9.production.json');
p.id = 'cf025-emotions';
p.title = 'Five feelings';
Object.assign(p.assets.find((a) => a.id === 'maya'), { sha256, sizeBytes: bytes.length });
const world = p.worlds[0];
const model = world.events.find((e) => e.id === 'maya');
model.params = [model.params[0], model.params[1], packed['maya-faces'].triangles + metrics.addedTriangles, metrics.joints];
world.motion = [{ tick: 0, op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: sequence.length * SECONDS * 10, params: [0, 1000, 0, 0] }];
const camera = { eye: [0.28, 1.42, 1.02], target: [0.02, 1.26, -0.43], fov: 32 };
p.scenes = [{ id: 'story', worldId: world.id, purpose: 'show five emotions', shots: sequence.map((s, i) => ({ id: s.emotion, source: [i * SECONDS * 10, (i + 1) * SECONDS * 10], camera, text: CAPTIONS[s.emotion] })) }];
const made = composeProduction(p);
if (!made.ok) throw new Error(JSON.stringify(made.diagnostics));
await writeFile(root('local/cf025/demos/emotions-16x9.json'), JSON.stringify(made.lesson));
console.log(JSON.stringify(metrics));
