import type { CborValue } from '../cbor.js';
import type { Diagnostic, ErrorCode } from '../errors.js';
import type { IrAsset, IrLesson } from '../ir.js';

export type Code = Extract<ErrorCode,
  'SCHEMA_INVALID' | 'REFERENCE_INVALID' | 'LIMIT_EXCEEDED' | 'UNSUPPORTED_CAPABILITY' | 'SEMANTIC_INVALID'>;

/** Wire coordinates are signed integers within +/-32768 (spec 02 section 2). */
export const COORD_LIMIT = 32768;

export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export const isArr = (v: unknown): v is CborValue[] => Array.isArray(v);
export const isU32 = (v: unknown): v is number => isInt(v) && v >= 0 && v <= 0xffffffff;
export const isCoord = (v: unknown): v is number => isInt(v) && Math.abs(v) <= COORD_LIMIT;
export const isDim = (v: unknown): v is number => isInt(v) && v >= 1 && v <= 2 * COORD_LIMIT;

/**
 * True if `value` lies on the grid `min + k * step`. Computed with BigInt: near the edge of
 * the safe-integer range a floating-point remainder can be wrong (spec 02 section 2, "use
 * safe arithmetic"). Callers pass safe integers.
 */
export const onGrid = (value: number, min: number, step: number): boolean =>
  (BigInt(value) - BigInt(min)) % BigInt(step) === 0n;

/**
 * Upper bound on the checker's own super-linear work (anchor-cycle searches, subtree walks)
 * for one lesson. Every input within the spec 02 section 7 caps either validates within this
 * budget or is rejected with LIMIT_EXCEEDED, so validation time is bounded for any input.
 * Lessons a person or the compiler would author use a small fraction of it. See ADR 0004.
 */
export const VALIDATION_WORK_BUDGET = 1_000_000;

/** Shared state for one validation run: the lesson, collected diagnostics and lesson-wide counters. */
export class Ctx {
  readonly diags: Diagnostic[] = [];
  readonly usedStrings = new Set<number>();
  readonly simActivations = new Map<number, number>();
  totalEvents = 0;
  totalPoints = 0;
  /** Spatial objects declared across the whole lesson (SPATIAL_LIMITS.maxObjectsTotal). */
  totalSpatialObjects = 0;
  private work = 0;
  private budgetReported = false;
  private readonly assetById: ReadonlyMap<number, IrAsset>;

  constructor(readonly lesson: IrLesson) {
    this.assetById = new Map(lesson.assets.map((a) => [a.id, a]));
  }

  err(code: Code, path: string, message: string): void {
    this.diags.push({ code, severity: 'error', path, message });
  }

  warn(code: Code, path: string, message: string): void {
    this.diags.push({ code, severity: 'warning', path, message });
  }

  /** Check a string-table reference and record it as used. */
  strRef(id: unknown, path: string): void {
    if (!isInt(id) || id < 0 || id >= this.lesson.strings.length) {
      this.err('REFERENCE_INVALID', path, `string id ${String(id)} out of range`);
      return;
    }
    this.usedStrings.add(id);
  }

  /**
   * Charge `units` of checker work. Returns false once the budget is spent, after reporting
   * one LIMIT_EXCEEDED error — so a caller that stops early can never let a lesson pass.
   */
  spend(units: number, path: string): boolean {
    this.work += units;
    if (this.work <= VALIDATION_WORK_BUDGET) return true;
    if (!this.budgetReported) {
      this.budgetReported = true;
      this.err('LIMIT_EXCEEDED', path, 'lesson is too complex to validate within the work budget');
    }
    return false;
  }

  asset(id: unknown): IrAsset | undefined {
    return isInt(id) ? this.assetById.get(id) : undefined;
  }
}
