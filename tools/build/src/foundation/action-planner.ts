/** I08 — reusable semantic action catalog and bounded deterministic planner (private development tooling; never shipped, no runtime AI).
 *  A plan is searched over a small symbolic world (predicates + owned channels), then COMPILED to the existing I02 `SemanticAction[]` contract and
 *  checked by the shared `validateActionPlan` (one rule set, no new opcode). Replay re-derives every postcondition from the COMPILED actions, not from
 *  the planner's own steps. Templates name the private-graph records that are their evidence; a template is usable only if I13 cleared those records
 *  (pinned id@revision, rights for the purpose) and the capability profile allows its capabilities.
 *  "verified" means: symbolically replayed here against the shared validator. It does NOT mean executed by the runtime world adapters (wiring is I15). */
import { createHash } from 'node:crypto';
import { validateActionPlan, type Condition, type SemanticAction, type StateField } from '@vession/protocol';
import { KNOWLEDGE_SCHEMA_VERSION, type KnowledgeRecord } from './knowledge.js';

export const PLANNER_VERSION = 1;
export interface PlanLimits { maxSteps: number; maxWork: number; maxTicks: number }
export const DEFAULT_LIMITS: PlanLimits = { maxSteps: 8, maxWork: 5000, maxTicks: 600 };
export type FailureClass = 'missing-anchor' | 'unsupported-capability' | 'unsupported-target' | 'rights-denied' | 'private-only' | 'missing-precondition' | 'budget-exceeded' | 'conflict' | 'invalid-plan' | 'no-plan';
export interface PlanDiagnostic { code: FailureClass; template?: string; detail: string }

export interface ActionTemplate {
  id: string; family: 'reach' | 'grasp' | 'release' | 'rotate' | 'turn-face' | 'drive' | 'pin' | 'carry' | 'place' | 'push' | 'pull' | 'walk';
  actorFamilies: string[]; objectFamilies: string[];
  /** Anchors the actor must own, and anchors the object must own (any one of objectAny). Anchor ids are the same vocabulary as I13 affordances. */
  needs: { actor?: string[]; object?: string[]; objectAny?: string[] };
  /** Predicate patterns with {actor}/{object}. A leading "!" in `eff` removes a predicate; a leading "!" in `pre` requires its absence. */
  pre: string[]; eff: string[]; writes: { role: 'actor' | 'object'; field: StateField }[];
  ticks: number; params: { name: string; unit: string; min: number; max: number; value: number }[];
  capabilities: string[]; /** private-graph action record ids (exact id@revision is pinned from I13 at plan time) */ evidence: string[];
  /** PA03: the action needs finger semantics; an actor that declares the `palmOnly` anchor is refused (never faked with a palm) */ fingers?: boolean;
  status: 'verified' | 'private-only'; verification: string;
}
export interface PlanEntity { id: string; family: string; anchors: string[]; owners: Partial<Record<StateField, string>> }
export interface PlanScene { entities: PlanEntity[]; initial: string[] }
export interface PlanRequest {
  scene: PlanScene; goal: string[]; allowedCapabilities: readonly string[];
  /** recordId -> cleared exact key (from I13 `grounding.pinned`); a template whose evidence is missing here is rights/eligibility-denied. */
  cleared: ReadonlyMap<string, string>;
  limits?: Partial<PlanLimits>; allowPrivateOnly?: boolean;
  /** participant binding: when given, only these entity ids may take the actor role */ actors?: readonly string[];
}
export interface PlanStep { template: string; actor: string; object: string }
export interface PlanResult {
  ok: boolean; steps: PlanStep[]; actions: SemanticAction[]; totalTicks: number; diagnostics: PlanDiagnostic[];
  /** No prompts or free text: ids, counts and digests only. */
  provenance: { plannerVersion: number; selected: string[]; failureClass: FailureClass | null; expansions: number; planDigest: string };
}

