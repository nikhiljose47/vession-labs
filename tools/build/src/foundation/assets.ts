/** F07 — content-addressed asset store: byte-verified PNG/GLB, quarantine, provenance, per-purpose permissions, semantic refs, immutable variants with lineage, pluggable storage adapter. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Rights, Use } from './store.js';

export const MAX_ASSET_BYTES = 2 * 1024 * 1024;
export const MAX_GLB_BYTES = 5_000_000;
/** The most a host may raise one store's model budget to, for rich authoring assets (CF02). */
export const MAX_RICH_GLB_BYTES = 64_000_000;
/** Tenant model ingestion limit: 20 MiB by default, set VESSION_MODEL_LIMIT_BYTES to change it (never below 5 MB, never above the rich-asset ceiling). GLB only; PNG and every other check are unchanged. */
export const modelLimitBytes = (env: Record<string, string | undefined> = process.env): number => {
  const v = Number(env.VESSION_MODEL_LIMIT_BYTES);
  return Math.min(MAX_RICH_GLB_BYTES, Math.max(MAX_GLB_BYTES, Number.isFinite(v) && v > 0 ? Math.floor(v) : 20 * 1024 * 1024));
};
export const MAX_DIM = 4096;
export const GLB_BUDGET = { jsonBytes: 1_000_000, nodes: 512, meshes: 128, materials: 64, images: 16, animations: 32 } as const;
export type MediaType = 'image/png' | 'model/gltf-binary';
export type AssetState = 'quarantined' | 'approved' | 'published' | 'revoked';
export type AssetRepresentation = 'original' | 'low' | 'medium' | 'high' | 'collision-proxy' | 'placeholder';
export interface Provenance { source: string; creator?: string; evidence?: string; attribution?: string; consent?: string; tool?: string; toolVersion?: string }
export interface AssetManifest {
  digest: string; size: number; mediaType: MediaType; width: number; height: number; source: string; rights: Rights;
  state: AssetState; semanticRef?: string; estimatedMemoryBytes: number; originDigest?: string;
  /** F07 additions (all optional so F08 readers of the v1 shape keep working). */
  metadataRevision?: number; provenance?: Provenance; semanticParts?: string[]; representation?: AssetRepresentation;
  variantId?: string; submittedBy?: string; rejected?: string; fidelity?: 'low' | 'medium' | 'high'; technical?: Record<string, string | number>; training?: { permitted: boolean; notes?: string }; bounds?: { counts: Record<string, number> }; reviewState?: string; originalNameHash?: string;
}
export class AssetError extends Error { constructor(public code: string, msg: string) { super(msg); } }
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const DIGEST = /^[0-9a-f]{64}$/;

export function inspectPng(b: Uint8Array): { width: number; height: number } {
  if (b.length < 33 || PNG_SIG.some((v, i) => b[i] !== v)) throw new AssetError('signature', 'not a PNG (media type is verified from bytes, not extension)');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (String.fromCharCode(b[12] ?? 0, b[13] ?? 0, b[14] ?? 0, b[15] ?? 0) !== 'IHDR') throw new AssetError('signature', 'missing IHDR');
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

/** Structural GLB check: header, chunk layout, JSON budgets, no external URIs, embedded images only. */
export function inspectGlbBytes(b: Uint8Array, maxBytes: number = MAX_GLB_BYTES): { counts: Record<string, number>; estimatedMemoryBytes: number } {
  if (b.length < 20 || b.length > maxBytes) throw new AssetError('size', 'GLB too small or over budget');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new AssetError('signature', 'not a glTF 2.0 binary (bytes checked, not extension)');
  if (dv.getUint32(8, true) !== b.length) throw new AssetError('signature', 'GLB length header does not match bytes');
  const jl = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a || jl > GLB_BUDGET.jsonBytes || 20 + jl > b.length) throw new AssetError('signature', 'bad or oversized GLB JSON chunk');
  let json: Record<string, unknown>;
  try { json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))) as Record<string, unknown>; } catch { throw new AssetError('signature', 'GLB JSON is not parseable'); }
  const len = (k: string): number => (Array.isArray(json[k]) ? (json[k] as unknown[]).length : 0);
  const counts = { nodes: len('nodes'), meshes: len('meshes'), materials: len('materials'), images: len('images'), animations: len('animations'), scenes: len('scenes') };
  for (const k of ['nodes', 'meshes', 'materials', 'images', 'animations'] as const) if (counts[k] > GLB_BUDGET[k]) throw new AssetError('budget', `GLB ${k} exceed budget`);
  for (const k of ['buffers', 'images']) for (const e of (Array.isArray(json[k]) ? (json[k] as { uri?: unknown }[]) : [])) if (e && e.uri !== undefined) throw new AssetError('external', `GLB ${k} must not reference a URI; embed in the BIN chunk`);
  if (Array.isArray(json.extensionsRequired) && json.extensionsRequired.length) throw new AssetError('extension', 'required glTF extensions are not supported');
  return { counts, estimatedMemoryBytes: b.length * 4 };
}

