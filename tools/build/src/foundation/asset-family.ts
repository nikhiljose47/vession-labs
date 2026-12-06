/** AM08 — asset families: original + lower-detail variants of one object, sharing semantic anchors, with capability-profile validation,
 *  budget-aware resolution and a measured report. Builds on the F07 BlobStore (digest, rights, lineage, state); adds no storage of its own
 *  beyond immutable family-revision JSON files. Originals stay private; only approved derived variants may be published. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, gzipSync, inflateSync } from 'node:zlib';
import { AssetError, type BlobStore, type AssetManifest, type Provenance } from './assets.js';
import type { Rights } from './store.js';
import { buildCubeGlb, buildGearGlb, cubeSemantics, gearSemantics, type CubeFamilySpec, type GearFamilySpec } from './asset-family-rich.js';
export { type CubeFamilySpec, type GearFamilySpec } from './asset-family-rich.js';

const ID = /^[\w.@:-]{1,80}$/;
export type Tier = 'high' | 'low';
export interface PartNote { id: string; label: string }
export interface ReferenceView { digest: string; caption: string; parts: PartNote[] }
export interface FamilyVariant { tier: Tier; digest: string; originDigest?: string; omitted: string[] }
export interface FamilyRecord {
  objectId: string; revision: number; rights: Rights; source: string;
  views: ReferenceView[]; viewVariants: FamilyVariant[];
  model?: { recipe?: RecipeSpec; variants: FamilyVariant[] };
  aiGenerated?: { provider: string; inputRightsReviewed: boolean };
}
/** What a capability needs from an asset to keep working; a variant that cannot meet it is rejected for that profile, never silently used. */
export interface CapabilityProfile { id: string; requiredAnchors: string[]; requireJoints: string[]; /** semantic component ids that must survive (AM08 rich families) */ requiredParts?: string[]; /** interaction actions that must survive */ requiredActions?: string[]; minTriangles?: number; maxBytes?: number }
export interface WheelSpec { id: string; kind: 'wheel'; radius: number; width: number; segments: { high: number; low: number }; anchors: string[]; joints: string[] }
export type RecipeSpec = WheelSpec | CubeFamilySpec | GearFamilySpec;
export interface GlbSummary { anchors: string[]; joints: string[]; parts: string[]; actions: string[]; triangles: number; vertices: number; bytes: number }

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/* ---------- PNG (8-bit RGB/RGBA, non-interlaced only — everything this module derives) ---------- */
const crcT = ((): Uint32Array => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array): number => { let x = 0xffffffff; for (const v of b) x = (crcT[(x ^ v) & 0xff] as number) ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
export function encodePng(w: number, h: number, rgba: Uint8Array): Uint8Array {
  const chunk = (t: string, d: Uint8Array): Buffer => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'ascii'); Buffer.from(d).copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.subarray(y * w * 4, (y + 1) * w * 4)).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}
export function decodePng(b: Uint8Array): { w: number; h: number; rgba: Uint8Array } {
  const buf = Buffer.from(b), w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), depth = buf[24], ct = buf[25], il = buf[28];
  if (depth !== 8 || (ct !== 6 && ct !== 2) || il !== 0) throw new AssetError('derive', 'only 8-bit RGB/RGBA non-interlaced PNG can be down-sampled');
  const bpp = ct === 6 ? 4 : 3, parts: Buffer[] = [];
  for (let p = 8; p + 8 <= buf.length;) { const len = buf.readUInt32BE(p), t = buf.toString('ascii', p + 4, p + 8); if (t === 'IDAT') parts.push(buf.subarray(p + 8, p + 8 + len)); p += 12 + len; }
  const raw = inflateSync(Buffer.concat(parts)), stride = w * bpp;
  if (raw.length < (stride + 1) * h) throw new AssetError('derive', 'PNG data truncated');
  const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] as number;
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x] as number, a = x >= bpp ? (px[y * stride + x - bpp] as number) : 0, up = y ? (px[(y - 1) * stride + x] as number) : 0, c = x >= bpp && y ? (px[(y - 1) * stride + x - bpp] as number) : 0;
      let r: number;
      if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + up; else if (f === 3) r = v + ((a + up) >> 1);
      else if (f === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); } else throw new AssetError('derive', 'bad PNG filter');
      px[y * stride + x] = r & 0xff;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = px[i * bpp] as number; rgba[i * 4 + 1] = px[i * bpp + 1] as number; rgba[i * 4 + 2] = px[i * bpp + 2] as number; rgba[i * 4 + 3] = bpp === 4 ? (px[i * 4 + 3] as number) : 255; }
  return { w, h, rgba };
}
/** Box-filter down-sample by an integer factor (the one lower-detail image variant). */
export function downsamplePng(b: Uint8Array, factor = 2): Uint8Array {
  const { w, h, rgba } = decodePng(b), nw = Math.floor(w / factor), nh = Math.floor(h / factor);
  if (nw < 1 || nh < 1) throw new AssetError('derive', 'image too small to down-sample');
  const out = new Uint8Array(nw * nh * 4), n = factor * factor;
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < 4; c++) {
    let s = 0; for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) s += rgba[((y * factor + dy) * w + x * factor + dx) * 4 + c] as number;
    out[(y * nw + x) * 4 + c] = Math.round(s / n);
  }
  return encodePng(nw, nh, out);
}

