import { ObjectType, Op, type CborValue, type IrEvent, type IrLesson } from '@vession/protocol';

export interface CoverageRow {
  objective: string;
  /** Scene indexes (0-based playlist order) whose text mentions most of the objective's key words. */
  scenesWithKeywordOverlap: number[];
  hasQuestionOnConcept: boolean;
}

const STOP = new Set(['the', 'and', 'that', 'with', 'from', 'this', 'into', 'their', 'about', 'between', 'using', 'explain', 'identify', 'describe', 'understand']);
const words = (text: string): string[] => [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !STOP.has(w)))];

/**
 * A rough, mechanical objective-to-scene map: which scenes use most of an objective's key words.
 * It is a pointer for the human reviewer, not a judgement. Whether an objective is actually taught
 * (explanation, example, misconception, check) can only be decided by a person or a model-judged
 * review, and the report keeps those separate.
 */
export function objectiveCoverage(lesson: IrLesson): CoverageRow[] {
  const byId = new Map(lesson.scenes.map((s) => [s.id, s]));
  // Text a scene shows: its title, text objects, text edits, explanations and narration cues.
  const sceneText = lesson.metadata.main.map((id) => {
    const scene = byId.get(id);
    const ids = new Set<number>();
    for (const event of scene?.events ?? []) shownStringIds(event, ids);
    for (const cue of lesson.narration) if (cue.sceneId === id) ids.add(cue.textStringId);
    return [...ids].map((i) => lesson.strings[i] ?? '').join(' ').toLowerCase();
  });
  const questionText = lesson.questions.map((q) => [q.promptStringId, q.explanationStringId, q.conceptStringId, ...q.optionStringIds].map((i) => lesson.strings[i] ?? '').join(' ').toLowerCase()).join(' ');
  return lesson.metadata.objectives.map((objective) => {
    const keys = words(objective);
    const needed = Math.max(1, Math.ceil(keys.length / 2));
    const matches = (text: string): boolean => keys.filter((k) => text.includes(k)).length >= needed;
    return {
      objective,
      scenesWithKeywordOverlap: sceneText.flatMap((text, i) => (matches(text) ? [i] : [])),
      hasQuestionOnConcept: matches(questionText),
    };
  });
}

/** Geometry positions that hold a string id, by object type (the same table the reducer uses). */
const TEXT_POSITIONS: Readonly<Record<number, readonly number[]>> = {
  [ObjectType.DIAGRAM_TEXT]: [2], [ObjectType.REFLOW_TEXT]: [2], [ObjectType.FORMULA]: [2], [ObjectType.NUMERIC_LABEL]: [4, 5],
};

/** Add the string ids an event actually displays. Only known string fields are read, never bare numbers. */
function shownStringIds(event: IrEvent, out: Set<number>): void {
  const f: CborValue[] = event.fields;
  const add = (v: CborValue | undefined): void => { if (typeof v === 'number' && Number.isInteger(v) && v >= 0) out.add(v); };
  switch (event.opcode) {
    case Op.SCENE_INIT: add(f[0]); break;
    case Op.SET_TEXT: add(f[1]); break;
    case Op.EXPLAIN: add(f[1]); break;
    case Op.CHECKPOINT: add(f[0]); break;
    case Op.ADD: {
      const geom = f[4];
      const positions = TEXT_POSITIONS[Number(f[1])];
      if (Array.isArray(geom) && positions) for (const p of positions) add(geom[p]);
      break;
    }
    default: break;
  }
}
