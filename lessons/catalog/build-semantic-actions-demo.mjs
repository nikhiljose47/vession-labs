// I08 (experimental): planner -> real adapters -> canonical lesson. One reach/grasp/release family moves a block (person: kinematic and dynamic; robot arm: kinematic), and a person walks.
//   npm run build && node lessons/catalog/build-semantic-actions-demo.mjs   then:  npm run demo -> http://127.0.0.1:4173/?bundle=action-carry (or -push, -pull, -push-dynamic, -robot-carry, -walk)
// Evidence records are SYNTHETIC copies in a temporary store; no reviewed knowledge is used or created.
import { mkdir, writeFile } from 'node:fs/promises';
import { clearedFor, composePlans, demoScene, executePlan, lowerManipulation, planActions, profileById } from '../../tools/build/dist/foundation/index.js';

const scene = demoScene(); scene.entities = scene.entities.filter((e) => e.id !== 'solver1');
scene.entities.push({ id: 'robot1', family: 'robot', anchors: ['graspSurface'], owners: { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' } }, { id: 'goal1', family: 'floorTarget', anchors: ['footTarget'], owners: {} });
scene.initial.push('free-hands:robot1');
const base = { scene, allowedCapabilities: profileById('articulated3d').allowed, cleared: clearedFor('articulated3d') };
const moves = {
  carry: { done: 'placed', captions: ['Reach', 'Grasp', 'Carry', 'Place', 'Release'], title: 'A person carries a block and places it' },
  push: { done: 'pushed', captions: ['Reach', 'Take the face', 'Push', 'Release'], title: 'A person pushes a block along a table' },
  pull: { done: 'pulled', captions: ['Reach', 'Take the face', 'Pull', 'Release'], title: 'A person pulls a block along a table' },
  'push-dynamic': { done: 'force-pushed', captions: ['Reach', 'Take the face', 'Push with 1.5 N against friction (simulated)', 'Release'], title: 'A simulated force pushes a block' },
  'robot-carry': { actor: 'robot1', done: 'placed', captions: ['Reach', 'Close the jaws', 'Carry', 'Place', 'Release'], title: 'A robot arm carries a block and places it' },
  walk: { goal: ['at:person1:goal1'], captions: ['Walk up a gentle ramp'], title: 'A person walks up a gentle ramp' },
};
const plans = [];
for (const [name, m] of Object.entries(moves)) {
  const actor = m.actor ?? 'person1';
  const req = { ...base, actors: [actor], goal: m.goal ?? [`${m.done}:block1`, `free-hands:${actor}`] };
  const plan = planActions(req); const run = executePlan(plan, req);
  if (!run.ok) throw new Error(`${name}: ${JSON.stringify(plan.ok ? run.checks.filter((c) => !c.pass) : plan.diagnostics)}`);
  const out = await lowerManipulation(run, req, { lessonId: `action-${name}`, title: m.title, captions: m.captions });
  const dir = `local/audio/export/action-${name}`; await mkdir(`${dir}/assets`, { recursive: true });
  await writeFile(`${dir}/lesson.ves`, out.bytes); await writeFile(`${dir}/assets/${out.asset.sha256}`, out.asset.bytes);
  await writeFile(`${dir}/manifest.json`, JSON.stringify({ assets: [{ id: 1, sha256: out.asset.sha256, sizeBytes: out.asset.bytes.length }] }));
  plans.push(plan);
  console.log(name, run.mode, plan.steps.map((s) => s.template).join('>'), out.bytes.length, 'bytes', run.checks.map((c) => `${c.pass ? 'ok' : 'FAIL'} ${c.value}`).join(' | '));
}
const composed = composePlans(plans, base);
console.log('composed (shared block or actor: serialised; walking: parallel only if its participants are free)', composed.ok, composed.offsets.join(','), composed.diagnostics.map((d) => d.detail).join(';'));
