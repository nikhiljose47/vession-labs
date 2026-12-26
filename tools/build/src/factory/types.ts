/** Curriculum configuration and job state for the Content Factory. Node-only tooling; never part of a lesson. */

export interface Overrides {
  academic?: string;
  personality?: string;
  exam?: string;
  voice?: string;
  locale?: string;
  targetMinutes?: number;
  interactive?: boolean;
  audioConfig?: string;
}

export interface Session {
  id: string;
  title: string;
  kinds?: string[];
  objectives?: string[];
}

export interface Topic extends Overrides {
  id: string;
  title: string;
  objectives?: string[];
  kinds?: string[];
  references?: string[];
  sessions?: Session[];
  /**
   * A permanent identity assigned once by the caller. When present, the lesson id, concept id and folder come from it (with the variant and
   * locale) and never from the position in the chapter, so topics can be reordered or renamed. Absent: the original position-based ids.
   */
  permanentId?: string;
  /** Distinguishes several lessons on the same concept. Needs permanentId; default "v1". */
  variant?: string;
}

export interface Chapter extends Overrides {
  id: string;
  title: string;
  topics: Topic[];
  /** Append one revision lesson at the end of the chapter. */
  revision?: boolean;
  references?: string[];
}

export interface Curriculum extends Overrides {
  version: 1;
  board: string;
  syllabusEdition: string;
  classLevel: number;
  subject: string;
  /** Default narration language; extra variants need their own authored source. */
  language: string;
  locales?: string[];
  budgetInr?: number;
  references?: string[];
  chapters: Chapter[];
}

/** One teaching session: the unit the factory plans, generates and exports. */
export interface PlannedLesson {
  lessonId: string;
  order: number;
  chapterId: string;
  chapterTitle: string;
  topicId: string;
  title: string;
  /** Stable across language variants of the same lesson. */
  conceptId?: string;
  variant?: string;
  objectives: string[];
  /** Session parts to cover; guidance for the author, not runtime behaviour. */
  kinds: string[];
  references: string[];
  academic: string;
  personality: string;
  subject: string;
  exam?: string;
  locale: string;
  voice: string | null;
  targetMinutes: number;
  interactive: boolean;
  /** Suggested visual template and interaction pattern (advisory). */
  visualApproach: string;
  interactionSuggestion: string;
  audioConfig?: string;
  estimatedChars: number;
  estimatedInr: number;
  sourcePath: string;
  briefPath: string;
  audioDir: string;
  outputDir: string;
}

export interface FactoryPlan {
  version: 1;
  jobId: string;
  createdAt: string;
  curriculumSha256: string;
  board: string;
  syllabusEdition: string;
  classLevel: number;
  subject: string;
  locales: string[];
  budgetInr: number;
  lessons: PlannedLesson[];
}

export type LessonStatus =
  | 'planned' | 'awaiting-source' | 'source-available' | 'awaiting-narration'
  | 'audio-generated' | 'compiled' | 'exported' | 'awaiting-review' | 'approved' | 'failed';

export interface LessonState {
  status: LessonStatus;
  updatedAt: string;
  sourceSha256?: string;
  durationTicks?: number;
  visualBytes?: number;
  audioBytes?: number;
  cuesGenerated?: number;
  cuesCached?: number;
  estimatedInr?: number;
  outputDir?: string;
  error?: string;
  approvedBy?: string;
  approvedAt?: string;
  /** Hash of the brief this job generated, so a hand-edited brief is never overwritten. */
  briefSha256?: string;
  /** Hash of the effective configuration the brief was written from. */
  briefConfigSha256?: string;
  /** Working revision (1 when absent). Earlier revisions live in `history`, never overwritten. */
  revision?: number;
  /** Closed revisions, oldest first, each with its own immutable output folder. */
  history?: RevisionRecord[];
}

export interface RevisionRecord {
  revision: number;
  /** The revision this one was created from. */
  parent: number | null;
  status: LessonStatus;
  outputDir?: string;
  sourceSha256?: string;
  durationTicks?: number;
  visualBytes?: number;
  audioBytes?: number;
  approvedBy?: string;
  approvedAt?: string;
  closedAt: string;
  note?: string;
}

export interface Job {
  version: 1;
  jobId: string;
  planSha256: string;
  budgetInr: number;
  /** Local estimate of what this job has spent, never provider billing. */
  spentInr: number;
  updatedAt: string;
  lessons: Record<string, LessonState>;
}

export interface CatalogueEntry {
  lessonId: string;
  board: string;
  syllabusEdition: string;
  classLevel: number;
  subject: string;
  chapterId: string;
  chapterTitle: string;
  order: number;
  title: string;
  locale: string;
  status: LessonStatus;
  approved: boolean;
  conceptId?: string;
  variant?: string;
  revision?: number;
  approvedRevisions?: number[];
  durationTicks?: number;
  visualBytes?: number;
  audioBytes?: number;
  path?: string;
  /** Names for a person, where the source of the lesson has them. Optional: an older reader ignores them. */
  courseTitle?: string;
  subjectTitle?: string;
  audienceTitle?: string;
}

export interface Catalogue {
  version: 1;
  updatedAt: string;
  lessons: CatalogueEntry[];
}
