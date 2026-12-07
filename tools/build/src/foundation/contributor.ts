/** AD15 — contributor routes over the existing store, asset access and review gates (no second identity or store).
 *  Everything created or changed here is a draft owned by the caller; review, publication and revocation stay in their own routes. */
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AssetAccess } from './asset-access.js';
import { EXTRACTOR, EXTRACTORS, externalPrompt, slug, type Extraction, type ExtractorId } from './extraction.js';
import { KINDS, type KnowledgeRecord, type Representation } from './knowledge.js';
import type { SecureService, Principal } from './secure.js';
import type { Actor, Rights } from './store.js';
import { ASSIGNEE, PRIORITIES, type Priority } from './studio-ops.js';

export const MAX_BATCH = 20, MAX_VIEWS = 6, VIEWS = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso', 'detail'] as const;
export interface ReviewAssignment { key: string; reviewer: string; priority: Priority; by: string; at: string }
type Reply = { status: number; body: unknown };
export interface ContributorCtx { dir: string; tenant: string; actor: Actor; p: Principal; secure: SecureService; assets: AssetAccess; similar(name: string, digests: string[], recordId: string): unknown[] }

const ok = (body: unknown): Reply => ({ status: 200, body });
const bad = (error: string, status = 400): Reply => ({ status, body: { error } });
const read = <T>(file: string, fallback: T): T => { try { return JSON.parse(readFileSync(file, 'utf8')) as T; } catch { return fallback; } };
export const reviewAssignments = (dir: string): ReviewAssignment[] => read(join(dir, 'review-assignments.json'), []);
const extractions = (dir: string): Extraction[] => read(join(dir, 'extractions.json'), []);

