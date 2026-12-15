#!/usr/bin/env node
// HUMAN STEP. Approve quarantined 2D pictures a person ticked on the review sheet (authoring tool; Node only). An agent never runs this.
// For every selected id it re-reads the quarantined bytes, checks the digest, makes the picture available to Create under its exact content hash
// (a PNG; an SVG is drawn to a bounded transparent PNG first and the original digest is kept) and records who approved it and when.
// Nothing is deleted, and an approved id is never silently replaced: a changed file needs a new id. Anchors (for example a dog's `mouth`) are the
// approver's own statement and are optional: { "id": "...", "digest": "...", "anchors": { "mouth": [0.12, 0.45] } } with fractions of the picture.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { checkRaster, digestOf } from '../apps/site/assets2d-import.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { name: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
const fail = (m) => { process.stderr.write(`assets2d-approve: ${m}\n`); process.exit(2); };
const [file] = positionals;
if (!file || !existsSync(file)) fail('give the selection file saved from the review sheet');
if (!values.name || values.name.trim().length < 2) fail('--name "<the approver>" is required: approval is a person\'s decision');
const sel = JSON.parse(readFileSync(file, 'utf8')), list = Array.isArray(sel.approve) ? sel.approve : [];
if (!list.length || list.length > 200) fail('the selection must name between 1 and 200 pictures');
const ROOT = 'local/assets2d', STORE = 'local/console/image-assets', FILE = join(ROOT, 'approved.json');
const db = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { version: 1, assets: {} };
const out = []; mkdirSync(STORE, { recursive: true });
for (const item of list) {
  const dir = join(ROOT, 'quarantine', String(item.digest ?? ''));
  if (!/^[0-9a-f]{64}$/.test(item.digest ?? '') || !existsSync(join(dir, 'manifest.json'))) { out.push(`SKIPPED ${item.id}: not in quarantine`); continue; }
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), art = join(dir, m.format === 'image/svg+xml' ? 'art.svg' : 'art.png'), bytes = readFileSync(art);
  if (m.id !== item.id || digestOf(bytes) !== m.digest) { out.push(`SKIPPED ${item.id}: the stored file no longer matches its record`); continue; }
  if (db.assets[m.id] && db.assets[m.id].fromDigest !== m.digest) { out.push(`SKIPPED ${m.id}: an approved picture with this id exists; use a new id for different art`); continue; }
  let png = bytes, mime = 'image/png';
  if (m.format === 'image/svg+xml') png = await sharp(bytes, { density: 144, limitInputPixels: 40_000_000 }).resize({ width: 900, height: 900, fit: 'inside' }).trim().png({ compressionLevel: 9 }).toBuffer();
  else if (m.format === 'image/jpeg') mime = 'image/jpeg';
  const r = checkRaster(png); if (!r.ok) { out.push(`SKIPPED ${m.id}: ${r.errors.join('; ')}`); continue; }
  const sha = digestOf(png), anchors = item.anchors && typeof item.anchors === 'object' ? Object.fromEntries(Object.entries(item.anchors).filter(([k, v]) => /^[a-z][a-z0-9-]{0,24}$/.test(k) && Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && x >= 0 && x <= 1))) : undefined;
  const label = String(m.file ?? m.id).replace(/\.(png|svg|jpe?g)$/i, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const entry = { sha, bytes: png.length, mime, w: r.width, h: r.height, label: `${m.subtype ? `${m.subtype} — ` : ''}${m.pose ?? label}`.slice(0, 80), credit: `${m.source.slice(0, 110)}; ${m.licence}`.slice(0, 200), kind: m.kind, subtype: m.subtype, style: m.style, pose: m.pose ?? null, ...(anchors && Object.keys(anchors).length ? { anchors } : {}),
    fromDigest: m.digest, revision: 1, approvedBy: values.name.trim().slice(0, 60), approvedAt: new Date().toISOString() };
  if (!values['dry-run']) { writeFileSync(join(STORE, sha), png); db.assets[m.id] = entry; }
  out.push(`${values['dry-run'] ? 'WOULD APPROVE' : 'APPROVED'} ${m.id} (${r.width}x${r.height}, ${sha.slice(0, 12)})`);
}
if (!values['dry-run']) { writeFileSync(`${FILE}.tmp`, `${JSON.stringify(db, null, 1)}\n`); renameSync(`${FILE}.tmp`, FILE); }
process.stdout.write(`${out.join('\n')}\n`);