const MECH = ['assemblies', 'linkage3d'], RIG = ['rig1', 'pose3d'];
const GRASP_ANCHOR = { actor: ['graspSurface'], objectAny: ['handwheelAnchor', 'faceAnchor', 'sideFace', 'handleAnchor'] };
const HELD = ['graspSurface'];
const metres = (name: string, min: number, max: number, value: number): ActionTemplate['params'][number] => ({ name, unit: 'm', min, max, value });
const unit = (name: string, u: string, min: number, max: number, value: number): ActionTemplate['params'][number] => ({ name, unit: u, min, max, value });
/** DYNAMIC mode: the rigid solver moves the body from an applied force against friction; the hand follows. Distance is a result, not an input. */
const forced = (id: 'push-dynamic' | 'pull-dynamic', family: 'push' | 'pull', done: string): ActionTemplate => ({ id, family, actorFamilies: ['humanoid'], objectFamilies: ['block'], needs: { actor: ['graspSurface'], object: ['sideFace'] }, pre: ['holding:{actor}:{object}', `!${done}:{object}`], eff: [`${done}:{object}`], writes: [{ role: 'object', field: 'pose' }], ticks: 44, params: [unit('force', 'N', 0.1, 5, 1.5), unit('mass', 'kg', 0.05, 2, 0.3), unit('friction', 'unitless', 0.05, 1, 0.5)], capabilities: [...MECH, ...RIG], evidence: [`act-${id}`], status: 'verified', verification: 'DYNAMIC: simulated by the bounded rigid solver (force, friction, mass, collision); force acts at the body centre, no torque' });
/** Loose-object moves share one adapter (rigid hold + hand follows, ADR 0101): kinematic assistance, not a force or friction model. */
const MOVE = 'KINEMATIC: executed by world/carry (the hand guides a held body); not physically simulated';
const move = (id: 'carry' | 'place' | 'push' | 'pull', pre: string[], eff: string[], ticks: number, params: ActionTemplate['params']): ActionTemplate => ({ id, family: id, actorFamilies: ['humanoid', 'robot'], objectFamilies: ['block'], needs: { actor: HELD, object: ['sideFace'] }, pre: ['holding:{actor}:{object}', ...pre], eff, writes: [{ role: 'object', field: 'pose' }], ticks, params, capabilities: [...MECH, ...RIG], evidence: [`act-${id}`], status: 'verified', verification: MOVE });
export const ACTION_CATALOG: ActionTemplate[] = [
  forced('push-dynamic', 'push', 'force-pushed'),
  forced('pull-dynamic', 'pull', 'force-pulled'),
  move('carry', ['!carried:{object}', '!placed:{object}'], ['carried:{object}'], 32, [metres('distance', 0.02, 3, 0.21), metres('lift', 0.03, 0.12, 0.1)]),
  move('place', ['carried:{object}'], ['placed:{object}', '!carried:{object}'], 12, [metres('drop', 0, 0.05, 0.03)]),
  move('push', ['!pushed:{object}'], ['pushed:{object}'], 44, [metres('distance', 0.02, 0.21, 0.21)]),
  move('pull', ['!pulled:{object}'], ['pulled:{object}'], 44, [metres('distance', 0.02, 0.21, 0.21)]),
  { id: 'walk', family: 'walk', actorFamilies: ['humanoid'], objectFamilies: ['floorTarget'], needs: { object: ['footTarget'] }, pre: ['!at:{actor}:{object}'], eff: ['at:{actor}:{object}'], writes: [{ role: 'actor', field: 'pose' }], ticks: 40, params: [unit('distance', 'm', 0.2, 6, 1.6), unit('speed', 'm/s', 0.1, 1.2, 0.6)], capabilities: RIG, evidence: ['act-walk'], status: 'verified', verification: 'executed by world/walk: authored clip, planted feet on a height profile; straight line, no balance or obstacle avoidance' },
  { id: 'go-to', family: 'walk', actorFamilies: ['humanoid', 'robot'], objectFamilies: ['navTarget'], needs: { object: ['navGoal'] }, pre: ['!arrived:{actor}:{object}'], eff: ['arrived:{actor}:{object}'], writes: [{ role: 'actor', field: 'pose' }], ticks: 100, params: [unit('standoff', 'm', 0, 2, 0)], capabilities: RIG, evidence: ['act-walk'], status: 'verified', verification: 'go to or approach: executed offline by navigation (grid A*) and character/locomotion, baked into tracks; flat ground, static obstacles' },
  { id: 'reach', family: 'reach', actorFamilies: ['humanoid', 'robot'], objectFamilies: ['valve', 'cube', 'block', 'door'], needs: GRASP_ANCHOR, pre: ['free-hands:{actor}'], eff: ['reached:{actor}:{object}'], writes: [{ role: 'actor', field: 'skeleton' }], ticks: 8, params: [{ name: 'reach-time', unit: 's', min: 0.2, max: 3, value: 0.8 }], capabilities: [...MECH, ...RIG], evidence: ['syn-grasp-handwheel'], status: 'verified', verification: 'symbolic replay; runtime world/grasp.ts approach phase not wired (I15)' },
  { id: 'grasp', family: 'grasp', actorFamilies: ['humanoid', 'robot'], objectFamilies: ['valve', 'cube', 'block', 'door'], needs: GRASP_ANCHOR, pre: ['reached:{actor}:{object}', 'free-hands:{actor}'], eff: ['holding:{actor}:{object}', '!free-hands:{actor}'], writes: [{ role: 'actor', field: 'skeleton' }, { role: 'object', field: 'hierarchy' }], ticks: 6, params: [{ name: 'grip-time', unit: 's', min: 0.1, max: 2, value: 0.6 }], capabilities: [...MECH, ...RIG], evidence: ['syn-grasp-handwheel'], status: 'verified', verification: 'symbolic replay; runtime world/grasp.ts contact/attach phases not wired (I15)' },
  { id: 'release', family: 'release', actorFamilies: ['humanoid', 'robot'], objectFamilies: ['valve', 'cube', 'block', 'door'], needs: GRASP_ANCHOR, pre: ['holding:{actor}:{object}'], eff: ['!holding:{actor}:{object}', 'free-hands:{actor}'], writes: [{ role: 'actor', field: 'skeleton' }, { role: 'object', field: 'hierarchy' }], ticks: 5, params: [{ name: 'release-time', unit: 's', min: 0.1, max: 2, value: 0.5 }], capabilities: [...MECH, ...RIG], evidence: ['syn-grasp-handwheel'], status: 'verified', verification: 'symbolic replay; runtime release phase not wired (I15)' },
  { id: 'turn-handwheel', family: 'rotate', actorFamilies: ['humanoid', 'robot'], objectFamilies: ['valve'], needs: { actor: ['graspSurface'], object: ['handwheelAnchor'] }, pre: ['holding:{actor}:{object}', '!turned:{object}'], eff: ['turned:{object}'], writes: [{ role: 'object', field: 'pose' }], ticks: 20, params: [{ name: 'angle', unit: 'deg', min: 0, max: 120, value: 120 }], capabilities: [...MECH, ...RIG], evidence: ['syn-turn-handwheel', 'syn-grasp-handwheel'], status: 'verified', verification: 'symbolic replay; valve stem motion not executed by a runtime adapter' },
  { id: 'open-door', family: 'rotate', actorFamilies: ['humanoid', 'robot'], objectFamilies: ['door'], needs: { actor: ['graspSurface'], object: ['handleAnchor'] }, pre: ['holding:{actor}:{object}', '!open:{object}'], eff: ['open:{object}'], writes: [{ role: 'object', field: 'pose' }], ticks: 40, params: [{ name: 'angle', unit: 'deg', min: 10, max: 100, value: 80 }], capabilities: [...MECH, ...RIG], evidence: ['act-open-door'], status: 'verified', verification: 'KINEMATIC: executed offline by character/manipulation (the body walks the door open, one hand on the handle); no latch, no force, no balance' },
  { id: 'turn-cube-face', family: 'turn-face', fingers: true, actorFamilies: ['humanoid', 'robot'], objectFamilies: ['cube'], needs: { actor: ['graspSurface'], object: ['faceAnchor'] }, pre: ['holding:{actor}:{object}', 'layer-aligned:{object}', '!turned-face:{object}'], eff: ['turned-face:{object}'], writes: [{ role: 'object', field: 'pose' }], ticks: 12, params: [{ name: 'angle', unit: 'deg', min: 90, max: 180, value: 180 }], capabilities: ['assemblies', 'instance3d', ...RIG], evidence: ['syn-cube-face-turn', 'syn-grasp-handwheel'], status: 'verified', verification: 'symbolic replay; cube face permutation is not executed by a runtime adapter' },
  { id: 'turn-cube-face-abstract', family: 'turn-face', actorFamilies: ['abstractSolver'], objectFamilies: ['cube'], needs: { object: ['faceAnchor'] }, pre: ['layer-aligned:{object}', '!turned-face:{object}'], eff: ['turned-face:{object}'], writes: [{ role: 'object', field: 'pose' }], ticks: 6, params: [{ name: 'angle', unit: 'deg', min: 90, max: 180, value: 90 }], capabilities: ['assemblies', 'instance3d'], evidence: ['syn-cube-face-turn'], status: 'verified', verification: 'symbolic replay; deterministic alternative that needs no rig' },
  { id: 'drive-vehicle', family: 'drive', actorFamilies: ['driver'], objectFamilies: ['vehicle'], needs: { object: ['steeringAnchor'] }, pre: ['!advanced:{object}'], eff: ['advanced:{object}'], writes: [{ role: 'object', field: 'pose' }], ticks: 40, params: [{ name: 'distance', unit: 'm', min: 0, max: 100, value: 10 }], capabilities: MECH, evidence: ['syn-drive'], status: 'verified', verification: 'symbolic replay; rigid driver adapter (I05) not wired to this plan' },
  { id: 'pin-cloth', family: 'pin', actorFamilies: ['humanoid'], objectFamilies: ['cloth'], needs: { object: ['attachEdge'] }, pre: ['!pinned:{object}'], eff: ['pinned:{object}'], writes: [{ role: 'object', field: 'deformation' }], ticks: 10, params: [], capabilities: ['deformable'], evidence: ['syn-cloth-drape'], status: 'private-only', verification: 'no cloth adapter is wired to planner output; stays private-only' },
];

