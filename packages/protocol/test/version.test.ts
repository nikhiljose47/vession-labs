import { describe, expect, it } from 'vitest';
import { checkCompatibility, Op, OP_ARITY, OP_FIELD_NAMES, OP_NAMES, PROTOCOL_SUPPORT, type RuntimeSupport } from '../src/index.js';

describe('opcode tables agree', () => {
  it('names every field of every opcode, matching its arity', () => {
    for (const code of Object.values(Op)) {
      expect(OP_FIELD_NAMES[code]?.length, OP_NAMES[code]).toBe(OP_ARITY[code]);
      expect(Op[OP_NAMES[code]!]).toBe(code);
    }
  });
});

const lesson = (major = 1, minor = 0, caps: string[] = ['core2d', 'responsive']) =>
  ({ major, minor, requiredCapabilities: caps });

const basicRuntime: RuntimeSupport = { major: 1, maxMinor: 0, capabilities: ['core2d', 'responsive'] };

describe('version negotiation', () => {
  it('accepts a lesson within the runtime’s version and capabilities', () => {
    expect(checkCompatibility(lesson(), basicRuntime)).toEqual({ ok: true });
    expect(checkCompatibility(lesson(1, 0, ['core2d', 'math', 'responsive']), PROTOCOL_SUPPORT)).toEqual({ ok: true });
  });

  it('rejects another major version with a friendly message', () => {
    const r = checkCompatibility(lesson(2), basicRuntime);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe('UNSUPPORTED_VERSION');
      expect(r.message).toMatch(/format version 2\.0/);
    }
  });

  it('rejects a newer minor than the runtime knows', () => {
    const r = checkCompatibility(lesson(1, 1), basicRuntime);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/newer player/);
  });

  it('lists exactly which required capabilities are missing', () => {
    const r = checkCompatibility(lesson(1, 0, ['core2d', 'math', 'primitive3d', 'responsive']), basicRuntime);
    expect(r).toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: ['math', 'primitive3d'] });
  });

  it('rejects a lesson that omits a mandatory capability', () => {
    expect(checkCompatibility(lesson(1, 0, ['core2d']), basicRuntime)).toMatchObject({ ok: false, missing: ['responsive'] });
  });
});
