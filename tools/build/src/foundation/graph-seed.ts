/** I13 — SYNTHETIC seed set, evaluation and acceptance proof for graph retrieval (development tooling; never shipped).
 *  Every record here is tagged `synthetic-demo`, carries the evidence line "SYNTHETIC DEMO", and is "approved" only inside a temporary store by the
 *  non-person ids `synthetic-fixture` / `synthetic-publisher`. It is never written to a real store and never counts as reviewed knowledge.
 *  Real seed records go through the normal Studio submit -> review -> approve path with real evidence.
 *  "Eight banks" is read as the eight record KINDS in knowledge.ts (owner/KAI interpretation 2026-12-06; the spec pack never defines banks). */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile } from '@vession/authoring';
import { KINDS, refKey, type KnowledgeRecord } from './knowledge.js';
import { groundRequest, RetrievalIndex, type EmbeddingAdapter, type GraphRequest, type GroundResult } from './graph-retrieval.js';
import { retrieveForRequest } from './retrieval.js';
import { IntelligenceStore, type Actor, type Rights } from './store.js';

export const SYNTHETIC_TAG = 'synthetic-demo';
const AUTHOR: Actor = { id: 'synthetic-author', roles: ['contributor'] }, REVIEWER: Actor = { id: 'synthetic-fixture', roles: ['reviewer'] }, PUBLISHER: Actor = { id: 'synthetic-publisher', roles: ['publisher'] };
const RIGHTS: Rights = { creator: 'synthetic-fixture', license: 'synthetic-demo-only', permittedUses: ['reference', 'commercial-playback', 'external-provider'], evidence: 'SYNTHETIC DEMO: not real evidence', providers: ['manual-copy'] };
const REF_ONLY: Rights = { ...RIGHTS, permittedUses: ['reference'], providers: [] };

type Seed = Partial<KnowledgeRecord> & Pick<KnowledgeRecord, 'recordId' | 'kind' | 'name' | 'capabilities'>;
const rel = (type: KnowledgeRecord['relations'][number]['type'], id: string, rev = 1): KnowledgeRecord['relations'][number] => ({ type, targetId: id, targetRevision: rev });
const mk = (o: Seed): KnowledgeRecord => ({
  revision: 1, schemaVersion: 1, aliases: [], domain: 'mechanics', language: 'en', provenanceRefs: ['synthetic-demo'], reviewState: 'draft', authorId: AUTHOR.id, reviewerIds: [],
  createdAt: '2026-12-06T00:00:00Z', factStatus: 'illustrative', relations: [], parts: [], params: [], body: {}, sourceEvidence: ['SYNTHETIC DEMO: not real evidence'], ...o, tags: [SYNTHETIC_TAG, ...(o.tags ?? [])],
});
const MECH = ['assemblies', 'linkage3d'];