/* ---------- GLB from an original procedural recipe (nothing downloaded, nothing bundled) ---------- */
export function buildRecipeGlb(r: RecipeSpec, tier: Tier): Uint8Array {
  if (r.kind === 'cube') return buildCubeGlb(r, tier);
  if (r.kind === 'gear') return buildGearGlb(r, tier);
  const n = r.segments[tier];
  if (!Number.isInteger(n) || n < 3 || n > 256 || !(r.radius > 0) || !(r.width > 0) || r.anchors.some((a) => !ID.test(a)) || r.joints.some((a) => !ID.test(a))) throw new AssetError('recipe', 'invalid recipe');
  const pos: number[] = [], idx: number[] = [], hw = r.width / 2;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, x = Math.cos(a) * r.radius, y = Math.sin(a) * r.radius; pos.push(x, y, -hw, x, y, hw); }
  pos.push(0, 0, -hw, 0, 0, hw); const c0 = 2 * n, c1 = 2 * n + 1;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(2 * i, 2 * j, 2 * i + 1, 2 * j, 2 * j + 1, 2 * i + 1, c0, 2 * j, 2 * i, c1, 2 * i + 1, 2 * j + 1); }
  const pb = Buffer.alloc(pos.length * 4), ib = Buffer.alloc(idx.length * 2 + ((idx.length * 2) % 4 ? 2 : 0));
  pos.forEach((v, i) => pb.writeFloatLE(v, i * 4)); idx.forEach((v, i) => ib.writeUInt16LE(v, i * 2));
  const bin = Buffer.concat([pb, ib]);
  const nodes: Record<string, unknown>[] = [{ name: r.id, mesh: 0, children: [...r.anchors, ...r.joints].map((_, i) => i + 1) }];
  r.anchors.forEach((a, i) => nodes.push({ name: `anchor:${a}`, translation: [Math.cos((i / Math.max(1, r.anchors.length)) * Math.PI * 2) * r.radius, Math.sin((i / Math.max(1, r.anchors.length)) * Math.PI * 2) * r.radius, 0] }));
  r.joints.forEach((j) => nodes.push({ name: `joint:${j}` }));
  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'vession-recipe' }, scene: 0, scenes: [{ nodes: [0] }], nodes,
    meshes: [{ name: r.id, primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: [-r.radius, -r.radius, -hw], max: [r.radius, r.radius, hw] }, { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pb.length, target: 34962 }, { buffer: 0, byteOffset: pb.length, byteLength: idx.length * 2, target: 34963 }],
    buffers: [{ byteLength: bin.length }],
  };
  if (r.joints.length) json.skins = [{ joints: r.joints.map((_, i) => 1 + r.anchors.length + i) }];
  let j = Buffer.from(JSON.stringify(json)); if (j.length % 4) j = Buffer.concat([j, Buffer.alloc(4 - (j.length % 4), 32)]);
  const out = Buffer.alloc(12 + 8 + j.length + 8 + bin.length);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12); out.writeUInt32LE(0x4e4f534a, 16); j.copy(out, 20);
  out.writeUInt32LE(bin.length, 20 + j.length); out.writeUInt32LE(0x004e4942, 24 + j.length); bin.copy(out, 28 + j.length);
  return out;
}
/** Read the structural facts this module needs from a GLB that BlobStore already accepted. */
export function summarizeGlb(b: Uint8Array): GlbSummary {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), jl = dv.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))) as { nodes?: { name?: string }[]; skins?: { joints: number[] }[]; accessors?: { count: number }[]; meshes?: { primitives?: { attributes?: Record<string, number>; indices?: number }[] }[] };
  const nodes = j.nodes ?? [], name = (i: number): string => nodes[i]?.name ?? '';
  const anchors = nodes.map((x) => x.name ?? '').filter((s) => s.startsWith('anchor:')).map((s) => s.slice(7)).sort();
  const parts = nodes.map((x) => x.name ?? '').filter((s) => s.startsWith('part:')).map((s) => s.slice(5)).sort();
  const actions = nodes.map((x) => x.name ?? '').filter((s) => s.startsWith('action:')).map((s) => s.slice(7)).sort();
  const joints = (j.skins ?? []).flatMap((s) => s.joints.map(name)).filter((s) => s.startsWith('joint:')).map((s) => s.slice(6)).sort();
  let tri = 0, vert = 0;
  for (const m of j.meshes ?? []) for (const p of m.primitives ?? []) { const ac = j.accessors ?? []; tri += Math.floor((ac[p.indices ?? -1]?.count ?? 0) / 3); vert += ac[p.attributes?.POSITION ?? -1]?.count ?? 0; }
  return { anchors, joints, parts, actions, triangles: tri, vertices: vert, bytes: b.length };
}

