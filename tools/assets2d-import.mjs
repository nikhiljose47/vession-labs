#!/usr/bin/env node
// Quarantine one 2D art file for review: validates it (PNG/JPEG/SVG), records digest, dimensions, source and licence, and writes both under
// local/assets2d/quarantine/<sha256>/. It never approves anything and never reaches the network. Importing the same bytes again changes nothing.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, extname, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { checkRaster, sanitizeSvg, digestOf } from '../apps/site/assets2d-import.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { id: { type: 'string' }, kind: { type: 'string' }, subtype: { type: 'string' }, source: { type: 'string' }, licence: { type: 'string' }, attribution: { type: 'string' }, style: { type: 'string' }, actions: { type: 'string' } } });
const [file] = positionals;
const fail = (m) => { process.stderr.write(`assets2d-import: ${m}\n`); process.exit(2); };
if (!file || !existsSync(file)) fail('give an existing local file (PNG, JPEG or SVG)');
for (const k of ['id', 'kind', 'subtype', 'source', 'licence']) if (!values[k]) fail(`--${k} is required`);
if (!/^[a-z][a-z0-9-]{1,40}$/.test(values.id)) fail('--id must be a lowercase slug');
if (/^[a-z]+:\/\//i.test(values.source) === false && values.source.length < 8) fail('--source must say where the file came from');
const bytes = readFileSync(file), ext = extname(file).toLowerCase(), check = ext === '.svg' ? sanitizeSvg(bytes.toString('utf8')) : checkRaster(bytes);
if (!check.ok) fail(`refused: ${check.errors.join('; ')}`);
const sha = digestOf(bytes), dir = join('local/assets2d/quarantine', sha), manifest = { id: values.id, digest: sha, bytes: bytes.length, file: basename(file), format: ext === '.svg' ? 'image/svg+xml' : check.mime, width: check.width, height: check.height, alpha: check.alpha ?? null, kind: values.kind, subtype: values.subtype, style: values.style ?? null, actions: values.actions ? values.actions.split(',') : [], source: values.source, licence: values.licence, attribution: values.attribution ?? null, status: 'pending-approval', importedAt: new Date().toISOString() };
if (existsSync(join(dir, 'manifest.json'))) { process.stdout.write(`already quarantined: ${sha} (unchanged)\n`); process.exit(0); }
mkdirSync(dir, { recursive: true }); copyFileSync(file, join(dir, `art${ext}`)); writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`quarantined ${values.id} ${sha.slice(0, 12)} ${check.width}x${check.height} - pending approval in Workshop; nothing was approved\n`);
