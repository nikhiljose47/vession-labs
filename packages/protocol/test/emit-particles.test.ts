import { describe, expect, it } from 'vitest';
import {
  checkCompatibility, decodeEventPayload, deriveCapabilities, encodeEventPayload, LIMITS,
  MAX_PARTICLE_LIFETIME_TICKS, Op, OP_ARITY,
  type CborValue, type IrEvent, type IrLesson,
} from '@vession/protocol';
import { circle, errorsOf, ev, hasError, isValid, lessonOf, sceneInit, warningsOf } from '@vession/test-fixtures';

/**
 * ADR 0038. `EMIT` (0x21) carries emitter parameters only; there is no per-particle data on the
 * wire, and every bound below comes from a named constant in `objects.ts` or `limits.ts`.
 */

/** A dust emitter riding on object 1: 6 particles a tick for 12 ticks, each living 20 ticks. */
const emit = (tick: number, fields: Partial<Record<number, CborValue>> = {}): IrEvent => {
  const base: CborValue[] = [
    1, 1, 1, 12, 7, 6000, 20, 40,
    [1800, 300, 4000, 1500],
    [3000, 8000, 700, 0, 5],
  ];
  for (const [i, v] of Object.entries(fields)) base[Number(i)] = v as CborValue;
  return ev(tick, Op.EMIT, base);
};

const dustLesson = (events: IrEvent[], caps: string[] = ['core2d', 'environment', 'responsive']): IrLesson => {
  const lesson = lessonOf([{ id: 1, durationTicks: 100, events: [sceneInit(), circle(0, 1), ...events] }]);
  lesson.metadata.requiredCapabilities = caps;
  return lesson;
};

describe('ADR 0038 EMIT on the wire', () => {
  it('is a ten-field opcode and carries no per-particle data', () => {
    expect(OP_ARITY[Op.EMIT]).toBe(10);
    expect(Op.EMIT).toBe(0x21);
  });

  it('costs a measured, bounded number of bytes', () => {
    const payload = encodeEventPayload({ opcode: Op.EMIT, fields: emit(0).fields });
    // Recorded so a later change to the field layout is visible rather than silent.
    expect(payload.length).toBe(37);
    // The whole emitter is cheaper than a dozen hand-keyframed SET_GEOM events would be.
    expect(payload.length).toBeLessThan(64);
  });

  it('derives the environment capability, and nothing else does', () => {
    expect(deriveCapabilities(dustLesson([emit(0)]))).toContain('environment');
    expect(deriveCapabilities(dustLesson([]))).not.toContain('environment');
  });

  it('accepts a well-formed emitter', () => {
    expect(errorsOf(dustLesson([emit(0)]))).toEqual([]);
  });

  it('round-trips through the encoder unchanged', () => {
    const fields = emit(0).fields;
    const decoded = decodeEventPayload(Op.EMIT, encodeEventPayload({ opcode: Op.EMIT, fields }));
    expect(decoded).toEqual({ opcode: Op.EMIT, fields });
  });

  it('is refused by a player built before ADR 0038, with UNSUPPORTED_CAPABILITY', () => {
    // A player from before this change advertises every v1 capability except `environment`.
    const older = { major: 1, maxMinor: 0, capabilities: ['core2d', 'responsive', 'morph', 'motion2'] };
    const required = deriveCapabilities(dustLesson([emit(0)]));
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: required }, older))
      .toMatchObject({ ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: ['environment'] });
  });
});

describe('ADR 0038 EMIT validation', () => {
  it('rejects an unknown particle kind', () => {
    expect(hasError(dustLesson([emit(0, { 1: 9 })]), /particle kind must be 1\.\.5/)).toBe(true);
  });

  it('rejects an anchor that does not exist, and allows the scene origin', () => {
    expect(hasError(dustLesson([emit(0, { 2: 99 })]), /unknown object 99/)).toBe(true);
    expect(isValid(dustLesson([emit(0, { 2: 0 })]))).toBe(true);
  });

  it('keeps emission and the last particle lifetime inside the scene', () => {
    expect(hasError(dustLesson([emit(80)]), /extend beyond scene end/)).toBe(true);
  });

  it('bounds the spawn rate, the lifetime and the particle count', () => {
    expect(hasError(dustLesson([emit(0, { 5: 0 })]), /spawn rate must be 1\.\.64000/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 6: MAX_PARTICLE_LIFETIME_TICKS + 1 })]), /lifetime must be 1\.\.600/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 7: LIMITS.maxParticlesPerEmitter + 1 })]), /max particles must be 1\.\.80/)).toBe(true);
  });

  it('warns when the rate and lifetime ask for more particles than the cap allows', () => {
    // 6 a tick for 20 ticks asks for 120 particles against a cap of 40.
    expect(warningsOf(dustLesson([emit(0)])).some((d) => /ask for 120 particles; the oldest are dropped at 40/.test(d.message))).toBe(true);
    // A cap the rate cannot reach is not worth a warning: 1 a tick for 20 ticks is 20 of 40.
    expect(warningsOf(dustLesson([emit(0, { 5: 1000 })])).some((d) => /the oldest are dropped/.test(d.message))).toBe(false);
  });

  it('bounds direction, spread, speed and gravity', () => {
    expect(hasError(dustLesson([emit(0, { 8: [3600, 300, 4000, 0] })]), /direction must be 0\.\.3599/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 8: [0, 1801, 4000, 0] })]), /spread must be 0\.\.1800/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 8: [0, 0, 100_001, 0] })]), /speed must be 0\.\.100000/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 8: [0, 0, 0] })]), /motion must be/)).toBe(true);
  });

  it('bounds size, opacity and the colour', () => {
    expect(hasError(dustLesson([emit(0, { 9: [0, 8000, 700, 0, 5] })]), /start size must be 1/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 9: [3000, 8000, 1001, 0, 5] })]), /opacity must be 0\.\.1000/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 9: [3000, 8000, 700, 0, 'red'] })]), /colour must be/)).toBe(true);
    expect(hasError(dustLesson([emit(0, { 9: [3000, 8000, 700, 0] })]), /appearance must be/)).toBe(true);
  });

  it('caps emitters per scene and refuses two of one id at one tick', () => {
    const many = [1, 2, 3, 4, 5].map((id) => emit(0, { 0: id }));
    expect(hasError(dustLesson(many), /more than 4 emitters in a scene/)).toBe(true);
    expect(hasError(dustLesson([emit(0), emit(0)]), /same id at the same tick/)).toBe(true);
    // Re-declaring an emitter at a later tick replaces it, which is how an emitter is stopped.
    expect(isValid(dustLesson([emit(0), emit(30, { 3: 0 })]))).toBe(true);
  });

  it('refuses a lesson that uses EMIT without declaring the capability', () => {
    expect(hasError(dustLesson([emit(0)], ['core2d', 'responsive']), /uses environment but does not declare it/)).toBe(true);
  });
});
