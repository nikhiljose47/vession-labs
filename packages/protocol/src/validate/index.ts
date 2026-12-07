import type { Diagnostic } from '../errors.js';
import type { IrLesson } from '../ir.js';
import { deriveCapabilities } from './capabilities.js';
import { Ctx } from './context.js';
import { checkScenes } from './scene.js';
import {
  checkAssets, checkCapabilityUse, checkMetadata, checkNarration, checkQuestions,
  checkSimulationUse, checkSimulations, checkStrings, checkUnusedStrings,
} from './sections.js';

export { deriveCapabilities } from './capabilities.js';
export * from './intent.js';
export { rootRegion, topology } from './geometry.js';

/**
 * Semantic dry run of a whole lesson (spec 02 section 7, spec 03 section 2 step 3).
 *
 * Never throws: every independent problem is returned as a diagnostic with a precise path,
 * so an author sees all of them at once. Errors block compilation and playback; warnings
 * do not.
 */
export function validateLesson(lesson: IrLesson): Diagnostic[] {
  const ctx = new Ctx(lesson);
  try {
    checkStrings(ctx);
    checkAssets(ctx);
    checkMetadata(ctx);
    checkQuestions(ctx);
    checkSimulations(ctx);
    checkScenes(ctx);
    checkNarration(ctx);
    checkSimulationUse(ctx);
    checkCapabilityUse(ctx, deriveCapabilities(lesson));
    checkUnusedStrings(ctx);
  } catch (x) {
    // Only reachable for IR whose top-level shape is not even an IrLesson (e.g. hand-built
    // objects with missing arrays). Decoded lessons always have the full shape.
    ctx.err('SEMANTIC_INVALID', '', `validator failed on malformed input: ${(x as Error).message}`);
  }
  return ctx.diags;
}

export const hasErrors = (diagnostics: readonly Diagnostic[]): boolean =>
  diagnostics.some((d) => d.severity === 'error');
