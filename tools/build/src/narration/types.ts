export const SARVAM_LOCALES = ['en-IN', 'hi-IN', 'ta-IN', 'ml-IN', 'te-IN', 'kn-IN', 'bn-IN', 'mr-IN', 'gu-IN', 'pa-IN', 'od-IN'] as const;
export type AudioFormat = 'opus' | 'mp3';

export const DEFAULT_BUDGET_INR = 500;
export const MAX_BUDGET_INR = 2000;
export const MAX_CUE_CHARS = 2500;

export interface PlanCue { id: string; fromTick: number; toTick: number; text: string }
export interface PlanScene { sceneId: string; cues: PlanCue[] }
/** Tooling metadata bound to the original lesson bytes; never part of the lesson schema. */
export interface AudioPlan {
  version: 1;
  lessonId: string;
  sourceSha256: string;
  locale: string;
  style: string;
  scenes: PlanScene[];
}

export interface OutputSettings {
  /** `import` for manually supplied files. */
  provider: 'sarvam' | 'import' | 'mixed';
  locale: string;
  voice: string | null;
  pace: number;
  /** Local ffmpeg tempo change applied after generation; costs no API call. Absent means 1. */
  speed?: number;
  format: AudioFormat;
}

export interface CueResult {
  sceneId: string;
  fromTick: number;
  toTick: number;
  text: string;
  mediaSha256: string;
  sizeBytes: number;
  durationTicks: number;
  mime: string;
  provenance: 'sarvam' | 'clone' | 'import';
  requestId?: string;
  voice?: string | null;
  pace?: number;
  speed?: number;
  /** Hash of everything that shapes this cue's audio; absent in states from earlier versions. */
  fingerprint?: string;
  importSha256?: string;
}

export interface AudioState {
  version: 1;
  lessonId: string;
  sourceSha256: string;
  planSha256: string;
  settings: OutputSettings;
  style: string;
  cues: Record<string, CueResult>;
  status: 'ready';
}

export interface SynthesizeInput { text: string; locale: string; voice: string; pace: number }
export interface SynthesizeOutput { bytes: Uint8Array; mime: string; requestId?: string }
export interface TtsProvider {
  readonly name: string;
  readonly model: string;
  synthesize(input: SynthesizeInput): Promise<SynthesizeOutput>;
}

/** Raised for expected, user-fixable failures. */
export class AudioError extends Error {}
