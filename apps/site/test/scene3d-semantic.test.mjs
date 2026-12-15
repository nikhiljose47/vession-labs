/* global URL, process */
// Create 3D route: semantic asset resolution. An approved asset may stand in for a story entity only when its own metadata says it is
// that thing; a story the library cannot show is reported before the AI is asked; accepted Stage 2/3 replies are kept for debugging.
// The "test-" assets below are SYNTHETIC metadata used only to exercise the rules. They are not assets, were never approved and are never shipped.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assetTypes, buildSceneDesignPrompt, capabilityReport, checkSceneDesignReply, checkScenePlanReply, retrieveAssets, storyNeeds } from '../scene3d.mjs';
import { handleCreate } from '../../../lessons/catalog/cf035-create.mjs';

const asset = (assetId, kind, tags, { clips = [], joints = 0, revision = 1 } = {}) => ({ assetId, revision, sha256: `${assetId}-sha`, kind, title: assetId, clips, joints, tags, fitMetres: null, bounds: null });
const HUMAN_CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Interact'];
/** The approved library as it stood on 2026-12-14 (ids, kinds, tags and clips copied from listExternalAssets). */
const LIBRARY = [
  asset('character-ubc-female-dressed', 'character', ['character', 'humanoid', 'desktop'], { clips: HUMAN_CLIPS, joints: 65 }),
  asset('character-ubc-male-dressed', 'character', ['character', 'humanoid', 'desktop'], { clips: HUMAN_CLIPS, joints: 65 }),
  asset('character-vession-robot', 'character', ['character', 'humanoid', 'both'], { clips: HUMAN_CLIPS, joints: 22 }),
  asset('environment-road-rural', 'environment', ['environment', 'road', 'outdoor']),
  asset('object-parcel-cardboard-small', 'object', ['parcel', 'box', 'cardboard', 'openable'], { clips: ['open_flaps'] }),
  asset('object-piston-rod', 'object', ['mechanism', 'piston', 'rod']),
];
const WITH_ANIMALS = (monkeyClips) => [...LIBRARY,
  asset('character-test-monkey', 'character', ['character', 'animal', 'monkey'], { clips: monkeyClips, joints: 40 }),
  asset('character-test-squirrel', 'character', ['character', 'animal', 'squirrel'], { clips: ['Idle_Loop', 'Run_Loop', 'Jump', 'Climb_Loop'], joints: 30 }),
  asset('object-test-banana', 'object', ['banana', 'fruit'], {}),
  asset('environment-test-forest-mountain', 'environment', ['environment', 'forest', 'mountain', 'outdoor'])];
const FULL = ['Idle_Loop', 'Walk_Loop', 'Run_Loop', 'Jump', 'Climb_Loop', 'Eat'];

const sc = (id, location, participants, actions, extra = {}) => ({ id, seconds: 12, purpose: `purpose ${id}`, location, participants, events: [`Milo is busy in ${id}.`], narration: 'Milo wants the banana.', entry: { milo: 'on a branch', banana: 'in the grove', 'milo-goal': 'play' }, exit: { milo: 'moved', banana: 'in the grove' }, continuity: [], needs: { props: ['low branch'], actions }, ...extra });
const STORY = { id: 'milo-test', revision: 3, title: 'Milo', logline: 'A monkey chases a squirrel.', objective: 'Tell a story.', brief: { original: 'a monkey and a squirrel' },
  bible: { characters: { milo: { name: 'Milo', role: 'A playful monkey.', identity: 'Young adult monkey, golden-brown fur, long tail, no clothes.' }, pip: { name: 'Pip', role: 'A quick squirrel.', identity: 'Young adult squirrel, reddish fur, bushy tail.' } }, props: {},
    locations: { 'forest-clearing': { name: 'Forest Clearing', description: 'A sunny clearing.' }, 'mountain-summit': { name: 'Mountain Summit', description: 'A grassy top.' } } },
  scenes: [sc('sc-01', 'forest-clearing', ['milo', 'pip'], ['wake', 'look']), sc('sc-02', 'mountain-summit', ['milo'], ['climb'])] };

