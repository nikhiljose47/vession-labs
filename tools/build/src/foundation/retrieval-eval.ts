/** AM10 — small versioned retrieval evaluation set over SYNTHETIC fixture records (never real contributor data). Measures retrieval and exclusion only.
 *  Valid-compile results and reviewed visual/physical quality are NOT measured here and are reported NOT RUN. */
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtureRecords, type KnowledgeRecord } from './knowledge.js';
import { retrieveForRequest, type Decision } from './retrieval.js';
import { IntelligenceStore, type Actor } from './store.js';
import type { Mode } from './route.js';

export const EVAL_VERSION = 1;
export interface EvalCase { id: string; category: string; text: string; mode: Mode; expectIds: string[]; mustExclude: string[]; decision: Decision; projected2d?: string[] }
export const EVAL_CASES: EvalCase[] = [
  { id: 'geo2d', category: '2D geometry', text: 'pythagoras diagram triangle', mode: '2d', expectIds: ['pythagoras-diagram'], mustExclude: ['gear-a', 'robot-arm'], decision: 'ok' },
  { id: 'obj3d', category: 'basic 3D object', text: 'gear', mode: '3d', expectIds: ['gear-a'], mustExclude: ['robot-arm'], decision: 'ok' },
  { id: 'mech', category: 'rigid mechanism', text: 'chain drive crank mechanism', mode: 'auto', expectIds: ['chain-drive'], mustExclude: ['pedal-stroke'], decision: 'ok' },
  { id: 'char', category: 'character action', text: 'rider pedal stroke human', mode: 'auto', expectIds: ['bike-crank'], mustExclude: ['rider-rig', 'pedal-stroke', 'human-cube-turn'], decision: 'ok' },
  { id: 'deform', category: 'cached deformation', text: 'cloth drape deformable', mode: 'auto', expectIds: [], mustExclude: ['cloth-drape'], decision: 'none' },
  { id: 'media', category: 'media illustration', text: 'smoke fluid particles flow', mode: 'auto', expectIds: [], mustExclude: [], decision: 'none' },
  { id: 'proj2d', category: '2D projection of shared object', text: 'bicycle', mode: '2d', expectIds: ['bicycle'], mustExclude: ['gear-a', 'bike-wheel'], decision: 'ok', projected2d: ['bicycle'] },
  { id: 'revoked', category: 'revoked excluded', text: 'human cube turn', mode: 'auto', expectIds: ['cube-face-turn'], mustExclude: ['human-cube-turn'], decision: 'ok' },
  { id: 'gear2d', category: 'unsupported in explicit 2D', text: 'gear', mode: '2d', expectIds: [], mustExclude: ['gear-a'], decision: 'unsupported' },
  { id: 'short', category: 'unsupported/clarify', text: 'x', mode: 'auto', expectIds: [], mustExclude: [], decision: 'clarify' },
];
/** Train/eval grouping is by object family (root id hash), so related records never straddle a split. Training rights stay separate; no model is trained here. */
export const splitOf = (familyRoot: string): 'train' | 'eval' => (createHash('sha256').update(familyRoot).digest()[0] ?? 0) % 4 === 0 ? 'eval' : 'train';

const A: Actor = { id: 'alice', roles: ['contributor'] }, R: Actor = { id: 'bob', roles: ['reviewer'] }, P: Actor = { id: 'pat', roles: ['publisher'] };
const OK = { creator: 'in-house', license: 'original', permittedUses: ['reference', 'external-provider'] as never, evidence: 'synthetic fixture', providers: ['manual-copy'] };
/** Builds a temporary store: all fixtures published and cleared, except three deliberate exclusions (pending, prohibited purpose, revoked). */
export function buildEvalStore(): IntelligenceStore {
  const st = new IntelligenceStore(join(mkdtempSync(join(tmpdir(), 'am10-')), 'i.json'));
  const all = fixtureRecords() as KnowledgeRecord[];
  for (const r of all) st.createDraft(A, r, `s-${r.recordId}`);
  const approved: string[] = [];
  for (const r of all) {
    const key = `${r.recordId}@${r.revision}`;
    if (r.recordId === 'cloth-drape') continue; // pending: never submitted
    const rights = r.recordId === 'rider-rig' ? { ...OK, permittedUses: ['reference'] as never } : OK; // prohibited purpose
    st.transition(A, key, 'submitted', 'ready', 1); st.transition(R, key, 'in_review', 'start', 2); st.transition(R, key, 'changes_requested', 'rights', 3);
    st.updateDraft(A, key, {}, 4, rights);
    st.transition(A, key, 'submitted', 'rights', 5); st.transition(R, key, 'in_review', 'start', 6);
    try { st.transition(R, key, 'approved', 'ok', 7); approved.push(key); } catch { /* incomplete fixture stays unapproved: also a valid exclusion */ }
  }
  // Publication needs referenced revisions published first: repeat until no progress.
  let pending = [...approved];
  for (let pass = 0; pass < 8 && pending.length; pass++) pending = pending.filter((key) => { try { st.transition(P, key, 'published', 'go', 8); return false; } catch { return true; } });
  try { st.transition(P, 'human-cube-turn@1', 'revoked', 'takedown test', 9); } catch { /* not published in this run */ }
  return st;
}
export interface EvalReport { version: number; cases: { id: string; category: string; pass: boolean; got: string[]; decision: Decision; problems: string[] }[]; passed: number; total: number; exclusionViolations: number; relevantHit: string; notRun: string[]; splits: Record<string, 'train' | 'eval'> }
export function runRetrievalEval(): EvalReport {
  const st = buildEvalStore();
  const q = (x: Parameters<IntelligenceStore['queryApproved']>[0]) => st.queryApproved(x);
  let violations = 0, wanted = 0, found = 0;
  const cases = EVAL_CASES.map((c) => {
    const r = retrieveForRequest(q, { text: c.text, mode: c.mode, use: 'external-provider', provider: 'manual-copy', limit: 5 });
    const got = r.items.map((i) => i.record.recordId), problems: string[] = [];
    for (const id of c.expectIds) { wanted++; if (got.includes(id)) found++; else problems.push(`missing ${id}`); }
    for (const id of c.mustExclude) if (got.includes(id)) { violations++; problems.push(`must exclude ${id}`); }
    if (r.decision !== c.decision) problems.push(`decision ${r.decision} != ${c.decision}`);
    for (const id of c.projected2d ?? []) if (!r.trace.projected2d.some((k) => k.startsWith(id + '@'))) problems.push(`${id} not projected to 2D`);
    if (c.mode === '2d' && (r.trace.activation.banksLoaded.length || r.trace.activation.assetsLoaded || r.trace.activation.embeddingsUsed || r.trace.activation.providerCalls)) problems.push('2D request activated something');
    return { id: c.id, category: c.category, pass: problems.length === 0, got, decision: r.decision, problems };
  });
  const splits: Record<string, 'train' | 'eval'> = {};
  for (const r of fixtureRecords()) splits[r.recordId] = splitOf((r.relations.find((x) => x.type === 'partOf' || x.type === 'instanceOf' || x.type === 'hasComponent')?.targetId) ?? r.recordId);
  return { version: EVAL_VERSION, cases, passed: cases.filter((c) => c.pass).length, total: cases.length, exclusionViolations: violations, relevantHit: `${found}/${wanted}`, notRun: ['valid-compile rate of generated output', 'reviewed visual/physical quality'], splits };
}