const inst = (p: string, actor: string, object: string): string => p.replaceAll('{actor}', actor).replaceAll('{object}', object);
const sha = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const has = (e: PlanEntity, a: string): boolean => e.anchors.includes(a);

/** Reason a template cannot be used with this binding, or undefined. Order is fixed so diagnostics are deterministic. */
function whyNot(t: ActionTemplate, actor: PlanEntity, obj: PlanEntity, req: PlanRequest): PlanDiagnostic | undefined {
  const d = (code: FailureClass, detail: string): PlanDiagnostic => ({ code, template: t.id, detail });
  if (t.status === 'private-only' && !req.allowPrivateOnly) return d('private-only', `${t.id} has no verified adapter and is private-only`);
  if (!t.actorFamilies.includes(actor.family) || !t.objectFamilies.includes(obj.family)) return d('unsupported-target', `${t.id} supports ${t.actorFamilies.join('/')} acting on ${t.objectFamilies.join('/')}, not ${actor.family} on ${obj.family}`);
  // a robot without an articulated hand (the planar arm) handles blocks only; a full-body robot declares `handAnchor`
  if (actor.family === 'robot' && !has(actor, 'handAnchor') && obj.family !== 'block') return d('unsupported-target', `${t.id}: a robot arm is supported on blocks only`);
  if (t.fingers && has(actor, 'palmOnly')) return d('unsupported-capability', `${t.id} needs finger semantics; ${actor.id} has palm-only hands`);
  const miss = t.capabilities.filter((c) => !req.allowedCapabilities.includes(c));
  if (miss.length) return d('unsupported-capability', `${t.id} needs ${miss.join(', ')} outside the allowed profile`);
  const unc = t.evidence.filter((r) => !req.cleared.has(r));
  if (unc.length) return d('rights-denied', `${t.id} evidence is not cleared for this purpose`);
  const lack = [...(t.needs.actor ?? []).filter((a) => !has(actor, a)).map((a) => `${actor.id}:${a}`), ...(t.needs.object ?? []).filter((a) => !has(obj, a)).map((a) => `${obj.id}:${a}`), ...(t.needs.objectAny && !t.needs.objectAny.some((a) => has(obj, a)) ? [`${obj.id}:one of ${t.needs.objectAny.join('|')}`] : [])];
  if (lack.length) return d('missing-anchor', `${t.id} needs anchors ${lack.join(', ')}`);
  return undefined;
}
const holds = (state: ReadonlySet<string>, pre: string): boolean => (pre.startsWith('!') ? !state.has(pre.slice(1)) : state.has(pre));
const apply = (state: ReadonlySet<string>, eff: string[]): Set<string> => { const s = new Set(state); for (const e of eff) { if (e.startsWith('!')) s.delete(e.slice(1)); else s.add(e); } return s; };
const key = (s: ReadonlySet<string>): string => [...s].sort().join('|');

