import { hasErrors, validateLesson, VessionError, type Diagnostic, type IrLesson } from '@vession/protocol';
import { decodeEnvelope, encodeEnvelope, SectionId, type Section } from './envelope.js';
import {
  decodeAssets, decodeMetadata, decodeNarration, decodeQuestions, decodeScenes, decodeSimulations, decodeStrings,
  encodeAssets, encodeMetadata, encodeNarration, encodeQuestions, encodeScenes, encodeSimulations, encodeStrings,
} from './sections.js';

/**
 * Encode a validated lesson to canonical `.ves` bytes.
 *
 * Refuses to emit partially valid bytes: the lesson is semantically validated first and
 * any error aborts with diagnostics attached.
 */
export function encodeLesson(lesson: IrLesson, options: { validate?: boolean } = {}): Uint8Array {
  if (options.validate !== false) {
    const diagnostics = validateLesson(lesson);
    if (hasErrors(diagnostics)) {
      throw new VessionError('SEMANTIC_INVALID', '', 'lesson failed validation; no bytes written', diagnostics);
    }
  }
  const sections: Section[] = [
    { id: SectionId.METADATA, body: encodeMetadata(lesson.metadata) },
    { id: SectionId.STRINGS, body: encodeStrings(lesson.strings) },
    { id: SectionId.SCENES, body: encodeScenes(lesson.scenes) },
    { id: SectionId.QUESTIONS, body: encodeQuestions(lesson.questions) },
    { id: SectionId.ASSETS, body: encodeAssets(lesson.assets) },
    { id: SectionId.SIMULATIONS, body: encodeSimulations(lesson.simulations) },
    { id: SectionId.NARRATION, body: encodeNarration(lesson.narration) },
  ];
  return encodeEnvelope(sections);
}

export interface DecodeResult { lesson: IrLesson; diagnostics: Diagnostic[] }

/**
 * Decode canonical bytes into a typed IR with no side effects, then verify semantic
 * constraints. Structural problems throw; semantic ones are returned as diagnostics so a
 * caller can report every independent error at once.
 */
export function decodeLesson(bytes: Uint8Array): DecodeResult {
  const { sections } = decodeEnvelope(bytes);
  const body = (id: number): Uint8Array => sections.get(id)!;

  const lesson: IrLesson = {
    metadata: decodeMetadata(body(SectionId.METADATA)),
    strings: decodeStrings(body(SectionId.STRINGS)),
    scenes: decodeScenes(body(SectionId.SCENES)),
    questions: decodeQuestions(body(SectionId.QUESTIONS)),
    assets: decodeAssets(body(SectionId.ASSETS)),
    simulations: decodeSimulations(body(SectionId.SIMULATIONS)),
    narration: decodeNarration(body(SectionId.NARRATION)),
  };
  return { lesson, diagnostics: validateLesson(lesson) };
}

/** Decode and throw unless the lesson is fully valid. Use before handing a lesson to a runtime. */
export function decodeLessonStrict(bytes: Uint8Array): IrLesson {
  const { lesson, diagnostics } = decodeLesson(bytes);
  if (hasErrors(diagnostics)) {
    throw new VessionError('SEMANTIC_INVALID', '', 'decoded lesson failed semantic validation', diagnostics);
  }
  return lesson;
}
