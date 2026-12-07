import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const run = (...args) => spawnSync(process.execPath, ['tools/capture/capture.mjs', ...args], { cwd: root, encoding: 'utf8' });

test('capture refuses unknown rights and low confidence, and drafts a clip otherwise', () => {
  const dir = mkdtempSync(join(tmpdir(), 'capture-'));
  const name = `test-${process.pid}`;
  try {
    const file = join(dir, 'in.json');
    assert.equal(run('synthetic', file).status, 0);
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const bad = join(dir, 'bad.json');

    writeFileSync(bad, JSON.stringify({ ...data, rights: { ...data.rights, consent: '' } }));
    assert.match(run('clip', bad, name).stderr, /rights are unknown/);

    writeFileSync(bad, JSON.stringify({ ...data, frames: data.frames.map((f) => ({ ...f, pose: null })) }));
    assert.match(run('clip', bad, name).stderr, /confidence failure/);

    const store = join(dir, 'store.json');
    assert.equal(run('clip', file, name, '--store', store).status, 0);
    const [entry] = Object.values(JSON.parse(readFileSync(store, 'utf8')).entries);
    assert.equal(entry.record.reviewState, 'draft');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(join(root, 'local', 'capture', name), { recursive: true, force: true });
  }
});