/** Storage seam. LocalFsAdapter ships; a private-cloud adapter implements the same four methods (NOT DEPLOYED, no endpoint here). */
export interface AssetStorageAdapter {
  putBlob(digest: string, bytes: Uint8Array): void;
  getBlob(digest: string): Uint8Array | undefined;
  putManifest(key: string, m: AssetManifest): void;
  getManifest(key: string): AssetManifest | undefined;
  list?(): AssetManifest[];
}
export class LocalFsAdapter implements AssetStorageAdapter {
  constructor(private readonly dir: string) { mkdirSync(join(dir, 'blobs'), { recursive: true }); mkdirSync(join(dir, 'manifests'), { recursive: true }); }
  putBlob(d: string, b: Uint8Array): void { const p = join(this.dir, 'blobs', d); if (!existsSync(p)) writeFileSync(p, b); }
  getBlob(d: string): Uint8Array | undefined { const p = join(this.dir, 'blobs', d); return existsSync(p) ? readFileSync(p) : undefined; }
  putManifest(k: string, m: AssetManifest): void { writeFileSync(join(this.dir, 'manifests', k + '.json'), JSON.stringify(m)); }
  list(): AssetManifest[] { return readdirSync(join(this.dir, 'manifests')).map((f) => JSON.parse(readFileSync(join(this.dir, 'manifests', f), 'utf8')) as AssetManifest); }
  getManifest(k: string): AssetManifest | undefined { const p = join(this.dir, 'manifests', k + '.json'); return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as AssetManifest) : undefined; }
}
/** Reference adapter proving the cloud contract without a network (also usable in tests). */
export class MemoryAdapter implements AssetStorageAdapter {
  private blobs = new Map<string, Uint8Array>(); private mans = new Map<string, AssetManifest>();
  putBlob(d: string, b: Uint8Array): void { if (!this.blobs.has(d)) this.blobs.set(d, b); }
  getBlob(d: string): Uint8Array | undefined { return this.blobs.get(d); }
  putManifest(k: string, m: AssetManifest): void { this.mans.set(k, structuredClone(m)); }
  list(): AssetManifest[] { return [...this.mans.values()].map((m) => structuredClone(m)); }
  getManifest(k: string): AssetManifest | undefined { const m = this.mans.get(k); return m ? structuredClone(m) : undefined; }
}

export interface IngestMeta { submittedBy?: string; source: string; rights: Rights; semanticRef?: string; semanticParts?: string[]; claimedDigest?: string; originalName?: string; provenance?: Provenance }

export class BlobStore {
  private readonly adapter: AssetStorageAdapter;
  private readonly maxGlbBytes: number;
  constructor(dirOrAdapter: string | AssetStorageAdapter, options: { maxGlbBytes?: number } = {}) { this.maxGlbBytes = Math.min(MAX_RICH_GLB_BYTES, options.maxGlbBytes ?? MAX_GLB_BYTES); this.adapter = typeof dirOrAdapter === 'string' ? new LocalFsAdapter(dirOrAdapter) : dirOrAdapter; }