/** Records 'rev2' supersede revision 1 of the same id (the conflicting-revision case). */
export function seedRecords(): { records: KnowledgeRecord[]; neverSubmitted: string[]; referenceOnly: string[]; revoked: string[]; superseded: string[] } {
  const records: KnowledgeRecord[] = [
    // material
    mk({ recordId: 'syn-steel', kind: 'material', name: 'Structural steel', aliases: ['steel'], capabilities: ['core2d'], body: { summary: 'Stiff grey metal used for stems, frames and axles' } }),
    mk({ recordId: 'syn-rubber', kind: 'material', name: 'Natural rubber', aliases: ['rubber'], capabilities: ['core2d'], body: { summary: 'Elastic grippy material used for tyres and seals' } }),
    mk({ recordId: 'syn-cotton', kind: 'material', name: 'Cotton fabric', aliases: ['cotton'], capabilities: ['core2d'], body: { summary: 'Woven plant fibre fabric' } }),
    // environment
    mk({ recordId: 'syn-workshop', kind: 'environment', name: 'Workshop bench area', aliases: ['workshop'], capabilities: ['assemblies'], body: { summary: 'Flat bench with a floor, used as a neutral setting' } }),
    // physics
    mk({ recordId: 'syn-rigid-contact', kind: 'physics', name: 'Bounded rigid contact', capabilities: ['statics1'], body: { solverId: 'bounded-contact', assumptions: 'rigid bodies, dry contact, no slip', validity: 'low speed, flat contact' }, params: [{ name: 'max-speed', value: 10, unit: 'm/s' }] }),
    mk({ recordId: 'syn-cloth-sim', kind: 'physics', name: 'Cloth solver (private-only)', capabilities: ['deformable'], body: { solverId: 'none-private-only', assumptions: 'no solver exists', validity: 'none' } }),
    // objects: cube, vehicle (+wheel), valve, character, cloth
    mk({ recordId: 'syn-cube', kind: 'object', name: 'Puzzle cube three by three', aliases: ['cube', 'puzzle cube'], tags: ['cube', 'puzzle'], capabilities: ['assemblies', 'instance3d'], body: { summary: 'Cube of twenty-six cubies with six turnable faces' }, parts: [{ partId: 'face-u', role: 'faceAnchor' }, { partId: 'cubie-0', role: 'support' }],
      relations: [rel('usesMaterial', 'syn-rubber'), rel('locatedIn', 'syn-workshop')] }),
    mk({ recordId: 'syn-wheel', kind: 'object', name: 'Vehicle wheel', aliases: ['wheel'], capabilities: ['assemblies'], body: { summary: 'Rim and tyre on an axle' }, parts: [{ partId: 'rim', role: 'support' }, { partId: 'axle', role: 'axle' }], relations: [rel('usesMaterial', 'syn-rubber')] }),
    mk({ recordId: 'syn-vehicle', kind: 'object', name: 'Four-wheel vehicle', aliases: ['vehicle', 'car'], tags: ['vehicle'], capabilities: MECH, body: { summary: 'Chassis with steering column and two axles' }, parts: [{ partId: 'chassis', role: 'support' }, { partId: 'steer', role: 'steeringAnchor' }, { partId: 'axle-front', role: 'axle' }, { partId: 'axle-rear', role: 'axle' }],
      relations: [rel('hasComponent', 'syn-wheel'), rel('usesMaterial', 'syn-steel'), rel('constrainedBy', 'syn-rigid-contact')] }),
    mk({ recordId: 'syn-valve', kind: 'object', name: 'Gate valve with handwheel', aliases: ['valve', 'gate valve'], tags: ['valve'], capabilities: MECH, body: { summary: 'Handwheel turns a stem that lowers a gate onto a seat' }, parts: [{ partId: 'handwheel', role: 'handwheelAnchor' }, { partId: 'stem', role: 'axle' }, { partId: 'seat', role: 'sealSurface' }],
      relations: [rel('usesMaterial', 'syn-steel'), rel('locatedIn', 'syn-workshop')] }),
    mk({ recordId: 'syn-character', kind: 'object', name: 'Humanoid character rig', aliases: ['humanoid', 'character'], tags: ['character'], capabilities: ['rig1', 'pose3d'], body: { summary: 'Standing humanoid with two hands and a root' }, parts: [{ partId: 'hand-left', role: 'graspSurface' }, { partId: 'hand-right', role: 'graspSurface' }, { partId: 'root', role: 'support' }], }),
    mk({ recordId: 'syn-cloth', kind: 'object', name: 'Cotton cloth sheet', aliases: ['cloth', 'sheet'], tags: ['cloth'], capabilities: ['deformable'], body: { summary: 'Flat square of cotton cloth pinned along one edge' }, parts: [{ partId: 'edge-top', role: 'attachEdge' }, { partId: 'body', role: 'surface' }], relations: [rel('usesMaterial', 'syn-cotton')] }),
    mk({ recordId: 'syn-private-valve-model', kind: 'object', name: 'Private valve model variant', aliases: ['private valve'], capabilities: MECH, body: { summary: 'Reference-only valve variant; no transfer rights' }, parts: [{ partId: 'handwheel', role: 'handwheelAnchor' }] }),
    mk({ recordId: 'syn-brake-assembly', kind: 'object', name: 'Brake assembly (recalled)', aliases: ['brake assembly'], capabilities: MECH, body: { summary: 'Revoked after a takedown; must never appear' }, parts: [{ partId: 'disc', role: 'support' }] }),
    mk({ recordId: 'syn-valve-decoy', kind: 'object', name: 'Valve decoy draft', aliases: ['decoy valve'], capabilities: MECH, body: { summary: 'Never submitted; must never appear' }, parts: [{ partId: 'handwheel', role: 'handwheelAnchor' }] }),
    // actions
    mk({ recordId: 'syn-cube-face-turn', kind: 'action', name: 'Turn a cube face', aliases: ['turn cube face', 'rotate cube layer'], capabilities: ['assemblies', 'instance3d'], action: { actorRole: 'abstractSolver', targetRole: 'faceLayer', anchorRoles: ['faceAnchor'], contactRoles: ['fingertip'], durationRange: { min: 0.3, max: 1, unit: 's' } }, body: { precondition: 'any cube state', postcondition: 'nine cubies of one layer permuted by a quarter turn' }, relations: [rel('actsOn', 'syn-cube')] }),
    mk({ recordId: 'syn-drive', kind: 'action', name: 'Drive the vehicle forward', aliases: ['drive vehicle', 'move car forward'], capabilities: MECH, action: { actorRole: 'driver', targetRole: 'vehicle', anchorRoles: ['steeringAnchor'], durationRange: { min: 1, max: 10, unit: 's' } }, body: { precondition: 'vehicle on flat ground', postcondition: 'vehicle advanced along its heading' }, relations: [rel('actsOn', 'syn-vehicle'), rel('constrainedBy', 'syn-rigid-contact')] }),
    mk({ recordId: 'syn-turn-handwheel', kind: 'action', name: 'Turn the handwheel', aliases: ['close valve', 'open valve', 'turn handwheel'], capabilities: MECH, action: { actorRole: 'operator', targetRole: 'valve', anchorRoles: ['handwheelGrip'], contactRoles: ['palm'] }, body: { precondition: 'valve accessible', postcondition: 'stem moved by the turn' }, relations: [rel('actsOn', 'syn-valve')] }),
    mk({ recordId: 'syn-turn-handwheel', revision: 2, kind: 'action', name: 'Turn the handwheel', aliases: ['close valve', 'open valve', 'turn handwheel'], capabilities: MECH, action: { actorRole: 'operator', targetRole: 'valve', anchorRoles: ['handwheelAnchor'], contactRoles: ['palm'], durationRange: { min: 2, max: 8, unit: 's' } }, body: { precondition: 'valve accessible and unlocked', postcondition: 'stem moved by the turn; clockwise lowers the gate' }, relations: [rel('actsOn', 'syn-valve')] }),
    mk({ recordId: 'syn-grasp-handwheel', kind: 'action', name: 'Grasp the handwheel with both hands', aliases: ['humanoid grasp', 'grip handwheel'], capabilities: ['rig1', 'pose3d'], action: { actorRole: 'humanoid', targetRole: 'valve', anchorRoles: ['graspSurface'], contactRoles: ['palm'] }, body: { precondition: 'hands within reach', postcondition: 'both palms in contact with the rim' }, relations: [rel('actsOn', 'syn-valve'), rel('derivedFrom', 'syn-character')] }),
    mk({ recordId: 'syn-cloth-drape', kind: 'action', name: 'Drape the cloth under gravity', aliases: ['drape cloth'], capabilities: ['deformable'], action: { actorRole: 'gravity', targetRole: 'cloth', anchorRoles: ['attachEdge'] }, body: { precondition: 'cloth pinned along one edge', postcondition: 'cloth hangs from the pinned edge' }, relations: [rel('actsOn', 'syn-cloth')] }),
    // interactions
    mk({ recordId: 'syn-valve-closure', kind: 'interaction', name: 'Valve closure flow gate', aliases: ['valve flow gate', 'close the gate'], capabilities: MECH, body: { causalEffect: 'turning the handwheel clockwise lowers the stem onto the seat and stops flow' }, relations: [rel('actsOn', 'syn-valve'), rel('constrainedBy', 'syn-rigid-contact'), rel('derivedFrom', 'syn-turn-handwheel', 1)] }),
    mk({ recordId: 'syn-wheel-rolling', kind: 'interaction', name: 'Wheel rolling on ground', aliases: ['rolling wheel'], capabilities: MECH, body: { causalEffect: 'a rolling wheel advances the vehicle without slip' }, relations: [rel('actsOn', 'syn-wheel'), rel('actsOn', 'syn-vehicle'), rel('constrainedBy', 'syn-rigid-contact')] }),
    mk({ recordId: 'syn-cube-permutation', kind: 'interaction', name: 'Cube layer permutation', aliases: ['cube permutation'], capabilities: ['assemblies', 'instance3d'], body: { causalEffect: 'a quarter turn permutes eight edge and corner cubies' }, relations: [rel('actsOn', 'syn-cube')], sourceEvidence: [] }),
    // teaching
    mk({ recordId: 'syn-teach-valve', kind: 'teaching', name: 'How a gate valve closes', aliases: ['gate valve lesson'], capabilities: ['core2d'], body: { objective: 'explain how turning a handwheel closes a gate valve', summary: 'gate valve closing lesson' }, relations: [rel('teaches', 'syn-valve')] }),
    mk({ recordId: 'syn-teach-cube', kind: 'teaching', name: 'Cube face turns as permutations', aliases: ['cube permutation lesson'], capabilities: ['core2d'], body: { objective: 'see a face turn as a permutation of cubies', summary: 'cube turn permutation lesson' }, relations: [rel('teaches', 'syn-cube')] }),
    // correction (targets the superseded revision on purpose)
    mk({ recordId: 'syn-corr-valve-direction', kind: 'correction', name: 'Valve turn direction correction', capabilities: [], body: { reason: 'Clockwise closes the valve; the first draft showed the wheel turning the other way', errorClass: 'motion' }, relations: [rel('corrects', 'syn-turn-handwheel', 1)] }),
  ];
  return { records, neverSubmitted: ['syn-valve-decoy@1'], referenceOnly: ['syn-private-valve-model@1'], revoked: ['syn-brake-assembly@1'], superseded: ['syn-turn-handwheel@1'] };
}

