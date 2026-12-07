// Checks the BUILT portable bundle (ADR 0098) without any solver host. Tolerances fixed first: cached cloth pins vs baked-clip hands <= 1e-5 m (Float32);
// cached ball clearance: no cloth vertex deeper than 0.005 m inside the ball (ball position from the same world); digests exact; plan = gpu3d + deformation.
//   node lessons/catalog/check-towel-portable-demo.mjs
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { decodeLessonStrict } from '../../packages/codec/dist/index.js';
import { planRuntime } from '../../packages/runtime/dist/index.js';
import { DeformationRegistry, parseDeformCache } from '../../packages/runtime/dist/deform/index.js';
import * as W from '../../packages/runtime/dist/world/index.js';
import * as rigs from '../../tools/build/dist/character/rigs.js';
import { I11_TICKS, i11Writers } from '../../apps/demo/i11-scene.mjs';
const root = 'local/audio/export/towel-portable'; const results = [];
const check = (n, ok, d) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  ${d ?? ''}`); };
const lesson = decodeLessonStrict(new Uint8Array(await readFile(`${root}/lesson.ves`)));
const manifest = JSON.parse(await readFile(`${root}/manifest.json`, 'utf8'));
const bytes = await Promise.all(manifest.assets.map(async (a) => new Uint8Array(await readFile(`${root}/assets/${a.sha256}`))));
check('assets match the digests inside the lesson', lesson.assets.every((a, i) => Buffer.from(a.sha256).toString('hex') === createHash('sha256').update(bytes[i]).digest('hex')));
const plan = planRuntime(lesson); check('lesson needs no live solver module', plan.modules.join(',') === 'deformation,gpu3d', plan.modules.join(','));
const reg = new DeformationRegistry(); reg.bind(1, parseDeformCache(bytes[0]));
const { articulated, rigid } = i11Writers(W, rigs); for (const a of [articulated, rigid]) { a.prepare(10); a.initialize({}); }
let pin = 0, deep = 0;
for (let t = 0; t <= I11_TICKS; t++) {
  const p = reg.sample(1, t).positions; const hands = articulated.evaluateAt(t);
  for (let k = 0; k < 6; k++) rigid.step(1 / 60, {});
  const ball = rigid.evaluateAt(0).ball;
  for (const [v, id] of [[0, 'h.gripR'], [15, 'h.gripL']]) pin = Math.max(pin, Math.hypot(p[v * 3] - hands[id].px, p[v * 3 + 1] - hands[id].py, p[v * 3 + 2] - hands[id].pz));
  for (let i = 0; i < p.length; i += 3) deep = Math.max(deep, 0.15 - Math.hypot(p[i] - ball.px, p[i + 1] - ball.py, p[i + 2] - ball.pz));
}
check('recorded cloth corners stay in the character hands', pin <= 1e-5, `max ${pin.toExponential(2)} m`);
check('recorded cloth does not sink into the recorded ball', deep <= 0.005, `max depth ${deep.toExponential(2)} m`);
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((x) => !x).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
