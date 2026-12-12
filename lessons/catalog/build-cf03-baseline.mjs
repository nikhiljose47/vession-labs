// CF03 baseline: the same five-shot, 30 s story and cameras as "The Missing Notebook", but with the unchanged CF02.5 12 s acting clip
// played uniformly slowly (0.4x) and no recorded sound. It is the "before" for the improved film. Silent by construction.
//   node lessons/catalog/build-cf03-baseline.mjs     then export with local/cf03/export.sh film/room30-baseline-16x9
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { composeProduction } from '../../apps/site/production.mjs';

const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const json = async (p) => JSON.parse(await readFile(root(p), 'utf8'));
const direction = await json('local/cf03/film/story.direction.json');
const base = await json('local/cf025/demos/room-16x9.production.json');
base.id = 'cf03-baseline';
base.title = 'The Missing Notebook (baseline)';
const world = base.worlds[0];
world.motion = [{ tick: 0, op: 'SPATIAL_TRACK', id: 'maya', track: 'CLIP', duration: 300, params: [0, 400, 0, 0] }];
const T = (s) => Math.round(s * 10);
const tall = (c) => {
  const f = (frame) => ({ ...frame, eye: frame.target.map((t, i) => +(t + (frame.eye[i] - t) * 1.12).toFixed(3)), fov: Math.min(80, +((2 * Math.atan(Math.tan((frame.fov * Math.PI) / 360) * 1.5) * 180) / Math.PI).toFixed(1)) });
  return { ...f(c), ...(c.to ? { to: f(c.to) } : {}) };
};
const cuts = [['wide', 0, 5], ['medium', 5, 11], ['insert', 11, 17], ['lift', 17, 24], ['reaction', 24, 30]];
const cam = {};
for (const h of direction.scenes[0].shots) cam[h.id] = h;
const pick = { wide: 'r1-wide', medium: 'r2-medium', insert: 'r3-insert', lift: 'r4-lift', reaction: 'r5-relief' };
base.scenes = [{ id: 'story', worldId: world.id, purpose: 'baseline', shots: cuts.map(([id, a, b]) => ({ id, source: [T(a), T(b)], camera: cam[pick[id]].camera, ...(cam[pick[id]].tall ? { tall: cam[pick[id]].tall } : {}) })) }];
for (const aspect of ['16:9', '9:16']) {
  const q = structuredClone(base);
  q.id = `cf03-baseline-${aspect.replace(':', 'x')}`; q.output = { aspect };
  if (aspect === '9:16') for (const shot of q.scenes[0].shots) shot.camera = tall(shot.tall ?? shot.camera);
  const made = composeProduction(q);
  if (!made.ok) { console.error(made.diagnostics); process.exit(1); }
  await writeFile(root(`local/cf03/film/room30-baseline-${aspect.replace(':', 'x')}.json`), JSON.stringify(made.lesson));
}
console.log('baseline composed');
