#!/usr/bin/env node
// Structured, repeatable wrapper over tools/quality/bench-browser.mjs.
//
// What it does: for each of N runs it starts bench-browser.mjs as a fresh process (a fresh headless
// browser profile, so every run is a COLD start of that browser), reads the structured JSON that
// bench-browser writes, and reports per-lesson median and worst across runs, plus payload sizes.
// It measures nothing itself except file sizes. It never scores the performance dimension.
//
// What it does NOT measure (reported as NOT RUN, never guessed): warm reload, CPU-throttled or real
// mid-range phone runs, touch input, audio drift, GPU raster, transferred (network) bytes, browser
// version. See docs/9plus/H-J-quality-harness-report.md for the desktop and phone procedure.
//
// Usage:
//   node tools/quality/benchmark-runner.mjs <lesson.ves>... --out <dir> [--runs 3]
//        [--play-seconds N] [--seeks N] [--width W --height H] [--rate R] [--force]

import { readFileSync, writeFileSync, mkdirSync, statSync, existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { cpus, platform, release, arch, totalmem } from 'node:os';
import { resolve, basename, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export const SCHEMA = 'vession.benchmark.v2';
/** Spec 08 asks for 5 repetitions; the owner's H-J brief fixes three as the minimum procedure. */
export const DEFAULT_RUNS = 3;
export const MAX_RUNS = 20;

/** Metrics this tool cannot measure. They appear in every report as NOT RUN. */
export const NOT_RUN = Object.freeze([
  'warm reload (second visit with a primed cache): bench-browser serves no-store, so only cold is measured',
  'CPU-throttled or real mid-range phone playback: needs a physical device or an explicit throttled emulation',
  'input-to-render latency for pointer or touch interaction',
  'audio drift against recorded cues',
  'GPU rasterised frame rate: bench-browser runs --disable-gpu (software raster)',
  'HTTP transferred bytes (encodedBodySize vs transferSize): no network capture is taken',
  'browser name and version',
  'forced-GC heap measurements: heap is read once before and once after, without a GC, so growth is indicative only',
]);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Sizes of one compiled lesson in bytes: raw file, gzip(9) and brotli(11) of that file. Deterministic. */
export function payloadBreakdown(file) {
  const bytes = readFileSync(file);
  return {
    sha256: sha256(bytes),
    unit: 'bytes',
    rawBytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 9 }).length,
    brotliBytes: brotliCompressSync(bytes, { params: { [zc.BROTLI_PARAM_QUALITY]: 11 } }).length,
  };
}

/** Median of finite numbers; null when there are none. Even counts average the two middle values. */
export function median(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : Math.round(((v[m - 1] + v[m]) / 2) * 1000) / 1000;
}

/** Worst of finite numbers: the largest for "lower is better" metrics, the smallest otherwise. */
export function worst(values, direction = 'max') {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (v.length === 0) return null;
  return direction === 'max' ? Math.max(...v) : Math.min(...v);
}

/** { median, worst, n } for one metric across runs; n counts runs that actually had a number. */
export function summarize(values, direction = 'max') {
  const n = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).length;
  return { median: median(values), worst: worst(values, direction), n };
}

/** The bench-browser `Written: <path>` line, which names the JSON it saved. */
export function extractWrittenPath(stdout) {
  const m = /^Written: (.+)$/m.exec(stdout);
  return m ? m[1].trim() : null;
}

/**
 * Aggregate the per-run results of ONE lesson (array of bench-browser result objects, one per run).
 * Units: ms, MB (heap, as reported by Chromium, rounded to 0.1), counts. `n` shows how many runs
 * contributed; a metric nobody reported is { median: null, worst: null, n: 0 } = NOT RUN.
 */
