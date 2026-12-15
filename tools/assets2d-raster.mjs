#!/usr/bin/env node
// Turn one SVG picture into a bounded transparent PNG and quarantine it for review (authoring tool; Node only, never shipped, no network).
// The SVG must first pass the SAME safe check as every other import (assets2d-import.mjs sanitizeSvg: no script, link, style, DOCTYPE or external
// reference); a refused file is refused, never cleaned. The PNG is drawn by sharp from the file bytes alone, trimmed of empty margin, and recorded with
// the digest of the original SVG so provenance is kept. It never approves anything: status stays pending-approval.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { checkRaster, digestOf, sanitizeSvg } from '../apps/site/assets2d-import.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { id: { type: 'string' }, kind: { type: 'string' }, subtype: { type: 'string' }, source: { type: 'string' }, licence: { type: 'string' }, attribution: { type: 'string' }, style: { type: 'string' }, pose: { type: 'string' }, side: { type: 'string' } } });
const fail = (m) => { process.stderr.write(`assets2d-raster: ${m}\n`); process.exit(2); };
const [file] = positionals;
if (!file || !existsSync(file)) fail('give an existing local SVG file');
for (const k of ['id', 'kind', 'subtype', 'source', 'licence']) if (!values[k]) fail(`--${k} is required`);
if (!/^[a-z][a-z0-9-]{1,40}$/.test(values.id)) fail('--id must be a lowercase slug');
const svg = readFileSync(file), check = sanitizeSvg(svg.toString('utf8'));
if (!check.ok) fail(`refused: ${check.errors.join('; ')}`);
const side = Math.min(1200, Math.max(64, Number(values.side ?? 900)));
const png = await sharp(svg, { density: 144, limitInputPixels: 40_000_000 }).resize({ width: side, height: side, fit: 'inside', withoutEnlargement: false }).trim().png({ compressionLevel: 9 }).toBuffer();
const raster = checkRaster(png); if (!raster.ok) fail(`the picture drawn from this SVG was refused: ${raster.errors.join('; ')}`);
const sha = digestOf(png), dir = join('local/assets2d/quarantine', sha);
if (existsSync(join(dir, 'manifest.json'))) { process.stdout.write(`already quarantined: ${sha} (unchanged)\n`); process.exit(0); }
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'art.png'), png);
writeFileSync(join(dir, 'original.svg'), svg);
const manifest = { id: values.id, digest: sha, bytes: png.length, file: `${basename(file, '.svg')}.png`, format: 'image/png', width: raster.width, height: raster.height, alpha: true, kind: values.kind, subtype: values.subtype, style: values.style ?? 'vector illustration', pose: values.pose ?? null,
  actions: [], source: values.source, licence: values.licence, attribution: values.attribution ?? null, derivedFrom: { format: 'image/svg+xml', sha256: digestOf(svg), bytes: svg.length, note: 'drawn by sharp at a bounded size and trimmed of empty margin' }, status: 'pending-approval', importedAt: new Date().toISOString() };
writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`quarantined ${values.id} ${sha.slice(0, 12)} ${raster.width}x${raster.height} - pending approval; nothing was approved\n`);
