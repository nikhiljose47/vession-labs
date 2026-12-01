import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '@vession/authoring';
import type { IrLesson } from '@vession/protocol';
import type { Intake } from './intake.js';
import type { Provider } from './provider.js';
import { parseReply, type ModelReply } from './reply.js';

/** Spec 07 section 2: at most 3 automated repair rounds, then report the exact failure. */
export const MAX_REPAIR_ROUNDS = 2; // two bounded retries after the first reply

export interface GenerateOutcome {
  ok: boolean;
  reply?: ModelReply;
  bytes?: Uint8Array;
  lesson?: IrLesson;
  /** One line per provider call: how it ended. */
  attempts: string[];
  /** Why the last attempt failed; empty on success. */
  errors: string[];
  warnings: string[];
}

/** Untrusted text must not be able to close the data block it is placed in. */
const neutralise = (text: string, tag: string): string => text.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);

export function renderRepairPrompt(template: string, errors: readonly string[], previous: string): string {
  const values: Record<string, string> = {
    ERRORS: errors.slice(0, 40).map((e) => `- ${e.slice(0, 500)}`).join('\n'),
    PREVIOUS: neutralise(previous.slice(0, 200_000), 'previous-reply'),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);
}

/**
 * Checks the compiler cannot make, because they are about intent rather than validity: a model
 * must not rename the lesson, drop the attribution it was given, or overrun the brief's duration.
 */
export function intentErrors(intake: Intake, lesson: IrLesson): string[] {
  const m = lesson.metadata;
  const errors: string[] = [];
  if (m.lessonId !== intake.lessonId) errors.push(`metadata.lessonId must stay "${intake.lessonId}"`);
  if (m.locale !== intake.locale) errors.push(`metadata.locale must stay "${intake.locale}"`);
  if (m.durationTicks > intake.maxDurationTicks) errors.push(`the main playlist is ${m.durationTicks} ticks; the brief allows ${intake.maxDurationTicks}`);
  const missing = intake.sourceRefs.filter((ref) => !m.sourceRefs.includes(ref));
  if (missing.length > 0) errors.push(`metadata.sourceRefs must keep every supplied reference; missing: ${missing.join('; ')}`);
  return errors;
}

/**
 * Ask the provider for a draft, validate it, and repair it with bounded retries. A provider
 * failure, an unparsable reply or a source that does not compile never throws and never leaves
 * partial output: the caller gets `ok: false` with the exact reasons and keeps its prior draft.
 */
export async function generateDraft(options: {
  provider: Provider;
  intake: Intake;
  prompt: string;
  repairTemplate: string;
  /** Where to keep each raw reply as evidence. */
  evidenceDir: string;
}): Promise<GenerateOutcome> {
  const { provider, intake, evidenceDir } = options;
  const outcome: GenerateOutcome = { ok: false, attempts: [], errors: [], warnings: [] };
  mkdirSync(evidenceDir, { recursive: true });
  let prompt = options.prompt;

  for (let round = 0; round <= MAX_REPAIR_ROUNDS; round++) {
    const label = round === 0 ? 'generate' : `repair ${round}`;
    let text: string;
    try { text = await provider.generate({ prompt }); }
    catch (error) {
      outcome.errors = [error instanceof Error ? error.message : 'the provider failed'];
      outcome.attempts.push(`${label}: provider failed`);
      return outcome; // a provider fault is not repairable by re-prompting
    }
    writeFileSync(join(evidenceDir, `reply-${round}.txt`), text);

    let errors: string[];
    const parsed = parseReply(text);
    if (!parsed.reply) errors = parsed.errors;
    else {
      const result = compile(parsed.reply.lessonSource);
      const compileErrors = result.diagnostics.filter((d) => d.severity === 'error');
      if (compileErrors.length > 0 || !result.bytes || !result.lesson) {
        errors = compileErrors.map((d) => `lessonSource${d.path}: ${d.message}`);
      } else {
        errors = intentErrors(intake, result.lesson);
        if (errors.length === 0) {
          outcome.attempts.push(`${label}: accepted`);
          outcome.warnings.push(...result.diagnostics.filter((d) => d.severity === 'warning').map((d) => `lessonSource${d.path}: ${d.message}`));
          if (result.lesson.questions.length !== intake.assessmentCount) {
            outcome.warnings.push(`the brief asks for ${intake.assessmentCount} questions; the draft has ${result.lesson.questions.length}`);
          }
          return { ...outcome, ok: true, reply: parsed.reply, bytes: result.bytes, lesson: result.lesson, errors: [] };
        }
      }
    }
    outcome.errors = errors;
    outcome.attempts.push(`${label}: rejected (${errors.length} problem${errors.length === 1 ? '' : 's'})`);
    prompt = renderRepairPrompt(options.repairTemplate, errors, text);
  }
  return outcome;
}