/** Drives one record through the real state machine with synthetic actors. Returns false if the store refuses (kept as a valid exclusion). */
function advance(st: IntelligenceStore, r: KnowledgeRecord, rights: Rights): boolean {
  const key = refKey(r.recordId, r.revision);
  st.createDraft(AUTHOR, r, `seed-${key}`);
  try {
    st.transition(AUTHOR, key, 'submitted', 'ready', 1); st.transition(REVIEWER, key, 'in_review', 'start', 2); st.transition(REVIEWER, key, 'changes_requested', 'rights evidence', 3);
    st.updateDraft(AUTHOR, key, {}, 4, rights); st.transition(AUTHOR, key, 'submitted', 'rights added', 5); st.transition(REVIEWER, key, 'in_review', 'start', 6); st.transition(REVIEWER, key, 'approved', 'synthetic fixture approval', 7);
    return true;
  } catch { return false; }
}
export function approveSyntheticInto(st: IntelligenceStore, records: KnowledgeRecord[], rights: Rights = RIGHTS): string[] {
  const approved = records.filter((r) => advance(st, r, rights)).map((r) => refKey(r.recordId, r.revision));
  let pending = [...approved];
  for (let pass = 0; pass < 10 && pending.length; pass++) pending = pending.filter((k) => { try { st.transition(PUBLISHER, k, 'published', 'synthetic publish', 8); return false; } catch { return true; } });
  return approved.filter((k) => !pending.includes(k));
}
export function buildSeedStore(): { store: IntelligenceStore; published: string[]; spec: ReturnType<typeof seedRecords> } {
  const spec = seedRecords();
  const store = new IntelligenceStore(join(mkdtempSync(join(tmpdir(), 'i13-')), 'i.json'));
  const pub: string[] = [];
  const draft = spec.records.find((r) => refKey(r.recordId, r.revision) === spec.neverSubmitted[0]) as KnowledgeRecord;
  store.createDraft(AUTHOR, draft, 'seed-decoy');
  const ref = spec.records.filter((r) => spec.referenceOnly.includes(refKey(r.recordId, r.revision)));
  pub.push(...approveSyntheticInto(store, ref, REF_ONLY));
  const rest = spec.records.filter((r) => !spec.neverSubmitted.includes(refKey(r.recordId, r.revision)) && !spec.referenceOnly.includes(refKey(r.recordId, r.revision)));
  pub.push(...approveSyntheticInto(store, rest));
  // Publishing revision 2 supersedes revision 1 inside the store; that is the conflicting-revision case (revision 1 stays pinned by the closure record).
  for (const k of spec.revoked) store.transition(PUBLISHER, k, 'revoked', 'synthetic takedown', store.getRevision(PUBLISHER, k).version);
  return { store, published: pub, spec };
}

