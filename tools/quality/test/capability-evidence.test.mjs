// Focused tests for the capability-reference inventory. Uses a temporary tree, never the repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deriveEvidence, mentionsCapability, staleReason, serialize, posixRelative } from '../capability-evidence.mjs';

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'cap-ev-'));
  for (const [rel, body] of Object.entries(files)) {
    const full = join(root, ...rel.split('/'));
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, body);
  }
  return root;
}

test('only a whole quoted token counts as a reference', () => {
  assert.equal(mentionsCapability(`caps: ['math']`, 'math'), true);
  assert.equal(mentionsCapability('caps: ["math"]', 'math'), true);
  assert.equal(mentionsCapability('caps: [`math`]', 'math'), true);
  assert.equal(mentionsCapability('we teach mathematics and graphs', 'math'), false);
  assert.equal(mentionsCapability(`'math2'`, 'math'), false);
  assert.equal(mentionsCapability(`'a.b'`, 'a.b'), true);
  assert.equal(mentionsCapability(`'axb'`, 'a.b'), false);
});

test('derives referenced / unreferenced without claiming a pass; no clock in output', () => {
  const root = tree({
    'packages/x/test/a.test.ts': `expect(has('graph')).toBe(true); // prose: focus on images`,
    'packages/x/test/b.test.ts': `const c = "focus";`,
    'packages/x/src/ignored.ts': `'images'`,
    'packages/x/node_modules/dep/z.test.ts': `'images'`,
    'packages/test-fixtures/golden/v1/f.ir.json': `{"caps":["model3d"]}`,
    'lessons/l.json': `{"text":"audio-tts is not named as a token here"}`,
  });
  try {
    const ev = deriveEvidence({ root, capabilities: ['graph', 'focus', 'images', 'model3d', 'audio-tts'], mandatory: ['graph'] });
    const by = Object.fromEntries(ev.capabilities.map((c) => [c.capability, c]));
    assert.deepEqual(by.graph.tests, ['packages/x/test/a.test.ts']);
    assert.equal(by.graph.mandatory, true);
    assert.deepEqual(by.focus.tests, ['packages/x/test/b.test.ts']);
    assert.equal(by.images.status, 'unreferenced');
    assert.deepEqual(by.model3d.fixtures, ['packages/test-fixtures/golden/v1/f.ir.json']);
    assert.equal(by['audio-tts'].status, 'unreferenced');
    assert.deepEqual(ev.summary.unreferenced, ['images', 'audio-tts']);
    assert.deepEqual(ev.summary.referencedOnlyByFixture, ['model3d']);
    assert.ok(!('generatedAt' in ev));
    assert.match(ev.disclaimer, /Not proof/);
    assert.ok(!JSON.stringify(ev).includes('"covered"'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('output is deterministic across runs and independent of file creation order', () => {
  const a = tree({ 'packages/p/test/b.test.ts': `'graph'`, 'packages/p/test/a.test.ts': `'graph'` });
  const b = tree({ 'packages/p/test/a.test.ts': `'graph'`, 'packages/p/test/b.test.ts': `'graph'` });
  try {
    const opts = { capabilities: ['graph'] };
    const one = serialize(deriveEvidence({ root: a, ...opts }));
    assert.equal(one, serialize(deriveEvidence({ root: a, ...opts })));
    assert.equal(one, serialize(deriveEvidence({ root: b, ...opts })));
  } finally { rmSync(a, { recursive: true, force: true }); rmSync(b, { recursive: true, force: true }); }
});

test('stale detection ignores line endings but catches content drift', () => {
  const fresh = serialize({ a: 1 });
  assert.equal(staleReason(fresh.replace(/\n/g, '\r\n'), fresh), null);
  assert.ok(staleReason(serialize({ a: 2 }), fresh));
});

test('paths are repository-relative with forward slashes', () => {
  assert.equal(posixRelative(join('r', 'x'), join('r', 'x', 'p', 'q.ts')), 'p/q.ts');
});

test('an empty capability list is an error, not an empty "all clear"', () => {
  assert.throws(() => deriveEvidence({ capabilities: [] }), /capability list/);
});
