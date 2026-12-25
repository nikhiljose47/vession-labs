import { Op, questionDetailsOfSourceRefs, type IrLesson, type IrQuestion, type QuestionDetails } from '@vession/protocol';
import type {
  ConceptEvidence, ConceptStatus, LearnerAnswer, LearningEventBody, LearningSummary, LessonProgress, ProgressStore, QuestionProgress, QuestionRef,
} from './learning-api.js';

/** A question of the main lesson and the main-playlist tick where it appears. */
export interface MainQuestion { question: IrQuestion; tick: number; details: QuestionDetails }

/**
 * What the learner did in this lesson: the one record behind the timeline dots, the results card, learning events and saved progress.
 * No DOM, clock or storage. Every number is a count of the learner's own actions.
 */
export class LearningLog {
  readonly questions: readonly MainQuestion[];
  private readonly records = new Map<number, QuestionProgress>();
  private readonly statuses = new Map<string, ConceptStatus>();
  private furthest = 0;
  private started = false;
  completed = false;

  constructor(private readonly lesson: IrLesson, entries: readonly { startTick: number; scene: IrLesson['scenes'][number] }[], private readonly totalTicks: number,
    private readonly emit: (event: LearningEventBody) => void) {
    const details = questionDetailsOfSourceRefs(lesson.metadata.sourceRefs);
    const list: MainQuestion[] = [];
    for (const entry of entries) {
      for (const event of entry.scene.events) {
        if (event.opcode !== Op.QUESTION_SHOW || list.some((q) => q.question.id === event.fields[0])) continue;
        const question = lesson.questions.find((q) => q.id === event.fields[0]);
        if (question) list.push({ question, tick: Math.min(entry.startTick + event.tick, entry.startTick + entry.scene.durationTicks - 0.1), details: details.get(question.id) ?? {} });
      }
    }
    this.questions = list;
    this.all = details;
  }

  private readonly all: ReadonlyMap<number, QuestionDetails>;
  detailsOf(id: number): QuestionDetails { return this.all.get(id) ?? {}; }
  record(id: number): Readonly<QuestionProgress> | undefined { return this.records.get(id); }

  private edit(id: number): QuestionProgress {
    let r = this.records.get(id);
    if (!r) this.records.set(id, r = { attempts: 0, correct: false, firstTry: false, hintsUsed: 0, skipped: false });
    return r;
  }

  private ref(q: IrQuestion): QuestionRef {
    const d = this.detailsOf(q.id);
    return {
      question: q.id, concept: this.lesson.strings[q.conceptStringId] ?? '',
      ...(d.id ? { questionId: d.id } : {}), ...(d.concept ? { conceptId: d.concept } : {}), ...(d.level ? { difficulty: d.level } : {}),
    };
  }

  start(): void { if (!this.started) { this.started = true; this.emit({ name: 'lesson_started' }); } }
  shown(q: IrQuestion): void { this.emit({ name: 'question_shown', ...this.ref(q) }); }
  selected(q: IrQuestion, options: number[]): void { this.emit({ name: 'answer_selected', answer: { options }, ...this.ref(q) }); }
  hint(q: IrQuestion, hint: number): void {
    const r = this.edit(q.id);
    r.hintsUsed = Math.max(r.hintsUsed, hint);
    this.emit({ name: 'hint_shown', hint, ...this.ref(q) });
  }
  skipped(q: IrQuestion): void { this.edit(q.id).skipped = true; this.emit({ name: 'question_skipped', ...this.ref(q) }); }
  attempted(q: IrQuestion, answer: LearnerAnswer, correct: boolean): void {
    const r = this.edit(q.id);
    r.attempts++;
    r.correct = correct;
    r.skipped = false;
    if (r.attempts === 1) r.firstTry = correct;
    this.emit({ name: 'question_attempted', answer, correct, attempt: r.attempts, hintsUsed: r.hintsUsed, ...this.ref(q) });
    this.reportConcepts();
  }

  /** Reaching a point counts only while playing; jumping the timeline to the end is not watching. */
  reached(tick: number): void {
    const before = Math.floor((this.furthest / this.totalTicks) * 10);
    if (tick <= this.furthest) return;
    this.furthest = Math.min(tick, this.totalTicks);
    const now = Math.floor((this.furthest / this.totalTicks) * 10);
    if (now > before) this.emit({ name: 'video_progress', percent: now * 10 });
  }

  complete(): void { this.completed = true; this.emit({ name: 'lesson_completed', summary: this.summary() }); }

  summary(): LearningSummary {
    const of = this.questions.map((q) => this.records.get(q.question.id));
    return {
      questions: of.length, attempted: of.filter((r) => r && r.attempts > 0).length,
      firstTry: of.filter((r) => r?.firstTry).length, correct: of.filter((r) => r?.correct).length, concepts: this.concepts(),
    };
  }

