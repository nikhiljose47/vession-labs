#!/usr/bin/env node
/**
 * Smoke-test the BUILT `vession` binary as a user would run it. Unit tests exercise the CLI
 * in-process; this proves the compiled JavaScript resolves its workspace imports under real
 * Node ESM and that exit codes reach the shell. Requires `npm run build` (or typecheck) first.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const CLI = join(ROOT, 'tools/build/dist/cli.js');
const spec = readFileSync(join(ROOT, 'docs/spec/09-reference-lessons.md'), 'utf8');
const starterText = /```json\s*([\s\S]*?)```/.exec(spec)?.[1];
if (!starterText) throw new Error('Missing circle starter in the reference lesson specification');
const GOLDEN = join(ROOT, 'packages/test-fixtures/golden/v1/features.ves');
/** Must equal CIRCLE_STARTER_SHA256 in packages/authoring/test/compile.test.ts. */
const STARTER_SHA256 = '7dd506102267a83385e7de2154f2f417dae6e6e6965d663721dc4b59e1d0490f';

if (!existsSync(CLI)) {
  console.error(`smoke: ${CLI} not found — run "npm run build" first`);
  process.exit(1);
}

const failures = [];
const vession = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const expectExit = (label, result, code) => {
  if (result.status !== code) failures.push(`${label}: expected exit ${code}, got ${result.status}\n${result.stdout}${result.stderr}`);
};

const dir = mkdtempSync(join(tmpdir(), 'vession-smoke-'));
const sourceRoot = join(ROOT, 'local/lessons');
mkdirSync(sourceRoot, { recursive: true });
const sourceDir = mkdtempSync(join(sourceRoot, 'smoke-'));
const STARTER = join(sourceDir, 'circle-starter.json');
try {
  writeFileSync(STARTER, starterText);
  const out = join(dir, 'starter.ves');
  expectExit('validate source', vession('validate', STARTER), 0);
  expectExit('compile', vession('compile', STARTER, '--out', out), 0);
  if (existsSync(out)) {
    const sha = createHash('sha256').update(readFileSync(out)).digest('hex');
    if (sha !== STARTER_SHA256) failures.push(`compile: output sha256 ${sha} != pinned ${STARTER_SHA256}`);
  } else {
    failures.push('compile: no output file');
  }
  expectExit('inspect golden', vession('inspect', GOLDEN), 0);
  expectExit('stats', vession('stats', GOLDEN, '--json'), 0);

  // Delivery: offline envelope and manifest, through real zlib and Web Crypto.
  const pack = join(dir, 'starter.vespack');
  const back = join(dir, 'back.ves');
  const manifest = join(dir, 'manifest.json');
  expectExit('compress', vession('compress', out, '--codec', 'br', '--out', pack), 0);
  expectExit('unpack', vession('unpack', pack, '--out', back), 0);
  if (existsSync(back)) {
    const sha = createHash('sha256').update(readFileSync(back)).digest('hex');
    if (sha !== STARTER_SHA256) failures.push(`unpack: output sha256 ${sha} != pinned ${STARTER_SHA256}`);
  }
  expectExit('compile --manifest', vession('compile', STARTER, '--out', out, '--manifest', manifest), 0);
  expectExit('verify-manifest', vession('verify-manifest', manifest, '--lesson', out), 0);
  expectExit('verify-manifest wrong lesson', vession('verify-manifest', manifest, '--lesson', GOLDEN), 1);
  expectExit('inspect non-lesson', vession('inspect', STARTER), 1);
  expectExit('unknown command', vession('frobnicate'), 2);
} finally {
  rmSync(dir, { recursive: true, force: true });
  rmSync(sourceDir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`CLI smoke test FAILED:\n\n${failures.join('\n\n')}`);
  process.exit(1);
}
console.log('CLI smoke test PASSED (validate, compile, inspect, stats, compress, unpack, manifest; exit codes 0/1/2; pinned hashes).');
