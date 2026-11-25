import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { arch, cpus, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { compile, optimize } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { readSourceText, sha256Hex, UsageError, writeFileAtomic } from './files.js';
import { formatDiagnostic } from './format.js';
import { emit, ExitCode, type CommandOptions, type Io } from './output.js';
import { measure, MEASURE } from './zlib.js';

type Sizes = ReturnType<typeof measure>;
interface Timing { medianMs: number; p95Ms: number; samples: number }

function time(reps: number, fn: () => unknown): Timing {
  fn(); // warm-up, excluded
  const samples: number[] = [];
  for (let i = 0; i < reps; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  const at = (q: number) => samples[Math.min(samples.length - 1, Math.max(0, Math.ceil(q * samples.length) - 1))]!;
  const round = (ms: number) => Math.round(ms * 1000) / 1000;
  return { medianMs: round(at(0.5)), p95Ms: round(at(0.95)), samples: reps };
}

function git(...args: string[]): string | undefined {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

const pctOf = (a: number, b: number) => `${(((a - b) / b) * 100).toFixed(1)}%`;

/**
 * Compression and timing benchmark over authoring fixtures (spec 03 section 3, spec 08
 * sections 3 and 5): raw / gzip-6 / Brotli-5 / Brotli-9 for JSON and binary, plus compile,
 * optimize and decode timings (median and p95 over N repetitions after a warm-up). Writes
 * `compression.json` and `compression.md` to a run directory and keeps earlier runs.
 */
export function benchCommand(files: readonly string[], opts: CommandOptions, io: Io): number {
  if (files.length === 0) throw new UsageError('bench needs at least one source .json file');
  const reps = Number(opts.reps ?? 5);
  if (!Number.isInteger(reps) || reps < 1 || reps > 100) throw new UsageError('--reps must be an integer from 1 to 100');

  const runId = `bench-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const outDir = opts.out ?? join('reports', runId);
  const enc = new TextEncoder();

  const fixtures = [];
  for (const file of files) {
    const text = readSourceText(file);
    const plain = compile(text);
    if (!plain.bytes || !plain.lesson) {
      io.err(`vession: ${file} does not compile:\n${plain.diagnostics.map((d) => `  ${formatDiagnostic(d)}`).join('\n')}\n`);
      return ExitCode.INVALID;
    }
    const opt = compile(text, { optimize: true });
    const bytes = plain.bytes;
    const lesson = plain.lesson;
    const minified = JSON.stringify(JSON.parse(text));
    const sizes: Record<string, Sizes> = {
      jsonAsWritten: measure(enc.encode(text)),
      jsonMinified: measure(enc.encode(minified)),
      binary: measure(bytes),
      optimizedBinary: measure(opt.bytes!),
    };
    fixtures.push({
      file,
      title: lesson.metadata.title,
      sourceSha256: sha256Hex(enc.encode(text)),
      canonicalSha256: sha256Hex(bytes),
      counts: {
        scenes: plain.stats.scenes, events: plain.stats.events, strings: plain.stats.strings,
        questions: plain.stats.questions, durationTicks: plain.stats.durationTicks,
      },
      sizes,
      optimization: opt.optimization,
      timingsMs: {
        compile: time(reps, () => compile(text)),
        optimize: time(reps, () => optimize(lesson)),
        decodeAndValidate: time(reps, () => decodeLessonStrict(bytes)),
      },
    });
  }

  const report = {
    runId,
    date: new Date().toISOString(),
    gitCommit: git('rev-parse', 'HEAD') ?? 'unknown',
    gitDirty: (git('status', '--porcelain') ?? '') !== '',
    command: `vession bench ${files.join(' ')} --reps ${reps}`,
    settings: { gzipLevel: MEASURE.gzipLevel, brotliQualities: [MEASURE.brotliFast, MEASURE.brotliOffline], repetitions: reps, warmupRuns: 1 },
    environment: {
      node: process.version, platform: platform(), arch: arch(),
      cpu: cpus()[0]?.model ?? 'unknown', cpuCount: cpus().length, totalMemoryBytes: totalmem(),
    },
    fixtures,
    notRun: [
      'first frame, seek, interaction latency, FPS, memory and audio drift: need the Phase B runtime',
      'network transfer sizes from real CDN responses: need Phase D delivery',
      'device benchmarks: this is one development machine, not the spec 08 reference device matrix',
    ],
  };

  const md: string[] = [
    `# Compression benchmark — ${runId}`,
    '',
    `- Commit: \`${report.gitCommit}\`${report.gitDirty ? ' (uncommitted changes present)' : ''}`,
    `- Environment: Node ${report.environment.node}, ${report.environment.platform}/${report.environment.arch}, ${report.environment.cpu} ×${report.environment.cpuCount}`,
    `- Settings: gzip level ${MEASURE.gzipLevel}; Brotli quality ${MEASURE.brotliFast} and ${MEASURE.brotliOffline}; timings are median / p95 of ${reps} runs after one warm-up`,
    '',
  ];
  for (const f of fixtures) {
    const s = f.sizes;
    const row = (label: string, m: Sizes) => `| ${label} | ${m.raw} | ${m.gzip6} | ${m.br5} | ${m.br9} |`;
    md.push(
      `## ${f.file}`,
      '',
      `"${f.title}" — ${f.counts.scenes} scenes, ${f.counts.events} events, ${f.counts.strings} strings, ${f.counts.questions} questions, ${f.counts.durationTicks} ticks (${(f.counts.durationTicks / 600).toFixed(1)} min)`,
      '',
      '| Bytes | raw | gzip-6 | br-5 | br-9 |',
      '|---|---:|---:|---:|---:|',
      row('JSON as written', s['jsonAsWritten']!),
      row('JSON minified', s['jsonMinified']!),
      row('binary .ves', s['binary']!),
      row('optimized .ves', s['optimizedBinary']!),
      '',
      `Binary vs minified JSON: raw ${pctOf(s['binary']!.raw, s['jsonMinified']!.raw)}, after Brotli-9 ${pctOf(s['binary']!.br9, s['jsonMinified']!.br9)}.`,
      '',
      '| Timing (ms) | median | p95 |',
      '|---|---:|---:|',
      `| compile | ${f.timingsMs.compile.medianMs} | ${f.timingsMs.compile.p95Ms} |`,
      `| optimize | ${f.timingsMs.optimize.medianMs} | ${f.timingsMs.optimize.p95Ms} |`,
      `| decode + validate | ${f.timingsMs.decodeAndValidate.medianMs} | ${f.timingsMs.decodeAndValidate.p95Ms} |`,
      '',
    );
  }
  md.push('## Not run', '', ...report.notRun.map((n) => `- ${n}`), '');

  mkdirSync(outDir, { recursive: true });
  writeFileAtomic(join(outDir, 'compression.json'), enc.encode(`${JSON.stringify(report, null, 2)}\n`));
  writeFileAtomic(join(outDir, 'compression.md'), enc.encode(md.join('\n')));
  emit(io, opts.json, { ...report, reportDir: outDir }, [...md, `Report written to ${outDir}/compression.{json,md}`]);
  return ExitCode.OK;
}