  concepts(): ConceptEvidence[] {
    const groups = new Map<string, { label: string; ids: number[] }>();
    for (const { question, details } of this.questions) {
      const text = this.lesson.strings[question.conceptStringId] ?? '', key = details.concept ?? text;
      const group = groups.get(key) ?? { label: conceptLabel(text || key), ids: [] };
      group.ids.push(question.id);
      groups.set(key, group);
    }
    return [...groups].map(([concept, { label, ids }]) => {
      const tried = ids.map((id) => this.records.get(id)).filter((r): r is QuestionProgress => r !== undefined && r.attempts > 0);
      const status: ConceptStatus = tried.length === 0 ? 'not-assessed' : tried.some((r) => !r.correct) ? 'needs-revision'
        : tried.every((r) => r.firstTry && r.hintsUsed === 0) ? 'understood' : 'improving';
      return { concept, label, status, questions: ids.length, attempted: tried.length, firstTry: tried.filter((r) => r.firstTry).length, correct: tried.filter((r) => r.correct).length };
    });
  }

  private reportConcepts(): void {
    for (const c of this.concepts()) {
      if ((this.statuses.get(c.concept) ?? 'not-assessed') === c.status) continue;
      this.statuses.set(c.concept, c.status);
      this.emit({ name: 'concept_status', ...c });
    }
  }

  /** A restarted lesson asks again; the furthest point and the completed mark stay. */
  clearAnswers(): void { this.records.clear(); this.statuses.clear(); }

  /** Nothing worth saving yet: the lesson was opened and left alone. */
  get untouched(): boolean { return this.furthest === 0 && this.records.size === 0 && !this.completed; }

  snapshot(tick: number): LessonProgress {
    return {
      version: 1, lessonId: this.lesson.metadata.lessonId, revision: this.lesson.metadata.revision,
      positionSeconds: tick / 10, furthestSeconds: this.furthest / 10, completed: this.completed,
      questions: Object.fromEntries([...this.records].map(([id, r]) => [String(id), { ...r }])), updatedAt: new Date().toISOString(),
    };
  }

  /** Take over saved progress. Answers of a finished lesson are not restored: opening it again is a fresh run. */
  restore(saved: LessonProgress): void {
    this.furthest = Math.max(this.furthest, Math.min(this.totalTicks, saved.furthestSeconds * 10));
    this.completed ||= saved.completed;
    if (saved.completed) return;
    this.started ||= saved.furthestSeconds > 0;
    for (const { question } of this.questions) {
      const r = saved.questions[String(question.id)];
      if (r && !this.records.has(question.id)) this.records.set(question.id, { ...r });
    }
    for (const c of this.concepts()) this.statuses.set(c.concept, c.status);
  }
}

/** Concept text is often a slug: show it as words. */
function conceptLabel(text: string): string {
  const words = /\s/.test(text) ? text : text.replace(/[-_.]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function progressKey(lesson: IrLesson): string { return `${lesson.metadata.lessonId}@${lesson.metadata.revision}`; }

/** Saved progress is untrusted input. Returns null unless it is whole and belongs to this lesson revision. */
export function readProgress(value: unknown, lesson: IrLesson): LessonProgress | null {
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 1e6;
  const seconds = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (value === null || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (v['version'] !== 1 || v['lessonId'] !== lesson.metadata.lessonId || v['revision'] !== lesson.metadata.revision) return null;
  if (!seconds(v['positionSeconds']) || !seconds(v['furthestSeconds']) || typeof v['completed'] !== 'boolean') return null;
  if (v['questions'] === null || typeof v['questions'] !== 'object') return null;
  const questions: Record<string, QuestionProgress> = {};
  for (const { id } of lesson.questions) {
    const r = (v['questions'] as Record<string, unknown>)[String(id)] as Record<string, unknown> | null | undefined;
    if (!r || typeof r !== 'object' || !count(r['attempts']) || !count(r['hintsUsed'])) continue;
    questions[String(id)] = { attempts: r['attempts'], correct: r['correct'] === true, firstTry: r['firstTry'] === true, hintsUsed: r['hintsUsed'], skipped: r['skipped'] === true };
  }
  return {
    version: 1, lessonId: lesson.metadata.lessonId, revision: lesson.metadata.revision, positionSeconds: v['positionSeconds'], furthestSeconds: v['furthestSeconds'],
    completed: v['completed'], questions, updatedAt: typeof v['updatedAt'] === 'string' ? v['updatedAt'] : '',
  };
}

/** Progress in this browser's localStorage. `learner` keeps learners on a shared device apart. Blocked or full storage is ignored. */
export function createLocalProgressStore(learner = ''): ProgressStore {
  const name = (key: string): string => `vession:progress:${learner ? `${learner}:` : ''}${key}`;
  return {
    load(key) { try { return JSON.parse(globalThis.localStorage.getItem(name(key)) ?? 'null') as LessonProgress | null; } catch { return null; } },
    save(key, progress) { try { globalThis.localStorage.setItem(name(key), JSON.stringify(progress)); } catch { /* private mode or full: the lesson goes on */ } },
  };
}
