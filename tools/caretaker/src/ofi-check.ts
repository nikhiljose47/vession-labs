import type { SourceEvent, SourceLesson, SourceScene } from '@vession/authoring';

/**
 * Object-First Interaction authoring review (R06).
 *
 * This is the pedagogical layer only. Structural validity — that ids resolve, ticks are in range,
 * bounds are finite and ordered, enums are legal and counts are bounded — is already decided by the
 * protocol validator that the compiler runs, and is deliberately not repeated here.
 *
 * What a machine cannot decide stays out: whether the prompt teaches, whether the retry text explains
 * the misconception, whether the interaction is worth the student's attention. Those are for the human
 * reviewer, and this report never scores them.
 */
export interface OfiFinding {
  severity: 'error' | 'warning';
  scene: string;
  interaction: number | null;
  message: string;
}

const INTERACT = 'INTERACT';
const BLOCKING = 1;
const DRAG_DROP = 3;
const TAP_REVEAL = 4;
const CHORD_DRAG = 5;

const text = (event: SourceEvent, key: string): string => {
  const value = event[key];
  return typeof value === 'string' ? value.trim() : '';
};
const num = (event: SourceEvent, key: string): number => {
  const value = event[key];
  return typeof value === 'number' ? value : 0;
};
const slug = (event: SourceEvent, key: string): string | null => {
  const value = event[key];
  return typeof value === 'string' ? value : null;
};

/** Every object the scene has added, with the tick it first became visible on the board. */
function revealTicks(scene: SourceScene): Map<string, number> {
  const ticks = new Map<string, number>();
  for (const event of scene.events) {
    const id = slug(event, 'id');
    if (id === null) continue;
    if (event.op === 'ADD') ticks.set(id, event.tick);
    // SET_VISIBLE false hides it again; the later SET_VISIBLE true is when the student can see it.
    if (event.op === 'SET_VISIBLE') ticks.set(id, event['visible'] === true ? event.tick : Number.POSITIVE_INFINITY);
    if (event.op === 'DELETE') ticks.set(id, Number.POSITIVE_INFINITY);
  }
  return ticks;
}

/** Does the scene teach anything besides the interaction itself? A blocking task must not be the only path. */
function hasPassiveTeaching(scene: SourceScene, lesson: SourceLesson): boolean {
  const narrated = (lesson.narration ?? []).some((cue) => cue.scene === scene.id);
  const explains = scene.events.some((e) => e.op === 'EXPLAIN' || e.op === 'CHECKPOINT' || e.op === 'SET_TEXT');
  const draws = scene.events.filter((e) => e.op === 'ADD').length;
  return narrated || explains || draws > 1;
}

/**
 * Review every INTERACT in a lesson source. Errors are authoring faults that would reach a student;
 * warnings are judgement calls for the human reviewer.
 */
export function reviewInteractions(lesson: SourceLesson): OfiFinding[] {
  const findings: OfiFinding[] = [];
  const seen = new Map<number, string>();

  for (const scene of lesson.scenes) {
    const revealed = revealTicks(scene);
    const interactions = scene.events.filter((e) => e.op === INTERACT);
    const say = (severity: OfiFinding['severity'], interaction: number | null, message: string): void => {
      findings.push({ severity, scene: scene.id, interaction, message });
    };

    for (const event of interactions) {
      const id = num(event, 'interaction');
      const mode = num(event, 'mode');
      const flags = num(event, 'flags');
      const blocking = (flags & BLOCKING) !== 0;
      const object = slug(event, 'object');
      const prompt = text(event, 'prompt');
      const success = text(event, 'success');
      const retry = text(event, 'retry');

      const earlier = seen.get(id);
      if (earlier !== undefined) say('error', id, `interaction id ${id} is also used in scene "${earlier}"; ids must be unique across the lesson so feedback can name one activity`);
      else seen.set(id, scene.id);

      // Discoverability: the student must see the object, and know what to do, before being asked.
      const appeared = object === null ? Number.POSITIVE_INFINITY : revealed.get(object) ?? Number.POSITIVE_INFINITY;
      if (appeared === Number.POSITIVE_INFINITY) say('error', id, `object "${object ?? '?'}" is not visible in this scene when the interaction starts`);
      else if (appeared >= event.tick) say('warning', id, `object "${object}" appears at tick ${appeared} and the interaction starts at tick ${event.tick}; reveal the object first so the student sees it before acting`);

      if (prompt === '') say('error', id, 'no on-board prompt: the student cannot tell what is interactive or what is expected');
      if (success === '') say('error', id, mode === TAP_REVEAL ? 'TAP_REVEAL has no explanation text to reveal' : 'no success feedback');
      if (retry === '') say('error', id, 'no retry text: an incorrect action must explain why, not just fail');
      else if (retry === prompt) say('warning', id, 'retry text repeats the prompt; say what was wrong instead of restating the task');
      if (mode === DRAG_DROP && slug(event, 'target') === null) say('error', id, 'DRAG_DROP has no target object');
      if (mode === CHORD_DRAG && slug(event, 'target') === null) say('error', id, 'CHORD_DRAG has no circle object as its target');

      // A blocking task must never be a dead end: it needs a passive route to the same idea.
      if (blocking && !hasPassiveTeaching(scene, lesson)) {
        say('error', id, 'blocking interaction is the only teaching in this scene; a student who skips it learns nothing. Add narration, an explanation or the drawn reasoning.');
      }
      if (blocking && mode === TAP_REVEAL) {
        say('warning', id, 'a reveal is rarely worth pausing the lesson for; consider leaving it non-blocking');
      }
    }

    if (interactions.length > 1 && interactions.some((e) => (num(e, 'flags') & BLOCKING) !== 0)) {
      say('warning', null, `${interactions.length} interactions in one scene and at least one blocks; only one is active at a time, so check the order reads as intended`);
    }
  }
  return findings;
}

/** One line per finding, for a run report. Returns an empty array when the lesson has no interactions. */
export const formatFindings = (findings: readonly OfiFinding[]): string[] =>
  findings.map((f) => `${f.severity}: scene ${f.scene}${f.interaction === null ? '' : `, interaction ${f.interaction}`}: ${f.message}`);