const reply = (extra) => JSON.stringify({ version: 2, storyId: STORY.id, revision: STORY.revision, look: 'studio', floor: { material: 'MATTE', colour: 'grey' }, ...extra });
const goodAssets = [{ assetId: 'character-test-monkey', revision: 1, for: 'milo', why: 'the monkey' }, { assetId: 'character-test-squirrel', revision: 1, for: 'pip', why: 'the squirrel' },
  { assetId: 'object-test-banana', revision: 1, for: 'banana', why: 'the banana' }, { assetId: 'environment-test-forest-mountain', revision: 1, for: 'environment', why: 'the places' }];

describe('what the story needs', () => {
  it('reads kinds of character, props, kinds of place and actions from the approved story, and leaves unknown words unknown', () => {
    const n = storyNeeds(STORY);
    expect(n.characters.map((c) => [c.id, c.type])).toEqual([['milo', 'monkey'], ['pip', 'squirrel']]);
    expect(n.props.map((p) => p.id)).toEqual(['banana']); // "milo-goal" is a state of Milo, not a thing
    expect(n.environments.map((e) => e.type).sort()).toEqual(['forest', 'mountain']);
    expect(n.actions.find((a) => a.action === 'climb')?.cls).toBe('climb');
    expect(n.actions.find((a) => a.action === 'wake')?.cls).toBe('ambient');
    const odd = storyNeeds({ ...STORY, bible: { characters: { sid: { name: 'Sid the seed', role: 'hero', identity: 'a small brown seed with a smile' } }, locations: {} }, scenes: [] });
    expect(odd.characters[0].type).toBeNull();
  });
  it('a humanoid skeleton is a person, never an animal or a robot', () => {
    expect([...assetTypes(LIBRARY[1])]).toEqual(['human']);
    expect([...assetTypes(LIBRARY[2])]).toEqual(['robot']);
    expect([...assetTypes(WITH_ANIMALS([])[6])]).toEqual(['monkey']);
  });
});

describe('capability report before the AI is asked or anything is rendered', () => {
  it('reports every thing the current library cannot show, and substitutes nothing', () => {
    const r = capabilityReport(STORY, LIBRARY);
    expect(r.ok).toBe(false);
    const text = r.gaps.map((g) => g.text).join('\n');
    expect(text).toMatch(/Milo is a monkey, and the library has no approved monkey character/);
    expect(text).toMatch(/Pip is a squirrel/);
    expect(text).toMatch(/"banana"/);
    expect(text).toMatch(/no approved forest environment/);
    expect(text).toMatch(/no approved mountain environment/);
    expect(retrieveAssets(STORY, LIBRARY).list).toEqual([]); // nothing in the library can be a monkey, a banana or a forest
  });
  it('reports a story whose character kind it cannot recognise instead of guessing', () => {
    const r = capabilityReport({ ...STORY, bible: { characters: { sid: { name: 'Sid', role: 'hero', identity: 'a seed' } }, locations: {} }, scenes: [] }, LIBRARY);
    expect(r.gaps[0].text).toMatch(/Cannot tell what Sid is/);
  });
  it('passes when matching approved assets exist, and reports a required action no clip can show', () => {
    expect(capabilityReport(STORY, WITH_ANIMALS(FULL)).ok).toBe(true);
    // scene 2 needs Milo to climb; the squirrel can climb but is not in that scene, so its clip does not count
    const noClimb = capabilityReport(STORY, WITH_ANIMALS(['Idle_Loop', 'Walk_Loop']));
    expect(noClimb.ok).toBe(false);
    expect(noClimb.gaps.map((g) => g.text).join('\n')).toMatch(/sc-02: the story needs climbing \("climb"\) from Milo, but no approved asset for it has a matching animation clip \(its clips: Idle_Loop, Walk_Loop\)/);
  });
  it('does not call a generic Interact clip an exact match, and says so', () => {
    const humanStory = { ...STORY, bible: { characters: { ann: { name: 'Ann', role: 'courier', identity: 'a young woman' } }, locations: {} }, scenes: [sc('sc-01', null, ['ann'], ['catch'], { entry: {}, exit: {}, narration: 'Ann catches the ball.', events: ['Ann catches it.'] })] };
    const r = capabilityReport(humanStory, LIBRARY);
    expect(r.ok).toBe(true);
    expect(r.notes.join(' ')).toMatch(/generic "Interact" clip/);
  });
});

