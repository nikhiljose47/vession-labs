// P08 route: needs and gaps, prompt from the live capability list, reply checking. Fixture stories only; no AI, no network.
import { describe, expect, it } from 'vitest';
import { ASSETS } from '../recipes.mjs';
import { buildPlanPrompt, checkPlanReply, lessonOf, pictureList, pinsOf, sceneNeeds, stalePins, storyPart, workshopDraft } from '../sceneroute.mjs';
import { checkScenePlan } from '../scenes.mjs';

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
  it('splits a story into a part and keeps frame rebasing', () => {
    const two = { ...story, scenes: [...story.scenes, { ...story.scenes[0], id: 'sc2', seconds: 6 }] };
    const part = storyPart(two, ['sc2']);
    expect(part.scenes).toHaveLength(1); expect(buildPlanPrompt(part, '2.5d')).toContain('sc2: start 0, end 180');
  });
  it('pins pictures to their content and reports a change', () => {
    const id = Object.keys(pictureList(ASSETS).length ? Object.fromEntries(pictureList(ASSETS).map((p) => [p.assetId, 1])) : {})[0];
    if (!id) return;
    const p = { scenes: [{ objects: [{ type: 'image', assetId: id }] }] }, pins = pinsOf(p, ASSETS);
    expect(stalePins(pins, ASSETS)).toEqual([]);
    expect(stalePins(pins, { ...ASSETS, [id]: { ...ASSETS[id], sha: 'changed' } })).toEqual([id]);
    expect(stalePins(pins, {})).toEqual([id]);
  });
  it('a walking figure with a camera pan and zoom is accepted (object keys are not capped at 24)', () => {
    const walk = { ...plan, durationFrames: 120, scenes: [{ id: 'sc1', start: 0, end: 120, objects: [], camera: { pan: [{ frame: 0, value: -0.2 }, { frame: 119, value: 0.2 }], zoom: [{ frame: 0, value: 1 }, { frame: 119, value: 1.2 }], interpolation: 'ease-in-out' },
      recipes: [{ id: 'env', recipeId: 'layered-environment', params: { kind: 'garden' } }, { id: 'kid', recipeId: 'cutout-actor', params: { from: 0.15, depth: 0.55, script: [{ action: 'walk', to: 0.55, seconds: 3.5 }] } }] }] };
    expect(checkScenePlan(walk, { assets: ASSETS }).ok).toBe(true);
  });
  it('reports a monkey chase as missing animal pictures and actions, composes the forest, and never draws a person', () => {
    const chase = { id: 'm', revision: 1, title: 'Chase', bible: { characters: { monkey: { name: 'Monkey', identity: 'a brown monkey' }, squirrel: { name: 'Squirrel', identity: 'a grey squirrel' } }, props: {}, locations: { forest: { name: 'Forest', description: 'tall trees' }, lab: { name: 'Moon laboratory', description: 'a sealed chamber' } } },
      scenes: [{ id: 'sc-1', seconds: 6, purpose: 'The monkey chases and climbs', location: 'forest', participants: ['monkey', 'squirrel'], needs: { actions: ['run', 'climb'] } }, { id: 'sc-2', seconds: 6, purpose: 'inside', location: 'lab', participants: ['monkey'] }] };
    const n = sceneNeeds(chase), kinds = n.gaps.map((g) => g.kind);
    expect(kinds).toContain('character'); expect(kinds).toContain('action'); expect(kinds).toContain('environment');
    expect(n.gaps.find((g) => g.kind === 'environment').need).toBe('Moon laboratory'); // the forest is composed, only the unrecognised place stays a gap
    expect(n.composed.some((c) => c.place === 'Forest' && c.parts.includes('tree'))).toBe(true);
    expect(n.gaps.find((g) => g.kind === 'character').scenes).toContain('sc-1'); // grouped by scene
    expect(n.cast.every((c) => c.via !== 'cutout')).toBe(true);
  });
});