export function planActions(req: PlanRequest): PlanResult {
  const lim = { ...DEFAULT_LIMITS, ...req.limits };
  const diagnostics: PlanDiagnostic[] = [], ents = [...req.scene.entities].sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(ents.map((e) => [e.id, e]));
  const templates = [...ACTION_CATALOG].sort((a, b) => a.id.localeCompare(b.id));
  // candidate bindings (usable or not); rejected ones become diagnostics only if no plan exists
  const usable: { t: ActionTemplate; actor: PlanEntity; obj: PlanEntity }[] = []; const rejected = new Map<string, PlanDiagnostic>();
  for (const t of templates) for (const a of ents) for (const o of ents) {
    if (a.id === o.id) continue;
    if (!t.objectFamilies.includes(o.family)) continue;
    if (!t.actorFamilies.includes(a.family)) continue;
    if (req.actors && !req.actors.includes(a.id)) continue;
    const w = whyNot(t, a, o, req); if (w) rejected.set(`${w.code}|${w.template}|${w.detail}`, w); else usable.push({ t, actor: a, obj: o });
  }
  // a template whose object is present but for which the scene has no actor of a supported family is an unsupported target
  for (const t of templates) if (ents.some((o) => t.objectFamilies.includes(o.family)) && !ents.some((a) => t.actorFamilies.includes(a.family))) rejected.set(`unsupported-target|${t.id}`, { code: 'unsupported-target', template: t.id, detail: `${t.id} needs an actor of family ${t.actorFamilies.join('/')}; the scene has none` });
  const finish = (ok: boolean, steps: PlanStep[], expansions: number, extra: PlanDiagnostic[] = []): PlanResult => {
    const actions = ok ? compilePlan(steps, req) : [], totalTicks = steps.reduce((n, s) => n + (ACTION_CATALOG.find((t) => t.id === s.template)?.ticks ?? 0), 0);
    const diags = [...diagnostics, ...extra];
    if (ok) { const v = validateActionPlan(actions, planContext(req)); if (v.length) { diags.push(...v.map((m): PlanDiagnostic => ({ code: /duplicate write/.test(m) ? 'conflict' : /capability/.test(m) ? 'unsupported-capability' : 'invalid-plan', detail: m }))); return finish0(false, steps, [], 0, expansions, diags); } }
    return finish0(ok, steps, actions, totalTicks, expansions, diags);
  };
  const finish0 = (ok: boolean, steps: PlanStep[], actions: SemanticAction[], totalTicks: number, expansions: number, diags: PlanDiagnostic[]): PlanResult => ({
    ok, steps: ok ? steps : [], actions, totalTicks, diagnostics: diags,
    provenance: { plannerVersion: PLANNER_VERSION, selected: ok ? [...new Set(steps.flatMap((s) => (ACTION_CATALOG.find((t) => t.id === s.template)?.evidence ?? []).map((r) => req.cleared.get(r) as string)))].sort() : [], failureClass: ok ? null : (diags[0]?.code ?? 'no-plan'), expansions, planDigest: sha(JSON.stringify([steps, actions])) },
  });
  for (const g of req.goal) if (!/^[\w:.@-]{1,120}$/.test(g)) return finish0(false, [], [], 0, 0, [{ code: 'invalid-plan', detail: 'goal predicates must be plain ids' }]);

  // backward relevance: only bindings whose effects can contribute to the goal are expanded, so adding actions to the catalog does not exhaust the budget
  const needed = new Set(req.goal), relevant = new Set<(typeof usable)[number]>();
  for (let grew = true; grew;) {
    grew = false;
    for (const u of usable) if (!relevant.has(u) && u.t.eff.some((e) => needed.has(inst(e, u.actor.id, u.obj.id)))) { relevant.add(u); grew = true; for (const p of u.t.pre) needed.add(inst(p, u.actor.id, u.obj.id)); }
  }
  const search = usable.filter((u) => relevant.has(u));
  // bounded breadth-first search; fixed tie-break (template id, actor id, object id); visited set prevents cycles
  const start = new Set(req.scene.initial);
  const goalMet = (s: ReadonlySet<string>): boolean => req.goal.every((g) => holds(s, g));
  if (goalMet(start)) return finish(true, [], 0);
  let queue: { state: Set<string>; steps: PlanStep[] }[] = [{ state: start, steps: [] }]; const seen = new Set([key(start)]); let expansions = 0;
  for (let depth = 0; depth < lim.maxSteps && queue.length; depth++) {
    const next: typeof queue = [];
    for (const node of queue) for (const u of search) {
      if (++expansions > lim.maxWork) return finish(false, [], expansions, [{ code: 'budget-exceeded', detail: `more than ${lim.maxWork} expansions` }]);
      if (!u.t.pre.map((p) => inst(p, u.actor.id, u.obj.id)).every((p) => holds(node.state, p))) continue;
      const ns = apply(node.state, u.t.eff.map((e) => inst(e, u.actor.id, u.obj.id))), k = key(ns);
      if (seen.has(k)) continue; seen.add(k);
      const steps = [...node.steps, { template: u.t.id, actor: u.actor.id, object: u.obj.id }];
      if (steps.reduce((n, s) => n + (ACTION_CATALOG.find((t) => t.id === s.template)?.ticks ?? 0), 0) > lim.maxTicks) continue;
      if (goalMet(ns)) return finish(true, steps, expansions);
      next.push({ state: ns, steps });
    }
    queue = next;
  }
  void byId;
  const why = [...rejected.values()];
  const missingPre: PlanDiagnostic[] = usable.length > 0 || why.length === 0 ? [{ code: 'missing-precondition', detail: 'usable actions exist, but no sequence from the initial state satisfies their preconditions and reaches the goal' }] : [];
  const order: FailureClass[] = ['rights-denied', 'unsupported-capability', 'missing-anchor', 'unsupported-target', 'private-only'];
  const sorted = why.sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code) || (a.detail < b.detail ? -1 : 1)).slice(0, 12);
  const precise = sorted.some((d) => d.code !== 'unsupported-target');
  return finish(false, [], expansions, [...(precise ? [...sorted, ...missingPre] : [...missingPre, ...sorted]), { code: 'no-plan', detail: 'no sequence reaches the goal within the limits' }]);
}