/** Does this variant keep what the capability profile needs? Pure; compares against the profile, and (for omissions) against the original. */
export function validateForProfile(original: GlbSummary, variant: GlbSummary, p: CapabilityProfile): { ok: boolean; problems: string[]; omitted: string[] } {
  const problems: string[] = [], omitted: string[] = [];
  for (const a of original.anchors) if (!variant.anchors.includes(a)) omitted.push(`anchor:${a}`);
  for (const a of original.joints) if (!variant.joints.includes(a)) omitted.push(`joint:${a}`);
  for (const a of original.parts) if (!variant.parts.includes(a)) omitted.push(`part:${a}`);
  for (const a of original.actions) if (!variant.actions.includes(a)) omitted.push(`action:${a}`);
  if (variant.triangles < original.triangles) omitted.push(`geometry:${original.triangles - variant.triangles} triangles fewer`);
  for (const a of p.requiredAnchors) if (!variant.anchors.includes(a)) problems.push(`missing required anchor "${a}"`);
  for (const a of p.requiredParts ?? []) if (!variant.parts.includes(a)) problems.push(`missing required component "${a}"`);
  for (const a of p.requiredActions ?? []) if (!variant.actions.includes(a)) problems.push(`missing required action "${a}"`);
  for (const a of p.requireJoints) if (!variant.joints.includes(a)) problems.push(`skeleton incompatible: missing joint "${a}"`);
  if (p.minTriangles !== undefined && variant.triangles < p.minTriangles) problems.push(`${variant.triangles} triangles < required ${p.minTriangles}`);
  if (p.maxBytes !== undefined && variant.bytes > p.maxBytes) problems.push(`${variant.bytes} bytes > profile limit ${p.maxBytes}`);
  return { ok: problems.length === 0, problems, omitted };
}

export interface ResolveOptions { profile: CapabilityProfile; preferred?: Tier; budgetBytes?: number; essential?: boolean; publicOnly?: boolean }
/** What a lesson scene needs from an asset family; interactions the lesson depends on can never be dropped by a cheaper tier. */
export interface SceneConstraints { mode: '2d' | '3d'; device?: 'desktop' | 'mobile'; preferred?: Tier; budgetBytes?: number; requiredAnchors?: string[]; requiredParts?: string[]; requiredInteractions?: string[]; essential?: boolean; publicOnly?: boolean; profileId?: string }
export interface SceneSelection extends Resolved { kind: 'model' | 'image' | 'placeholder'; constraint: string; requiredInteractionsKept: string[] }
/** Proposed mobile model budget (bytes). A proposal, not a measurement. */
export const MOBILE_MODEL_BYTES = 400_000;
export interface Resolved { digest?: string; tier?: Tier; placeholder?: boolean; reason: string; rejected: { tier: Tier; why: string }[]; bytes: number }