export function aggregateLesson(runs) {
  const pick = (f) => runs.map((r) => { try { const v = f(r); return typeof v === 'number' ? v : null; } catch { return null; } });
  const growth = runs.map((r) => (Number.isFinite(r.heapBeforeMb) && Number.isFinite(r.heapAfterMb) ? Math.round((r.heapAfterMb - r.heapBeforeMb) * 10) / 10 : null));
  return {
    runs: runs.length,
    errors: runs.flatMap((r, i) => (r.errors ?? []).map((e) => `run ${i + 1}: ${e}`)),
    lessonSeconds: median(pick((r) => r.lessonSeconds)),
    unit: { time: 'ms', heap: 'MB', rate: 'frames per second' },
    decodeMs: summarize(pick((r) => r.decodeMs)),
    mountToFirstFrameMs: summarize(pick((r) => r.mountToFirstFrameMs)),
    frameIntervalMs: {
      p50: summarize(pick((r) => r.frameMs?.p50)),
      p95: summarize(pick((r) => r.frameMs?.p95)),
      p99: summarize(pick((r) => r.frameMs?.p99)),
      max: summarize(pick((r) => r.frameMs?.max)),
    },
    fps: summarize(pick((r) => r.fps), 'min'),
    framesOver33ms: summarize(pick((r) => r.over33ms)),
    framesSampled: summarize(pick((r) => r.frames), 'min'),
    seekMs: {
      samplesPerRun: median(pick((r) => r.seekMs?.n)),
      p50: summarize(pick((r) => r.seekMs?.p50)),
      p95: summarize(pick((r) => r.seekMs?.p95)),
      max: summarize(pick((r) => r.seekMs?.max)),
    },
    heapAfterMb: summarize(pick((r) => r.heapAfterMb)),
    heapGrowthMb: summarize(growth),
    domNodes: summarize(pick((r) => r.domNodes)),
  };
}

/** Parse and validate argv. Pure; throws Error with a clear message. Flags with values never leak into file names. */
export function parseArgs(argv) {
  const valued = new Set(['--out', '--runs', '--play-seconds', '--seeks', '--width', '--height', '--rate']);
  const bool = new Set(['--force']);
  const opts = {}; const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (valued.has(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      opts[a.slice(2)] = v;
    } else if (bool.has(a)) opts[a.slice(2)] = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else files.push(a);
  }
  if (!opts.out) throw new Error('--out <dir> is required');
  if (files.length === 0) throw new Error('give at least one .ves lesson');
  const num = (name, dflt, int) => {
    if (opts[name] === undefined) return dflt;
    const n = Number(opts[name]);
    if (!Number.isFinite(n) || n <= 0 || (int && !Number.isInteger(n))) throw new Error(`--${name} needs a positive ${int ? 'integer' : 'number'}`);
    return n;
  };
  const runs = num('runs', DEFAULT_RUNS, true);
  if (runs > MAX_RUNS) throw new Error(`--runs is capped at ${MAX_RUNS}`);
  return {
    out: opts.out, files, force: opts.force === true, runs,
    playSeconds: num('play-seconds', 10), seeks: num('seeks', 30, true),
    width: num('width', 1280, true), height: num('height', 800, true), rate: num('rate', 1),
  };
}

/** Command-line values forwarded to bench-browser, with their values (the old runner dropped them). */
export function benchArgs(cfg, files) {
  return [...files, '--play-seconds', String(cfg.playSeconds), '--seeks', String(cfg.seeks),
    '--width', String(cfg.width), '--height', String(cfg.height), '--rate', String(cfg.rate)];
}

/** Describe the machine for the record. Facts only: nothing is inferred about a device class. */
export function environment() {
  const c = cpus();
  return {
    os: `${platform()} ${release()} ${arch()}`, node: process.version,
    cpu: c[0]?.model?.trim() ?? 'unknown', logicalCpus: c.length, memoryGiB: Math.round((totalmem() / 2 ** 30) * 10) / 10,
    browser: process.env.VESSION_BROWSER ? `VESSION_BROWSER=${basename(process.env.VESSION_BROWSER)}` : 'auto-detected Chrome/Edge; version NOT RUN',
    device: 'this computer; not a phone or a throttled emulation',
  };
}