  /** Ingest into quarantine. Duplicates share bytes; digest comes from the bytes, never the caller. Re-ingest keeps existing approval state. */
  ingest(bytes: Uint8Array, meta: IngestMeta): AssetManifest {
    if (meta.originalName && /(\.\.|[\\/\0])|\.(exe|dll|bat|cmd|sh|js|mjs|html|htm|svg|zip|tar|gz|7z|rar|ps1|msi|jar)$/i.test(meta.originalName)) throw new AssetError('name', 'forbidden file name');
    if (/^(https?|file|ftp|data):/i.test(meta.source)) throw new AssetError('url', 'URL sources are not fetched or accepted; supply bytes and a human-readable source');
    let mediaType: MediaType, width = 0, height = 0, estimated = 0, counts: Record<string, number> = {};
    const isGlb = bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
    if (isGlb) {
      const g = inspectGlbBytes(bytes, this.maxGlbBytes); mediaType = 'model/gltf-binary'; counts = g.counts; estimated = g.estimatedMemoryBytes;
    } else {
      if (bytes.length > MAX_ASSET_BYTES) throw new AssetError('size', 'asset exceeds size limit');
      ({ width, height } = inspectPng(bytes));
      if (!width || !height || width > MAX_DIM || height > MAX_DIM) throw new AssetError('dimensions', 'dimensions out of range');
      mediaType = 'image/png'; estimated = width * height * 4;
    }
    const digest = sha(bytes);
    if (meta.claimedDigest && meta.claimedDigest !== digest) throw new AssetError('digest', 'digest mismatch');
    this.adapter.putBlob(digest, bytes);
    const prior = this.adapter.getManifest(digest);
    const m: AssetManifest = {
      ...(prior ?? {}), digest, size: bytes.length, mediaType, width, height, source: meta.source, rights: prior?.rights ?? meta.rights,
      state: prior?.state ?? 'quarantined', submittedBy: prior?.submittedBy ?? meta.submittedBy, semanticRef: meta.semanticRef ?? prior?.semanticRef, semanticParts: meta.semanticParts ?? prior?.semanticParts,
      estimatedMemoryBytes: estimated, bounds: { counts }, representation: prior?.representation ?? 'original',
      provenance: meta.provenance ?? prior?.provenance ?? { source: meta.source, creator: meta.rights.creator, evidence: meta.rights.evidence },
      metadataRevision: (prior?.metadataRevision ?? 0) + (prior ? 0 : 1), reviewState: prior?.reviewState ?? 'pending',
    };
    this.adapter.putManifest(digest, m);
    return m;
  }

  /** Every manifest, for sync/export tooling. */
  list(): AssetManifest[] { return this.adapter.list?.() ?? []; }
  readBlob(digest: string): Uint8Array | undefined { return this.adapter.getBlob(digest); }
  manifest(digest: string): AssetManifest {
    if (!DIGEST.test(digest)) throw new AssetError('digest', 'bad digest');
    const m = this.adapter.getManifest(digest);
    if (!m) throw new AssetError('not-found', 'unknown asset');
    return m;
  }
  private save(m: AssetManifest): AssetManifest { m.metadataRevision = (m.metadataRevision ?? 1) + 1; this.adapter.putManifest(m.digest, m); return m; }

  setState(digest: string, state: AssetState): AssetManifest {
    const m = this.manifest(digest);
    if (state !== 'quarantined' && (/^(unknown|)$/i.test(m.rights.license.trim()) || !m.rights.evidence || !m.rights.permittedUses.length)) throw new AssetError('rights', 'unknown rights stay quarantined');
    if (m.state === 'revoked') throw new AssetError('revoked', 'revoked assets are final; ingest a replacement');
    if (state === 'revoked' && m.state === 'quarantined') throw new AssetError('state', 'only approved or published assets can be revoked');
    if (state === 'published' && m.state !== 'approved') throw new AssetError('state', 'pending asset cannot publish; approve first');
    if (state === 'published' && m.originDigest && this.manifest(m.originDigest).state === 'quarantined') throw new AssetError('lineage', 'origin is still quarantined');
    m.state = state; m.reviewState = state;
    return this.save(m);
  }
  /** Add/replace semantic anchors (object ref + part refs) without touching bytes. */
  associate(digest: string, semanticRef: string, parts: string[] = []): AssetManifest {
    const m = this.manifest(digest);
    if (!/^[\w.@:-]{1,80}$/.test(semanticRef) || parts.some((p) => !/^[\w.@:-]{1,80}$/.test(p))) throw new AssetError('semantic', 'bad semantic reference');
    m.semanticRef = semanticRef; m.semanticParts = parts; return this.save(m);
  }
  /** Which uses are allowed for this asset (reference, commercial playback, redistribution, training, external-provider are separate). */
  allows(digest: string, use: Use): boolean { return this.manifest(digest).rights.permittedUses.includes(use); }

