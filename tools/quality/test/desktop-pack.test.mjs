// The packaged copy for one teacher: what may be copied, and what the private-data check refuses.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { privateProblems, wanted } from '../../desktop/pack.mjs';

test('copies the app and leaves out private files, tests and other tools', () => {
  for (const p of ['apps/site/app.js', 'apps/console/server.mjs', 'knowledge/capabilities.json', 'tools/video/export.mjs', 'packages/authoring/package.json']) assert.equal(wanted(p), true, p);
  for (const p of ['local/caretaker.json', 'local/sarvam.key', 'reports/x/report.md', 'apps/site/test/teacher.test.mjs', 'AGENTS.md', 'docs/HANDOFF.md', 'tools/creator/demos.mjs', 'apps/site/.env', 'packages/runtime/src/reducer.ts']) assert.equal(wanted(p), false, p);
});

test('the private-data check finds settings, keys and the user folder, and passes a clean folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-pack-'));
  try {
    writeFileSync(join(dir, 'ok.js'), 'export const a = 1;\n');
    assert.deepEqual(privateProblems(dir, 'C:\\Users\\someone'), []);
    mkdirSync(join(dir, 'app/local'), { recursive: true });
    writeFileSync(join(dir, 'app/local/lesson.json'), '{}');
    writeFileSync(join(dir, 'caretaker.json'), '{}');
    writeFileSync(join(dir, 'log.txt'), 'at c:/users/SOMEONE/vession');
    writeFileSync(join(dir, 'k.txt'), `sk-ant-${'a'.repeat(30)}`);
    const found = privateProblems(dir, 'C:\\Users\\someone').join('\n');
    for (const name of ['app/local/lesson.json', 'caretaker.json', 'log.txt', 'k.txt']) assert.ok(found.includes(name), name);
    assert.ok(!found.includes('ok.js'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
