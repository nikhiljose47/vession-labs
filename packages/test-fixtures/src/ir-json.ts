import type { IrLesson } from '@vession/protocol';

/**
 * Lossless, stable JSON for a decoded lesson, used for expected-IR snapshots.
 * Byte strings become `{"$hex": "..."}` and CBOR maps `{"$map": [[key, value], ...]}`
 * in their decoded (canonical) order, so the snapshot is independent of the encoder.
 */
export function irToJson(value: unknown): unknown {
  if (value instanceof Uint8Array) return { $hex: Array.from(value, (b) => b.toString(16).padStart(2, '0')).join('') };
  if (value instanceof Map) return { $map: [...value.entries()].map(([k, v]) => [k, irToJson(v)]) };
  if (Array.isArray(value)) return value.map(irToJson);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = irToJson(v);
    return out;
  }
  return value;
}

export const lessonSnapshot = (lesson: IrLesson): string => `${JSON.stringify(irToJson(lesson), null, 2)}\n`;
