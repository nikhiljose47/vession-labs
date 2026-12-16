// Negative and positive checks for the playback-only client boundary (tools/quality/client-boundary.mjs).
// Run by `npm run test:release-gate`. Needs `npm run build` (packages/*/dist) for the real-graph cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectDistribution, inspectGraph, isAllowedInput } from '../client-boundary.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));

/** Bundle a one-line entry through esbuild the same way pack-client does, and return the inspection call. */
async function inspectEntry(code) {
  const dir = mkdtempSync(join(tmpdir(), 'vession-neg-'));
  try {
    const entry = join(dir, 'entry.js');
    writeFileSync(entry, code);
    const result = await build({
      absWorkingDir: root, entryPoints: { entry }, outdir: join(dir, 'out'), bundle: true, splitting: true, format: 'esm',
      platform: 'browser', target: 'es2022', write: false, metafile: true, tsconfigRaw: { compilerOptions: {} },
      nodePaths: [join(root, 'node_modules')],
    });
    const texts = new Map(result.outputFiles.map(f => [f.path, f.text]));
    const byMeta = new Map(Object.keys(result.metafile.outputs).map(k => [k, [...texts].find(([p]) => p.endsWith(k.split('/').pop()))?.[1] ?? '']));
    // The throwaway entry file is the test harness, not client code; drop it so only the imported package is judged.
    for (const o of Object.values(result.metafile.outputs)) for (const k of Object.keys(o.inputs)) if (k.endsWith('entry.js')) delete o.inputs[k];
    return () => inspectGraph(result.metafile, file => byMeta.get(file));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('allowlist accepts only playback packages and KaTeX', () => {
  for (const ok of ['packages/runtime/dist/index.js', 'packages/codec/dist/lesson.js', 'packages/player/dist/client.js', 'node_modules/katex/dist/katex.mjs'])
    assert.equal(isAllowedInput(ok), true, ok);
  for (const bad of ['packages/authoring/dist/index.js', 'packages/gpu3d/dist/index.js', 'packages/runtime/src/index.ts', 'tools/build/src/x.js',
    'knowledge/interaction-capabilities.json', 'node_modules/three/build/three.module.js', 'node_modules/esbuild/lib/main.js'])
    assert.equal(isAllowedInput(bad), false, bad);
});

test('a forbidden package in the metafile fails the graph check', () => {
  const metafile = { outputs: { 'dist/client/vession-player.js': { imports: [], inputs: { 'packages/authoring/dist/prompt.js': { bytesInOutput: 10 } } } } };
  assert.throws(() => inspectGraph(metafile, () => ''), /Non-client code retained/);
});

test('unused (bytesInOutput 0) forbidden inputs are not counted, a source map output is refused', () => {
  const clean = { outputs: { 'a.js': { imports: [], inputs: { 'packages/authoring/dist/x.js': { bytesInOutput: 0 } } } } };
  assert.deepEqual(inspectGraph(clean, () => ''), []);
  assert.throws(() => inspectGraph({ outputs: { 'a.js.map': { imports: [], inputs: {} } } }, () => ''), /Source map/);
});

test('a real bundle that pulls in the authoring package is refused', async () => {
  const run = await inspectEntry(`import * as a from ${JSON.stringify(resolve(root, 'packages/authoring/dist/index.js').split(sep).join('/'))}; console.log(a);`);
  assert.throws(run, /Non-client code retained/);
});

test('a real bundle that keeps a codec ENCODER (an allowed package) is refused by symbol', async () => {
  const run = await inspectEntry(`import { encodeLesson } from ${JSON.stringify(resolve(root, 'packages/codec/dist/lesson.js').split(sep).join('/'))}; console.log(encodeLesson);`);
  assert.throws(run, /Authoring\/encoding symbol retained/);
});

/** A minimal valid distribution on disk; each negative test breaks one thing. */
function makeDist() {
  const dir = mkdtempSync(join(tmpdir(), 'vession-dist-'));
  mkdirSync(join(dir, 'chunks'));
  const files = {
    'vession-player.js': 'import("./chunks/a-1.js");export const x=1;\n', 'chunks/a-1.js': 'export const y=2;\n', 'README.md': 'Readme\n',
    'THIRD_PARTY_NOTICES.txt': 'KaTeX\n', 'VERSION': '1.2.3\n', 'client-api.d.ts': 'export {};\n', 'vession-player.d.ts': 'export {};\n',
    'package.json': JSON.stringify({ version: '1.2.3' }), 'distribution.json': JSON.stringify({ clientVersion: '1.2.3' }),
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  seal(dir);
  return dir;
}
function seal(dir) {
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
  const lines = walk(dir).filter(f => !f.endsWith('SHA256SUMS')).map(f => f.slice(dir.length + 1).split(sep).join('/')).sort()
    .map(n => `${createHash('sha256').update(readFileSync(join(dir, n))).digest('hex')}  ${n}`);
  writeFileSync(join(dir, 'SHA256SUMS'), lines.join('\n') + '\n');
}
function expectFail(mutate, pattern) {
  const dir = makeDist();
  try {
    mutate(dir);
    seal(dir);
    assert.throws(() => inspectDistribution(dir), pattern);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a clean distribution passes', () => {
  const dir = makeDist();
  try { assert.ok(inspectDistribution(dir).includes('chunks/a-1.js')); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('forbidden files are refused', () => {
  expectFail(d => writeFileSync(join(d, 'vession-player.js.map'), '{}'), /Unexpected top-level|Forbidden file/);
  expectFail(d => writeFileSync(join(d, 'chunks/secret.ves'), 'x'), /Forbidden file/);
  expectFail(d => writeFileSync(join(d, 'compiler.ts'), 'x'), /Unexpected top-level|Forbidden file/);
  expectFail(d => { mkdirSync(join(d, 'src')); writeFileSync(join(d, 'src/a.js'), 'x'); }, /Unexpected top-level|Forbidden file/);
});

test('leaked private text is refused', () => {
  expectFail(d => writeFileSync(join(d, 'chunks/a-1.js'), 'export const p="C:\\\\Users\\\\someone\\\\x";\n'), /absolute Windows user path/);
  expectFail(d => writeFileSync(join(d, 'chunks/a-1.js'), 'const k=process.env.SARVAM_API_KEY;\n'), /credential/);
  expectFail(d => writeFileSync(join(d, 'chunks/a-1.js'), 'export const y=2;\n//# sourceMappingURL=a.js.map\n'), /source map/);
  expectFail(d => writeFileSync(join(d, 'README.md'), 'see local/lessons/x\n'), /private local file/);
});

test('a missing chunk, a bare import and a stale checksum are refused', () => {
  expectFail(d => rmSync(join(d, 'chunks/a-1.js')), /Missing chunk|SHA256SUMS names a missing/);
  expectFail(d => writeFileSync(join(d, 'chunks/a-1.js'), 'import "three";\n'), /Non-relative import/);
  const dir = makeDist();
  try {
    writeFileSync(join(dir, 'VERSION'), '9.9.9\n');
    assert.throws(() => inspectDistribution(dir), /Checksum mismatch/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