/** Tiny valid 8x8 grey PNG used when a nonessential asset is unavailable. */
export const placeholderPng = (): Uint8Array => encodePng(8, 8, new Uint8Array(8 * 8 * 4).fill(160));

export class AssetFamilies {
  constructor(readonly store: BlobStore, private readonly dir: string) { mkdirSync(join(dir, 'families'), { recursive: true }); }
  private path(id: string, rev: number): string { return join(this.dir, 'families', `${id}@${rev}.json`); }
  private put(f: FamilyRecord): FamilyRecord { writeFileSync(this.path(f.objectId, f.revision), JSON.stringify(f)); return f; }
  /** Exact revision lookup; omit revision for the latest. Revisions are immutable files. */
  get(objectId: string, revision?: number): FamilyRecord {
    if (!ID.test(objectId)) throw new AssetError('semantic', 'bad object id');
    let rev = revision ?? 0;
    if (!revision) { while (existsSync(this.path(objectId, rev + 1))) rev++; }
    if (!rev || !existsSync(this.path(objectId, rev))) throw new AssetError('not-found', 'unknown family revision');
    return JSON.parse(readFileSync(this.path(objectId, rev), 'utf8')) as FamilyRecord;
  }
  private next(f: FamilyRecord): FamilyRecord { return this.put({ ...structuredClone(f), revision: f.revision + 1 }); }

  create(objectId: string, meta: { rights: Rights; source: string; aiGenerated?: { provider: string; inputRightsReviewed: boolean } }): FamilyRecord {
    if (!ID.test(objectId)) throw new AssetError('semantic', 'bad object id');
    if (existsSync(this.path(objectId, 1))) throw new AssetError('exists', 'family exists; add to it');
    if (meta.aiGenerated && !meta.aiGenerated.inputRightsReviewed) throw new AssetError('ai-rights', 'AI-generated assets need input and provider rights review before ingest');
    return this.put({ objectId, revision: 1, rights: meta.rights, source: meta.source, views: [], viewVariants: [], aiGenerated: meta.aiGenerated });
  }

  /** Upload one reference view (optionally captioned and part-annotated), link it to the object, derive one lower-detail PNG when the format allows. */
  addReference(objectId: string, png: Uint8Array, v: { caption: string; parts?: PartNote[]; tool?: string }): FamilyRecord {
    const f = this.get(objectId), parts = v.parts ?? [];
    if (!v.caption.trim() || v.caption.length > 200 || parts.some((p) => !ID.test(p.id) || p.label.length > 80)) throw new AssetError('semantic', 'bad caption or part annotation');
    const prov: Provenance = { source: f.source, creator: f.rights.creator, evidence: f.rights.evidence, tool: v.tool };
    const o = this.store.ingest(png, { source: f.source, rights: f.rights, semanticRef: objectId, semanticParts: parts.map((p) => p.id), provenance: prov });
    if (o.mediaType !== 'image/png') throw new AssetError('media', 'reference views must be PNG');
    const g = this.next(f); if (!g.views.some((x) => x.digest === o.digest)) g.views.push({ digest: o.digest, caption: v.caption, parts });
    try {
      const lo = this.store.addVariant(o.digest, downsamplePng(png, 2), { representation: 'low', tool: 'vession-png-box-2x', toolVersion: '1' });
      g.viewVariants = g.viewVariants.filter((x) => x.digest !== lo.digest).concat({ tier: 'low', digest: lo.digest, originDigest: o.digest, omitted: [`resolution: ${o.width}x${o.height} -> ${lo.width}x${lo.height}`] });
    } catch (e) { if (!(e instanceof AssetError) || e.code !== 'derive') throw e; /* unsupported PNG layout: original only, recorded as no variant */ }
    return this.put(g);
  }

