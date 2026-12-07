/** I08 proof: runs the planner against clearance obtained from I13 over the SYNTHETIC seed store (temporary; never a real store). Prints PASS/FAIL. */
import { groundRequest } from './graph-retrieval.js';
import { approveSyntheticInto, buildSeedStore } from './graph-seed.js';
import { SYNTHETIC_TAG } from './retrieval.js';
import { ACTION_CATALOG, actionRecords, demoScene, exportActionCatalog, planActions, replayCompiled, type PlanRequest } from './action-planner.js';
import { profileById } from './route.js';

export function clearedFor(profile: string): Map<string, string> {
  const { store } = buildSeedStore();
  const g = groundRequest((q) => store.queryApproved(q), { text: 'syn-grasp-handwheel syn-turn-handwheel syn-cube-face-turn syn-drive syn-cloth-drape', mode: 'auto', profile, purpose: 'local-generation', limit: 10 });
  const cleared = new Map(g.grounding.pinned.map((p) => [p.key.split('@')[0] as string, p.key]));
  // the moves and walking have no real reviewed record yet: synthetic copies, approved only inside this temporary store
  const moves = actionRecords('synthetic-author', '2026-12-07T00:00:00Z').filter((r) => ['act-carry', 'act-place', 'act-push', 'act-pull', 'act-push-dynamic', 'act-pull-dynamic', 'act-walk', 'act-open-door'].includes(r.recordId));
  approveSyntheticInto(store, moves.map((r) => ({ ...r, tags: [SYNTHETIC_TAG, ...r.tags], provenanceRefs: ['synthetic-demo'], sourceEvidence: ['SYNTHETIC DEMO: not real evidence'] })));
  const m = groundRequest((q) => store.queryApproved(q), { text: moves.map((r) => r.recordId).join(' '), mode: 'auto', profile, purpose: 'local-generation', limit: 12 });
  for (const p of m.grounding.pinned) if (p.key.startsWith('act-')) cleared.set(p.key.split('@')[0] as string, p.key);
  return cleared;
}
export function runActionProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (n: string, pass: boolean, d = ''): void => { if (!pass) ok = false; print(`${pass ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const rig = profileById('articulated3d')?.allowed ?? [], mech = profileById('mechanism3d')?.allowed ?? [];
  const clearedRig = clearedFor('articulated3d'), clearedMech = clearedFor('mechanism3d');
  const noSolver = (init?: string[]) => { const s = demoScene(init); s.entities = s.entities.filter((e) => e.id !== 'solver1'); return s; };
  const req = (over: Partial<PlanRequest> & Pick<PlanRequest, 'goal'>): PlanRequest => ({ scene: noSolver(), allowedCapabilities: rig, cleared: clearedRig, ...over });
  const names = (r: ReturnType<typeof planActions>): string => r.steps.map((s) => s.template).join(' > ');

  const valve = req({ goal: ['turned:valve1', 'free-hands:person1'] }), cube = req({ goal: ['turned-face:cube1', 'free-hands:person1'] });
  const a = planActions(valve), b = planActions(cube);
  print(`PLAN valve: ${names(a)}  (${a.totalTicks} ticks)`); print(`PLAN cube : ${names(b)}  (${b.totalTicks} ticks)`);
  check('two distinct runnable sequences reuse reach/grasp/release', a.ok && b.ok && names(a) === 'reach > grasp > turn-handwheel > release' && names(b) === 'reach > grasp > turn-cube-face > release' && a.steps[1]?.template === b.steps[1]?.template);
  const ra = replayCompiled(a.actions, valve), rb = replayCompiled(b.actions, cube);
  check('replaying the COMPILED actions reaches the goal predicates (postconditions, not text)', ra.ok && rb.ok && ra.finalState.includes('turned:valve1') && rb.finalState.includes('turned-face:cube1') && ra.finalState.includes('free-hands:person1'), ra.failures.concat(rb.failures).join('; '));
  check('deterministic expansion: identical input gives identical plan digest and expansion count', planActions(valve).provenance.planDigest === a.provenance.planDigest && planActions(valve).provenance.expansions === a.provenance.expansions, `${a.provenance.expansions} expansions`);
  check('provenance holds ids and digests only (no prompts)', Object.keys(a.provenance).sort().join() === 'expansions,failureClass,planDigest,plannerVersion,selected' && a.provenance.selected.every((k) => /@\d+$/.test(k)));
  const alt = planActions({ ...cube, scene: demoScene(), allowedCapabilities: mech, cleared: clearedMech });
  check('deterministic alternative recipe when the rig capability is unavailable', alt.ok && names(alt) === 'turn-cube-face-abstract', names(alt));
  const veh = planActions(req({ goal: ['advanced:car1'], allowedCapabilities: mech, cleared: clearedMech, scene: demoScene() }));
  check('rigid driver action plans and replays', veh.ok && replayCompiled(veh.actions, req({ goal: ['advanced:car1'], allowedCapabilities: mech, cleared: clearedMech, scene: demoScene() })).ok, names(veh));

  const code = (r: ReturnType<typeof planActions>): string => r.diagnostics.map((d) => d.code).join(',');
  const noFree = planActions(req({ goal: ['turned:valve1'], scene: noSolver(['layer-aligned:cube1']) }));
  check('missing precondition is rejected with a structured diagnostic', !noFree.ok && noFree.provenance.failureClass !== null && code(noFree).includes('missing-precondition'), code(noFree));
  const noAnchor = demoScene(); noAnchor.entities = noAnchor.entities.filter((e) => e.id !== 'solver1').map((e) => (e.id === 'valve1' ? { ...e, anchors: [] } : e));
  check('missing anchor is rejected', code(planActions(req({ goal: ['turned:valve1'], scene: noAnchor }))).includes('missing-anchor'));
  check('unsupported target (driver cannot turn a valve) is rejected', code(planActions(req({ goal: ['turned:valve1'], scene: { ...demoScene(), entities: demoScene().entities.filter((e) => e.id !== 'person1' && e.id !== 'solver1') } }))).includes('unsupported-target'));
  check('unsupported capability (no rig in profile) is rejected', code(planActions(req({ goal: ['turned:valve1'], allowedCapabilities: mech }))).includes('unsupported-capability'));
  const denied = new Map(clearedRig); denied.delete('syn-turn-handwheel');
  check('rights-denied evidence is rejected', code(planActions(req({ goal: ['turned:valve1'], cleared: denied }))).includes('rights-denied'));
  check('private-only recipe (cloth pin) is never planned', code(planActions(req({ goal: ['pinned:cloth1'], scene: { entities: [...demoScene().entities, { id: 'cloth1', family: 'cloth', anchors: ['attachEdge'], owners: { deformation: 'cloth' } }], initial: [] } }))).includes('private-only'));
  check('budget is enforced', code(planActions(req({ goal: ['turned:valve1', 'free-hands:person1'], limits: { maxWork: 5 } }))).includes('budget-exceeded') && !planActions(req({ goal: ['turned:valve1', 'free-hands:person1'], limits: { maxTicks: 10 } })).ok);
  const bad = { ...a.actions[0]!, actionId: 'x.0' }, dup = { ...a.actions[0]!, actionId: 'reach.1' };
  check('conflicting writes (same channel, overlapping window) are rejected by the shared validator', replayCompiled([bad, dup], valve).failures.some((f) => /duplicate write/.test(f)));
  const ex = exportActionCatalog();
  check('catalog export lists the supported subset (15 verified, 1 private-only) across valve, cube, block and vehicle families', ex.supportedSubset.length === 15 && ACTION_CATALOG.filter((t) => t.status === 'private-only').length === 1 && new Set(ACTION_CATALOG.flatMap((t) => t.objectFamilies)).size >= 3);
  print('NOT RUN  runtime execution in this proof (see executePlan); browser; human review of the motion; full npm run check');
  return ok;
}
