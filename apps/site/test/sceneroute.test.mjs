// P08 route: needs and gaps, prompt from the live capability list, reply checking. Fixture stories only; no AI, no network.
import { describe, expect, it } from 'vitest';
import { ASSETS } from '../recipes.mjs';
import { buildPlanPrompt, checkPlanReply, lessonOf, sceneNeeds, workshopDraft } from '../sceneroute.mjs';

const story = { id: 's1', revision: 3, title: 'Garden', bible: { characters: { mia: { name: 'Mia', identity: 'a girl' } }, props: {}, locations: { g: { name: 'garden' } } },
  scenes: [{ id: 'sc1', seconds: 4, purpose: 'Mia walks in the garden', location: 'g', participants: ['mia'], needs: { actions: ['walk'] } }] };
const plan = { id: 'p', title: 't', revision: 1, mode: '2.5d', aspect: '16:9', fps: 30, durationFrames: 120, audio: { mode: 'none' },
  scenes: [{ id: 'sc1', start: 0, end: 120, objects: [], recipes: [{ id: 'env', recipeId: 'layered-environment', params: { kind: 'garden' } }] }] };
const reply = (o = {}) => JSON.stringify({ version: 1, storyId: 's1', revision: 3, plan, ...o });

describe('2D/2.5D route', () => {
  it('covers a supported story and blocks an unsupported one with a draft', () => {
    expect(sceneNeeds(story).gaps).toEqual([]);
    const monkey = { ...story, bible: { ...story.bible, characters: { m: { name: 'Momo', identity: 'a monkey' } } } };
    const { gaps } = sceneNeeds(monkey);
    expect(gaps.map((g) => g.need)).toEqual(['Momo (monkey)']);
    const d = workshopDraft(monkey, gaps);
    expect(d.status).toBe('draft-not-sent'); expect(d.requests[0].approval).toBe('required');
  });
  it('offers only listed recipes in the prompt', () => {
    expect(buildPlanPrompt(story, '2.5d')).toContain('layered-environment');
    expect(buildPlanPrompt(story, '2d')).not.toContain('layered-environment');
  });
  it('accepts a good plan and lowers it', () => {
    const r = checkPlanReply(story, '2.5d', reply(), { assets: ASSETS });
    expect(r.ok).toBe(true); expect(lessonOf(r.plan, ASSETS).scenes).toHaveLength(1);
  });
  it('refuses stale, wrong-mode, wrong-length and non-JSON answers', () => {
    expect(checkPlanReply(story, '2.5d', reply({ revision: 2 })).ok).toBe(false);
    expect(checkPlanReply(story, '2d', reply()).ok).toBe(false);
    expect(checkPlanReply(story, '2.5d', reply({ plan: { ...plan, durationFrames: 90 } })).ok).toBe(false);
    expect(checkPlanReply(story, '2.5d', 'not json').ok).toBe(false);
  });
});
