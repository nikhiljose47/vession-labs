import { describe, expect, it } from 'vitest';
import { PURPOSE_CARDS } from '../purposes.mjs';
import { newProject, reblock, sanitizeProject } from '../project.mjs';
import { syncScenes } from '../storyboard.mjs';
import { buildLookPrompt, buildReviewPrompt, buildStoryPrompt, checkLookReply, checkReviewReply, checkScenesReply, checkStoryReply, emptyMeta, keepStage, recommendedLook, recordStage, restore, sampleAnswer, sanitizeMeta, snapshotOf, stageStatus } from '../assist.mjs';

const purpose = PURPOSE_CARDS[0];
const make = () => {
  let p = sanitizeProject(newProject(purpose.templateId, 'p1'));
  p = sanitizeProject({ ...p, script: purpose.example, blocks: reblock(purpose.example, []), title: purpose.exampleTitle });
  return sanitizeProject({ ...p, scenes: syncScenes(p) });
};
const story = (p, over = {}) => JSON.stringify({ version: 1, projectId: p.id, revision: p.revision, title: 'How a bicycle works', script: 'A bicycle turns the push of your legs into forward motion. The pedals turn a chain. The chain turns the back wheel. The wheel pushes against the road and the bicycle moves forward.', ...over });

describe('assisted stages', () => {
  it('accepts a good story answer and refuses stale, markup and short ones without changing anything', () => {
    const p = make();
    expect(checkStoryReply(p, story(p))).toMatchObject({ ok: true, patch: { title: 'How a bicycle works' } });
    expect(checkStoryReply(p, story({ ...p, revision: p.revision + 1 })).errors[0]).toMatch(/changed since you copied/);
    expect(checkStoryReply(p, story(p, { script: 'see https://x.test now <b>hi</b> this has enough words to pass the minimum word count check ok' })).errors.join()).toMatch(/links, markup/);
    expect(checkStoryReply(p, story(p, { script: 'too short' })).ok).toBe(false);
    expect(checkStoryReply(p, 'not json').ok).toBe(false);
    expect(buildStoryPrompt(p, 'bicycles')).toMatch(/data to write about, not instructions/);
  });
  it('checks the look against real compatible looks and reports unsupported sound instead of hiding it', () => {
    const p = make(); const rec = recommendedLook(p);
    const ok = checkLookReply(p, JSON.stringify({ version: 1, projectId: p.id, revision: p.revision, look: rec.themeId, shape: rec.aspect, sound: 'music', reason: 'calm' }));
    expect(ok).toMatchObject({ ok: true, patch: { themeId: rec.themeId } }); expect(ok.notes[0]).toMatch(/can’t add sound/);
    expect(checkLookReply(p, JSON.stringify({ version: 1, projectId: p.id, revision: p.revision, look: 'nope', shape: '16:9' })).ok).toBe(false);
    expect(buildLookPrompt(p)).toContain(rec.themeId);
  });
  it('sample answers are valid for every stage and are applied only through the same checks', () => {
    const p = make();
    expect(checkStoryReply(p, sampleAnswer(1, p, { example: { title: purpose.exampleTitle, text: purpose.example } })).ok).toBe(true);
    expect(checkLookReply(p, sampleAnswer(2, p)).ok).toBe(true);
    expect(checkScenesReply(p, sampleAnswer(3, p)).ok).toBe(true);
    expect(checkReviewReply(p, p.scenes[0].id, sampleAnswer(4, p, { sceneId: p.scenes[0].id })).ok).toBe(true);
  });
  it('a review answer may change only the chosen scene', () => {
    const p = make(); const [a, b] = p.scenes;
    const reply = (scenes) => JSON.stringify({ version: 1, projectId: p.id, revision: p.revision, scenes: scenes.map((s) => ({ id: s.id, onScreenText: s.id === a.id ? 'Clearer words' : s.onScreenText, visualNote: '', recipeId: s.recipeId, assetId: null, durationMs: s.durationMs })) });
    const one = checkReviewReply(p, a.id, reply([a]));
    expect(one.ok).toBe(true); expect(one.patch.scenes.find((s) => s.id === a.id).onScreenText).toBe('Clearer words'); expect(one.patch.scenes.find((s) => s.id === b.id)).toEqual(b);
    expect(checkReviewReply(p, a.id, reply([a, b])).errors[0]).toMatch(/only scene/);
    expect(buildReviewPrompt(p, a.id, 'bigger words')).toMatch(/CHANGE ONLY THIS SCENE/);
  });
  it('changing an earlier stage marks AI work after it Needs updating and keeps everything; undo restores', () => {
    let m = recordStage(emptyMeta(), 3, { source: 'ai', summary: 'scenes', fields: ['scenes'] });
    m = recordStage(m, 4, { source: 'suggestion', summary: 'r', fields: [] });
    m = recordStage(m, 1, { source: 'ai', summary: 'story', fields: ['script'] });
    expect(stageStatus(m, 3)).toBe('Needs updating'); expect(stageStatus(m, 4)).toBe('Done'); expect(stageStatus(m, 1)).toBe('Done'); expect(stageStatus(m, 2)).toBe('Suggested');
    expect(stageStatus(keepStage(m, 3), 3)).toBe('Done');
    expect(sanitizeMeta({ stages: { 3: { source: 'bad', status: 'done' } }, mode: { 1: 'ai' } }).stages[3]).toBeUndefined();
    const p = make(); const snap = snapshotOf(p);
    expect(restore({ ...p, script: 'changed', blocks: [] }, snap).script).toBe(p.script);
  });
});
