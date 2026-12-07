/** I14 — private training-dataset manifest builder (development tooling; never shipped; trains nothing, calls nothing).
 *  Pure function over records the caller is already authorised to read. Eligibility = published AND rights permit `training` AND not expired AND
 *  (when a consent dossier exists) training consent obtained. Revoked, superseded, draft and rights-ineligible records are excluded; the manifest
 *  reports only category counts of exclusions, never their ids. Splits are by FAMILY (connected components over relations plus near-duplicate names/tags),
 *  so related records and near duplicates never straddle train and eval. */
import { createHash } from 'node:crypto';
import { refKey, revisionId, type KnowledgeRecord } from './knowledge.js';
import { splitOf } from './retrieval-eval.js';
import { SYNTHETIC_TAG } from './retrieval.js';
import type { Rights } from './store.js';

export const DATASET_FORMAT = 'vession.intelligence.dataset/1';
export interface DatasetInput { record: KnowledgeRecord; rights: (Rights & { consent?: { obtained?: boolean; trainingConsent?: boolean } }) | null }
export interface DatasetEntry { key: string; digest: string; kind: string; family: string; split: 'train' | 'eval'; license: string; creator: string; labels: { kind: string; domain: string; tags: string[]; capabilities: string[] }; lineage: string[]; factStatus: string; assets: string[] }
export type PriorSplit = 'train' | 'eval' | 'quarantined';
export interface DatasetOptions { /** Splits fixed by earlier released versions, by record id. */ prior?: ReadonlyMap<string, PriorSplit>; /** Whether an attached asset may be trained on. */ assetOk?: (digest: string) => boolean; nearDuplicate?: number }
export interface DatasetManifest {
  format: typeof DATASET_FORMAT; version: number; entries: DatasetEntry[]; families: number; counts: { train: number; eval: number; total: number }; excluded: Record<string, number>;
  leakage: { crossSplitFamilies: number; crossSplitNearDuplicates: number }; heldOutReserved: boolean; manifestSha256: string;
  note: string;
}
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const bag = (r: KnowledgeRecord): Set<string> => new Set(`${norm(r.name)} ${r.tags.map(norm).join(' ')}`.split(' ').filter((w) => w.length > 2 && w !== 'synthetic' && w !== 'demo'));
const jaccard = (a: Set<string>, b: Set<string>): number => { let i = 0; for (const x of a) if (b.has(x)) i++; return a.size + b.size - i === 0 ? 0 : i / (a.size + b.size - i); };

export function eligibleForTraining(i: DatasetInput, nowIso: string): string | undefined {
  const r = i.record;
  if (r.reviewState !== 'published') return 'not-published';
  if (r.tags.includes(SYNTHETIC_TAG)) return 'synthetic';
  if (r.kind === 'correction') return 'correction-not-training-data';
  if (!i.rights?.permittedUses.includes('training')) return 'rights-training';
  if (i.rights.expiresAt !== undefined && !(Date.parse(i.rights.expiresAt) > Date.parse(nowIso))) return 'rights-expired';
  if (i.rights.consent && !(i.rights.consent.obtained && i.rights.consent.trainingConsent)) return 'consent';
  return undefined;
}

export const assetDigests = (r: KnowledgeRecord): string[] => [...new Set((r.representations ?? []).map((x) => x.assetDigest).filter((d): d is string => typeof d === 'string'))].sort();

export function buildDatasetManifest(inputs: readonly DatasetInput[], nowIso: string, options: DatasetOptions = {}): DatasetManifest {
  return buildDataset(inputs, nowIso, options).manifest;
}