export function planContext(req: PlanRequest): Parameters<typeof validateActionPlan>[1] {
  const m = new Map(req.scene.entities.map((e) => [e.id, e]));
  return { entities: new Set(m.keys()), partsOf: (id) => new Set(m.get(id)?.anchors ?? []), ownerOf: (id, f) => m.get(id)?.owners[f] ?? '', available: new Set(req.allowedCapabilities), maxTick: 100_000 };
}

/** Compile to the shared I02 contract. Steps are contiguous; one phase per action; writers are the scene's declared owners. */
export function compilePlan(steps: readonly PlanStep[], req: PlanRequest): SemanticAction[] {
  const m = new Map(req.scene.entities.map((e) => [e.id, e]));
  let t = 0;
  return steps.map((s, i) => {
    const tpl = ACTION_CATALOG.find((x) => x.id === s.template) as ActionTemplate, a = m.get(s.actor) as PlanEntity, o = m.get(s.object) as PlanEntity;
    const w: [number, number] = [t, t + tpl.ticks]; t += tpl.ticks;
    const anchorsA = tpl.needs.actor ?? [], anchorsO = [...(tpl.needs.object ?? []), ...(tpl.needs.objectAny ? [tpl.needs.objectAny.find((x) => has(o, x)) as string] : [])];
    const conds: Condition[] = [{ kind: 'exists', role: 'actor' }, { kind: 'exists', role: 'object' }, ...anchorsA.map((p): Condition => ({ kind: 'has-part', role: 'actor', partId: p })), ...anchorsO.map((p): Condition => ({ kind: 'has-part', role: 'object', partId: p }))];
    return {
      contract: 1, actionId: `${tpl.id}.${i}`, revision: 1,
      participants: [{ role: 'actor', ref: { entityId: a.id } }, { role: 'object', ref: { entityId: o.id } }],
      preconditions: conds, params: tpl.params.map((p) => ({ ...p })), window: w, phases: [{ id: tpl.id, startTick: w[0], endTick: w[1] }],
      writes: tpl.writes.map((x) => { const e = x.role === 'actor' ? a : o; return { ref: { entityId: e.id }, field: x.field, writer: e.owners[x.field] ?? '' }; }),
      constraints: [], postconditions: [{ kind: 'exists', role: 'actor' }, { kind: 'exists', role: 'object' }], fallback: { kind: 'hold' }, capabilities: [...tpl.capabilities],
      evidence: tpl.evidence.map((r) => req.cleared.get(r) ?? r), ...(tpl.status === 'private-only' ? { approximation: 'private-only: no verified adapter' } : {}),
    } satisfies SemanticAction;
  });
}

