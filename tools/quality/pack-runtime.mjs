#!/usr/bin/env node
/**
 * `npm run pack:runtime` (spec 01 section 6): build, then write one installable tarball per
 * shipped package into dist/release/, with a SHA-256 for each. Development-only packages
 * (authoring, test-fixtures, build-tools) are never packed.
 *
 * Packages are packed in dependency order. A host installs all of them together, e.g.
 *   npm install ./dist/release/vession-*.tgz
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROTOCOL_SUPPORT } from '../../packages/protocol/dist/index.js';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = join(ROOT, 'dist', 'release');
const SHIPPED = ['protocol', 'codec', 'runtime', 'gpu3d', 'player', 'angular-adapter'];
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (args) => execFileSync(npm, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });

run(['run', 'build']);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const name of SHIPPED) run(['pack', '--workspace', `packages/${name}`, '--pack-destination', OUT]);

const files = readdirSync(OUT).filter((f) => f.endsWith('.tgz')).sort();
const lines = files.map((f) => `${createHash('sha256').update(readFileSync(join(OUT, f))).digest('hex')}  ${f}`);
writeFileSync(join(OUT, 'SHA256SUMS'), lines.join('\n') + '\n');

// release-manifest.json (spec 06 section 5): what was built, from which commit, and what it
// supports. QA results are NOT RUN until Phase F fills them in; this file never claims a pass.
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const pkg = (name) => JSON.parse(readFileSync(join(ROOT, 'packages', name, 'package.json'), 'utf8'));
const thirdParty = SHIPPED.flatMap((n) => Object.keys(pkg(n).dependencies ?? {})).filter((d) => !d.startsWith('@vession/'));
const manifest = {
  releaseManifestVersion: 1,
  runtimeVersion: pkg('runtime').version,
  gitCommit: git('rev-parse', 'HEAD'),
  workingTreeClean: git('status', '--porcelain') === '',
  wire: { major: PROTOCOL_SUPPORT.major, maxMinor: PROTOCOL_SUPPORT.maxMinor, capabilities: PROTOCOL_SUPPORT.capabilities },
  packages: SHIPPED.map((n) => ({ name: pkg(n).name, version: pkg(n).version })),
  artifacts: files.map((f, i) => ({ file: f, sha256: lines[i].split('  ')[0] })),
  thirdPartyRuntimeDependencies: [...new Set(thirdParty)].sort(),
  licenseReport: 'NOT RUN',
  qa: 'NOT RUN',
};
writeFileSync(join(OUT, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (!manifest.workingTreeClean) console.warn('WARNING: working tree has uncommitted changes; this is not a reproducible release.');
console.log(`\nPacked ${files.length} package(s) into ${OUT}\n${lines.join('\n')}`);
