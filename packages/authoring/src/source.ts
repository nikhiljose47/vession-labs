import type { AudienceDescriptor, TeachingIds } from '@vession/protocol';
/**
 * TypeScript view of authoring source, mirroring `schema.ts`. Values only reach the compiler
 * after strict parsing and schema validation, so these shapes can be trusted structurally.
 */
import type { ActionPlanSource } from '@vession/protocol';

export interface SourceExtendedStyle {
  fontWeight?: number;
  fontRole?: number;
  alt?: string;
  lineCap?: number;
  lineJoin?: number;
  strokeOpacity?: number;
  fillOpacity?: number;
  fillRule?: number;
  gradient?: number;
  gradientColor?: number;
  gradientAngle?: number;
  clipInset?: number;
  maskOpacity?: number;
  /** Id of an earlier shape with the same parent that clips this object (ADR 0044). */
  clipShape?: string;
  /** Rotation/scale pivot in parent coordinates; set both (ADR pending, capability rig1). */
  pivotX?: number;
  pivotY?: number;
}

export interface SourceStyle {
  color?: string | null;
  fill?: string | null;
  width?: number | null;
  opacity?: number | null;
  rotation?: number | null;
  dash?: number[] | null;
  fontSize?: [number, number] | null;
  extended?: SourceExtendedStyle | null;
}

/** An event: `tick`, `op`, and the named fields of that op (see OP_FIELD_KEYS). */
export interface SourceEvent {
  tick: number;
  op: string;
  [field: string]: unknown;
}

export interface SourceScene {
  id: string;
  title: string;
  durationTicks: number;
  view?: [number, number];
  /** Authoring-only fade in/out of the scene's root objects, lowered to existing REVEAL and ANIMATE events (ticks). */
  transition?: { in?: number; out?: number };
  events: SourceEvent[];
}

export interface SourceMetadata {
  lessonId: string;
  revision: number;
  title: string;
  locale: string;
  /** Required unless `audience` is given. With an audience it is derived (ADR 0145); if both are given they must agree. */
  classLevel?: number;
  /** Teacher V4 audience (ADR 0145). Lowered to the classLevel code plus one `vession:audience/1` source reference; no new wire field. */
  audience?: AudienceDescriptor;
  /**
   * Optional ids the author or the teacher's request supplied (ADR 0145, amended). Lowered to one `vession:ids/1` source reference; never derived or
   * invented. Hosts use them for practice, hints and related lessons. Absent means unknown.
   */
  teachingIds?: TeachingIds;
  subject: string;
  chapter: string;
  division: string;
  objectives: string[];
  sourceRefs: string[];
  layout: number;
}

export interface SourceQuestion {
  id: string;
  kind: number;
  prompt: string;
  options: string[];
  correct: number | number[];
  explanation: string;
  concept: string;
  /**
   * Optional question details (ADR 0148), lowered to one `vession:question/1` source reference; no new wire field.
   * One entry per option: the misconception behind each wrong option, null for a right one.
   */
  optionFeedback?: (string | null)[];
  /** One to three hints, shown one at a time when the learner asks. */
  hints?: string[];
  difficulty?: 'easy' | 'medium' | 'hard';
  /** Ids for the host app; the same shape as `metadata.teachingIds`. Never derived. */
  questionId?: string;
  conceptId?: string;
  /** Where the lesson teaches this: a scene on the main playlist and a tick inside it. */
  reviewAt?: { scene: string; tick: number };
}

export interface SourceAsset {
  id: string;
  kind: number;
  sha256: string;
  sizeBytes: number;
  mime: string;
  width: number;
  height: number;
  durationTicks: number;
  alt: string | null;
}

export interface SourceSimulation {
  id: string;
  templateId: number;
  /** [varId, name, minMilli, maxMilli, stepMilli, initialMilli] */
  variables: [number, string, number, number, number, number][];
  /** [objectSlug, propertyId, expression] */
  bindings: [string, number, unknown][];
  description: string;
}

export interface SourceNarration {
  id: string;
  scene: string;
  startTick: number;
  durationTicks: number;
  text: string;
  audio: string | null;
  offsetTicks: number;
}

export interface SourceLesson {
  $schema?: string;
  schemaVersion: 1;
  metadata: SourceMetadata;
  main: string[];
  /** Optional named layers, resolved to their integers at compile time (authoring only). */
  layers?: Record<string, number>;
  scenes: SourceScene[];
  questions?: SourceQuestion[];
  assets?: SourceAsset[];
  simulations?: SourceSimulation[];
  narration?: SourceNarration[];
  /** Optional Intermediate action plan: validated as a compile gate, never encoded (ADR 0087). */
  actionPlan?: ActionPlanSource;
}
