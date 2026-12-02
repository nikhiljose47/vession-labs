import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

test('benchmark generator creates a bounded local source without overwriting', () => {
  const root = resolve('local/lessons');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, 'bench-test-'));
  const rel = relative(root, dir);
  assert.ok(rel && rel !== '..' && !rel.startsWith(`..${sep}`) && resolve(root, rel) === dir);
  const path = join(dir, 'synthetic.json');
  const run = (target) => spawnSync(process.execPath, ['tools/quality/gen-bench-fixture.mjs', target], { encoding: 'utf8' });
  try {
    assert.equal(run(path).status, 0);
    const source = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(source.scenes.length, 10);
    assert.equal(source.scenes.reduce((sum, scene) => sum + scene.durationTicks, 0), 9000);
    assert.notEqual(run(path).status, 0);
    assert.notEqual(run('outside-benchmark.json').status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
