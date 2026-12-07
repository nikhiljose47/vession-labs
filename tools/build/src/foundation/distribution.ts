/** I14 — private distribution provenance: the dependency closure of a distributed package, the rights it relied on, and what has
 *  since become unusable. Pure over a lookup; storage is the existing review ledger (security.ts). Nothing here enters a bundle or the wire. */
import type { AssetManifest } from './assets.js';
import { refKey, type KnowledgeRecord, type RelType } from './knowledge.js';
import { assessRights, type RightsDossier } from './security.js';
import type { Rights } from './store.js';
import { assetDigests } from './dataset.js';

/** Content dependencies (owner decision). partOf, supportsAction, locatedIn, teaches and corrects are not followed. */
export const DEPENDENCY_RELATIONS: readonly RelType[] = ['hasComponent', 'instanceOf', 'usesMaterial', 'actsOn', 'constrainedBy', 'derivedFrom'];
const MAX_DEPTH = 16, MAX_NODES = 512;

export interface DistributionLookup {
  record(key: string): { record: KnowledgeRecord; rights?: Rights } | undefined;
  asset(digest: string): AssetManifest | undefined;
}
export interface RightsSnapshot { license: string; creator: string; permittedUses: string[]; expiresAt?: string; attribution?: string; territories?: string[] }
export interface Closure {
  keys: string[];
  /** Shipped or record-attached files: need published + playback + redistribution. */
  assets: string[];
  /** Originals the files above derive from. Not shipped: must exist, not be revoked and keep valid rights. */
  originals: string[];
  /** Corrected revisions, for private audit only; they need not stay distributable. */
  corrected: string[];
  rights: Record<string, RightsSnapshot>;
  problems: string[];
}

const snapshot = (r: Rights): RightsSnapshot => {
  const d = r as RightsDossier;
  return { license: d.license, creator: d.creator, permittedUses: [...d.permittedUses], ...(d.expiresAt ? { expiresAt: d.expiresAt } : {}), ...(d.attribution ? { attribution: d.attribution } : {}), ...(d.territories ? { territories: [...d.territories] } : {}) };
};
const shipProblems = (r: Rights | undefined, now: string): string[] => [...new Set([...assessRights(r as RightsDossier | undefined, 'commercial-display', now).problems, ...assessRights(r as RightsDossier | undefined, 'redistribution', now).problems])];

/** `fresh` gates a new distribution (records must be published now). Otherwise it judges an already distributed one, where a superseded revision is not a fault. */
export function recordProblems(l: DistributionLookup, key: string, now: string, fresh: boolean): string[] {
  const s = l.record(key);
  if (!s) return [`record ${key}: missing`];
  const state = s.record.reviewState;
  if (state !== 'published' && (fresh || state !== 'superseded')) return [`record ${key}: ${state}`];
  return shipProblems(s.rights, now).map((p) => `record ${key}: ${p}`);
}
export function assetProblems(l: DistributionLookup, digest: string, now: string, original = false): string[] {
  const m = l.asset(digest), name = `${original ? 'original' : 'asset'} ${digest.slice(0, 12)}`;
  if (!m) return [`${name}: missing`];
  if (original) return [...(m.state === 'revoked' ? [`${name}: revoked`] : []), ...assessRights(m.rights as RightsDossier, 'reference', now).problems.map((p) => `${name}: ${p}`)];
  return [...(m.state === 'published' ? [] : [`${name}: ${m.state}`]), ...shipProblems(m.rights, now).map((p) => `${name}: ${p}`)];
}

/** A key that lies on a directed cycle, if any. */
function findCycle(edges: ReadonlyMap<string, readonly string[]>): string | undefined {
  const state = new Map<string, 'open' | 'done'>();
  const visit = (k: string): string | undefined => {
    if (state.get(k) === 'done') return undefined;
    if (state.get(k) === 'open') return k;
    state.set(k, 'open');
    for (const t of edges.get(k) ?? []) { const hit = visit(t); if (hit) return hit; }
    state.set(k, 'done');
    return undefined;
  };
  for (const k of edges.keys()) { const hit = visit(k); if (hit) return hit; }
  return undefined;
}

