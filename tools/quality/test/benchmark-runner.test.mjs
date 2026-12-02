// Focused tests for the benchmark runner's pure parts. No browser is started and no timing is
// measured here; the numbers below are hand-made inputs to the aggregation arithmetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { median, worst, summarize, aggregateLesson, parseArgs, benchArgs, extractWrittenPath, payloadBreakdown, NOT_RUN, DEFAULT_RUNS } from '../benchmark-runner.mjs';

test('median handles odd, even, empty and non-finite values', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([NaN, null, undefined, 5]), 5);
  assert.equal(worst([1, 9, 4]), 9);
  assert.equal(worst([30, 59, 45], 'min'), 30);
  assert.equal(worst([]), null);
});

test('summarize reports how many runs actually had a number', () => {
  assert.deepEqual(summarize([10, null, 30]), { median: 20, worst: 30, n: 2 });
  assert.deepEqual(summarize([null, null]), { median: null, worst: null, n: 0 });
});

const run = (o = {}) => ({
  lessonSeconds: 60, decodeMs: 4, mountToFirstFrameMs: 100, frames: 600, fps: 58,
  frameMs: { p50: 16.7, p95: 20, p99: 30, max: 40 }, over33ms: 2, seekMs: { n: 30, p50: 5, p95: 12, max: 15 },
  heapBeforeMb: 10, heapAfterMb: 14.5, domNodes: 300, errors: [], ...o,
});

test('aggregateLesson takes median and worst across runs with the right direction', () => {
  const a = aggregateLesson([run(), run({ mountToFirstFrameMs: 300, fps: 40 }), run({ mountToFirstFrameMs: 200, fps: 55 })]);
  assert.deepEqual(a.mountToFirstFrameMs, { median: 200, worst: 300, n: 3 });
  assert.deepEqual(a.fps, { median: 55, worst: 40, n: 3 });
  assert.equal(a.heapGrowthMb.median, 4.5);
  assert.equal(a.seekMs.p95.worst, 12);
});

test('missing metrics become n:0 (NOT RUN), never zero; errors carry the run number', () => {
  const a = aggregateLesson([run({ heapBeforeMb: null, heapAfterMb: null, seekMs: undefined, errors: ['boom'] })]);
  assert.deepEqual(a.heapGrowthMb, { median: null, worst: null, n: 0 });
  assert.equal(a.seekMs.p95.n, 0);
  assert.deepEqual(a.errors, ['run 1: boom']);
});

test('parseArgs: values never become lesson names, defaults are three runs, bad input is refused', () => {
  const c = parseArgs(['a.ves', '--out', 'o', '--seeks', '50', '--play-seconds', '5', 'b.ves']);
  assert.deepEqual(c.files, ['a.ves', 'b.ves']);
  assert.equal(c.runs, DEFAULT_RUNS);
  assert.equal(c.seeks, 50);
  assert.throws(() => parseArgs(['a.ves']), /--out/);
  assert.throws(() => parseArgs(['--out', 'o']), /at least one/);
  assert.throws(() => parseArgs(['a.ves', '--out', 'o', '--runs', '0']), /positive/);
  assert.throws(() => parseArgs(['a.ves', '--out', 'o', '--runs', '2.5']), /integer/);
  assert.throws(() => parseArgs(['a.ves', '--out', 'o', '--runs', '999']), /capped/);
  assert.throws(() => parseArgs(['a.ves', '--out', '--force']), /needs a value/);
  assert.throws(() => parseArgs(['a.ves', '--out', 'o', '--bogus']), /unknown option/);
});

test('benchArgs forwards flags WITH their values (the old wrapper dropped the values)', () => {
  const c = parseArgs(['a.ves', '--out', 'o', '--seeks', '7', '--rate', '2']);
  const args = benchArgs(c, ['/x/a.ves']);
  assert.equal(args[args.indexOf('--seeks') + 1], '7');
  assert.equal(args[args.indexOf('--rate') + 1], '2');
  assert.equal(args[0], '/x/a.ves');
});

test('extractWrittenPath reads the bench-browser result line', () => {
  assert.equal(extractWrittenPath('x\n\nnote\nWritten: C:/r/a.json\n'), 'C:/r/a.json');
  assert.equal(extractWrittenPath('nothing'), null);
});

test('payloadBreakdown is deterministic, in bytes, and gzip/brotli are measured not guessed', () => {
  const d = mkdtempSync(join(tmpdir(), 'bench-'));
  try {
    const f = join(d, 'l.ves');
    writeFileSync(f, Buffer.alloc(4096, 7));
    const p = payloadBreakdown(f);
    assert.equal(p.rawBytes, 4096);
    assert.equal(p.unit, 'bytes');
    assert.ok(p.gzipBytes > 0 && p.gzipBytes < 4096);
    assert.ok(p.brotliBytes > 0 && p.brotliBytes < 4096);
    assert.deepEqual(p, payloadBreakdown(f));
    assert.match(p.sha256, /^[0-9a-f]{64}$/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('the NOT RUN list names warm reload, phone, audio drift and network bytes', () => {
  const t = NOT_RUN.join('\n');
  for (const k of ['warm reload', 'phone', 'audio drift', 'transferred bytes']) assert.ok(t.includes(k), k);
});
