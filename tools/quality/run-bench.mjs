#!/usr/bin/env node
// Build benchmark inputs from the published examples and the deterministic synthetic generator.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../..', import.meta.url));
const sourceRoot = resolve(root, 'local/lessons');
mkdirSync(sourceRoot, { recursive: true });
const dir = mkdtempSync(join(sourceRoot, 'bench-'));
const rel = relative(sourceRoot, dir);
if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || resolve(sourceRoot, rel) !== dir) throw new Error('invalid temporary benchmark directory');
const run = (script, args) => {
  const result = spawnSync(process.execPath, [join(root, script), ...args], { stdio: 'inherit', cwd: root });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} exited with ${result.status ?? result.signal}`);
};
try {
  const files = ['09-reference-lessons.md', '03-authoring-codec.md'].map((spec, index) => {
    const markdown = readFileSync(join(root, 'docs/spec', spec), 'utf8');
    const source = /```json\s*([\s\S]*?)```/.exec(markdown)?.[1];
    if (!source) throw new Error(`Missing JSON example in ${spec}`);
    const path = join(dir, `spec-${index}.json`);
    writeFileSync(path, source, { flag: 'wx' });
    return path;
  });
  const synthetic = join(dir, 'synthetic.json');
  run('tools/quality/gen-bench-fixture.mjs', [synthetic]);
  run('tools/build/dist/cli.js', ['bench', ...files, synthetic]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