describe('Stage 2: assets must be what the story says they are', () => {
  const lib = WITH_ANIMALS(FULL);
  it('refuses a person for a monkey, a parcel for a banana and a road for a forest', () => {
    const r = checkSceneDesignReply(STORY, lib,
      reply({ assets: [{ assetId: 'character-ubc-male-dressed', revision: 1, for: 'milo' }] }));
    expect(r.ok).toBe(false);
    // the human asset is not even offered for a monkey: the AI is only shown assets that can be the things the story names
    expect(r.errors.join(' ')).toMatch(/not one of the approved assets listed/);
    const shown = retrieveAssets(STORY, lib).list.map((a) => a.assetId);
    expect(shown).not.toContain('character-ubc-male-dressed');
    expect(shown).not.toContain('object-parcel-cardboard-small');
    expect(shown).not.toContain('environment-road-rural');
  });
  it('refuses a mismatched asset even if it is offered, with a message naming both kinds', () => {
    const r = checkSceneDesignReply(STORY, lib, reply({ assets: [{ assetId: 'character-test-squirrel', revision: 1, for: 'milo' }] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/Asset 1: character-test-squirrel is a squirrel character and cannot stand in for Milo, a monkey/);
  });
  it('requires every asset to say what it is for, and refuses an unknown or repeated role', () => {
    const noFor = checkSceneDesignReply(STORY, lib, reply({ assets: goodAssets.map((a) => ({ assetId: a.assetId, revision: a.revision, why: a.why })) }));
    expect(noFor.errors[0]).toMatch(/say what character-test-monkey is for/);
    const twice = checkSceneDesignReply(STORY, lib, reply({ assets: [goodAssets[0], { ...goodAssets[1], for: 'milo' }] }));
    expect(twice.errors.join(' ')).toMatch(/milo already has an asset/);
    const unknown = checkSceneDesignReply(STORY, lib, reply({ assets: [{ ...goodAssets[0], for: 'zed' }] }));
    expect(unknown.errors[0]).toMatch(/"zed" is not a character or prop of the story/);
  });
  it('refuses a choice that leaves something the story shows without an asset, with the missing list', () => {
    const r = checkSceneDesignReply(STORY, lib, reply({ assets: [goodAssets[0]] }));
    expect(r.ok).toBe(false);
    expect(r.missing.map((g) => g.kind).sort()).toEqual(['character', 'environment', 'environment', 'prop']);
    expect(r.errors.join(' ')).toMatch(/Pip \(a squirrel\) has no matching asset chosen/);
  });
  it('turns an AI "unavailable" answer into a refusal that names the gaps', () => {
    const r = checkSceneDesignReply(STORY, LIBRARY, reply({ assets: [], unavailable: ['a monkey'] }));
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/Nothing is substituted/);
    expect(r.missing.length).toBeGreaterThan(0);
  });
  it('lets a character never be "extra" while an object that the story does not name may be', () => {
    const asObject = { ...STORY, bible: { characters: {}, props: {}, locations: {} }, scenes: [] };
    expect(checkSceneDesignReply(asObject, LIBRARY, reply({ assets: [{ assetId: 'object-piston-rod', revision: 1, for: 'extra' }] })).ok).toBe(true);
    const bad = checkSceneDesignReply(asObject, LIBRARY, reply({ assets: [{ assetId: 'character-ubc-male-dressed', revision: 1, for: 'extra' }] }));
    expect(bad.ok).toBe(false);
  });
  it('accepts the matching assets and returns the debugging record of the accepted reply', () => {
    const text = reply({ assets: goodAssets });
    const r = checkSceneDesignReply(STORY, lib, text);
    expect(r.ok).toBe(true);
    expect(r.design.assets.map((a) => a.for)).toEqual(['milo', 'pip', 'banana', 'environment']);
    expect(r.record).toMatchObject({ schema: 'vession.create-reply/1', stage: 2, storyId: STORY.id, storyRevision: 3, received: text });
    expect(r.record.accepted).toEqual(r.design);
    expect(r.record.needs.characters).toEqual([{ id: 'milo', type: 'monkey' }, { id: 'pip', type: 'squirrel' }]);
  });
  it('the instructions no longer ask for the nearest asset and tell the AI what the story needs', () => {
    const p = buildSceneDesignPrompt(STORY, lib);
    expect(p).not.toMatch(/nearest approved asset/i);
    expect(p).toMatch(/NEVER use one kind of being or thing as a stand-in/);
    expect(p).toMatch(/character milo = a monkey/);
  });
});

describe('Stage 3: scenes must show the people and the actions the story requires', () => {
  const lib = WITH_ANIMALS(FULL), design = checkSceneDesignReply(STORY, lib, reply({ assets: goodAssets })).design;
  const scene = (sceneId, actors) => ({ sceneId, view: 'front', move: 'hold', focus: actors[0].asset, caption: '', actors });
  const planText = (s1, s2) => JSON.stringify({ version: 2, storyId: STORY.id, revision: STORY.revision, scenes: [s1, s2] });
  const A = (asset, at, clip) => ({ asset, at, clip });
  const MONKEY = 'character-test-monkey', SQUIRREL = 'character-test-squirrel';
  it('accepts a plan whose clips show the required action and returns its record', () => {
    const text = planText(scene('sc-01', [A(MONKEY, 'center', 'Idle_Loop'), A(SQUIRREL, 'left', 'Idle_Loop')]), scene('sc-02', [A(MONKEY, 'center', 'Climb_Loop')]));
    const r = checkScenePlanReply(STORY, design, text);
    expect(r.ok).toBe(true);
    expect(r.record).toMatchObject({ schema: 'vession.create-reply/1', stage: 3, storyId: STORY.id, received: text });
    expect(r.record.design.map((d) => d.for)).toEqual(['milo', 'pip', 'banana', 'environment']);
  });
  it('refuses a scene where a required "climb" is played with an idle clip, and names the clip to use', () => {
    const r = checkScenePlanReply(STORY, design, planText(scene('sc-01', [A(MONKEY, 'center', 'Idle_Loop'), A(SQUIRREL, 'left', 'Idle_Loop')]), scene('sc-02', [A(MONKEY, 'center', 'Idle_Loop')])));
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/Scene 2: the story needs "climb" but character-test-monkey plays Idle_Loop\. Use Climb_Loop\./);
  });
  it('refuses a scene that leaves a participant out', () => {
    const r = checkScenePlanReply(STORY, design, planText(scene('sc-01', [A(MONKEY, 'center', 'Idle_Loop')]), scene('sc-02', [A(MONKEY, 'center', 'Climb_Loop')])));
    expect(r.errors.join(' ')).toMatch(/Scene 1: Pip is in this scene of the story but is not listed in "actors"/);
  });
  it('asks for the assets to be chosen again when they were chosen before roles were recorded', () => {
    const old = { ...design, assets: design.assets.map((a) => ({ ...a, for: undefined })) };
    const r = checkScenePlanReply(STORY, old, planText(scene('sc-01', [A(MONKEY, 'center', null)]), scene('sc-02', [A(MONKEY, 'center', null)])));
    expect(r.errors[0]).toMatch(/choose the assets again/);
  });
  it('still accepts an ordinary human story on the current library (no regression for people)', () => {
    const human = { id: 'courier', revision: 1, title: 'Parcel', logline: 'A courier delivers a parcel.', objective: 'x', brief: { original: 'courier' },
      bible: { characters: { ann: { name: 'Ann', role: 'a courier', identity: 'a young woman in a jacket' } }, props: {}, locations: { road: { name: 'Country road', description: 'a quiet road' } } },
      scenes: [{ id: 'sc-01', seconds: 10, purpose: 'delivery', location: 'road', participants: ['ann'], events: ['Ann walks along the road with the parcel.'], narration: 'Ann carries the parcel.', entry: { parcel: 'in her hands' }, exit: { parcel: 'delivered' }, needs: { actions: ['walk'], props: [] } }] };
    expect(capabilityReport(human, LIBRARY).ok).toBe(true);
    const d = checkSceneDesignReply(human, LIBRARY, JSON.stringify({ version: 2, storyId: 'courier', revision: 1, look: 'studio', floor: { material: 'MATTE', colour: 'grey' },
      assets: [{ assetId: 'character-ubc-female-dressed', revision: 1, for: 'ann' }, { assetId: 'object-parcel-cardboard-small', revision: 1, for: 'parcel' }, { assetId: 'environment-road-rural', revision: 1, for: 'environment' }] }));
    expect(d.ok).toBe(true);
    const p = checkScenePlanReply(human, d.design, JSON.stringify({ version: 2, storyId: 'courier', revision: 1, scenes: [{ sceneId: 'sc-01', view: 'front', move: 'hold', focus: 'character-ubc-female-dressed', caption: '', actors: [{ asset: 'character-ubc-female-dressed', at: 'center', clip: 'Walk_Loop' }, { asset: 'object-parcel-cardboard-small', at: 'left', clip: null }] }] }));
    expect(p.ok).toBe(true);
  });
});

