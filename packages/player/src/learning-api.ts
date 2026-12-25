/** Public learning contracts (ADR 0148). Types only: portable, no dependency on internal runtime types. */

/** What the learner's own answers show about one concept. Evidence from this lesson only; never a grade. */
export type ConceptStatus =
  /** Every question answered so far was right first time, without a hint. */
  | 'understood'
  /** Right in the end, after a miss or a hint. */
  | 'improving'
  /** At least one question is still wrong. */
  | 'needs-revision'
  /** Nothing answered yet. */
  | 'not-assessed';

export interface ConceptEvidence {
  /** The author's concept id when the lesson has one, otherwise the author's concept text. */
  concept: string;
  label: string;
  status: ConceptStatus;
  questions: number;
  attempted: number;
  /** Right at the first attempt. */
  firstTry: number;
  correct: number;
}

/** The learner's answer: option indexes (from 0) or a typed number. */
export type LearnerAnswer = { options: number[] } | { value: number };

export interface QuestionRef {
  /** Number of the question in the lesson, from 1. Stable for one lesson revision. */
  question: number;
  /** Ids and level the author gave; absent means not authored. */
  questionId?: string;
  conceptId?: string;
  concept: string;
  difficulty?: 'easy' | 'medium' | 'hard';
}

export type LearningEventBody =
  | { name: 'lesson_started' }
  /** Playback was restored from saved progress. */
  | { name: 'lesson_resumed'; fromSeconds: number }
  | ({ name: 'question_shown' } & QuestionRef)
  /** The learner changed the selection; nothing has been checked yet. Not sent while typing a number. */
  | ({ name: 'answer_selected'; answer: LearnerAnswer } & QuestionRef)
  | ({ name: 'hint_shown'; hint: number } & QuestionRef)
  /** The learner checked an answer. `attempt` counts from 1. */
  | ({ name: 'question_attempted'; answer: LearnerAnswer; correct: boolean; attempt: number; hintsUsed: number } & QuestionRef)
  /** Left without checking an answer. */
  | ({ name: 'question_skipped' } & QuestionRef)
  /** Sent only when the status changes. */
  | ({ name: 'concept_status' } & ConceptEvidence)
  /** Furthest point reached, sent once at each 10%. */
  | { name: 'video_progress'; percent: number }
  | { name: 'lesson_completed'; summary: LearningSummary };

/** `event.detail` of the `learning` event. Plain JSON, so it can be sent anywhere as it is. Contains no personal data. */
export type LearningEvent = LearningEventBody & {
  version: 1;
  lessonId: string;
  revision: number;
  /** Position in the lesson. */
  atSeconds: number;
  /** Device time, ISO 8601. */
  occurredAt: string;
};

export interface LearningSummary {
  questions: number;
  attempted: number;
  firstTry: number;
  correct: number;
  concepts: ConceptEvidence[];
}

export interface QuestionProgress { attempts: number; correct: boolean; firstTry: boolean; hintsUsed: number; skipped: boolean }

/** Everything needed to reopen a lesson where the learner left it. Plain JSON. */
export interface LessonProgress {
  version: 1;
  lessonId: string;
  revision: number;
  positionSeconds: number;
  furthestSeconds: number;
  completed: boolean;
  /** By question number. */
  questions: Record<string, QuestionProgress>;
  updatedAt: string;
}

/** Where progress is kept. Implement it to use your own server; the player never needs one. Failures never interrupt a lesson. */
export interface ProgressStore {
  load(key: string): LessonProgress | null | Promise<LessonProgress | null>;
  save(key: string, progress: LessonProgress): void | Promise<void>;
}

export interface PlayerTheme {
  /** `#rrggbb`. Used for the main button, the selected option and the countdown. Text on it turns black or white, whichever is readable. Default black. */
  accent?: string;
  /** CSS font list. The host loads the font; the player downloads nothing. Default `Inter, system-ui, sans-serif`. */
  fontFamily?: string;
  /** Shown in the control bar. `src` comes from the host, never from a lesson: https, a root-relative path, a blob or a PNG/JPEG/WebP data URL. */
  logo?: { src: string; alt: string };
}

export interface LearningOptions {
  /**
   * Remember the position and answers. `'local'` keeps them in this browser; pass a store to keep them yourself. Default: nothing is stored.
   * On a shared device use `createLocalProgressStore(learnerKey)`, so learners do not see each other's progress.
   */
  progress?: 'local' | ProgressStore;
  /** After a right answer, continue by itself behind a visible countdown: `true` (6-20 s by explanation length, the default), a number of seconds (3-60), or `false`. */
  autoContinue?: boolean | number;
  /** Short tones for right and wrong answers. Default false. Silent while muted. */
  sounds?: boolean;
  theme?: PlayerTheme;
  /** Adds a Next lesson button to the results. The host opens the lesson. */
  nextLesson?: { title?: string; open(): void };
}