  /** Register a derived playable variant of an origin. Rights inherit as an intersection (never widen); new variant starts quarantined; variant IDs are immutable. */
  addVariant(originDigest: string, bytes: Uint8Array, v: { representation: AssetRepresentation; tool: string; toolVersion: string; semanticParts?: string[]; submittedBy?: string }): AssetManifest {
    const origin = this.manifest(originDigest);
    if (origin.state === 'revoked') throw new AssetError('revoked', 'a revoked asset cannot be derived from');
    const existing = this.adapter.getManifest(sha(bytes));
    if (existing && existing.originDigest !== originDigest) throw new AssetError('variant', 'these bytes are already stored as a separate asset');
    if (v.semanticParts && origin.semanticParts && origin.semanticParts.some((p) => !v.semanticParts?.includes(p))) throw new AssetError('semantic', 'variant drops required semantic anchors; refusing');
    const m = this.ingest(bytes, { submittedBy: v.submittedBy, source: `derived from ${originDigest}`, rights: origin.rights, semanticRef: origin.semanticRef, semanticParts: v.semanticParts ?? origin.semanticParts, provenance: { source: origin.source, creator: origin.rights.creator, evidence: origin.rights.evidence, tool: v.tool, toolVersion: v.toolVersion } });
    if (m.digest === originDigest) throw new AssetError('variant', 'variant bytes identical to origin');
    if (m.originDigest && m.originDigest !== originDigest) throw new AssetError('variant', 'variant ID is immutable; digest already belongs to another origin');
    m.originDigest = originDigest; m.representation = v.representation; m.variantId = `${originDigest.slice(0, 12)}:${v.representation}:${m.digest.slice(0, 12)}`;
    m.rights = { ...origin.rights, permittedUses: origin.rights.permittedUses.filter((u) => m.rights.permittedUses.includes(u)) };
    this.adapter.putManifest(m.digest, m); return m;
  }

  /** Verified read: bytes must match their digest. Only published, playback-permitted assets are exportable. */
  readPublic(digest: string): Uint8Array {
    const m = this.manifest(digest);
    if (m.state !== 'published' || !m.rights.permittedUses.includes('commercial-playback')) throw new AssetError('not-public', 'asset is not published for playback');
    const b = this.adapter.getBlob(digest);
    if (!b) throw new AssetError('not-found', 'blob missing');
    if (sha(b) !== digest) throw new AssetError('digest', 'stored bytes corrupted');
    return b;
  }
  /** The `--assets` folder of a video export: each published, playback-permitted asset under its digest alone. All are checked before any is written. */
  exportPinned(outDir: string, digests: readonly string[]): void {
    const checked = digests.map((d) => [d, this.readPublic(d)] as const);
    mkdirSync(outDir, { recursive: true });
    for (const [d, bytes] of checked) writeFileSync(join(outDir, d), bytes);
  }
  /** Public export: only allowlisted published digests; writes hashed blobs and a sanitised manifest (no source paths, evidence, consent, tool or private notes). */
  exportPublic(outDir: string, allowlist: string[]): { digest: string; file: string }[] {
    mkdirSync(join(outDir, 'assets'), { recursive: true });
    const out = allowlist.map((d) => {
      const bytes = this.readPublic(d), m = this.manifest(d), file = `${d}.${m.mediaType === 'image/png' ? 'png' : 'glb'}`;
      writeFileSync(join(outDir, 'assets', file), bytes);
      return { digest: d, file, mediaType: m.mediaType, size: m.size, width: m.width, height: m.height, semanticRef: m.semanticRef, attribution: m.provenance?.attribution };
    });
    writeFileSync(join(outDir, 'assets', 'manifest.json'), JSON.stringify(out));
    return out.map((o) => ({ digest: o.digest, file: o.file }));
  }
}