/** Undefined means: not one of these routes. */
export function contributorRoute(c: ContributorCtx, method: string, path: string, query: URLSearchParams, b: Record<string, unknown>): Reply | undefined {
  const { dir, tenant: T, actor, p, secure: S, assets: A } = c;
  const key = String(b.key ?? query.get('key') ?? '');
  const mayContribute = actor.roles.some((r) => r === 'owner' || r === 'contributor');
  const mine = (): { record: KnowledgeRecord; rights: Rights | null; version: number } | Reply => {
    if (!mayContribute) return bad('forbidden: contributor or owner only', 403);
    const d = S.detail(p, T, key) as unknown as { record: KnowledgeRecord; rights: Rights | null; version: number };
    if (d.record.authorId !== actor.id) return bad('forbidden: only the author changes a draft', 403);
    if (d.record.reviewState !== 'draft' && d.record.reviewState !== 'changes_requested') return bad('only a draft can take suggestions; revise the record first', 409);
    return d;
  };
  const freshId = (base: string): string => { const s = slug(base) || 'asset'; let id = s, n = 2; while (S.has(p, T, `${id}@1`)) id = `${s}-${n++}`; return id; };

  /** One or more files of the same thing -> quarantined assets plus one incomplete draft that points at their digests. */
  const submit = (name: string, kind: string, files: { view: string; base64: string }[]): unknown => {
    const rights = b.rights as Rights, source = String(b.source ?? '');
    const manifests = files.map((f) => ({ view: f.view, m: A.submit(S.assetActor(p, T), T, Buffer.from(f.base64, 'base64'), { source, rights }) }));
    const id = freshId(name.replace(/\.[a-z0-9]+$/i, ''));
    const rec = { recordId: id, revision: 1, schemaVersion: 1, kind: (KINDS as readonly string[]).includes(kind) ? kind : 'object', name: name.slice(0, 200) || id, aliases: [], tags: [], domain: String(b.domain || 'general').slice(0, 60), language: 'en', provenanceRefs: [source.slice(0, 200) || 'unknown'], reviewState: 'draft', authorId: actor.id, reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: [manifests.some((x) => x.m.mediaType !== 'image/png') ? 'spatial3d' : 'core2d'], relations: [], params: [], parts: [], body: {} } as KnowledgeRecord;
    const d = S.createDraft(p, T, rec, `sub-${manifests[0]!.m.digest.slice(0, 16)}-${id}`);
    const representations: Representation[] = manifests.map(({ view, m }) => ({ variantId: `${view}-${m.digest.slice(0, 8)}`, mediaClass: m.mediaType === 'image/png' ? 'raster-image' : 'glb', assetDigest: m.digest, partMap: {} }));
    const version = S.updateDraft(p, T, d.key, { representations }, d.version, rights);
    const digests = manifests.map((x) => x.m.digest);
    return { key: d.key, version, digests, similar: c.similar(rec.name, digests, id) };
  };

  if (method === 'POST' && path === '/from-views') {
    if (!mayContribute) return bad('forbidden: contributor or owner only', 403);
    const views = (Array.isArray(b.views) ? b.views : []) as { view?: unknown; base64?: unknown }[];
    if (!views.length || views.length > MAX_VIEWS) return bad(`send 1 to ${MAX_VIEWS} views`);
    if (views.some((v) => !(VIEWS as readonly string[]).includes(String(v.view))) || new Set(views.map((v) => v.view)).size !== views.length) return bad(`each view needs a distinct name from: ${VIEWS.join(', ')}`);
    return ok(submit(String(b.name ?? ''), String(b.kind ?? ''), views.map((v) => ({ view: String(v.view), base64: String(v.base64 ?? '') }))));
  }
  if (method === 'POST' && path === '/batch-assets') {
    if (!mayContribute) return bad('forbidden: contributor or owner only', 403);
    const items = (Array.isArray(b.items) ? b.items : []) as { name?: unknown; kind?: unknown; base64?: unknown }[];
    if (!items.length || items.length > MAX_BATCH) return bad(`send 1 to ${MAX_BATCH} files`);
    const accepted: unknown[] = [], quarantined: { name: string; sha256: string; reason: string }[] = [];
    for (const it of items) {
      const name = String(it.name ?? '').slice(0, 200), base64 = String(it.base64 ?? '');
      try { accepted.push(submit(name, String(it.kind ?? ''), [{ view: 'ref', base64 }])); }
      catch (e) {
        const q = { name, sha256: createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex'), reason: String((e as Error).message).slice(0, 300) };
        quarantined.push(q); appendFileSync(join(dir, 'import-failures.jsonl'), JSON.stringify({ ...q, by: actor.id, at: new Date().toISOString() }) + '\n');
      }
    }
    return ok({ accepted, quarantined });
  }
  if (method === 'GET' && path === '/quarantine') {
    let rows: { by: string }[] = [];
    try { rows = readFileSync(join(dir, 'import-failures.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { by: string }); } catch { /* none yet */ }
    return ok({ failures: rows.filter((r) => actor.roles.includes('owner') || r.by === actor.id).slice(-100) });
  }

  if (method === 'POST' && path === '/extract') {
    const d = mine(); if ('status' in d) return d;
    const method_ = String(b.method || (b.landmarks ? 'pose' : 'metadata')) as ExtractorId;
    if (!(EXTRACTORS as readonly string[]).includes(method_)) return bad(`method must be one of ${EXTRACTORS.join(', ')}`);
    const digest = (d.record.representations ?? []).find((r) => r.assetDigest)?.assetDigest;
    const bytes = digest ? A.readPrivate(S.assetActor(p, T), T, digest) : undefined;
    const notes = String(b.notes ?? '');
    if (method_ === 'external') {
      const provider = String(b.provider ?? '');
      if (!provider || !d.rights?.permittedUses.includes('external-provider') || !d.rights.providers?.includes(provider)) return bad('refused: this record does not permit transfer to that provider (nothing was prepared)', 403);
      if (b.reply === undefined) return ok({ prompt: externalPrompt(d.record, EXTRACTOR.metadata.extract({ ...(bytes ? { bytes } : {}), notes })), sent: 'NONE — copy the prompt yourself; only text is included, never the file' });
    }
    let suggestions;
    try { suggestions = EXTRACTOR[method_].extract({ ...(bytes ? { bytes } : {}), notes, landmarks: b.landmarks, ...(b.reply === undefined ? {} : { reply: String(b.reply) }) }); }
    catch (e) { return bad((e as Error).message); }
    const x: Extraction = { id: randomUUID(), key, extractor: method_, version: EXTRACTOR[method_].version, assetDigest: digest ?? null, at: new Date().toISOString(), by: actor.id, suggestions, applied: [] };
    writeFileSync(join(dir, 'extractions.json'), JSON.stringify([...extractions(dir), x].slice(-500)));
    return ok(x);
  }
  if (method === 'GET' && path === '/extractions') {
    S.detail(p, T, key); // visibility is the record's
    return ok({ extractions: extractions(dir).filter((x) => x.key === key) });
  }
  if (method === 'POST' && path === '/extract/apply') {
    const d = mine(); if ('status' in d) return d;
    const all = extractions(dir), x = all.find((e) => e.id === String(b.extractionId) && e.key === key);
    if (!x) return bad('no such extraction for this record', 404);
    const wanted = new Set(Array.isArray(b.accept) ? b.accept.map(String) : []);
    const chosen = x.suggestions.filter((s) => wanted.has(s.id) && !x.applied.includes(s.id));
    if (!chosen.length) return bad('choose at least one suggestion that is not applied yet');
    const tags = new Set(d.record.tags), parts = [...d.record.parts];
    for (const s of chosen) {
      if (s.field === 'tag') tags.add(slug(s.value));
      if (s.field === 'material') tags.add(`material-${slug(s.value)}`);
      if ((s.field === 'part' || s.field === 'anchor') && !parts.some((q) => q.partId === slug(s.value))) parts.push({ partId: slug(s.value), role: s.role ?? 'component' });
    }
    const version = S.updateDraft(p, T, key, { tags: [...tags], parts, provenanceRefs: [...new Set([...d.record.provenanceRefs, `extraction:${x.id}`])] }, Number(b.expectedVersion ?? d.version));
    // An action candidate becomes its own incomplete draft: a person fills it in and an independent reviewer decides.
    const actions = chosen.filter((s) => s.field === 'action').map((s) => {
      const id = freshId(`${d.record.recordId}-${s.value}`);
      const rec: KnowledgeRecord = { recordId: id, revision: 1, schemaVersion: 1, kind: 'action', name: s.value, aliases: [], tags: ['extracted-candidate', ...d.record.tags.filter((t) => t === 'synthetic-demo')], domain: d.record.domain, language: d.record.language, provenanceRefs: [`extraction:${x.id}`], reviewState: 'draft', authorId: actor.id, reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: d.record.capabilities, relations: [{ type: 'actsOn', targetId: d.record.recordId, targetRevision: d.record.revision }], params: [], parts: [], body: {} };
      return S.createDraft(p, T, rec, `ext-${x.id}-${s.id}`).key;
    });
    x.applied.push(...chosen.map((s) => s.id));
    writeFileSync(join(dir, 'extractions.json'), JSON.stringify(all));
    return ok({ version, applied: chosen.length, actionDrafts: actions });
  }

  if (path === '/assign-review') {
    if (method === 'GET') return ok({ assignments: reviewAssignments(dir).filter((a) => actor.roles.includes('owner') || a.reviewer === actor.id) });
    if (!actor.roles.includes('owner')) return bad('owner only', 403);
    const reviewer = String(b.reviewer ?? '');
    if (!ASSIGNEE.test(reviewer)) return bad('reviewer must be a contributor id');
    if ((S.detail(p, T, key).record as KnowledgeRecord).authorId === reviewer) return bad('an author never reviews their own record', 403);
    const priority = ((PRIORITIES as readonly string[]).includes(String(b.priority)) ? b.priority : 'normal') as Priority;
    const a: ReviewAssignment = { key, reviewer, priority, by: actor.id, at: new Date().toISOString() };
    writeFileSync(join(dir, 'review-assignments.json'), JSON.stringify([...reviewAssignments(dir).filter((x) => x.key !== key), a]));
    return ok({ assignment: a });
  }
  return undefined;
}

/** Review queue order: assigned to me by priority, then unassigned, then someone else's. An assignment never removes the two-person rule. */
export function prioritise<T extends { key: string }>(items: T[], list: readonly ReviewAssignment[], me: string): (T & { assignedTo?: string; priority?: Priority })[] {
  const by = new Map(list.map((a) => [a.key, a]));
  const rank = (k: string): number => { const a = by.get(k); return !a ? 3 : a.reviewer === me ? PRIORITIES.indexOf(a.priority) : 4; };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key)).map((i) => { const a = by.get(i.key); return a ? { ...i, assignedTo: a.reviewer, priority: a.priority } : i; });
}