  /** Ingest the original procedural recipe as a GLB (high tier, original) and derive one lower-detail GLB with the same anchors and skeleton. */
  addRecipe(objectId: string, recipe: RecipeSpec): FamilyRecord {
    const f = this.get(objectId);
    const hi = buildRecipeGlb(recipe, 'high'), lo = buildRecipeGlb(recipe, 'low');
    const sem = recipe.kind === 'cube' ? cubeSemantics() : recipe.kind === 'gear' ? gearSemantics(recipe) : { parts: [], anchors: recipe.anchors, actions: [] as string[] };
    const parts = [...sem.anchors, ...sem.parts, ...sem.actions];
    const o = this.store.ingest(hi, { source: f.source, rights: f.rights, semanticRef: objectId, semanticParts: parts, provenance: { source: f.source, creator: f.rights.creator, evidence: f.rights.evidence, tool: 'vession-recipe', toolVersion: '1' } });
    const v = this.store.addVariant(o.digest, lo, { representation: 'low', tool: 'vession-recipe-lod', toolVersion: '1', semanticParts: parts });
    const a = summarizeGlb(hi), b = summarizeGlb(lo);
    const g = this.next(f);
    g.model = { recipe, variants: [{ tier: 'high', digest: o.digest, omitted: [] }, { tier: 'low', digest: v.digest, originDigest: o.digest, omitted: validateForProfile(a, b, { id: 'diff', requiredAnchors: [], requireJoints: [] }).omitted }] };
    return this.put(g);
  }

  private glb(digest: string): GlbSummary { const b = this.store.readBlob(digest); if (!b) throw new AssetError('not-found', 'blob missing'); if (sha(b) !== digest) throw new AssetError('digest', 'stored bytes corrupted'); return summarizeGlb(b); }

  /** Approve a tier's asset (rights gates in BlobStore.setState apply). */
  approve(digest: string): AssetManifest { return this.store.setState(digest, 'approved'); }
  /** Publish only derived variants that are approved; originals stay private. */
  publish(digest: string): AssetManifest {
    const m = this.store.manifest(digest);
    if (m.representation === 'original' || !m.originDigest) throw new AssetError('private-original', 'originals are never published; publish an approved derived variant');
    return this.store.setState(digest, 'published');
  }

  /** Choose a variant for a profile: host preference first, then cheaper tiers when over budget; profile-incompatible variants are rejected with reasons. */
  resolve(objectId: string, kind: 'model' | 'image', o: ResolveOptions, revision?: number): Resolved {
    const f = this.get(objectId, revision), list = kind === 'model' ? f.model?.variants ?? [] : [{ tier: 'high' as Tier, digest: f.views[0]?.digest ?? '', omitted: [] as string[] }, ...f.viewVariants];
    const order: Tier[] = (o.preferred ?? 'high') === 'high' ? ['high', 'low'] : ['low', 'high'], rejected: Resolved['rejected'] = [];
    const orig = kind === 'model' && f.model?.variants[0] ? this.glb(f.model.variants[0].digest) : undefined;
    for (const tier of order) {
      const v = list.find((x) => x.tier === tier && x.digest); if (!v) { rejected.push({ tier, why: 'no such variant' }); continue; }
      let m: AssetManifest; try { m = this.store.manifest(v.digest); } catch { rejected.push({ tier, why: 'asset missing' }); continue; }
      if (o.publicOnly && (m.state !== 'published' || !m.rights.permittedUses.includes('commercial-playback') || m.representation === 'original')) { rejected.push({ tier, why: `not public (${m.state}, ${m.representation})` }); continue; }
      if (!o.publicOnly && (m.state === 'quarantined' || m.state === 'revoked')) { rejected.push({ tier, why: `state ${m.state}` }); continue; }
      if (o.budgetBytes !== undefined && m.size > o.budgetBytes) { rejected.push({ tier, why: `${m.size} bytes over budget ${o.budgetBytes}` }); continue; }
      if (kind === 'model' && orig) { const r = validateForProfile(orig, this.glb(v.digest), o.profile); if (!r.ok) { rejected.push({ tier, why: r.problems.join('; ') }); continue; } }
      return { digest: v.digest, tier, reason: tier === (o.preferred ?? 'high') ? 'preferred tier' : `fallback from ${o.preferred ?? 'high'}`, rejected, bytes: m.size };
    }
    if (o.essential) throw new AssetError('unavailable', `no usable variant for essential asset: ${rejected.map((r) => `${r.tier}: ${r.why}`).join(' | ')}`);
    const p = placeholderPng();
    return { placeholder: true, reason: 'nonessential asset unavailable; placeholder', rejected, bytes: p.length };
  }

