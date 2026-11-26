import { describe, expect, it } from 'vitest';
import type { SourceEvent, SourceLesson } from '@vession/authoring';
import { reviewInteractions } from '../src/ofi-check.js';

/** H08: the Caretaker's object-first authoring review catches real authoring faults. */

const base = (events: SourceEvent[], extra: Partial<SourceLesson> = {}): SourceLesson => ({
  schemaVersion: 1,
  metadata: {
    lessonId: 'l1', revision: 1, title: 'T', locale: 'en', classLevel: 9,
    subject: 'maths', chapter: 'circles', division: 'a', objectives: ['o'], sourceRefs: ['s'], layout: 0,
  },
  main: ['s1'],
  scenes: [{ id: 's1', title: 'Scene', durationTicks: 100, events }],
  ...extra,
} as SourceLesson);

const add = (tick: number, id: string): SourceEvent => ({ tick, op: 'ADD', id, kind: 'circle', geom: [500, 350, 200] });
const good = (over: Partial<SourceEvent> = {}): SourceEvent => ({
  tick: 5, op: 'INTERACT', interaction: 1, mode: 1, object: 'c', target: null,
  prompt: 'Tap the centre of the circle', flags: 0, snap: 0, bounds: [],
  success: 'That is the centre', retry: 'That point is on the edge, not the centre', ...over,
});

const messages = (lesson: SourceLesson, severity?: 'error' | 'warning'): string[] =>
  reviewInteractions(lesson).filter((f) => !severity || f.severity === severity).map((f) => f.message);

describe('H08 object-first authoring review', () => {
  it('passes a well-authored interaction with no findings', () => {
    expect(reviewInteractions(base([add(0, 'c'), good()]))).toEqual([]);
  });

  it('reports nothing for a lesson with no interactions', () => {
    expect(reviewInteractions(base([add(0, 'c')]))).toEqual([]);
  });

  it('rejects an interaction on an object the scene never shows', () => {
    expect(messages(base([good()]), 'error')).toContainEqual(expect.stringMatching(/not visible in this scene/));
  });

  it('warns when the object appears at or after the cue, so the student never sees it first', () => {
    expect(messages(base([add(5, 'c'), good()]), 'warning')).toContainEqual(expect.stringMatching(/reveal the object first/));
  });

  it('treats a hidden or deleted object as not visible', () => {
    const hidden = base([add(0, 'c'), { tick: 1, op: 'SET_VISIBLE', id: 'c', visible: false }, good()]);
    expect(messages(hidden, 'error')).toContainEqual(expect.stringMatching(/not visible/));
    expect(messages(base([add(0, 'c'), { tick: 1, op: 'DELETE', id: 'c' }, good()]), 'error')).toContainEqual(expect.stringMatching(/not visible/));
  });

  it('requires a prompt, success text and an explanatory retry', () => {
    expect(messages(base([add(0, 'c'), good({ prompt: '  ' })]), 'error')).toContainEqual(expect.stringMatching(/no on-board prompt/));
    expect(messages(base([add(0, 'c'), good({ success: '' })]), 'error')).toContainEqual(expect.stringMatching(/no success feedback/));
    expect(messages(base([add(0, 'c'), good({ retry: '' })]), 'error')).toContainEqual(expect.stringMatching(/must explain why/));
  });

  it('warns when the retry text merely repeats the prompt', () => {
    expect(messages(base([add(0, 'c'), good({ retry: 'Tap the centre of the circle' })]), 'warning'))
      .toContainEqual(expect.stringMatching(/repeats the prompt/));
  });

  it('rejects DRAG_DROP with no target', () => {
    expect(messages(base([add(0, 'c'), good({ mode: 3 })]), 'error')).toContainEqual(expect.stringMatching(/no target object/));
  });

  it('rejects a blocking interaction that is the only teaching in its scene', () => {
    const deadEnd = base([add(0, 'c'), good({ flags: 1 })]);
    expect(messages(deadEnd, 'error')).toContainEqual(expect.stringMatching(/a student who skips it learns nothing/));
  });

  it('accepts a blocking interaction when the scene also teaches passively', () => {
    const narrated = base([add(0, 'c'), good({ flags: 1 })], {
      narration: [{ id: 'n1', scene: 's1', startTick: 0, durationTicks: 20, text: 'The centre is...', audio: null, offsetTicks: 0 }],
    });
    expect(messages(narrated, 'error')).toEqual([]);
    const explained = base([add(0, 'c'), { tick: 1, op: 'EXPLAIN', id: 'c', text: 'why' }, good({ flags: 1 })]);
    expect(messages(explained, 'error')).toEqual([]);
  });

  it('warns that pausing the whole lesson for a reveal is rarely worth it', () => {
    const lesson = base([add(0, 'c'), add(0, 'd'), good({ mode: 4, flags: 1 })]);
    expect(messages(lesson, 'warning')).toContainEqual(expect.stringMatching(/rarely worth pausing/));
  });

  it('rejects an interaction id reused in another scene', () => {
    const lesson = base([add(0, 'c'), good()]);
    lesson.scenes.push({ id: 's2', title: 'Two', durationTicks: 100, events: [add(0, 'c'), good()] });
    expect(messages(lesson, 'error')).toContainEqual(expect.stringMatching(/is also used in scene "s1"/));
  });
});