export function buildDataset(inputs: readonly DatasetInput[], nowIso: string, options: DatasetOptions = {}): { manifest: DatasetManifest; quarantinedIds: string[] } {
  const nearDuplicate = options.nearDuplicate ?? 0.8, prior = options.prior ?? new Map<string, PriorSplit>();
  const excluded: Record<string, number> = {}, ok: DatasetInput[] = [];
  for (const i of inputs) { const why = eligibleForTraining(i, nowIso) ?? (options.assetOk && !assetDigests(i.record).every(options.assetOk) ? 'asset-rights' : undefined); if (why) excluded[why] = (excluded[why] ?? 0) + 1; else ok.push(i); }
  ok.sort((a, b) => refKey(a.record.recordId, a.record.revision).localeCompare(refKey(b.record.recordId, b.record.revision)));
  // union-find over id (all revisions of an id share a family), relations among eligible records, and near-duplicate name/tag overlap
  const parent = new Map<string, string>(); const find = (x: string): string => { let p = parent.get(x) ?? x; if (p !== x) { p = find(p); parent.set(x, p); } return p; };
  const union = (a: string, b: string): void => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); };
  const ids = new Set(ok.map((i) => i.record.recordId));
  for (const i of ok) { find(i.record.recordId); for (const r of i.record.relations) if (ids.has(r.targetId) && r.type !== 'corrects') union(i.record.recordId, r.targetId); }
  // motions authored on one rig family are one family: they must not straddle train and eval
  const rigs = new Map<string, string>();
  for (const i of ok) { const f = i.record.compatibility?.rigFamily; if (!f) continue; const first = rigs.get(f); if (first) union(first, i.record.recordId); else rigs.set(f, i.record.recordId); }
  const uniq = [...ids].sort(); const bags = new Map(uniq.map((id) => [id, bag((ok.find((i) => i.record.recordId === id) as DatasetInput).record)]));
  const nearPairs: [string, string][] = [];
  for (let a = 0; a < uniq.length; a++) for (let b = a + 1; b < uniq.length; b++) { const x = uniq[a] as string, y = uniq[b] as string; if (jaccard(bags.get(x) as Set<string>, bags.get(y) as Set<string>) >= nearDuplicate) { nearPairs.push([x, y]); union(x, y); } }
  // A record keeps its split across versions. A family that would join train and held-out data is quarantined, and stays so.
  const earlier = new Map<string, Set<PriorSplit>>();
  for (const i of ok) {
    const family = find(i.record.recordId), seen = earlier.get(family) ?? new Set<PriorSplit>();
    for (const id of [i.record.recordId, ...i.record.relations.filter((x) => x.type !== 'corrects').map((x) => x.targetId)]) { const s = prior.get(id); if (s) seen.add(s); }
    earlier.set(family, seen);
  }
  const conflicted = (family: string): boolean => { const s = earlier.get(family)!; return s.has('quarantined') || s.size > 1; };
  const quarantinedIds = uniq.filter((id) => conflicted(find(id)));
  const kept = ok.filter((i) => !conflicted(find(i.record.recordId)));
  if (kept.length < ok.length) excluded['split-conflict'] = ok.length - kept.length;
  const entries: DatasetEntry[] = kept.map((i) => {
    const r = i.record, family = find(r.recordId);
    return { key: refKey(r.recordId, r.revision), digest: revisionId(r), kind: r.kind, family, split: ([...earlier.get(family)!][0] as 'train' | 'eval' | undefined) ?? splitOf(family), assets: assetDigests(r), license: i.rights?.license ?? '', creator: i.rights?.creator ?? '',
      labels: { kind: r.kind, domain: r.domain, tags: [...r.tags].sort(), capabilities: [...r.capabilities].sort() }, lineage: r.relations.filter((x) => x.type === 'derivedFrom').map((x) => refKey(x.targetId, x.targetRevision)).sort(), factStatus: r.factStatus };
  });
  const fam = new Map<string, Set<string>>(); for (const e of entries) { const s = fam.get(e.family) ?? new Set(); s.add(e.split); fam.set(e.family, s); }
  const splitOfId = new Map(entries.map((e) => [e.key.split('@')[0] as string, e.split]));
  const body = { format: DATASET_FORMAT as typeof DATASET_FORMAT, version: 1, entries };
  const train = entries.filter((e) => e.split === 'train').length;
  return { quarantinedIds, manifest: { ...body, families: fam.size, counts: { train, eval: entries.length - train, total: entries.length }, excluded,
    leakage: { crossSplitFamilies: [...fam.values()].filter((s) => s.size > 1).length, crossSplitNearDuplicates: nearPairs.filter(([a, b]) => splitOfId.has(a) && splitOfId.has(b) && splitOfId.get(a) !== splitOfId.get(b)).length },
    heldOutReserved: entries.some((e) => e.split === 'eval'), manifestSha256: createHash('sha256').update(JSON.stringify(body)).digest('hex'),
    note: 'private manifest: pins exact revisions and digests; carries no record bodies, assets or rights evidence; exclusions are counts only; nothing is trained or promoted automatically' } };
}

export interface DatasetVersion { version: number; parent: number | null; at: string; by: string; note: string; manifest: DatasetManifest; quarantinedIds: string[] }
/** Splits already fixed by released versions. Quarantine is permanent. */
export function priorSplits(versions: readonly DatasetVersion[]): Map<string, PriorSplit> {
  const out = new Map<string, PriorSplit>();
  for (const v of versions) {
    for (const e of v.manifest.entries) { const id = e.key.split('@')[0]!; if (out.get(id) !== 'quarantined') out.set(id, e.split); }
    for (const id of v.quarantinedIds) out.set(id, 'quarantined');
  }
  return out;
}