/** Replays the COMPILED actions against the symbolic world: every precondition is re-checked from the template, every effect applied, the goal verified,
 *  windows must be contiguous/ordered and the shared validator must accept the plan. Returns the final predicate set. */
export function replayCompiled(actions: readonly SemanticAction[], req: PlanRequest, o: { composed?: boolean } = {}): { ok: boolean; failures: string[]; finalState: string[] } {
  const failures: string[] = []; let state = new Set(req.scene.initial); let cursor = 0;
  failures.push(...validateActionPlan(actions, planContext(req)));
  for (const a of actions) {
    const tpl = ACTION_CATALOG.find((x) => x.id === a.actionId.split('.')[0]);
    if (!tpl) { failures.push(`${a.actionId}: unknown template`); continue; }
    const actor = a.participants.find((p) => p.role === 'actor')?.ref.entityId ?? '', obj = a.participants.find((p) => p.role === 'object')?.ref.entityId ?? '';
    if (!o.composed && a.window[0] !== cursor) failures.push(`${a.actionId}: window starts at ${a.window[0]}, expected ${cursor}`); cursor = a.window[1];
    for (const p of tpl.pre.map((x) => inst(x, actor, obj))) if (!holds(state, p)) failures.push(`${a.actionId}: precondition ${p} does not hold`);
    state = apply(state, tpl.eff.map((x) => inst(x, actor, obj)));
  }
  for (const g of req.goal) if (!holds(state, g)) failures.push(`goal ${g} not reached`);
  return { ok: failures.length === 0, failures, finalState: [...state].sort() };
}

