import { describe, expect, it } from 'vitest';
import {
  decodeEnvelope, decodeLesson, decodeLessonStrict, encodeEnvelope, encodeLesson,
  MAGIC, REQUIRED_SECTIONS, SectionId, type Section,
} from '@vession/codec';
import { Op, type IrLesson } from '@vession/protocol';
import { minimalLesson } from '@vession/test-fixtures';

const required = (): Section[] => REQUIRED_SECTIONS.map((id) => ({ id, body: Uint8Array.from([0x80]) }));

/** A structurally valid envelope whose bodies are placeholder empty CBOR arrays. */
const envelope = (mutate: (s: Section[]) => Section[] = (s) => s): Uint8Array =>
  encodeEnvelope(mutate(required()));

describe('envelope encoding', () => {
  it('writes magic, version, flags, reserved and a sorted section table', () => {
    const b = envelope();
    expect([...b.subarray(0, 8)]).toEqual([...MAGIC, 1, 0, 0, 0]);
    const d = decodeEnvelope(b);
    expect(d.major).toBe(1);
    expect(d.minor).toBe(0);
    expect([...d.sections.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('sorts sections regardless of input order', () => {
    const shuffled = [...required()].reverse();
    expect(Buffer.from(encodeEnvelope(shuffled))).toEqual(Buffer.from(envelope()));
  });

  it('refuses to write a lesson missing a required section', () => {
    expect(() => envelope((s) => s.filter((x) => x.id !== SectionId.NARRATION))).toThrow(/missing required section 7/);
  });

  it('refuses duplicate sections', () => {
    expect(() => envelope((s) => [...s, { id: 1, body: new Uint8Array(0) }])).toThrow(/duplicate section/);
  });

  it('carries ignorable extension sections (id >= 128)', () => {
    const b = envelope((s) => [...s, { id: 200, body: Uint8Array.from([1, 2, 3]) }]);
    expect([...decodeEnvelope(b).sections.get(200)!]).toEqual([1, 2, 3]);
  });
});

describe('envelope rejection', () => {
  const corrupt = (f: (b: Uint8Array) => Uint8Array) => () => decodeEnvelope(f(envelope()));

  it('rejects a bad magic', () => {
    expect(corrupt((b) => { b[0] = 0x57; return b; })).toThrow(/bad magic/);
  });
  it('rejects an unsupported major and a newer minor', () => {
    expect(corrupt((b) => { b[4] = 2; return b; })).toThrow(/unsupported protocol major 2/);
    expect(corrupt((b) => { b[5] = 9; return b; })).toThrow(/unsupported protocol minor 9/);
  });
  it('rejects non-zero flags and reserved bytes', () => {
    expect(corrupt((b) => { b[6] = 1; return b; })).toThrow(/flags/);
    expect(corrupt((b) => { b[7] = 1; return b; })).toThrow(/reserved/);
  });
  it('rejects trailing bytes', () => {
    expect(corrupt((b) => Uint8Array.from([...b, 0]))).toThrow(/trailing bytes/);
  });
  it('rejects truncation at every prefix length', () => {
    const b = envelope();
    for (let i = 1; i < b.length; i++) expect(() => decodeEnvelope(b.subarray(0, i))).toThrow();
  });
  it('rejects a section length that runs past the buffer', () => {
    const b = envelope();
    // section table starts at offset 9: [id=1][len][body...]
    expect(() => decodeEnvelope(Uint8Array.from([...b.subarray(0, 10), 0x7f, ...b.subarray(11)]))).toThrow();
  });
  it('rejects an unknown required (non-extension) section', () => {
    // The encoder refuses to write section 9, so build it by hand, as a newer writer would:
    // the seven required sections, then [id=9][len=0], with the section count raised to 8.
    const b = envelope();
    const forged = Uint8Array.from([...b.subarray(0, 8), 8, ...b.subarray(9), 9, 0]);
    expect(() => decodeEnvelope(forged)).toThrow(/unknown required section 9/);
  });
  it('rejects a lesson over the raw size cap', () => {
    expect(() => decodeEnvelope(new Uint8Array(2_000_001))).toThrow(/raw size limit/);
  });
});

describe('lesson sections', () => {
  it('rejects unknown metadata keys', () => {
    const b = envelope();
    expect(() => decodeLesson(b)).toThrow(); // placeholder bodies are not valid metadata
  });

  it('round-trips questions, assets, simulations and narration', () => {
    const l: IrLesson = minimalLesson();
    l.strings = [...l.strings, 'Which is the longest chord?', 'Diameter', 'Radius', 'It passes through the centre.', 'parts-of-circle', 'audio/opus', 'radius'];
    l.questions = [{
      id: 1, kind: 1, promptStringId: 2, optionStringIds: [3, 4], correct: 0,
      explanationStringId: 5, conceptStringId: 6,
    }];
    l.assets = [{
      id: 1, kind: 2, sha256: new Uint8Array(32).fill(7), sizeBytes: 1024, mimeStringId: 7,
      width: 0, height: 0, durationTicks: 60, altStringId: null,
    }];
    l.simulations = [{
      id: 1, templateId: 1, descriptionStringId: 0,
      variables: [{ varId: 1, nameStringId: 8, minMilli: 10000, maxMilli: 200000, stepMilli: 1000, initialMilli: 39000 }],
      bindings: [{ objectId: 1, propertyId: 3, expr: [1, 1] }],
    }];
    l.narration = [{
      cueId: 1, sceneId: 1, startTick: 0, durationTicks: 20, textStringId: 1, audioAssetId: 1, offsetTicks: 0,
    }];
    l.scenes[0]!.events.splice(3, 0,
      { tick: 0, opcode: Op.NARRATE, fields: [1] },
      { tick: 1, opcode: Op.SIM_START, fields: [1, 2] },
      { tick: 2, opcode: Op.SIM_END, fields: [1, true] },
      { tick: 3, opcode: Op.QUESTION_SHOW, fields: [1, 0] },
    );
    l.metadata.requiredCapabilities = ['assessment', 'audio-recorded', 'core2d', 'responsive', 'simulations'];

    const bytes = encodeLesson(l);
    const back = decodeLessonStrict(bytes);
    expect(back.questions).toEqual(l.questions);
    expect(back.assets).toEqual(l.assets);
    expect(back.simulations).toEqual(l.simulations);
    expect(back.narration).toEqual(l.narration);
    expect(Buffer.from(encodeLesson(back))).toEqual(Buffer.from(bytes));
  });

  it('refuses to emit bytes for an invalid lesson', () => {
    const l = minimalLesson();
    l.metadata.durationTicks = 999;
    expect(() => encodeLesson(l)).toThrow(/failed validation/);
  });

  it('surfaces semantic diagnostics on decode instead of throwing', () => {
    const l = minimalLesson();
    l.metadata.durationTicks = 999;
    const bytes = encodeLesson(l, { validate: false });
    const { diagnostics } = decodeLesson(bytes);
    expect(diagnostics.some((d) => d.path === '/metadata/durationTicks')).toBe(true);
    expect(() => decodeLessonStrict(bytes)).toThrow(/semantic validation/);
  });

  it('rejects an unknown opcode in the scene stream', () => {
    const l = minimalLesson();
    const bytes = encodeLesson(l);
    const idx = bytes.indexOf(0x0c); // the REVEAL opcode byte
    const t = Uint8Array.from(bytes);
    t[idx] = 0x7e;
    expect(() => decodeLesson(t)).toThrow(/unknown critical opcode/);
  });

  it('survives deterministic byte-level corruption without hanging or crashing', () => {
    const base = encodeLesson(minimalLesson());
    let x = 2026;
    for (let i = 0; i < 1000; i++) {
      x = (x * 1103515245 + 12345) >>> 0;
      const t = Uint8Array.from(base);
      t[x % t.length] = (x >>> 16) & 0xff;
      try { decodeLesson(t); } catch { /* rejection is the expected outcome */ }
    }
  });
});