describe('accepted replies are kept for debugging', () => {
  const call = async (method, path, body) => { let out; await handleCreate({ method }, {}, new URL(`http://x${path}`), { json: (_r, _c, v) => { out = v; }, send: () => {}, readBody: async () => JSON.stringify(body ?? {}) }); return out; };
  it('writes the accepted record under local/cf035/replies and refuses a record of another story or a bad stage', async () => {
    const made = await call('POST', '/api/c35/new', { journey: true, title: 'Reply log test', brief: { original: 'A monkey climbs a tree. It eats a banana.', requestedSeconds: 30 } });
    const dir = join(process.cwd(), 'local/cf035/replies', made.id);
    try {
      const record = { schema: 'vession.create-reply/1', stage: 2, storyId: made.id, storyRevision: made.state.revision, received: '{"a":1}', accepted: { assets: [] } };
      const ok = await call('POST', '/api/c35/reply-log', { id: made.id, stage: 2, record });
      expect(ok.ok).toBe(true);
      expect(ok.file).toMatch(new RegExp(`^local/cf035/replies/${made.id}/stage2-r\\d+-`));
      const saved = JSON.parse(readFileSync(join(process.cwd(), ok.file), 'utf8'));
      expect(saved).toMatchObject({ received: '{"a":1}', stage: 2, storyId: made.id });
      expect(typeof saved.savedAt).toBe('string');
      expect((await call('POST', '/api/c35/reply-log', { id: made.id, stage: 2, record: { ...record, storyId: 'someone-else' } })).ok).toBe(false);
      expect((await call('POST', '/api/c35/reply-log', { id: made.id, stage: 4, record: { ...record, stage: 4 } })).ok).toBe(false);
      expect((await call('POST', '/api/c35/reply-log', { id: made.id, stage: 2, record: { ...record, schema: 'x' } })).ok).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); rmSync(join(process.cwd(), 'local/cf035/project', `${made.id}.json`), { force: true }); }
    expect(existsSync(dir)).toBe(false);
  });
});
