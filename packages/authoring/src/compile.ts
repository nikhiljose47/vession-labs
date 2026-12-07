import { decodeLessonStrict, encodeLesson } from '@vession/codec';
import { CAPABILITIES, CAPABILITY_ISSUE_MARK, checkActionPlan, hasErrors, validateLesson, type Diagnostic, type IrLesson } from '@vession/protocol';
import { parseStrictJson, utf8Length } from './json.js';
import { lower } from './lower.js';
import { optimize, type OptimizeReport } from './optimize.js';
import { validateSchema } from './schema-validate.js';
import type { SourceLesson } from './source.js';
import { mapDiagnostics } from './source-paths.js';

export interface CompileStats {
  sourceBytes: number;
  /** Canonical `.ves` size; 0 when nothing was emitted. */
  canonicalBytes: number;
  scenes: number;
  /** IR events, including one generated SCENE_INIT per scene. */
  events: number;
  strings: number;
  questions: number;
  assets: number;
  simulations: number;
  narrationCues: number;
  durationTicks: number;
  capabilities: string[];
}

export interface CompileOptions {
  /**
   * Apply the exact, self-verifying optimizer (ADR 0006). Off by default, so plain compiles
   * follow ADR 0005 byte for byte.
   */
  optimize?: boolean;
}

export interface OptimizationResult extends OptimizeReport {
  /** Canonical size without optimization. */
  bytesBefore: number;
  /** Canonical size with optimization. */
  bytesAfter: number;
}

export interface CompileResult {
  /** Canonical lesson bytes; present only when there are no errors. */
  bytes?: Uint8Array;
  /** Present when optimization was requested and the lesson compiled. */
  optimization?: OptimizationResult;
  /** Capabilities derived from a validated `actionPlan` (dependency closure); absent when the source has no plan. Not encoded in the bytes. */
  planCapabilities?: string[];
  /** The validated IR, present with `bytes`. */
  lesson?: IrLesson;
  /** Every independent error and warning, with JSON-pointer paths into the source. */
  diagnostics: Diagnostic[];
  stats: CompileStats;
}

function statsFor(sourceBytes: number, lesson?: IrLesson, bytes?: Uint8Array): CompileStats {
  return {
    sourceBytes,
    canonicalBytes: bytes?.length ?? 0,
    scenes: lesson?.scenes.length ?? 0,
    events: lesson?.scenes.reduce((n, s) => n + s.events.length, 0) ?? 0,
    strings: lesson?.strings.length ?? 0,
    questions: lesson?.questions.length ?? 0,
    assets: lesson?.assets.length ?? 0,
    simulations: lesson?.simulations.length ?? 0,
    narrationCues: lesson?.narration.length ?? 0,
    durationTicks: lesson?.metadata.durationTicks ?? 0,
    capabilities: lesson?.metadata.requiredCapabilities ?? [],
  };
}

/**
 * Compile authoring source to canonical `.ves` bytes (spec 03 section 2, steps 1-5).
 *
 * Accepts JSON text, or an already-parsed value (which is re-serialised and parsed strictly,
 * so both paths get identical checks). Returns errors rather than partially valid bytes: if
 * any diagnostic is an error, `bytes` is absent. Output is deterministic — the same source
 * always yields the same bytes, independent of platform and clock.
 */
export function compile(source: string | unknown, options: CompileOptions = {}): CompileResult {
  const text = typeof source === 'string' ? source : JSON.stringify(source);
  if (text === undefined) {
    return { diagnostics: [{ code: 'SCHEMA_INVALID', severity: 'error', path: '', message: 'source is not JSON-serialisable' }], stats: statsFor(0) };
  }
  const sourceBytes = utf8Length(text);

  // 1. Strict, bounded parse.
  const parsed = parseStrictJson(text);
  if (parsed.diagnostics.length > 0) return { diagnostics: parsed.diagnostics, stats: statsFor(sourceBytes) };

  // 2. Shape. Later stages cannot interpret malformed source, so stop here on error.
  const schemaDiagnostics = validateSchema(parsed.value);
  if (schemaDiagnostics.length > 0) return { diagnostics: schemaDiagnostics, stats: statsFor(sourceBytes) };

  // 3. Resolve slugs, intern strings, assign ids.
  const { lesson, map, diagnostics: loweringDiagnostics } = lower(parsed.value as SourceLesson);

  // 4. Semantic dry run with the same validator the runtime uses, reported at source paths.
  const semantic = mapDiagnostics(validateLesson(lesson), map, loweringDiagnostics);
  const diagnostics = [...loweringDiagnostics, ...semantic];

  // 4a. Optional action plan: one validation gate, only when the source carries a plan (plain 2D and 3D lessons never reach it).
  let planCapabilities: string[] | undefined;
  const plan = (parsed.value as SourceLesson).actionPlan;
  if (plan !== undefined) {
    const check = checkActionPlan(plan, new Set<string>(CAPABILITIES));
    for (const message of check.issues) diagnostics.push({ code: message.includes(CAPABILITY_ISSUE_MARK) ? 'UNSUPPORTED_CAPABILITY' : 'SEMANTIC_INVALID', severity: 'error', path: '/actionPlan', message });
    if (check.issues.length === 0) planCapabilities = check.capabilities;
  }
  if (hasErrors(diagnostics)) return { diagnostics, stats: statsFor(sourceBytes, lesson) };

  // 4b. Optional exact optimization; it proves equivalence itself and is re-validated here.
  let final = lesson;
  let optimization: OptimizationResult | undefined;
  if (options.optimize) {
    let optimized: ReturnType<typeof optimize>;
    try {
      optimized = optimize(lesson);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { diagnostics: [...diagnostics, { code: 'SEMANTIC_INVALID', severity: 'error', path: '', message }], stats: statsFor(sourceBytes, lesson) };
    }
    if (hasErrors(validateLesson(optimized.lesson))) {
      return {
        diagnostics: [...diagnostics, { code: 'SEMANTIC_INVALID', severity: 'error', path: '', message: 'internal error: optimized lesson failed validation; compile without optimization' }],
        stats: statsFor(sourceBytes, lesson),
      };
    }
    final = optimized.lesson;
    optimization = { ...optimized.report, bytesBefore: encodeLesson(lesson, { validate: false }).length, bytesAfter: 0 };
  }

  // 5. Encode, then prove the bytes decode and re-encode to themselves before returning them.
  const bytes = encodeLesson(final, { validate: false });
  const again = encodeLesson(decodeLessonStrict(bytes), { validate: false });
  if (again.length !== bytes.length || again.some((b, i) => b !== bytes[i])) {
    return {
      diagnostics: [...diagnostics, { code: 'SEMANTIC_INVALID', severity: 'error', path: '', message: 'internal error: encoded lesson did not round-trip' }],
      stats: statsFor(sourceBytes, final),
    };
  }
  if (optimization) optimization.bytesAfter = bytes.length;
  return {
    bytes, lesson: final, diagnostics, stats: statsFor(sourceBytes, final, bytes),
    ...(optimization ? { optimization } : {}),
    ...(planCapabilities ? { planCapabilities } : {}),
  };
}
