#!/usr/bin/env node
/** Build a portable, decode-only client from the existing player. No publish or upload. */
import { build } from 'esbuild';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = resolve(root, 'dist/client');
// The only recursive removal target is this literal directory under the repository.
if (dirname(out) !== resolve(root, 'dist')) throw new Error('Invalid client output directory');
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
// Inspect the actual retained graph AND generated syntax. Do not rely on sideEffects or exports alone.
for (const [file, output] of Object.entries(result.metafile.outputs)) {
  for (const [input, contribution] of Object.entries(output.inputs)) {
    if (contribution.bytesInOutput === 0) continue;
    const path = input.split(sep).join('/');
    // KaTeX is the one approved third-party runtime file (MIT, lazy chunk, ADR 0041).
    if (!/^packages\/(protocol|codec|runtime|player)\/dist\//.test(path) && path !== 'node_modules/katex/dist/katex.mjs') {
      throw new Error(`Non-client code retained in ${file}: ${input}`);
    }
  }
  for (const dependency of output.imports) {
    if (dependency.external) throw new Error(`Unresolved external dependency: ${dependency.path}`);
  }
  const source = ts.createSourceFile(file, readFileSync(resolve(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const visit = node => {
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isVariableDeclaration(node)) && node.name &&
        /^(encode[A-Z]|ByteWriter$|compile[A-Z]|buildManifest$)/.test(node.name.text)) {
      throw new Error(`Authoring/encoding symbol retained: ${node.name.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

const { CLIENT_VERSION, CLIENT_PROTOCOL } = await import('../../packages/player/dist/client.js');
for (const [from, to] of [['client.d.ts', 'vession-player.d.ts'], ['client-api.d.ts', 'client-api.d.ts']]) {
  const text = readFileSync(join(root, 'packages/player/dist', from), 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
  writeFileSync(join(out, to), text);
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
  return { file: file.replace(/^dist\/client\//, ''), rawBytes: bytes.length,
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
console.log(`Client ${CLIENT_VERSION}: boundary inspection PASS; ${sizes.length} JS files.\n${JSON.stringify(sizes, null, 2)}`);
