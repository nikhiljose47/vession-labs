// Local asset import facade and content-addressed index (A04 v0.1). Authoring-time only. Inputs are untrusted local
// files; nothing is fetched or executed. Stored under local/assets (git-ignored). Rights are the caller's declaration.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { importRasterPng } from './raster-import.mjs';
import { svgToEntry } from './svg-to-catalog.mjs';
import { instantiate } from './instantiate.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const STORE = join(ROOT, 'local', 'assets');
const MAX_BYTES = 5_000_000;
const MAX_EXTENT = 1000; // metres, per glTF's unit
const LICENCES = ['CC0-1.0', 'CC-BY-4.0', 'MIT', 'Apache-2.0'];
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** A source of imports. v0.1 has only files supplied by hand; a future connector returns the same shape. */
export const localFileProvider = {
  id: 'local-file',
  read(path) {
    const info = lstatSync(path);
    if (!info.isFile()) throw new Error('not a regular file');
    if (info.size > MAX_BYTES) throw new Error(`file is ${info.size} bytes; the limit is ${MAX_BYTES}`);
    return { name: basename(path), bytes: readFileSync(path) };
  },
};

async function inspectModel(bytes) {
  const built = join(ROOT, 'packages/gpu3d/dist/glb.js');
  if (!existsSync(built)) throw new Error('the GLB inspector is not built; run npm run build');
  const { inspectGlb } = await import(pathToFileURL(built).href);
  const report = inspectGlb(new Uint8Array(bytes));
  if (!report.ok) throw new Error(report.problem);
  const { accessors = [], meshes = [] } = report.json;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const mesh of meshes) for (const p of mesh.primitives ?? []) {
    const position = accessors[p.attributes?.POSITION];
    if (!Array.isArray(position?.min) || !Array.isArray(position?.max)) throw new Error('a primitive has no declared POSITION bounds');
    for (let i = 0; i < 3; i++) {
      const lo = position.min[i], hi = position.max[i];
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo > hi || Math.abs(lo) > MAX_EXTENT || Math.abs(hi) > MAX_EXTENT) throw new Error('unsafe model bounds');
      min[i] = Math.min(min[i], lo); max[i] = Math.max(max[i], hi);
    }
    triangles += Math.floor((accessors[p.indices ?? p.attributes.POSITION]?.count ?? 0) / 3);
  }
  if (!Number.isFinite(min[0])) throw new Error('the model has no mesh');
  return { min, max, triangles, note: 'mesh-local metres; node transforms not applied' };
}

const ALTERNATIVES = {
  svg: ['Simplify to the subset in ADR 0042', 'Export a static RGB/RGBA PNG from your drawing tool and import it as png (there is no automatic rasteriser)'],
  png: ['Re-export as a non-interlaced 8-bit RGB or RGBA PNG under 5 MB'],
  glb: ['Re-export as GLB 2.0 with material colours only: no textures, animation, Draco or external buffers'],
  blender: ['In Blender, File > Export > glTF 2.0 (.glb), then import that file (.blend files are not converted here)'],
};
const FORMAT = { svg: '.svg', png: '.png', glb: '.glb', blender: '.glb' };

const indexFile = (store) => join(store, 'index.json');
export function readIndex(store = STORE) {
  if (!existsSync(indexFile(store))) return { version: 1, assets: [] };
  const index = JSON.parse(readFileSync(indexFile(store), 'utf8'));
  if (index.version !== 1 || !Array.isArray(index.assets)) throw new Error('asset index is not version 1');
  return index;
}

/** Free text recorded with an asset: bounded, and never a local path or a URL carrying credentials. */
function note(value, name) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new Error(`${name} must be 1..500 characters`);
  if (/[A-Za-z]:[\\/]|^[\\/]|\bfile:|:\/\/[^/\s]*@|[?&](key|token|sig|secret)=/i.test(value)) throw new Error(`${name} must not contain a local path or credential`);
  return value.trim();
}

/**
 * Import one local file. `kind`: svg | png | glb | blender | external (external picks by extension).
 * Returns `{ ok: true, asset, diagnostics, deduplicated }` or `{ ok: false, reason, alternatives }`.
 */
