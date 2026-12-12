// CF03.5 "A Special Delivery" fixture film. Subcommands:
//   bake      bake both characters (one clip each for the whole film) and the object poses -> local/cf035/delivery/
//   compose   assemble the Production -> lesson -> .ves
//   render <name> <from> <to>   render a time range at 1080p30 with the picture profile of the world it falls in
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { bake } from './cf035-motion.mjs';
import { composeBaked, compileLesson, renderRange } from './cf035-assemble.mjs';
const STORY = process.env.STORY ?? 'cf035-delivery-plan';
const { planFor, SCENES, WORLDS, SECONDS, ID, TITLE, ACTORS, OBJECTS } = await import(`./${STORY}.mjs`);
import { root } from './cf03-film.mjs';

const DIR = `local/cf035/${ID === 'a-special-delivery' ? 'delivery' : ID}`;
const cmd = process.argv[2];
await mkdir(root(DIR), { recursive: true });
const profileOf = (w) => ({ room: 'local/cf02/flat', courtyard: `local/cf03/garden${w.variant ? `-${w.variant}` : ''}`, street: 'local/cf02/surfaces' })[w.id];

if (cmd === 'bake') {
  const plan = planFor((sha) => root(`local/cf03/assets/${sha}`));
  const t0 = Date.now();
  const r = await bake(plan);
  for (const [id, g] of Object.entries(r.glbs)) await writeFile(root(`${DIR}/${id}.glb`), g);
  await writeFile(root(`${DIR}/objects.json`), JSON.stringify({ fps: r.fps, starts: Object.fromEntries(Object.entries(r.actors).map(([k, a]) => [k, a.clipStarts])), objects: Object.fromEntries(Object.entries(r.objects).map(([k, o]) => [k, { id: o.id, box: o.box, poses: o.poses.map((p) => ({ p: p.p.map((v) => +v.toFixed(4)), yaw: +p.yaw.toFixed(4) })) }])) }));
  await writeFile(root(`${DIR}/metrics.json`), JSON.stringify({ metrics: r.metrics, bakedSeconds: SECONDS, frames: r.frames, plan: { obstacle: plan.tracks.maya.move.filter((m) => m.obstacle).map((m) => ({ phase0: m.phase0, clearanceM: m.clearanceM })) } }, null, 1));
  console.log('baked', r.frames, 'frames in', ((Date.now() - t0) / 1000).toFixed(0), 's', JSON.stringify(r.metrics));
} else if (cmd === 'compose' || cmd === 'render') {
  const saved = JSON.parse(await readFile(root(`${DIR}/objects.json`), 'utf8'));
  const glbs = Object.fromEntries(await Promise.all(Object.keys(ACTORS).map(async (k) => [k, await readFile(root(`${DIR}/${k}.glb`))])));
  const spec = {
    id: ID, title: TITLE, bake: { glbs, objects: saved.objects, fps: saved.fps, starts: saved.starts },
    actors: ACTORS, objects: OBJECTS,
    worlds: WORLDS, scenes: SCENES.map((s) => ({ id: s.id, world: s.world, shots: s.shots.map(([id, t0, t1, camera]) => ({ id, t0, t1, camera })) })),
  };
  // hidden-until actors: a SHOW at the stated time (the actor is hidden from the first tick)
  const made = await composeBaked(spec);
  for (const w of WORLDS) for (const [actor, at] of Object.entries(w.show ?? {})) {
    const world = made.production.worlds.find((x) => x.id === w.key);
    world.motion.unshift({ tick: 0, op: 'SPATIAL_TRACK', id: actor, track: 'HIDE', duration: 0, params: [] }, { tick: Math.round((at - w.t0) * 10), op: 'SPATIAL_TRACK', id: actor, track: 'SHOW', duration: 0, params: [] });
  }
  const { composeProduction } = await import('../../apps/site/production.mjs');
  const again = composeProduction(made.production);
  if (!again.ok) throw new Error(JSON.stringify(again.diagnostics).slice(0, 1200));
  await writeFile(root(`${DIR}/film.json`), JSON.stringify(again.lesson));
  await writeFile(root(`${DIR}/film.production.json`), JSON.stringify(made.production));
  compileLesson(`${DIR}/film`);
  console.log('composed and compiled', again.lesson.scenes?.length ?? '?', 'native scenes');
  if (cmd === 'render') {
    const [name, from, to] = process.argv.slice(3), f = +from, t = +to;
    const w = WORLDS.find((x) => f >= x.t0 && t <= x.t1);
    if (!w) throw new Error('a range must lie inside one world');
    const r = renderRange(`${DIR}/film`, `${DIR}/${name}.mp4`, { from: f, to: t, surfaces: profileOf(w) });
    console.log(name, JSON.stringify(r));
  }
}
