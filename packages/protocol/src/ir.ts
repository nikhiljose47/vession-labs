import type { CborValue } from './cbor.js';

/** Typed intermediate representation of a decoded/normalized lesson (spec 02 sections 3-4). */
export interface IrEvent {
  /** Absolute scene tick (the wire stores deltas). */
  tick: number;
  opcode: number;
  styleFlags?: number;
  fields: CborValue[];
}
export interface IrScene { id: number; durationTicks: number; events: IrEvent[] }
export interface IrMetadata {
  lessonId: string; revision: number; title: string; locale: string; classLevel: number;
  subject: string; chapter: string; division: string; durationTicks: number; main: number[];
  requiredCapabilities: string[]; objectives: string[]; layout: number; sourceRefs: string[];
}
export interface IrAsset {
  id: number; kind: number; sha256: Uint8Array; sizeBytes: number; mimeStringId: number;
  width: number; height: number; durationTicks: number; altStringId: number | null;
}
export interface IrQuestion {
  id: number; kind: number; promptStringId: number; optionStringIds: number[];
  correct: CborValue; explanationStringId: number; conceptStringId: number;
}
export interface IrSimVariable {
  varId: number; nameStringId: number; minMilli: number; maxMilli: number; stepMilli: number; initialMilli: number;
}
export interface IrSimulation {
  id: number; templateId: number; variables: IrSimVariable[];
  bindings: { objectId: number; propertyId: number; expr: CborValue }[];
  descriptionStringId: number;
}
export interface IrNarration {
  cueId: number; sceneId: number; startTick: number; durationTicks: number;
  textStringId: number; audioAssetId: number | null; offsetTicks: number;
}
export interface IrLesson {
  metadata: IrMetadata; strings: string[]; scenes: IrScene[]; questions: IrQuestion[];
  assets: IrAsset[]; simulations: IrSimulation[]; narration: IrNarration[];
}