/** Catalog export for I13 (evidence ids) and I15 (what is actually supported). No private record contents. */
export function exportActionCatalog(): { format: string; plannerVersion: number; actions: { id: string; family: string; status: string; supports: { actors: string[]; objects: string[] }; capabilities: string[]; evidence: string[]; ticks: number; params: { name: string; unit: string }[]; verification: string }[]; supportedSubset: string[]; note: string } {
  return { format: 'vession.action-catalog/1', plannerVersion: PLANNER_VERSION,
    actions: ACTION_CATALOG.map((t) => ({ id: t.id, family: t.family, status: t.status, supports: { actors: t.actorFamilies, objects: t.objectFamilies }, capabilities: t.capabilities, evidence: t.evidence, ticks: t.ticks, params: t.params.map((p) => ({ name: p.name, unit: p.unit })), verification: t.verification })),
    supportedSubset: ACTION_CATALOG.filter((t) => t.status === 'verified').map((t) => t.id),
    note: '"verified" = symbolically replayed against the shared validator; execution through runtime adapters is judged separately by executePlan. Evidence ids are private-graph record ids; in this repository only synthetic demo records exist.' };
}

/** Demo scene helper (synthetic entities). */
export const demoScene = (initial: string[] = ['free-hands:person1', 'layer-aligned:cube1']): PlanScene => ({
  entities: [
    { id: 'person1', family: 'humanoid', anchors: ['graspSurface'], owners: { skeleton: 'skeletal', pose: 'skeletal', hierarchy: 'attachment' } },
    { id: 'solver1', family: 'abstractSolver', anchors: [], owners: {} },
    { id: 'valve1', family: 'valve', anchors: ['handwheelAnchor'], owners: { pose: 'authored-kinematics', hierarchy: 'attachment' } },
    { id: 'cube1', family: 'cube', anchors: ['faceAnchor'], owners: { pose: 'authored-kinematics', hierarchy: 'attachment' } },
    { id: 'block1', family: 'block', anchors: ['sideFace'], owners: { pose: 'rigid', hierarchy: 'attachment' } },
    { id: 'driver1', family: 'driver', anchors: [], owners: {} },
    { id: 'car1', family: 'vehicle', anchors: ['steeringAnchor'], owners: { pose: 'rigid' } },
  ], initial,
});