/** Guard: a synthetic record may live only in a temporary store. Returns the offending paths found under a real store directory. */
export function syntheticInRealStore(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = join(d, n); const s = statSync(p); if (s.isDirectory()) walk(p); else if (s.size < 20_000_000 && /\.(json|jsonl|bak)$/.test(n) && readFileSync(p, 'utf8').includes(SYNTHETIC_TAG)) out.push(p); } };
  walk(dir); return out;
}

/* ------------------------------------------------------------------ evaluation */

export interface GraphEvalCase { id: string; category: string; req: GraphRequest; expectIds: string[]; mustExclude: string[]; expectActions?: string[]; expectIncompatible?: string[]; decision: GroundResult['decision']; affordanceDecision?: GroundResult['affordanceDecision'] }
const base = { mode: 'auto' as const, provider: 'manual-copy' };
const M = { ...base, profile: 'mechanism3d' };
export const GRAPH_EVAL: GraphEvalCase[] = [
  { id: 'exact-id', category: 'exact lookup', req: { ...M, text: 'syn-valve', purpose: 'local-generation' }, expectIds: ['syn-valve'], mustExclude: ['syn-valve-decoy'], decision: 'ok' },
  { id: 'exact-rev', category: 'exact lookup', req: { ...M, text: 'syn-turn-handwheel@2', purpose: 'local-generation' }, expectIds: ['syn-turn-handwheel'], mustExclude: [], decision: 'ok' },
  { id: 'sem-valve', category: 'semantic', req: { ...M, text: 'close the valve', purpose: 'external-transfer', anchors: ['handwheelAnchor'], roles: ['operator'] }, expectIds: ['syn-turn-handwheel', 'syn-valve'], mustExclude: ['syn-valve-decoy', 'syn-private-valve-model', 'syn-brake-assembly'], expectActions: ['syn-turn-handwheel@2>syn-valve@1'], decision: 'ok', affordanceDecision: 'candidates' },
  { id: 'anchor-missing', category: 'affordance incompatible', req: { ...base, profile: 'articulated3d', text: 'humanoid grasp the handwheel', purpose: 'local-generation', anchors: ['handwheelAnchor'] }, expectIds: ['syn-valve'], mustExclude: [], expectIncompatible: ['syn-grasp-handwheel@1>syn-valve@1'], expectActions: ['syn-turn-handwheel@2>syn-valve@1'], decision: 'ok' },
  { id: 'sem-vehicle', category: 'semantic', req: { ...M, text: 'drive the vehicle forward', purpose: 'local-generation' }, expectIds: ['syn-vehicle', 'syn-drive'], mustExclude: ['syn-valve'], expectActions: ['syn-drive@1>syn-vehicle@1'], decision: 'ok', affordanceDecision: 'candidates' },
  { id: 'sem-cube', category: 'semantic', req: { ...M, text: 'turn a cube face', purpose: 'playback' }, expectIds: ['syn-cube', 'syn-cube-face-turn'], mustExclude: ['syn-valve'], expectActions: ['syn-cube-face-turn@1>syn-cube@1'], decision: 'ok' },
  { id: 'sem-char', category: 'semantic', req: { ...base, profile: 'articulated3d', text: 'humanoid grasp the handwheel', purpose: 'local-generation' }, expectIds: ['syn-grasp-handwheel', 'syn-character'], mustExclude: ['syn-cloth'], decision: 'ok' },
  { id: 'rig-blocked', category: 'incompatible rig (rig records dropped, valve still matches)', req: { ...M, text: 'humanoid grasp the handwheel', purpose: 'local-generation' }, expectIds: ['syn-valve'], mustExclude: ['syn-grasp-handwheel', 'syn-character'], decision: 'ok' },
  { id: 'cloth-unsupported', category: 'unsupported', req: { ...M, text: 'drape cloth', purpose: 'local-generation' }, expectIds: [], mustExclude: ['syn-cloth-drape', 'syn-cloth'], decision: 'unsupported' },
  { id: 'hard-negative', category: 'hard negative', req: { ...M, text: 'wheel', purpose: 'local-generation' }, expectIds: ['syn-wheel'], mustExclude: ['syn-valve', 'syn-cube'], decision: 'ok' },
  { id: 'rights-local', category: 'rights: allowed purpose', req: { ...M, text: 'private valve model variant', purpose: 'local-generation' }, expectIds: ['syn-private-valve-model'], mustExclude: [], decision: 'ok' },
  { id: 'rights-blocked', category: 'rights-blocked transfer', req: { ...M, text: 'private valve model variant', purpose: 'external-transfer' }, expectIds: [], mustExclude: ['syn-private-valve-model'], decision: 'ok' },
  { id: 'revoked', category: 'revoked', req: { ...M, text: 'brake assembly', purpose: 'local-generation' }, expectIds: [], mustExclude: ['syn-brake-assembly'], decision: 'none' },
  { id: 'training-blocked', category: 'purpose not granted', req: { ...M, text: 'gate valve', purpose: 'training' }, expectIds: [], mustExclude: ['syn-valve'], decision: 'none' },
  { id: 'teaching', category: 'teaching bank', req: { ...M, text: 'how a gate valve closes', purpose: 'local-generation' }, expectIds: ['syn-teach-valve'], mustExclude: ['syn-teach-cube'], decision: 'ok' },
  { id: 'clarify', category: 'clarify', req: { ...M, text: 'x', purpose: 'local-generation' }, expectIds: [], mustExclude: [], decision: 'clarify' },
];