/** Recursive, deduplicated, cycle-detecting and bounded closure of what was actually used. Every direct key is included whatever its kind. */
export function dependencyClosure(l: DistributionLookup, directKeys: readonly string[], directAssets: readonly string[], now: string): Closure {
  const problems: string[] = [], rights: Record<string, RightsSnapshot> = {};
  const seen = new Set<string>(), assets = new Set<string>(directAssets), originals = new Set<string>(), corrected = new Set<string>();
  const queue = [...new Set(directKeys)].map((key) => ({ key, depth: 0 }));
  // Everything must be published now, except a record's own earlier revision reached only as lineage: that one may be superseded.
  const strict = new Set<string>(directKeys), edges = new Map<string, string[]>();
  while (queue.length) {
    const { key, depth } = queue.shift() as { key: string; depth: number };
    if (seen.has(key)) continue;
    if (depth > MAX_DEPTH || seen.size >= MAX_NODES) { problems.push(`dependencies exceed the limit (depth ${MAX_DEPTH}, ${MAX_NODES} records) at ${key}`); break; }
    seen.add(key);
    const s = l.record(key);
    if (!s) continue;
    if (s.rights) rights[key] = snapshot(s.rights);
    for (const d of assetDigests(s.record)) assets.add(d);
    for (const rel of s.record.relations) {
      const target = refKey(rel.targetId, rel.targetRevision);
      if (rel.type === 'corrects') { corrected.add(target); continue; }
      if (!DEPENDENCY_RELATIONS.includes(rel.type)) continue;
      const lineage = rel.type === 'derivedFrom' && rel.targetId === s.record.recordId;
      if (lineage && rel.targetRevision >= s.record.revision) { problems.push(`record ${key}: invalid lineage, derived from ${target}`); continue; }
      if (!lineage) strict.add(target);
      edges.set(key, [...(edges.get(key) ?? []), target]);
      // A revision chain is not content depth; MAX_NODES still bounds it.
      queue.push({ key: target, depth: lineage ? depth : depth + 1 });
    }
  }
  for (const key of seen) problems.push(...recordProblems(l, key, now, strict.has(key)));
  const cycle = findCycle(edges);
  if (cycle) problems.push(`dependency cycle through ${cycle}`);
  for (const digest of assets) {
    problems.push(...assetProblems(l, digest, now));
    let m = l.asset(digest);
    if (m) rights[digest] = snapshot(m.rights);
    for (let depth = 0; m?.originDigest && depth < MAX_DEPTH && !originals.has(m.originDigest); depth++) {
      const origin: string = m.originDigest;
      originals.add(origin);
      problems.push(...assetProblems(l, origin, now, true));
      m = l.asset(origin);
      if (m) rights[origin] = snapshot(m.rights);
    }
  }
  return { keys: [...seen].sort(), assets: [...assets].sort(), originals: [...originals].sort(), corrected: [...corrected].sort(), rights, problems: [...new Set(problems)] };
}

export interface DistributedLesson { lessonId: string; revision: number; locale: string; lessonSha256: string; provenance: 'captured' | 'declared' | 'captured+declared'; noIntelligenceUsed: boolean; declaredBy?: string; requestIds: string[]; keys: string[]; assets: string[] }
export interface DistributionEntry {
  keys: string[]; assets: string[];
  /** Present for real distributions; entries registered by older proofs have only keys and assets. */
  at?: string; by?: string; originals?: string[]; corrected?: string[]; rights?: Record<string, RightsSnapshot>; lessons?: DistributedLesson[];
}
export interface Remediation { packageId: string; status: 'replaced' | 'withdrawn'; replacement?: string; note: string; by: string; at: string; issues: string[] }
export interface DistributionView extends DistributionEntry { packageId: string; issues: string[]; flag: 'clean' | 'needs-remediation' | 'remediated'; remediations: Remediation[] }

/** Judged live, so record revocation, asset revocation and rights expiry are all seen. A new issue reopens a remediated package. */
export function viewDistribution(l: DistributionLookup, packageId: string, e: DistributionEntry, remediations: readonly Remediation[], now: string): DistributionView {
  const issues = [...new Set([...e.keys.flatMap((k) => recordProblems(l, k, now, false)), ...e.assets.flatMap((d) => assetProblems(l, d, now)), ...(e.originals ?? []).flatMap((d) => assetProblems(l, d, now, true))])];
  const mine = remediations.filter((r) => r.packageId === packageId);
  const covered = new Set(mine.flatMap((r) => r.issues));
  return { ...e, packageId, issues, remediations: mine, flag: !issues.length ? 'clean' : issues.every((i) => covered.has(i)) ? 'remediated' : 'needs-remediation' };
}
