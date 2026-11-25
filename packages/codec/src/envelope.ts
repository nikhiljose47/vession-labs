import { ByteReader, ByteWriter, LIMITS, PROTOCOL_MAJOR, PROTOCOL_MINOR, VessionError } from '@vession/protocol';

/** `VES\0` */
export const MAGIC = Uint8Array.from([0x56, 0x45, 0x53, 0x00]);

export const SectionId = {
  METADATA: 1, STRINGS: 2, SCENES: 3, QUESTIONS: 4, ASSETS: 5, SIMULATIONS: 6, NARRATION: 7,
} as const;

/** Section id -> name, for inspection output. */
export const SECTION_NAMES: Readonly<Record<number, string>> = {
  1: 'metadata', 2: 'strings', 3: 'scenes', 4: 'questions', 5: 'assets', 6: 'simulations', 7: 'narration',
};

/** Sections that must be present in every v1.0 lesson (spec 02 section 1). */
export const REQUIRED_SECTIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

/** IDs at or above this are explicitly ignorable extension sections. */
export const EXTENSION_SECTION_MIN = 128;

export interface Section { id: number; body: Uint8Array }

function fail(code: 'SCHEMA_INVALID' | 'UNSUPPORTED_VERSION' | 'LIMIT_EXCEEDED', path: string, msg: string): never {
  throw new VessionError(code, path, msg);
}

/**
 * Write the canonical envelope. Sections are emitted sorted by ID; compression is
 * applied outside this function, never inside the hashed canonical bytes.
 */
export function encodeEnvelope(sections: readonly Section[]): Uint8Array {
  const sorted = [...sections].sort((a, b) => a.id - b.id);
  for (const s of sorted) {
    // Never write a section the decoder would reject: 0 and 8..127 are reserved required IDs.
    if (!Number.isInteger(s.id) || s.id < 0) fail('SCHEMA_INVALID', '/sections', `invalid section id ${s.id}`);
    if (!REQUIRED_SECTIONS.includes(s.id) && s.id < EXTENSION_SECTION_MIN) {
      fail('SCHEMA_INVALID', '/sections', `section id ${s.id} is reserved; extensions must use ids >= ${EXTENSION_SECTION_MIN}`);
    }
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1]!.id === sorted[i]!.id) fail('SCHEMA_INVALID', '/sections', `duplicate section ${sorted[i]!.id}`);
  }
  for (const id of REQUIRED_SECTIONS) {
    if (!sorted.some((s) => s.id === id)) fail('SCHEMA_INVALID', '/sections', `missing required section ${id}`);
  }
  if (sorted.length > LIMITS.maxSections) fail('LIMIT_EXCEEDED', '/sections', 'too many sections');

  const w = new ByteWriter();
  w.bytes(MAGIC).u8(PROTOCOL_MAJOR).u8(PROTOCOL_MINOR).u8(0).u8(0);
  w.uvarint(sorted.length);
  for (const s of sorted) w.uvarint(s.id).uvarint(s.body.length).bytes(s.body);

  const out = w.finish();
  if (out.length > LIMITS.maxRawLessonBytes) fail('LIMIT_EXCEEDED', '', 'canonical lesson exceeds raw size limit');
  return out;
}

export interface DecodedEnvelope { major: number; minor: number; sections: Map<number, Uint8Array> }

/**
 * Read and structurally verify the envelope. Rejects a bad magic, an unsupported major,
 * a non-zero reserved or flags byte, duplicate or unsorted sections, a missing required
 * section, an unknown required (non-extension) section, a count mismatch and trailing bytes.
 */
export function decodeEnvelope(bytes: Uint8Array): DecodedEnvelope {
  if (bytes.length > LIMITS.maxRawLessonBytes) fail('LIMIT_EXCEEDED', '', 'canonical lesson exceeds raw size limit');
  const r = new ByteReader(bytes);

  const magic = r.bytes(4);
  if (!MAGIC.every((b, i) => magic[i] === b)) fail('SCHEMA_INVALID', '@0', 'not a Vession lesson (bad magic)');

  const major = r.u8();
  const minor = r.u8();
  if (major !== PROTOCOL_MAJOR) fail('UNSUPPORTED_VERSION', '@4', `unsupported protocol major ${major}`);
  if (minor > PROTOCOL_MINOR) fail('UNSUPPORTED_VERSION', '@5', `unsupported protocol minor ${minor}`);

  const flags = r.u8();
  const reserved = r.u8();
  if (flags !== 0) fail('UNSUPPORTED_VERSION', '@6', 'unsupported envelope flags');
  if (reserved !== 0) fail('UNSUPPORTED_VERSION', '@7', 'non-zero reserved byte');

  const count = r.uvarint();
  if (count > LIMITS.maxSections) fail('LIMIT_EXCEEDED', '@8', 'too many sections');

  const sections = new Map<number, Uint8Array>();
  let prevId = -1;
  for (let i = 0; i < count; i++) {
    const at = r.offset;
    const id = r.uvarint();
    if (id <= prevId) fail('SCHEMA_INVALID', `@${at}`, id === prevId ? `duplicate section ${id}` : 'sections must be sorted by id');
    prevId = id;
    const len = r.uvarint();
    sections.set(id, r.bytes(len));
  }
  if (r.remaining !== 0) fail('SCHEMA_INVALID', `@${r.offset}`, 'trailing bytes after final section');

  for (const id of REQUIRED_SECTIONS) {
    if (!sections.has(id)) fail('SCHEMA_INVALID', '', `missing required section ${id}`);
  }
  for (const id of sections.keys()) {
    if (!REQUIRED_SECTIONS.includes(id) && id < EXTENSION_SECTION_MIN) {
      fail('UNSUPPORTED_VERSION', '', `unknown required section ${id}; this lesson needs a newer runtime`);
    }
  }
  return { major, minor, sections };
}