  /** AM08 compiler-side selection. Decides which asset a lesson scene may use: an explicit 2D constraint never receives a 3D model;
   *  a variant that drops a required component or interaction is refused; a mobile budget prefers the lower tier. Pure data in, record out. */
  selectForScene(objectId: string, c: SceneConstraints, revision?: number): SceneSelection {
    const budget = c.device === 'mobile' ? c.budgetBytes ?? MOBILE_MODEL_BYTES : c.budgetBytes;
    if (c.mode === '2d') {
      const r = this.resolve(objectId, 'image', { profile: { id: c.profileId ?? 'scene-2d', requiredAnchors: [], requireJoints: [] }, preferred: c.device === 'mobile' ? 'low' : 'high', budgetBytes: budget, essential: false, publicOnly: c.publicOnly });
      return { kind: r.placeholder ? 'placeholder' : 'image', ...r, constraint: 'explicit 2D: no model, rig or spatial asset selected', requiredInteractionsKept: [] };
    }
    const profile: CapabilityProfile = { id: c.profileId ?? 'scene-3d', requiredAnchors: c.requiredAnchors ?? [], requireJoints: [], requiredParts: c.requiredParts, requiredActions: c.requiredInteractions };
    const r = this.resolve(objectId, 'model', { profile, preferred: c.preferred ?? (c.device === 'mobile' ? 'low' : 'high'), budgetBytes: budget, essential: c.essential ?? !!c.requiredInteractions?.length, publicOnly: c.publicOnly }, revision);
    return { kind: r.placeholder ? 'placeholder' : 'model', ...r, constraint: c.device === 'mobile' ? `mobile budget ${budget ?? 'unset'} bytes` : 'desktop', requiredInteractionsKept: r.placeholder ? [] : c.requiredInteractions ?? [] };
  }

  /** Measured report: stored bytes, gzip-compressed bytes (a local measure of transfer, not a network trace), memory estimate, triangles. */
  report(objectId: string, revision?: number): { objectId: string; revision: number; rows: Record<string, string | number>[]; notes: string[] } {
    const f = this.get(objectId, revision), rows: Record<string, string | number>[] = [];
    const add = (what: string, tier: string, d: string, omitted: string[]): void => {
      const m = this.store.manifest(d), b = this.store.readBlob(d) as Uint8Array;
      const row: Record<string, string | number> = { what, tier, digest: d.slice(0, 12), state: m.state, bytes: m.size, gzipBytes: gzipSync(b).length, estMemoryBytes: m.estimatedMemoryBytes, omitted: omitted.join('; ') || '-' };
      if (m.mediaType === 'model/gltf-binary') { const s = summarizeGlb(b); row.triangles = s.triangles; row.vertices = s.vertices; row.anchors = s.anchors.join(','); row.joints = s.joints.join(',') || '-'; } else { row.pixels = `${m.width}x${m.height}`; }
      rows.push(row);
    };
    if (f.views[0]) add('image', 'original', f.views[0].digest, []);
    for (const v of f.viewVariants) add('image', v.tier, v.digest, v.omitted);
    for (const v of f.model?.variants ?? []) add('model', v.tier === 'high' ? 'original' : v.tier, v.digest, v.omitted);
    return { objectId, revision: f.revision, rows, notes: ['Bytes and gzip bytes are measured from stored blobs; gzip is a local proxy for transfer size, not a network measurement.', 'estMemoryBytes is the F07 estimate (PNG w*h*4, GLB bytes*4); GPU time and frame rate are NOT measured.'] };
  }

  /** What a public client may see: exact published, derived, redistribution-safe digests only — no originals, source, evidence or notes. */
  publicView(objectId: string, revision?: number): { objectId: string; revision: number; assets: { kind: string; tier: string; digest: string; bytes: number }[] } {
    const f = this.get(objectId, revision), assets: { kind: string; tier: string; digest: string; bytes: number }[] = [];
    const pub = (kind: string, vs: FamilyVariant[]): void => { for (const v of vs) { if (!v.originDigest) continue; const m = this.store.manifest(v.digest); if (m.state === 'published' && m.rights.permittedUses.includes('commercial-playback')) assets.push({ kind, tier: v.tier, digest: v.digest, bytes: m.size }); } };
    pub('image', f.viewVariants); pub('model', f.model?.variants ?? []);
    return { objectId, revision: f.revision, assets };
  }
}
