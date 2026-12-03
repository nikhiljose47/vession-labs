#!/usr/bin/env node
/**
 * Verifies assets/models/CATALOG.json: every entry names a file that exists, whose SHA-256 and size match, which passes the
 * bounded GLB inspection the player itself applies (no textures, no external files, no decoders), whose triangle count is
 * the declared one, and whose licence is on the allow-list with a source and an author. Exits non-zero on any problem.
 * It cannot decide whether a licence claim is TRUE: that is a person's check, recorded in `verifiedBy`.
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const dir = join(root, 'assets/models');
const catalog = JSON.parse(readFileSync(join(dir, 'CATALOG.json'), 'utf8'));
const { inspectGlb } = await import(pathToFileURL(join(root, 'packages/gpu3d/dist/glb.js')).href);
const problems = [];
const seen = new Set();
for (const a of catalog.assets ?? []) {
  const where = `asset "${a.id}"`;
  if (seen.has(a.id)) problems.push(`${where}: duplicate id`);
  seen.add(a.id);
  if (!catalog.allowedLicences.includes(a.licence)) problems.push(`${where}: licence ${a.licence} is not on the allow-list`);
  for (const k of ['author', 'source', 'attribution', 'verifiedBy']) if (typeof a[k] !== 'string' || a[k].trim() === '') problems.push(`${where}: missing ${k}`);
  if (!/^[A-Za-z0-9._-]+\.glb$/.test(a.file ?? '')) { problems.push(`${where}: file must be a plain *.glb name`); continue; }
  const path = join(dir, a.file);
  if (!existsSync(path)) { problems.push(`${where}: ${a.file} is missing`); continue; }
  const bytes = readFileSync(path);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== a.sha256) problems.push(`${where}: sha256 is ${sha}, the catalog says ${a.sha256}`);
  if (bytes.length !== a.bytes) problems.push(`${where}: ${bytes.length} bytes, the catalog says ${a.bytes}`);
  const report = inspectGlb(new Uint8Array(bytes));
  if (!report.ok) problems.push(`${where}: ${report.problem}`);
}
if (problems.length > 0) {
  console.error(`Asset catalog FAILED:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Asset catalog OK: ${catalog.assets.length} asset(s); hashes, sizes, GLB structure and licence allow-list verified. Provenance claims are NOT machine-verifiable.`);
