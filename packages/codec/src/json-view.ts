import type { IrLesson } from '@vession/protocol';

/**
 * Lossless, stable JSON view of decoded lesson data, for inspection tools and expected-IR
 * snapshots. Byte strings become `{"$hex": "..."}` and CBOR maps `{"$map": [[key, value], ...]}`
 * in decoded (canonical) order; undefined fields are dropped. This is a debugging view of the
 * wire content, not authoring source.
 */
export function lessonToJson(value: unknown): unknown {
  if (value instanceof Uint8Array) return { $hex: Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('') };
  if (value instanceof Map) return { $map: [...value.entries()].map(([k, v]) => [k, lessonToJson(v)]) };
  if (Array.isArray(value)) return value.map(lessonToJson);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = lessonToJson(v);
    return out;
  }
  return value;
}

/** Pretty, newline-terminated JSON of a lesson; byte-identical for identical lessons. */
export const lessonSnapshot = (lesson: IrLesson): string => `${JSON.stringify(lessonToJson(lesson), null, 2)}\n`;