export interface Composition { ok: boolean; actions: SemanticAction[]; /** start tick given to each plan, in input order */ offsets: number[]; diagnostics: PlanDiagnostic[] }
/** Conflict resolution for several plans over ONE scene. A plan stays one block (a hold is never interrupted) and starts at the earliest tick at which no
 *  entity it binds or writes is in use by an earlier plan: independent plans run together, contending plans run in input order. */
export function composePlans(plans: readonly PlanResult[], req: PlanRequest, limits: Partial<PlanLimits> = {}): Composition {
  const maxTicks = limits.maxTicks ?? DEFAULT_LIMITS.maxTicks, placed: { from: number; to: number; uses: Set<string> }[] = [], offsets: number[] = [], actions: SemanticAction[] = [];
  const fail = (code: FailureClass, detail: string): Composition => ({ ok: false, actions: [], offsets: [], diagnostics: [{ code, detail }] });
  for (const [i, plan] of plans.entries()) {
    if (!plan.ok) return fail('invalid-plan', `plan ${i} failed and cannot be composed`);
    const uses = new Set(plan.actions.flatMap((a) => a.participants.map((p) => p.ref.entityId)));
    let at = 0;
    for (const p of [...placed].sort((a, b) => a.from - b.from)) if (at < p.to && p.from < at + plan.totalTicks && [...uses].some((u) => p.uses.has(u))) at = p.to;
    if (at + plan.totalTicks > maxTicks) return fail('budget-exceeded', `composition is longer than ${maxTicks} ticks`);
    placed.push({ from: at, to: at + plan.totalTicks, uses }); offsets.push(at);
    for (const a of plan.actions) actions.push({ ...a, actionId: `${a.actionId}.p${i}`, window: [a.window[0] + at, a.window[1] + at], phases: a.phases.map((p) => ({ ...p, startTick: p.startTick + at, endTick: p.endTick + at })) });
  }
  actions.sort((a, b) => a.window[0] - b.window[0] || (a.actionId < b.actionId ? -1 : 1));
  const issues = validateActionPlan(actions, planContext(req));
  return issues.length ? fail('conflict', issues[0] as string) : { ok: true, actions, offsets, diagnostics: [] };
}

/** The catalog as private-graph ACTION records (existing knowledge contract). DRAFTS: a person reviews and approves them through Studio. */
export function actionRecords(authorId: string, createdAt: string): KnowledgeRecord[] {
  return ACTION_CATALOG.map((t) => ({
    recordId: `act-${t.id}`, revision: 1, schemaVersion: KNOWLEDGE_SCHEMA_VERSION, kind: 'action', name: `Action: ${t.id}`, aliases: [t.id], domain: 'mechanics', language: 'en', tags: ['action-catalog'],
    provenanceRefs: ['docs/decisions/0093-i08-action-catalog-and-planner.md'], reviewState: 'draft', authorId, reviewerIds: [], createdAt, factStatus: 'illustrative', relations: [], parts: [], capabilities: [...t.capabilities],
    params: t.params.flatMap((p) => [{ name: p.name, value: p.value, unit: p.unit }, { name: `${p.name}-min`, value: p.min, unit: p.unit }, { name: `${p.name}-max`, value: p.max, unit: p.unit }]),
    action: { actorRole: t.actorFamilies[0] as string, targetRole: t.objectFamilies[0] as string, anchorRoles: [...(t.needs.object ?? t.needs.objectAny ?? [])] },
    body: { precondition: t.pre.join(', ') || 'none', postcondition: t.eff.join(', '), summary: t.verification, actors: [...t.actorFamilies], objects: [...t.objectFamilies], writes: t.writes.map((w) => `${w.role}.${w.field}`) }, sourceEvidence: [t.verification],
  }));
}