const ids = (keys: string[]): string[] => [...new Set(keys.map((k) => k.split('@')[0] as string))];
/** precision/recall are over the ranked top results only (seeds); recallWithExpansion also counts records added by graph/related expansion. */
export interface MethodScore { precisionAt5: number; recallAt5: number; recallWithExpansion: number; hardNegativeViolations: number; avgMs: number }
export interface GraphEvalReport { cases: { id: string; category: string; pass: boolean; problems: string[]; got: string[]; baselineGot: string[] }[]; passed: number; total: number; baseline: MethodScore; improved: MethodScore; kindsCovered: string[]; cacheCheck: { hits: number; misses: number }; note: string }
export function runGraphEval(): GraphEvalReport {
  const { store } = buildSeedStore();
  const q = (x: Parameters<IntelligenceStore['queryApproved']>[0]) => store.queryApproved(x);
  const useOf = { 'local-generation': 'reference', playback: 'commercial-playback', 'external-transfer': 'external-provider', training: 'training' } as const;
  const index = new RetrievalIndex();
  const rows = GRAPH_EVAL.map((c) => {
    const r = groundRequest(q, c.req, { index });
    const b = retrieveForRequest(q, { text: c.req.text, mode: c.req.mode, ...(c.req.profile ? { profile: c.req.profile } : {}), use: useOf[c.req.purpose], ...(c.req.provider ? { provider: c.req.provider } : {}), limit: 5 });
    const got = ids(r.items.map((i) => i.key)), baselineGot = ids(b.items.map((i) => refKey(i.record.recordId, i.record.revision)));
    const gotTop = ids(r.items.filter((i) => i.role === 'seed').map((i) => i.key)), baseTop = ids(b.items.filter((i) => !i.related).map((i) => refKey(i.record.recordId, i.record.revision)));
    const problems: string[] = [];
    for (const id of c.expectIds) if (!got.includes(id)) problems.push(`missing ${id}`);
    for (const id of c.mustExclude) if (got.includes(id) || JSON.stringify(r).includes(`"${id}`) || JSON.stringify(r).includes(`${id}@`)) problems.push(`must exclude ${id}`);
    for (const a of c.expectIncompatible ?? []) if (!r.affordances.some((x) => `${x.action}>${x.target}` === a && !x.compatible)) problems.push(`missing incompatible affordance ${a}`);
    for (const a of c.expectActions ?? []) if (!r.affordances.some((x) => `${x.action}>${x.target}` === a && x.compatible)) problems.push(`missing compatible affordance ${a}`);
    if (r.decision !== c.decision) problems.push(`decision ${r.decision} != ${c.decision}`);
    if (c.affordanceDecision && r.affordanceDecision !== c.affordanceDecision) problems.push(`affordanceDecision ${r.affordanceDecision} != ${c.affordanceDecision}`);
    return { c, got, baselineGot, gotTop, baseTop, entry: { id: c.id, category: c.category, pass: problems.length === 0, problems, got, baselineGot } };
  });
  const score = (pick: (r: (typeof rows)[number]) => string[], all: (r: (typeof rows)[number]) => string[], ms: number): MethodScore => {
    let p = 0, rc = 0, re = 0, n = 0, neg = 0;
    for (const r of rows) {
      for (const x of r.c.mustExclude) if (all(r).includes(x)) neg++;
      if (!r.c.expectIds.length) continue;
      const g = pick(r), hit = r.c.expectIds.filter((e) => g.includes(e)).length;
      p += g.length ? hit / g.length : 0; rc += hit / r.c.expectIds.length; re += r.c.expectIds.filter((e) => all(r).includes(e)).length / r.c.expectIds.length; n++;
    }
    return { precisionAt5: +(p / n).toFixed(3), recallAt5: +(rc / n).toFixed(3), recallWithExpansion: +(re / n).toFixed(3), hardNegativeViolations: neg, avgMs: +ms.toFixed(3) };
  };
  const time = (f: (c: GraphEvalCase) => unknown): number => { const t = performance.now(); for (let i = 0; i < 20; i++) for (const c of GRAPH_EVAL) f(c); return (performance.now() - t) / (20 * GRAPH_EVAL.length); };
  const msBase = time((c) => retrieveForRequest(q, { text: c.req.text, mode: c.req.mode, ...(c.req.profile ? { profile: c.req.profile } : {}), use: useOf[c.req.purpose], ...(c.req.provider ? { provider: c.req.provider } : {}), limit: 5 }));
  const msNew = time((c) => groundRequest(q, c.req));
  const kinds = [...new Set(seedRecords().records.map((r) => r.kind))].sort();
  return { cases: rows.map((r) => r.entry), passed: rows.filter((r) => r.entry.pass).length, total: rows.length, baseline: score((r) => r.baseTop, (r) => r.baselineGot, msBase), improved: score((r) => r.gotTop, (r) => r.got, msNew), kindsCovered: kinds, cacheCheck: { hits: index.hits, misses: index.misses },
    note: `${GRAPH_EVAL.length} synthetic cases over ${seedRecords().records.length} synthetic records in a temporary store; latency is the mean of 20 in-process runs on this machine (JSON file store, no cache); not a production measurement` };
}