function runOnce(benchPath, args, timeoutMs) {
  const r = spawnSync(process.execPath, [benchPath, ...args], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { ok: false, reason: `could not run bench-browser: ${r.error.message}`, log: r.stderr ?? '' };
  if (r.status !== 0) return { ok: false, reason: `bench-browser exited with ${r.status}`, log: `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().slice(-4000) };
  const written = extractWrittenPath(r.stdout ?? '');
  if (!written || !existsSync(written)) return { ok: false, reason: 'bench-browser did not name a readable result file', log: (r.stdout ?? '').slice(-2000) };
  try { return { ok: true, data: JSON.parse(readFileSync(written, 'utf8')), file: written }; }
  catch (e) { return { ok: false, reason: `result file is not valid JSON: ${e.message}`, log: '' }; }
}

function main(argv) {
  let cfg;
  try { cfg = parseArgs(argv); } catch (e) { process.stderr.write(`${e.message}\n`); process.exit(2); }
  const outDir = resolve(cfg.out);
  const outFile = resolve(outDir, 'benchmark.json');
  if (existsSync(outFile) && !cfg.force) { process.stderr.write(`${outFile} exists; use a new --out directory (or --force). Runs are kept, not overwritten.\n`); process.exit(2); }

  // bench-browser only serves lessons inside the repository; fail early with a clear message.
  const files = [];
  for (const f of cfg.files) {
    let abs;
    try { abs = realpathSync(resolve(f)); } catch { process.stderr.write(`not found: ${f}\n`); process.exit(2); }
    if (!statSync(abs).isFile() || !abs.endsWith('.ves')) { process.stderr.write(`not a compiled .ves file: ${f}\n`); process.exit(2); }
    const rel = relative(realpathSync(root), abs);
    if (rel.startsWith('..') || isAbsolute(rel)) { process.stderr.write(`lesson must be inside the repository: ${f}\n`); process.exit(2); }
    files.push(abs);
  }
  const bench = resolve(root, 'tools/quality/bench-browser.mjs');
  if (!existsSync(bench) || !existsSync(resolve(root, 'tools/caretaker/dist/cdp.js'))) { process.stderr.write('bench-browser or its browser driver is missing; run `npm run build`\n'); process.exit(2); }

  const timeoutMs = (cfg.playSeconds + cfg.seeks * 2 + 120) * files.length * 1000 + 60_000;
  const runLog = [];
  const perLesson = new Map(files.map((f) => [basename(f), []]));
  for (let i = 1; i <= cfg.runs; i++) {
    process.stderr.write(`run ${i}/${cfg.runs} ...\n`);
    const r = runOnce(bench, benchArgs(cfg, files), timeoutMs);
    if (!r.ok) { runLog.push({ run: i, status: 'FAILED', reason: r.reason, log: r.log }); continue; }
    runLog.push({ run: i, status: 'ok', resultFile: relative(root, r.file).split('\\').join('/') });
    for (const res of r.data.results ?? []) perLesson.get(res.lesson)?.push(res);
  }
  const failedRuns = runLog.filter((r) => r.status !== 'ok').length;

  const report = {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    method: {
      runs: cfg.runs, completedRuns: cfg.runs - failedRuns,
      coldDefinition: 'each run is a new process and a new headless browser profile; every lesson load is a first load, served no-store',
      warmDefinition: 'NOT RUN: no primed-cache reload is performed. Seek latency is measured after load and playback in the same page, which is not a warm reload.',
      viewport: { width: cfg.width, height: cfg.height }, rate: cfg.rate, playSeconds: cfg.playSeconds, seeksPerRun: cfg.seeks,
      percentiles: 'p50/p95 are computed inside one run (nearest-rank on the samples of that run); median and worst are then taken across runs',
      smallSampleWarning: cfg.seeks < 100 ? `p95 of ${cfg.seeks} seeks per run rests on very few samples` : null,
    },
    environment: environment(),
    runLog,
    lessons: files.map((f) => {
      const runs = perLesson.get(basename(f)) ?? [];
      return {
        lesson: basename(f), payload: payloadBreakdown(f),
        status: runs.length === 0 ? 'FAILED' : runs.length < cfg.runs ? 'PARTIAL' : 'ok',
        ...(runs.length ? { measured: aggregateLesson(runs) } : {}),
      };
    }),
    notRun: NOT_RUN,
    notes: 'Scores for the performance dimension are set by a reviewer citing this file. Headless software-raster numbers on this computer are a pessimistic floor for comparing builds, not a device result and not evidence that a spec 08 target was met.',
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
  const bad = report.lessons.some((l) => l.status !== 'ok' || l.measured?.errors.length > 0);
  process.stdout.write(`${bad ? 'FAIL' : 'ok'}: wrote ${outFile} (${cfg.runs - failedRuns}/${cfg.runs} runs completed)\n`);
  process.exit(bad ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
