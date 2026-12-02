#!/usr/bin/env node
// Builds and checks lessons/catalog/manifest.json (R02). Authoring-time only; never shipped.
//   node tools/quality/catalog-manifest.mjs           rewrite the manifest
//   node tools/quality/catalog-manifest.mjs --check   verify entries and that the manifest is current
// It records what each entry DECLARES and what can be measured (hash, bounds, bytes). It never
// invents a licence, a reviewer or a review: a missing field is reported, not filled in.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const MANIFEST_VERSION = 1;
const ROOT = fileURLToPath(new URL('../../lessons/catalog/', import.meta.url));
const COORD_LIMIT = 32768; // ADR 0042 bound for authored coordinates
const MAX_PARTS = 256;
const sha = (text) => createHash('sha256').update(text).digest('hex');
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** Bounding box of one part's local geometry, or null when its geometry cannot be read. */
export function partBounds(part) {
  const g = part.geom;
  if (!Array.isArray(g)) return null;
  const pts = [];
  const pairs = (list) => { for (let i = 0; i + 1 < list.length; i += 2) pts.push([list[i], list[i + 1]]); };
  switch (part.kind) {
    case 'circle': pts.push([g[0] - g[2], g[1] - g[2]], [g[0] + g[2], g[1] + g[2]]); break;
    case 'ellipse': pts.push([g[0] - g[2], g[1] - g[3]], [g[0] + g[2], g[1] + g[3]]); break;
    case 'rect': pts.push([g[0], g[1]], [g[0] + g[2], g[1] + g[3]]); break;
    case 'line': case 'arrow': pts.push([g[0], g[1]], [g[2], g[3]]); break;
    case 'diagramText': pts.push([g[0], g[1]]); break;
    case 'polygon': for (const p of Array.isArray(g[0]) ? g[0] : []) pts.push([p[0], p[1]]); break;
    case 'path': for (const cmd of Array.isArray(g[0]) ? g[0] : []) pairs(cmd.slice(1)); break;
    default: return null;
  }
  if (pts.length === 0 || pts.some((p) => !finite(p[0]) || !finite(p[1]))) return null;
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** `unverified-claim` means the entry says "reviewed" with no reviewer record: that is an error. */
export function reviewState(entry) {
  const text = String(entry.reviewStatus ?? '');
  if (/not\s+reviewed|pending/i.test(text)) return 'not-reviewed';
  if (entry.reviewer && entry.reviewer.role && entry.reviewer.date) return 'reviewed-by-record';
  return 'unverified-claim';
}

export function buildManifest(root = ROOT) {
  const diagnostics = [];
  const assets = [];
  for (const dir of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const file = `${root}${dir}/entry.json`;
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    const entry = JSON.parse(text);
    const err = (message) => diagnostics.push({ severity: 'error', id: dir, message });
    const warn = (message) => diagnostics.push({ severity: 'warning', id: dir, message });
    if (entry.key !== dir) err(`key "${entry.key}" must equal its folder name`);
    const parts = Array.isArray(entry.parts) ? entry.parts : null;
    let bounds = null;
    const partIds = [];
    if (!parts) warn('no native parts (the entry points at an example instead)');
    else {
      if (parts.length > MAX_PARTS) err(`${parts.length} parts exceeds ${MAX_PARTS}`);
      const seen = new Set();
      for (const p of parts) {
        if (typeof p.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(p.id)) err(`part id ${JSON.stringify(p.id)} is not a lowercase slug`);
        else if (seen.has(p.id)) err(`duplicate part id "${p.id}"`);
        else { seen.add(p.id); partIds.push(p.id); }
        const b = partBounds(p);
        if (!b) { err(`part "${p.id}" (${p.kind}) has unreadable or non-finite geometry`); continue; }
        if ([b.x0, b.y0, b.x1, b.y1].some((v) => Math.abs(v) > COORD_LIMIT)) err(`part "${p.id}" exceeds the ±${COORD_LIMIT} coordinate bound`);
        bounds = bounds ? { x0: Math.min(bounds.x0, b.x0), y0: Math.min(bounds.y0, b.y0), x1: Math.max(bounds.x1, b.x1), y1: Math.max(bounds.y1, b.y1) } : b;
      }
    }
    const named = { ...entry.ports, ...entry.labelAnchors };
    for (const [name, pt] of Object.entries(named)) {
      if (!Array.isArray(pt) || pt.length < 2 || !finite(pt[0]) || !finite(pt[1])) err(`port/anchor "${name}" is not a finite [x, y]`);
    }
    const review = reviewState(entry);
    if (review === 'unverified-claim') err('reviewStatus does not say "not reviewed" and there is no reviewer record (role + date)');
    const licence = entry.license ?? entry.licence ?? null;
    if (!licence && !entry.provenance) warn('no licence or provenance field; only free-text "reference" is declared');
    if (!entry.views) warn('no declared views');
    const partsText = parts ? JSON.stringify(parts) : '';
    assets.push({
      id: entry.key ?? dir,
      domain: entry.domain ?? null,
      entrySha256: sha(text.replace(/\r\n/g, '\n')),
      views: entry.views ?? null,
      boundsLocal: bounds,
      partCount: parts ? parts.length : 0,
      partIds,
      ports: Object.keys(entry.ports ?? {}),
      labelAnchors: Object.keys(entry.labelAnchors ?? {}),
      reviewState: review,
      licenceDeclared: licence ?? null,
      provenanceDeclared: Boolean(entry.provenance),
      reference: typeof entry.reference === 'string' ? entry.reference : null,
      // ESTIMATE of authoring payload only: the parts as JSON, and gzip of that. Compiled cost per
      // instance depends on the lesson; measure that with `vession stats` on the compiled file.
      partsJsonBytes: Buffer.byteLength(partsText),
      partsGzipBytes: partsText ? gzipSync(partsText, { level: 9 }).length : 0,
    });
  }
  const total = (key) => assets.reduce((n, a) => n + a[key], 0);
  return {
    manifest: {
      manifestVersion: MANIFEST_VERSION,
      note: 'Generated by tools/quality/catalog-manifest.mjs; never edit by hand. Records declared fields and measured facts only. reviewState "not-reviewed" means no subject-expert review has been recorded.',
      assets,
      totals: { assets: assets.length, partsJsonBytes: total('partsJsonBytes'), partsGzipBytesSum: total('partsGzipBytes') },
    },
    diagnostics,
  };
}

const target = `${ROOT}manifest.json`;
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { manifest, diagnostics } = buildManifest();
  for (const d of diagnostics) console.log(`${d.severity.toUpperCase().padEnd(7)} ${d.id}: ${d.message}`);
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  if (process.argv.includes('--check')) {
    const stale = !existsSync(target) || readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== text;
    if (stale) console.error('lessons/catalog/manifest.json is stale; run catalog-manifest.mjs');
    console.log(`catalog: ${manifest.assets.length} entries, ${errors} error(s), ${diagnostics.length - errors} warning(s)`);
    process.exit(errors || stale ? 1 : 0);
  } else if (errors) { console.error(`${errors} error(s): manifest not written`); process.exit(1); }
  else { writeFileSync(target, text); console.log('wrote', target); }
}