export async function importAsset({ kind, path, id, alt, source, licence, catalog, store = STORE, provider = localFileProvider }) {
  let format = kind;
  try {
    if (kind === 'external') format = Object.keys(FORMAT).find((k) => FORMAT[k] === extname(path).toLowerCase());
    if (!Object.hasOwn(FORMAT, format)) throw new Error('unsupported source kind or file type');
    if (extname(path).toLowerCase() !== FORMAT[format]) throw new Error(`${format} import needs a ${FORMAT[format]} file`);
    if (!SLUG.test(id ?? '')) throw new Error('id must be a slug of at most 64 characters');
    const text = { alt: note(alt, 'alt'), source: note(source, 'source'), licence: note(licence, 'licence'), catalog: note(catalog, 'catalog') };
    if (!text.alt) throw new Error('alt text is required');

    const { name, bytes } = provider.read(path);
    const warnings = [];
    let stored = bytes, ext, record;
    if (format === 'svg') {
      const entry = svgToEntry(new TextDecoder('utf-8', { fatal: true }).decode(bytes), { key: id, sourceFile: name, license: text.licence ?? undefined, reference: text.source ?? undefined });
      // Only the geometry is stored, so the hash identifies the drawing, not the id or rights it was imported under.
      stored = Buffer.from(`${JSON.stringify({ parts: entry.parts })}\n`);
      ext = 'json';
      record = { kind: 'vector', representation: 'vector-parts', parts: entry.parts.map((p) => p.id) };
      warnings.push(...entry.simplifications.slice(1, -1));
    } else if (format === 'png') {
      const png = importRasterPng(bytes, { id, alt: text.alt, provenance: text.source ?? 'not declared', rights: text.licence ?? 'not declared' });
      stored = png.bytes;
      ext = 'png';
      record = { kind: 'image', representation: 'image-asset', dimensions: { width: png.asset.width, height: png.asset.height } };
      warnings.push('ancillary PNG metadata was stripped');
    } else {
      record = { kind: 'model', representation: 'model-asset', bounds: await inspectModel(bytes) };
      ext = 'glb';
      warnings.push('primitive3d shape 6 draws a model asset as an edge-only descriptor, not a shaded mesh');
    }

    const declared = LICENCES.includes(text.licence) && text.source !== null;
    if (!declared) warnings.push('rights unresolved: local use only, not distributable (needs a source and an allow-listed licence)');
    const hash = sha(stored);
    const index = readIndex(store);
    const same = index.assets.find((a) => a.hash === hash);
    if (same) return { ok: true, asset: same, deduplicated: true, diagnostics: [`identical content already imported as "${same.id}"; its record is unchanged`] };
    if (index.assets.some((a) => a.id === id)) throw new Error(`asset id "${id}" is already used by different content`);

    const asset = { id, ...record, hash, sizeBytes: stored.length, path: `blobs/${hash}.${ext}`, originalName: name, originalHash: sha(bytes),
      alt: text.alt, source: text.source, licence: text.licence, rightsStatus: declared ? 'declared' : 'unknown', distributable: declared,
      catalog: text.catalog, thumbnail: null, reviewStatus: 'not reviewed', warnings };
    mkdirSync(join(store, 'blobs'), { recursive: true });
    writeFileSync(join(store, asset.path), stored);
    index.assets.push(asset);
    index.assets.sort((a, b) => a.id.localeCompare(b.id));
    writeFileSync(`${indexFile(store)}.tmp`, `${JSON.stringify(index, null, 2)}\n`);
    renameSync(`${indexFile(store)}.tmp`, indexFile(store));
    return { ok: true, asset, deduplicated: false, diagnostics: warnings };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split(path).join(basename(String(path))) : 'import failed';
    return { ok: false, reason, alternatives: ALTERNATIVES[format] ?? ['Supply a local .svg, .png or .glb file'] };
  }
}

export function searchAssets({ kind, catalog, query, store = STORE } = {}) {
  const q = query?.toLowerCase();
  return readIndex(store).assets.filter((a) => (!kind || a.kind === kind) && (!catalog || a.catalog === catalog) &&
    (!q || `${a.id} ${a.alt} ${a.originalName}`.toLowerCase().includes(q)));
}

/**
 * Lesson data for one placed asset: `{ assets, events }` in schemaVersion 1 shape. Instances share the asset descriptor
 * (same id and hash), so merge `assets` by id when placing one twice.
 */
export function instantiateAsset(id, { objectId = `${id}-1`, x = 0, y = 0, w = 200, h = 200, tick = 0, scale = 1, store = STORE } = {}) {
  const asset = readIndex(store).assets.find((a) => a.id === id);
  if (!asset) throw new RangeError(`unknown asset "${id}"`);
  if (!SLUG.test(objectId)) throw new RangeError('objectId must be a slug');
  if (![x, y, w, h, tick].every(Number.isInteger) || w <= 0 || h <= 0 || tick < 0) throw new RangeError('x, y, w, h and tick must be integers; w and h positive');
  const bytes = readFileSync(join(store, asset.path));
  if (sha(bytes) !== asset.hash) throw new Error('stored asset does not match its recorded hash');
  if (asset.kind === 'vector') {
    const { parts } = instantiate(JSON.parse(bytes.toString('utf8')), { prefix: `${objectId}-`, scale, ox: x, oy: y });
    return { assets: [], events: parts.map(({ region: _region, ...p }) => ({ tick, op: 'ADD', ...p })) };
  }
  const image = asset.kind === 'image';
  const descriptor = { id: asset.id, kind: image ? 1 : 3, sha256: asset.hash, sizeBytes: asset.sizeBytes,
    mime: image ? 'image/png' : 'model/gltf-binary', width: image ? asset.dimensions.width : 0, height: image ? asset.dimensions.height : 0,
    durationTicks: 0, alt: asset.alt };
  const event = image
    ? { tick, op: 'ADD', id: objectId, kind: 'image', geom: [asset.id, x, y, w, h, 0] }
    : { tick, op: 'ADD', id: objectId, kind: 'primitive3d', geom: [x, y, w, h, 6, [asset.id]] };
  return { assets: [descriptor], events: [event] };
}
