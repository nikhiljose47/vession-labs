import { CAPABILITIES, MANDATORY_CAPABILITIES, type Capability } from './capabilities.js';
import type { ErrorCode } from './errors.js';

export const PROTOCOL_MAJOR = 1;
export const PROTOCOL_MINOR = 0;

/** What a runtime can play. A runtime must never advertise a capability without passing its tests. */
export interface RuntimeSupport {
  major: number;
  /** Highest minor version this runtime understands for `major`. */
  maxMinor: number;
  capabilities: readonly string[];
}

/** What a lesson (or its manifest) declares it needs. */
export interface LessonRequirements {
  major: number;
  minor: number;
  requiredCapabilities: readonly string[];
}

export type Compatibility =
  | { ok: true }
  | { ok: false; code: Extract<ErrorCode, 'UNSUPPORTED_VERSION' | 'UNSUPPORTED_CAPABILITY'>; message: string; missing: string[] };

/** The support this protocol package itself defines: v1.0 and every v1 capability identifier. */
export const PROTOCOL_SUPPORT: RuntimeSupport = {
  major: PROTOCOL_MAJOR,
  maxMinor: PROTOCOL_MINOR,
  capabilities: CAPABILITIES,
};

/**
 * Version negotiation (spec 02 sections 1 and 8). Decide, before rendering anything, whether
 * a lesson can play. Returns a friendly reason rather than throwing, so a player can show it.
 */
export function checkCompatibility(lesson: LessonRequirements, runtime: RuntimeSupport): Compatibility {
  if (lesson.major !== runtime.major) {
    return {
      ok: false, code: 'UNSUPPORTED_VERSION', missing: [],
      message: `This lesson uses format version ${lesson.major}.${lesson.minor}; this player supports ${runtime.major}.x.`,
    };
  }
  if (lesson.minor > runtime.maxMinor) {
    return {
      ok: false, code: 'UNSUPPORTED_VERSION', missing: [],
      message: `This lesson needs a newer player (format ${lesson.major}.${lesson.minor}, player supports up to ${runtime.major}.${runtime.maxMinor}).`,
    };
  }
  const have = new Set(runtime.capabilities);
  const missing = lesson.requiredCapabilities.filter((c) => !have.has(c));
  const absentMandatory = MANDATORY_CAPABILITIES.filter((c: Capability) => !lesson.requiredCapabilities.includes(c));
  if (absentMandatory.length > 0) {
    return {
      ok: false, code: 'UNSUPPORTED_CAPABILITY', missing: absentMandatory,
      message: `The lesson does not declare mandatory capabilities: ${absentMandatory.join(', ')}.`,
    };
  }
  if (missing.length > 0) {
    return {
      ok: false, code: 'UNSUPPORTED_CAPABILITY', missing,
      message: `This player cannot play features the lesson requires: ${missing.join(', ')}.`,
    };
  }
  return { ok: true };
}
