#!/usr/bin/env node
/** Build a portable, decode-only client from the existing player. No publish or upload. */
import { build } from 'esbuild';
import { inspectGraph, inspectDistribution } from './client-boundary.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
// Shared output folder (git-ignored, outside dist/): hand its path to any host app. Override with VESSION_PLAYER_OUT=<absolute path ending in vession-player>.
const out = resolve(process.env.VESSION_PLAYER_OUT ?? join(root, 'shared/vession-player'));
// The only recursive removal target is a directory named vession-player.
if (basename(out) !== 'vession-player' || out === root) throw new Error('Invalid player output directory (must be a folder named vession-player)');
execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
  cwd: root, stdio: 'inherit', shell: process.platform === 'win32',
});
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const result = await build({
  absWorkingDir: root,
  entryPoints: { 'vession-player': 'packages/player/dist/client.js' },
  outdir: out, bundle: true, splitting: true, format: 'esm', platform: 'browser', target: 'es2022',
  // Resolve workspace package exports, not the authoring-time TS paths into source trees.
  tsconfigRaw: { compilerOptions: {} },
  chunkNames: 'chunks/[name]-[hash]', metafile: true, sourcemap: false,
  minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, legalComments: 'none',
});
// Inspect the actual retained graph AND generated syntax of every emitted chunk. Fails the command on a violation.
const retainedInputs = inspectGraph(result.metafile, file => readFileSync(resolve(root, file), 'utf8'));

const { CLIENT_VERSION, CLIENT_PROTOCOL } = await import('../../packages/player/dist/client.js');
for (const [from, to] of [['player/dist/client.d.ts', 'vession-player.d.ts'], ['player/dist/client-api.d.ts', 'client-api.d.ts'], ['player/dist/commands.d.ts', 'commands.d.ts'],
  ['player/dist/learning-api.d.ts', 'learning-api.d.ts'], ['protocol/dist/audience.d.ts', 'audience.d.ts']]) {
  const text = readFileSync(join(root, 'packages', from), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '')
    .replaceAll("'@vession/protocol'", "'./audience.js'"); // commands.d.ts needs only the audience types; the workspace package is not distributed
  writeFileSync(join(out, to), text);
}
// Every type file the shipped types name must ship too, or a host's TypeScript build fails.
for (const file of readdirSync(out).filter(name => name.endsWith('.d.ts'))) {
  for (const [, name] of readFileSync(join(out, file), 'utf8').matchAll(/^(?:import|export) .*from '([^']+)'/gm)) {
    if (!name.startsWith('./') || !existsSync(join(out, name.slice(0, -3) + '.d.ts'))) throw new Error(`${file} names a type file that is not distributed: ${name}`);
  }
}
copyFileSync(join(root, 'docs/client-playback.md'), join(out, 'README.md'));
writeFileSync(join(out, 'VERSION'), `${CLIENT_VERSION}\n`);
writeFileSync(join(out, 'THIRD_PARTY_NOTICES.txt'),
  'The only third-party runtime code retained is KaTeX (lazy chunk, used for formulas), checked against the module graph.\n\n' +
  `KaTeX (MIT)\n${readFileSync(join(root, 'node_modules/katex/LICENSE'), 'utf8')}\n` +
  'esbuild (MIT) and TypeScript (Apache-2.0) are build tools only and are not distributed here.\n' +
  'Vession code has no declared redistribution license in this repository; package metadata is UNLICENSED.\n');
writeFileSync(join(out, 'package.json'), JSON.stringify({
  name: '@vession/client', version: CLIENT_VERSION, private: true, license: 'UNLICENSED', type: 'module',
  main: './vession-player.js', types: './vession-player.d.ts',
  exports: { '.': { types: './vession-player.d.ts', import: './vession-player.js' } },
  files: ['*.js', '*.d.ts', 'chunks', 'README.md', 'VERSION', 'THIRD_PARTY_NOTICES.txt', 'distribution.json', 'SHA256SUMS'],
}, null, 2) + '\n');
const outputs = Object.keys(result.metafile.outputs).sort();
const sizes = outputs.map(file => {
  const bytes = readFileSync(resolve(root, file));
  return { file: relative(out, resolve(root, file)).split(sep).join('/'), rawBytes: bytes.length,
    gzipBytes: gzipSync(bytes).length,
    brotliQ5Bytes: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }).length };
});
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
writeFileSync(join(out, 'distribution.json'), JSON.stringify({
  clientVersion: CLIENT_VERSION, runtimeVersion: JSON.parse(readFileSync(join(root, 'packages/runtime/package.json'), 'utf8')).version,
  protocol: CLIENT_PROTOCOL, gitCommit: git('rev-parse', 'HEAD'), workingTreeClean: git('status', '--porcelain') === '',
  boundaryInspection: 'PASS', externalRuntimeDependencies: [], sizes,
  totalRawJsBytes: sizes.reduce((sum, item) => sum + item.rawBytes, 0),
  totalBrotliQ5JsBytes: sizes.reduce((sum, item) => sum + item.brotliQ5Bytes, 0),
  browserDeviceVerification: 'NOT RUN', comprehensiveTests: 'NOT RUN',
}, null, 2) + '\n');
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
writeFileSync(join(out, 'SHA256SUMS'), walk(out).sort().map(file =>
  `${createHash('sha256').update(readFileSync(file)).digest('hex')}  ${file.slice(out.length + 1).split(sep).join('/')}`).join('\n') + '\n');
const files = inspectDistribution(out);
// Inspection metadata stays OUTSIDE the public folder (dist/player-inspection is outside the shared folder, never copied to Angular).
const inspection = resolve(root, 'dist/player-inspection');
rmSync(inspection, { recursive: true, force: true });
mkdirSync(inspection, { recursive: true });
writeFileSync(join(inspection, 'metafile.json'), JSON.stringify(result.metafile));
writeFileSync(join(inspection, 'report.json'), JSON.stringify({ clientVersion: CLIENT_VERSION, retainedInputs, files }, null, 2) + '\n');
console.log(`Player folder: ${out}
Client ${CLIENT_VERSION}: boundary inspection PASS; ${sizes.length} JS files.\n${JSON.stringify(sizes, null, 2)}`);
