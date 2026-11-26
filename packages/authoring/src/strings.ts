import { ObjectType as T, Op, type CborValue, type IrLesson } from '@vession/protocol';
import { EXTENDED_KEYS } from './fields.js';

/** Geometry positions holding string ids, per object type (spec 02 section 4). */
export const GEOM_STRING_POSITIONS: Readonly<Record<number, readonly number[]>> = {
  [T.DIAGRAM_TEXT]: [2],
  [T.REFLOW_TEXT]: [2],
  [T.FORMULA]: [2],
  [T.NUMERIC_LABEL]: [4, 5],
};

const EXTENDED_BIT = 0x80;

/** Rewrite the alt-text string id inside an extended style map, if the values carry one. */
function mapStyleAlt(flags: number | undefined, values: CborValue, f: (id: number) => number): void {
  if (!Array.isArray(values) || ((flags ?? 0) & EXTENDED_BIT) === 0) return;
  const ext = values[values.length - 1]; // extended is the highest flag bit, so always last
  if (ext instanceof Map) {
    const alt = ext.get(EXTENDED_KEYS.alt);
    if (typeof alt === 'number') ext.set(EXTENDED_KEYS.alt, f(alt));
  }
}

/**
 * Visit every string-table reference in a lesson, in a fixed order, replacing each id with
 * `f(id)`. One walker serves both "which strings are used" and "renumber after removal",
 * so the two can never disagree. Mutates `lesson` in place.
 */
export function mapStringRefs(lesson: IrLesson, f: (id: number) => number): void {
  for (const scene of lesson.scenes) {
    const types = new Map<number, number>();
    const geom = (type: number | undefined, g: CborValue) => {
      if (type === undefined || !Array.isArray(g)) return;
      for (const p of GEOM_STRING_POSITIONS[type] ?? []) if (typeof g[p] === 'number') g[p] = f(g[p]);
    };
    for (const e of scene.events) {
      const x = e.fields;
      switch (e.opcode) {
        case Op.SCENE_INIT:
        case Op.CHECKPOINT:
          if (typeof x[0] === 'number') x[0] = f(x[0]);
          break;
        case Op.ADD:
          if (typeof x[0] === 'number' && typeof x[1] === 'number') types.set(x[0], x[1]);
          geom(x[1] as number, x[4]!);
          mapStyleAlt(e.styleFlags, x[5]!, f);
          break;
        case Op.SET_GEOM:
        case Op.MORPH:
          geom(types.get(x[0] as number), x[1]!);
          break;
        case Op.PATCH_STYLE:
          mapStyleAlt(e.styleFlags, x[1]!, f);
          break;
        case Op.INTERACT:
          for (const i of [4, 8, 9]) if (typeof x[i] === 'number') x[i] = f(x[i] as number);
          break;
        case Op.SET_TEXT:
        case Op.EXPLAIN:
          if (typeof x[1] === 'number') x[1] = f(x[1]);
          break;
      }
    }
  }
  for (const q of lesson.questions) {
    q.promptStringId = f(q.promptStringId);
    q.optionStringIds = q.optionStringIds.map(f);
    q.explanationStringId = f(q.explanationStringId);
    q.conceptStringId = f(q.conceptStringId);
  }
  for (const a of lesson.assets) {
    a.mimeStringId = f(a.mimeStringId);
    if (a.altStringId !== null) a.altStringId = f(a.altStringId);
  }
  for (const s of lesson.simulations) {
    for (const v of s.variables) v.nameStringId = f(v.nameStringId);
    s.descriptionStringId = f(s.descriptionStringId);
  }
  for (const n of lesson.narration) n.textStringId = f(n.textStringId);
}

/**
 * Drop unreferenced strings and renumber the rest, keeping their relative order (ADR 0006).
 * Returns how many strings were removed.
 */
export function compactStrings(lesson: IrLesson): number {
  const used = new Set<number>();
  mapStringRefs(lesson, (id) => { used.add(id); return id; });
  if (used.size === lesson.strings.length) return 0;
  const remap = new Map<number, number>();
  const kept: string[] = [];
  lesson.strings.forEach((s, id) => {
    if (used.has(id)) { remap.set(id, kept.length); kept.push(s); }
  });
  mapStringRefs(lesson, (id) => remap.get(id) ?? id);
  const removed = lesson.strings.length - kept.length;
  lesson.strings = kept;
  return removed;
}
