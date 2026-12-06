import { compile, type CompileStats } from '@vession/authoring';
import { decodeEnvelope, lessonToJson } from '@vession/codec';
import { hasErrors, VessionError, type Diagnostic } from '@vession/protocol';
import { PROFILE_IDS, checkCompiled, profileById, runtimeModulesFor, type RouteTrace } from './foundation/route.js';
import { randomUUID } from 'node:crypto';
import { writeManifestFor } from './delivery.js';
import { isCompiledLesson, readLessonBytes, readSourceText, sha256Hex, UsageError, writeFileAtomic } from './files.js';
import { formatDiagnostic, formatDiagnostics, formatLesson, sectionTable } from './format.js';
import { decodeFile, emit, ExitCode, statusOf, type CommandOptions, type Io } from './output.js';
import { measure } from './zlib.js';

export function validateCommand(file: string, opts: CommandOptions, io: Io): number {
  let kind: 'source' | 'lesson';
  let diagnostics: Diagnostic[];
  let stats: CompileStats | undefined;
  if (isCompiledLesson(file)) {
    kind = 'lesson';
    diagnostics = decodeFile(readLessonBytes(file)).diagnostics;
  } else {
    kind = 'source';
    const result = compile(readSourceText(file));
    diagnostics = result.diagnostics;
    stats = result.stats;
  }
  const valid = !hasErrors(diagnostics);
  emit(io, opts.json, { file, kind, valid, diagnostics, ...(stats ? { stats } : {}) }, [
    `${file}: ${valid ? 'valid' : 'INVALID'} ${kind === 'lesson' ? 'compiled lesson' : 'lesson source'}`,
    ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`),
  ]);
  return statusOf(diagnostics);
}

export function compileCommand(file: string, opts: CommandOptions, io: Io): number {
  const result = compile(readSourceText(file), { optimize: opts.optimize });
  if (!result.bytes || !result.lesson) {
    emit(io, opts.json, { source: file, compiled: false, diagnostics: result.diagnostics }, [
      `${file}: not compiled — fix these and retry (no output was written)`,
      ...result.diagnostics.map((d) => `  ${formatDiagnostic(d)}`),
    ]);
    return ExitCode.INVALID;
  }
  let routeTrace: RouteTrace | undefined;
  if (opts.profile !== undefined) {
    const profile = profileById(opts.profile);
    if (!profile) throw new UsageError(`unknown --profile ${opts.profile}; use ${PROFILE_IDS.join(', ')}`);
    const route = checkCompiled(result.stats.capabilities, profile);
    if (!route.ok) {
      const why = route.error ?? `needs capabilities outside profile ${profile.id}: ${route.outsideProfile.join(', ')}`;
      emit(io, opts.json, { source: file, compiled: false, profile: profile.id, route }, [`${file}: not compiled — ${why} (no output was written). Regenerate within the profile or choose a wider one explicitly.`]);
      return ExitCode.INVALID;
    }
    routeTrace = { requestId: randomUUID(), profile: profile.id, capabilities: [...result.stats.capabilities].sort(), closure: route.closure, modules: runtimeModulesFor(route.closure), providerCalls: 0, retrievalRecordIds: [], ok: true };
  }
  const output = opts.out ?? `${file.replace(/\.json$/i, '')}.ves`;
  if (output === file) throw new UsageError('refusing to overwrite the source file; pass --out');
  if (opts.manifest !== undefined && (opts.manifest === file || opts.manifest === output)) {
    throw new UsageError('the manifest path must differ from the source and the lesson');
  }
  writeFileAtomic(output, result.bytes);
  const manifest = opts.manifest !== undefined ? writeManifestFor(result.lesson, result.bytes, opts.manifest, opts) : undefined;

  const sha256 = sha256Hex(result.bytes);
  const assetBytes = result.lesson.assets.reduce((n, a) => n + a.sizeBytes, 0);
  const s = result.stats;
  const o = result.optimization;
  emit(io, opts.json, {
    source: file, output, compiled: true, sha256, assetBytes, stats: s, ...(routeTrace ? { routeTrace } : {}),
    ...(o ? { optimization: o } : {}), ...(manifest ? { manifest: opts.manifest } : {}), diagnostics: result.diagnostics,
  }, [
    `compiled ${file} -> ${output}`,
    `  canonical    ${s.canonicalBytes} bytes  sha256 ${sha256}`,
    `  source       ${s.sourceBytes} bytes`,
    ...(o ? [`  optimized    ${o.bytesBefore} -> ${o.bytesAfter} bytes (${o.styleValuesDropped} default style values, ${o.eventsRemoved} superseded events, ${o.patchesMerged} merged patches, ${o.stringsRemoved} strings removed; equivalence proven)`] : []),
    `  content      ${s.scenes} scenes · ${s.events} events · ${s.strings} strings · ${s.questions} questions · ${s.simulations} simulations · ${s.narrationCues} cues`,
    `  assets       ${s.assets} (${assetBytes} bytes, delivered separately)`,
    `  duration     ${s.durationTicks} ticks (${(s.durationTicks / 10).toFixed(1)} s)`,
    `  capabilities ${s.capabilities.join(', ')}`,
    ...(manifest ? [`  manifest     ${opts.manifest} (gzip ${manifest.transport.gzipBytes} B, br ${manifest.transport.brBytes} B)`] : []),
    ...formatDiagnostics(result.diagnostics).map((l) => `  ${l}`),
  ]);
  return ExitCode.OK;
}

export function inspectCommand(file: string, opts: CommandOptions, io: Io): number {
  const bytes = readLessonBytes(file);
  const sha256 = sha256Hex(bytes);
  let envelope: ReturnType<typeof decodeEnvelope>;
  try {
    envelope = decodeEnvelope(bytes);
  } catch (e) {
    if (!(e instanceof VessionError)) throw e;
    emit(io, opts.json, { file, sizeBytes: bytes.length, sha256, error: { code: e.code, path: e.path, message: e.message } }, [
      `${file}  ${bytes.length} bytes  sha256 ${sha256}`,
      `  error ${e.code} ${e.path || '(root)'}: ${e.message}`,
    ]);
    return ExitCode.INVALID;
  }
  const sections = sectionTable(envelope.sections);
  const { lesson, diagnostics } = decodeFile(bytes);
  const header = { file, sizeBytes: bytes.length, sha256, major: envelope.major, minor: envelope.minor, sections };
  emit(io, opts.json, { ...header, lesson: lesson ? lessonToJson(lesson) : null, diagnostics }, [
    ...(lesson ? formatLesson(header, lesson) : [`${file}  ${bytes.length} bytes  sha256 ${sha256}`]),
    '',
    ...formatDiagnostics(diagnostics),
  ]);
  return statusOf(diagnostics);
}

export function statsCommand(file: string, opts: CommandOptions, io: Io): number {
  let bytes: Uint8Array;
  let source: { text: string; minified: string } | undefined;
  let optimized: Uint8Array | undefined;
  if (isCompiledLesson(file)) {
    bytes = readLessonBytes(file);
  } else {
    const text = readSourceText(file);
    const result = compile(text);
    if (!result.bytes) {
      emit(io, opts.json, { file, diagnostics: result.diagnostics }, [`${file}: cannot measure an invalid lesson`, ...result.diagnostics.map((d) => `  ${formatDiagnostic(d)}`)]);
      return ExitCode.INVALID;
    }
    bytes = result.bytes;
    source = { text, minified: JSON.stringify(JSON.parse(text)) };
    if (opts.optimize) optimized = compile(text, { optimize: true }).bytes;
  }
  const { lesson, diagnostics } = decodeFile(bytes);
  if (!lesson) {
    emit(io, opts.json, { file, diagnostics }, [`${file}: cannot measure`, ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`)]);
    return ExitCode.INVALID;
  }

  const sections = sectionTable(decodeEnvelope(bytes).sections);
  const overhead = bytes.length - sections.reduce((n, s) => n + s.bytes, 0);
  const counts = {
    scenes: lesson.scenes.length,
    events: lesson.scenes.reduce((n, s) => n + s.events.length, 0),
    strings: lesson.strings.length,
    questions: lesson.questions.length,
    assets: lesson.assets.length,
    simulations: lesson.simulations.length,
    narrationCues: lesson.narration.length,
    durationTicks: lesson.metadata.durationTicks,
  };
  const enc = new TextEncoder();
  const compression = {
    binary: measure(bytes),
    ...(optimized ? { optimizedBinary: measure(optimized) } : {}),
    ...(source ? { jsonAsWritten: measure(enc.encode(source.text)), jsonMinified: measure(enc.encode(source.minified)) } : {}),
  };
  const assetBytes = lesson.assets.reduce((n, a) => n + a.sizeBytes, 0);
  const pct = (n: number) => `${((100 * n) / bytes.length).toFixed(1).padStart(5)}%`;
  const row = (label: string, m: { raw: number; gzip6: number; br5: number; br9: number }) =>
    `  ${label.padEnd(16)}${String(m.raw).padStart(8)}${String(m.gzip6).padStart(9)}${String(m.br5).padStart(9)}${String(m.br9).padStart(9)}`;

  emit(io, opts.json, {
    file, canonicalBytes: bytes.length, sha256: sha256Hex(bytes), envelopeOverheadBytes: overhead,
    sections, counts, assetBytes, compression, diagnostics,
  }, [
    `${file}  ${bytes.length} canonical bytes  sha256 ${sha256Hex(bytes)}`,
    `  envelope     ${String(overhead).padStart(7)} B  ${pct(overhead)}  (header and section table)`,
    ...sections.map((s) => `  ${String(s.id).padEnd(2)} ${s.name.padEnd(10)}${String(s.bytes).padStart(7)} B  ${pct(s.bytes)}`),
    `  content      ${counts.scenes} scenes · ${counts.events} events · ${counts.strings} strings · ${counts.questions} questions · ${counts.simulations} simulations · ${counts.narrationCues} cues`,
    `  duration     ${counts.durationTicks} ticks (${(counts.durationTicks / 10).toFixed(1)} s)`,
    `  assets       ${counts.assets} (${assetBytes} bytes, delivered separately, not included above)`,
    '',
    `  compressed sizes (bytes)       raw   gzip-6     br-5     br-9`,
    row('binary .ves', compression.binary),
    ...(compression.optimizedBinary ? [row('optimized .ves', compression.optimizedBinary)] : []),
    ...(compression.jsonMinified ? [row('JSON minified', compression.jsonMinified)] : []),
    ...(compression.jsonAsWritten ? [row('JSON as written', compression.jsonAsWritten)] : []),
  ]);
  return statusOf(diagnostics);
}