/* ------------------------------------------------------------------ acceptance proof */

const FORBIDDEN = ['syn-valve-decoy', 'syn-brake-assembly'];
export function runGraphProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (n: string, pass: boolean, d = ''): void => { if (!pass) ok = false; print(`${pass ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const ev = runGraphEval();
  for (const c of ev.cases) check(`eval ${c.id} (${c.category})`, c.pass, c.problems.join('; '));
  print(`METRIC baseline(AM10 lexical)  P@5=${ev.baseline.precisionAt5} R@5=${ev.baseline.recallAt5} R(expanded)=${ev.baseline.recallWithExpansion} hardNegativeViolations=${ev.baseline.hardNegativeViolations} avg=${ev.baseline.avgMs}ms`);
  print(`METRIC improved(I13 graph)     P@5=${ev.improved.precisionAt5} R@5=${ev.improved.recallAt5} R(expanded)=${ev.improved.recallWithExpansion} hardNegativeViolations=${ev.improved.hardNegativeViolations} avg=${ev.improved.avgMs}ms`);
  print(`NOTE   ${ev.note}`);
  check('seed spans all eight kinds (banks = KINDS, interpretation)', JSON.stringify(ev.kindsCovered) === JSON.stringify([...KINDS].sort()), ev.kindsCovered.join(','));
  check('improved retrieval never leaks a hard negative', ev.improved.hardNegativeViolations === 0);

  const { store, published, spec } = buildSeedStore();
  const q = (x: Parameters<IntelligenceStore['queryApproved']>[0]) => store.queryApproved(x);
  const M: GraphRequest = { mode: 'auto', profile: 'mechanism3d', provider: 'manual-copy', text: 'close the valve', purpose: 'external-transfer', anchors: ['handwheelAnchor'] };
  const r1 = groundRequest(q, M);
  check('a never-submitted draft is not published', !published.includes('syn-valve-decoy@1'), `${published.length} published`);

  // no leak across every purpose and several queries
  const blob = (['local-generation', 'playback', 'external-transfer', 'training'] as const).flatMap((purpose) => ['valve', 'brake assembly', 'valve decoy draft', 'syn-valve-decoy', 'syn-brake-assembly@1', 'private valve model variant'].map((text) => JSON.stringify(groundRequest(q, { ...M, text, purpose, anchors: undefined } as GraphRequest)))).join('\n');
  check('draft and revoked ids never appear in any retrieval/grounding output', FORBIDDEN.every((id) => !blob.includes(id)));
  const ext = JSON.stringify(groundRequest(q, { ...M, text: 'private valve model variant' }));
  check('reference-only record cannot leak into external transfer output or public summary', !ext.includes('syn-private-valve-model') && true);
  const pub = r1.publicSummary;
  check('public summary carries decision/count only (no ids, no omitted totals)', Object.keys(pub).sort().join() === 'count,decision,reason' && !JSON.stringify(pub).match(/syn-|omitted|blocked/));
  check('external transfer carries no asset digests', r1.grounding.assets.length === 0);
  check('refused: actor without the purpose, and transfer without provider', groundRequest(q, { ...M, actorPurposes: ['local-generation'] }).decision === 'refused' && groundRequest(q, { ...M, provider: undefined } as GraphRequest).decision === 'refused');

  // determinism, snapshot, evidence
  const r2 = groundRequest(q, M);
  const other = buildSeedStore().store, r3 = groundRequest((x) => other.queryApproved(x), M);
  check('deterministic: same query + snapshot gives the same result digest, even from a separately built store', r1.evidence.resultDigest === r2.evidence.resultDigest && r1.evidence.resultDigest === r3.evidence.resultDigest && r1.snapshot === r3.snapshot, r1.evidence.resultDigest.slice(0, 16));
  print(`EVIDENCE query=${r1.evidence.query}`); print(`EVIDENCE snapshot=${r1.snapshot} pinned=${r1.evidence.pinned.join(',')}`);

  // conflicting revision
  check('conflicting revision: stale pin to superseded revision is reported, not followed; rev 2 is the candidate', r1.diagnostics.some((d) => d.code === 'revision-conflict' && d.key === 'syn-valve-closure@1' && /syn-turn-handwheel@1/.test(d.detail)) && r1.affordances.some((a) => a.action === 'syn-turn-handwheel@2' && a.compatible) && !r1.items.some((i) => i.key === 'syn-turn-handwheel@1'));
  check('correction attached read-only to its approved target', r1.corrections.some((c) => c.key === 'syn-corr-valve-direction@1'));
  check('no action is auto-selected', r1.selectedAction === null);
  check('fact vs approximation and missing-evidence diagnostics present', r1.grounding.approximations.length > 0 && groundRequest(q, { ...M, text: 'syn-cube-permutation' }).diagnostics.some((d) => d.code === 'no-source-evidence'));

  // bounds
  const wide = groundRequest(q, { ...M, text: 'syn-vehicle', anchors: undefined, budget: { maxDepth: 4, maxNodes: 64, maxEdges: 128 } } as GraphRequest);
  const tight = groundRequest(q, { ...M, text: 'syn-vehicle', anchors: undefined, budget: { maxDepth: 1, maxNodes: 3, maxEdges: 2 } } as GraphRequest);
  const d1 = groundRequest(q, { ...M, text: 'syn-vehicle', anchors: undefined, budget: { maxDepth: 1 } } as GraphRequest);
  check('graph expansion is bounded by nodes/edges/depth and reports truncation', tight.items.length <= 3 && tight.edges.length <= 2 && tight.trace.truncated && wide.items.length > tight.items.length && d1.edges.every((e) => e.depth <= 1), `wide ${wide.items.length} nodes/${wide.edges.length} edges, tight ${tight.items.length}/${tight.edges.length}`);
  check('hard caps hold for oversized requested budgets', groundRequest(q, { ...M, text: 'syn-vehicle', budget: { maxNodes: 99999, maxDepth: 99, maxEdges: 99999, maxBytes: 9e9 } } as GraphRequest).items.length <= 64);

  // new approval / revocation, cache, no rebuild
  const index = new RetrievalIndex();
  const rg = (text: string) => groundRequest(q, { ...M, text, purpose: 'local-generation', anchors: undefined } as GraphRequest, { index });
  const a = rg('pressure gauge'), a2 = rg('pressure gauge');
  check('cache serves a repeat query for the same snapshot', index.hits === 1 && a.evidence.resultDigest === a2.evidence.resultDigest);
  check('before approval the new record is not retrievable', a.items.length === 0);
  const gauge: KnowledgeRecord = mk({ recordId: 'syn-pressure-gauge', kind: 'object', name: 'Pressure gauge', aliases: ['pressure gauge'], capabilities: ['assemblies'], body: { summary: 'Dial showing line pressure' }, parts: [{ partId: 'dial', role: 'support' }] });
  approveSyntheticInto(store, [gauge]);
  const b = rg('pressure gauge');
  check('a newly approved record is retrievable immediately (new snapshot, no rebuild, no retrain)', b.items.some((i) => i.key === 'syn-pressure-gauge@1') && b.snapshot !== a.snapshot && !b.trace.cacheHit);
  store.transition(PUBLISHER, 'syn-pressure-gauge@1', 'revoked', 'synthetic takedown', store.getRevision(PUBLISHER, 'syn-pressure-gauge@1').version);
  const c = rg('pressure gauge');
  check('revocation removes it at once and cannot be served from cache', c.items.length === 0 && c.snapshot === a.snapshot && !JSON.stringify(c).includes('syn-pressure-gauge'));

  // pinned package reproducibility
  const pinned = r1.evidence.pinned.filter((k) => store.getRevision({ id: 'synthetic-fixture', roles: ['reviewer'] }, k).record.reviewState === 'published');
  const snap = store.snapshotRevisionSet(pinned);
  check('pinned exact revisions + digests reproduce the grounding (older package unchanged)', snap.keys.length === pinned.length && pinned.every((k) => r1.grounding.pinned.find((p) => p.key === k)?.digest === snap.digests[k]), `${pinned.length} pinned`);
  let src: unknown; try { src = JSON.parse(readFileSync(join(process.cwd(), 'lessons', 'examples', 'smoke-circle-starter.json'), 'utf8')); } catch { src = undefined; }
  if (src) {
    const h = (): string => createHash('sha256').update(compile(src as never).bytes ?? new Uint8Array()).digest('hex');
    const before = h(); approveSyntheticInto(store, [mk({ recordId: 'syn-extra', kind: 'material', name: 'Extra material', capabilities: ['core2d'], body: { summary: 'x' } })]);
    check('an existing compiled package is byte-identical after new knowledge is approved (compile does not read the private store)', before === h(), before.slice(0, 16));
  } else print('NOT RUN  compiled-package comparison (lessons/examples/smoke-circle-starter.json not found from this directory)');

  // embeddings policy
  const lex: EmbeddingAdapter = { id: 'synthetic-local-test', local: true, rank: () => new Map([['syn-wheel@1', 0.9]]) };
  const remote: EmbeddingAdapter = { id: 'synthetic-remote-test', local: false, providerId: 'other', rank: () => new Map() };
  const e0 = groundRequest(q, { ...M, text: 'doughnut', purpose: 'local-generation', anchors: undefined } as GraphRequest);
  const e1 = groundRequest(q, { ...M, text: 'doughnut', purpose: 'local-generation', anchors: undefined } as GraphRequest, { embedding: { enabled: true, baselineMeasured: false, adapter: lex } });
  const e2 = groundRequest(q, { ...M, text: 'doughnut', purpose: 'local-generation', anchors: undefined } as GraphRequest, { embedding: { enabled: true, baselineMeasured: true, adapter: remote } });
  const e3 = groundRequest(q, { ...M, text: 'doughnut', purpose: 'local-generation', anchors: undefined } as GraphRequest, { embedding: { enabled: true, baselineMeasured: true, adapter: lex } });
  check('embeddings: off by default; refused before baseline; refused for a non-local adapter without transfer rights; used only when policy allows', !e0.trace.embedding.used && !e1.trace.embedding.used && !e2.trace.embedding.used && e3.trace.embedding.used && e3.items.some((i) => i.key === 'syn-wheel@1') && !e0.items.some((i) => i.key === 'syn-wheel@1'), '(test adapter is a stub, not a model)');
  check('retrieval activation evidence: no bank, asset, provider call', r1.trace.activation.providerCalls === 0 && r1.trace.activation.assetsLoaded === 0 && r1.trace.activation.banksLoaded.length === 0);
  const real = syntheticInRealStore(join(process.cwd(), 'local', 'intelligence'));
  check('no synthetic-demo record exists in the real local store', real.length === 0, real.join(', '));
  void spec;
  print('NOT RUN  PostgreSQL/pgvector filtered search (not available here); private-cloud adapter (contract only: QueryFn); real contributor data; browser/Studio; full npm run check');
  return ok;
}
