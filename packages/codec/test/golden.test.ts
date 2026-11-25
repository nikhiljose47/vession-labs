import { describe, expect, it } from 'vitest';
import { decodeLesson, decodeLessonStrict, encodeLesson, MAGIC } from '@vession/codec';
import { ObjectType, Op, styleFromWire } from '@vession/protocol';
import {
  featuresLesson, GOLDENS, lessonSnapshot, minimalLesson, readGolden, readGoldenIr, sha256Hex, type GoldenName,
} from '@vession/test-fixtures';

/**
 * Golden compatibility fixtures (spec 02 section 9). Bytes, hash and decoded IR are all
 * pinned. A failure here means the wire format changed: fix the code or raise an ADR —
 * never regenerate a fixture to make this pass.
 */
const BUILDERS: Record<GoldenName, typeof minimalLesson> = { minimal: minimalLesson, features: featuresLesson };

describe.each(Object.keys(GOLDENS) as GoldenName[])('golden %s.ves', (name) => {
  const pinned = GOLDENS[name];
  const bytes = () => readGolden(name);

  it('matches its pinned size and SHA-256', () => {
    expect(bytes().length).toBe(pinned.size);
    expect(sha256Hex(bytes())).toBe(pinned.sha256);
  });

  it('is reproduced exactly by its source builder', () => {
    expect(sha256Hex(encodeLesson(BUILDERS[name]()))).toBe(pinned.sha256);
  });

  it('decodes to the pinned expected IR, independent of the builder', () => {
    expect(lessonSnapshot(decodeLesson(bytes()).lesson)).toBe(readGoldenIr(name));
  });

  it('decodes with no diagnostics at all, not even warnings', () => {
    expect(decodeLesson(bytes()).diagnostics).toEqual([]);
  });

  it('round-trips: decode then re-encode reproduces the same bytes', () => {
    expect(sha256Hex(encodeLesson(decodeLessonStrict(bytes())))).toBe(pinned.sha256);
  });

  it('is deterministic across repeated encodes', () => {
    const a = encodeLesson(BUILDERS[name]());
    const b = encodeLesson(BUILDERS[name]());
    expect(Buffer.from(a)).toEqual(Buffer.from(b));
  });

  it('has the canonical v1.0 header', () => {
    const b = bytes();
    expect([...b.subarray(0, 8)]).toEqual([...MAGIC, 1, 0, 0, 0]);
    expect(b[8]).toBe(7); // seven required sections
  });

  it('changes hash under every single-byte corruption', () => {
    // A byte flipped inside authored text can still decode as a valid lesson; the manifest
    // hash, checked before decode, is what detects it (spec 02 section 1).
    const b = bytes();
    for (let i = 0; i < b.length; i++) {
      const t = Uint8Array.from(b);
      t[i] = (t[i]! + 1) & 0xff;
      expect(sha256Hex(t)).not.toBe(pinned.sha256);
    }
  });

  it('rejects corruption of every structural header byte', () => {
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const t = Uint8Array.from(bytes());
      t[i] = (t[i]! + 1) & 0xff;
      let clean = false;
      try { clean = decodeLesson(t).diagnostics.length === 0; } catch { clean = false; }
      expect(clean, `byte ${i} decoded cleanly after corruption`).toBe(false);
    }
  });
});

describe('golden minimal.ves content', () => {
  const { lesson } = decodeLesson(readGolden('minimal'));

  it('restores absolute ticks from deltas, keeping same-tick order', () => {
    const evs = lesson.scenes[0]!.events;
    expect(evs.map((e) => e.tick)).toEqual([0, 0, 0, 20, 20, 50]);
    expect(evs.map((e) => e.opcode)).toEqual([Op.SCENE_INIT, Op.ADD, Op.REVEAL, Op.ADD, Op.ADD, Op.CLEAR]);
  });

  it('keeps the spec 09 reference geometry exact (160² + 120² = 200²)', () => {
    const chord = lesson.scenes[0]!.events[3]!;
    expect(chord.styleFlags).toBe(0x05);
    expect(chord.fields[4]).toEqual([340, 230, 660, 230]);
    expect(160 ** 2 + 120 ** 2).toBe(200 ** 2);
  });
});

describe('golden features.ves content', () => {
  const { lesson } = decodeLesson(readGolden('features'));
  const main = lesson.scenes[0]!;

  it('carries every style flag (0xFF) with exact values, including custom RGB', () => {
    const add = main.events[1]!;
    expect(add.styleFlags).toBe(0xff);
    const style = styleFromWire(add.styleFlags!, add.fields[5] as never, false);
    expect([...(style.color as Uint8Array)]).toEqual([0x12, 0x34, 0x56]);
    expect(style.fill).toBe(1);
    expect(style.width).toBe(3);
    expect(style.opacity).toBe(900);
    expect(style.rotation).toBe(450);
    expect(style.dash).toEqual([12, 6]);
    expect(style.fontSize).toEqual([0, 6]);
    expect([...style.extended!.entries()]).toEqual([[1, 600], [4, 1]]);
  });

  it('preserves multilingual UTF-8, including right-to-left text, exactly', () => {
    expect(lesson.strings[1]).toBe('वृत्त · 円 · Círculo · دائرة');
    expect(lesson.strings[13]).toBe('L = 2\\sqrt{r^2-d^2}');
  });

  it('keeps a full remediation branch outside the main playlist', () => {
    expect(lesson.metadata.main).toEqual([1]);
    expect(lesson.scenes.map((s) => s.id)).toEqual([1, 2]);
    const q = main.events.findIndex((e) => e.opcode === Op.QUESTION_SHOW);
    expect(main.events[q]!.fields).toEqual([1, 1]); // blocking
    expect(main.events[q + 1]!.opcode).toBe(Op.BRANCH);
    expect(main.events[q + 1]!.fields).toEqual([1, 2, 2]);
    expect(lesson.scenes[1]!.durationTicks).toBe(30);
  });

  it('preserves the order of events sharing a tick', () => {
    const at10 = main.events.filter((e) => e.tick === 10).map((e) => e.opcode);
    expect(at10).toEqual([Op.ADD, Op.ADD, Op.ANCHOR, Op.ADD, Op.NARRATE]);
  });

  it('encodes a PATCH_STYLE null reset as null, not as a default value', () => {
    const patch = main.events.find((e) => e.opcode === Op.PATCH_STYLE)!;
    expect(patch.styleFlags).toBe(0x02);
    expect(patch.fields).toEqual([1, [null]]);
  });

  it('uses every object kind it declares for its capabilities', () => {
    const kinds = new Set(main.events.filter((e) => e.opcode === Op.ADD).map((e) => e.fields[1]));
    for (const k of [ObjectType.CIRCLE, ObjectType.LINE, ObjectType.DIAGRAM_TEXT, ObjectType.REFLOW_TEXT,
      ObjectType.NUMERIC_LABEL, ObjectType.PATH, ObjectType.FORMULA]) expect(kinds.has(k)).toBe(true);
    expect(lesson.metadata.requiredCapabilities).toEqual(
      ['assessment', 'branches', 'core2d', 'focus', 'math', 'morph', 'responsive', 'simulations']);
  });
});
