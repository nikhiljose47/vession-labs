// V01/V02: the Motion and circuit recipes (numbers checked by hand below) and the illustrated-story picture rules. Fixtures only; no AI, no network.
import { describe, expect, it } from 'vitest';
import { checkScenePlan, planToLesson } from '../scenes.mjs';
import { EXPANDER_CAPABILITIES, expandPlan } from '../expand.mjs';
import { assignPicture, confirmPicture, coverage, illustratedPlan, pictureAssets, pictureBrief, pictureId, sanitizePictures } from '../pictures.mjs';

const plan = (recipes, seconds = 12, extra = {}) => ({ id: 'p', title: 't', revision: 1, mode: '2d', aspect: '16:9', fps: 30, durationFrames: seconds * 30, audio: { mode: 'none' }, scenes: [{ id: 's1', start: 0, end: seconds * 30, objects: [], recipes }], ...extra });
const facts = (recipes, aspect = '16:9') => { const ex = expandPlan({ ...plan(recipes), aspect }); expect(ex.ok, JSON.stringify(ex.errors)).toBe(true); return ex.plan.recipeFacts; };

describe('V01 recipes are listed and computed from their own inputs', () => {
  it('advertises line-graph, circuit-solved, displacement-path and key-points', () => {
    const ids = Object.keys(EXPANDER_CAPABILITIES().recipes);
    for (const id of ['line-graph', 'circuit-solved', 'displacement-path', 'key-points']) expect(ids).toContain(id);
  });
  it('circuit-solved: 12 V, 6 and 3 ohms', () => {
    const s = facts([{ id: 'c', recipeId: 'circuit-solved', params: { kind: 'series', volts: 12, r1: 6, r2: 3 } }])['s1/c'];
    expect(s.totalResistance).toBe(9); expect(s.current).toBeCloseTo(4 / 3, 9); expect(s.drops[0]).toBeCloseTo(8, 9); expect(s.drops[1]).toBeCloseTo(4, 9);
    const p = facts([{ id: 'c', recipeId: 'circuit-solved', params: { kind: 'parallel', volts: 12, r1: 6, r2: 3 } }])['s1/c'];
    expect(p.totalResistance).toBeCloseTo(2, 9); expect(p.branchCurrents).toEqual([2, 4]); expect(p.totalCurrent).toBe(6);
  });
  it('line-graph reads slope and area from its own points', () => {
    const f = facts([{ id: 'g', recipeId: 'line-graph', params: { xLabel: 'time (s)', yLabel: 'v (m/s)', xMax: 5, yMax: 10, series: [{ name: 'a', points: [[0, 0], [5, 10]] }], slope: { series: 0, unit: 'm/s²' }, area: { series: 0, unit: 'm' } } }])['s1/g'];
    expect(f.slope).toBe(2); expect(f.area).toBe(25);
    const t = facts([{ id: 'g', recipeId: 'line-graph', params: { xLabel: 't (s)', yLabel: 'v (m/s)', xMax: 10, yMax: 10, series: [{ name: 'a', points: [[0, 0], [4, 8], [8, 8], [10, 0]] }], area: { series: 0, unit: 'm' } } }])['s1/g'];
    expect(t.area).toBe(56); // 16 + 32 + 8
  });
  it('displacement-path: 3 east then 4 north is 7 m travelled, 5 m displaced, not "northeast"', () => {
    const f = facts([{ id: 'd', recipeId: 'displacement-path', params: { points: [[0, 0], [3, 0], [3, 4]] } }])['s1/d'];
    expect(f.distance).toBe(7); expect(f.displacement).toBe(5); expect(f.direction).toBe('53° north of east');
    expect(facts([{ id: 'd', recipeId: 'displacement-path', params: { points: [[0, 0], [3, 0], [3, 4], [0, 0]] } }])['s1/d']).toMatchObject({ distance: 12, displacement: 0, direction: null });
    expect(facts([{ id: 'd', recipeId: 'displacement-path', params: { points: [[0, 0], [4, 4]] } }])['s1/d'].direction).toBe('northeast');
  });
  it('refuses bad input with a structured reason and keeps every output inside the 40-object budget, in both shapes', () => {
    const bad = expandPlan(plan([{ id: 'c', recipeId: 'circuit-solved', params: { kind: 'series', volts: -1, r1: 6, r2: 3 } }]));
    expect(bad.ok).toBe(false); expect(bad.errors[0].field).toBe('params.volts');
    const tooMany = expandPlan(plan([{ id: 'g', recipeId: 'line-graph', params: { xLabel: 'x', yLabel: 'y', xMax: 5, yMax: 5, series: [{ points: [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5]] }, { points: [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5]] }] } }]));
    expect(tooMany.ok).toBe(false);
    for (const aspect of ['16:9', '9:16']) for (const r of [{ recipeId: 'circuit-solved', params: { kind: 'parallel', volts: 12, r1: 6, r2: 3 } }, { recipeId: 'line-graph', params: { xLabel: 'x', yLabel: 'y', xMax: 10, yMax: 10, series: [{ points: [[0, 0], [4, 8], [8, 8], [10, 0]] }, { points: [[0, 1], [10, 2]] }], slope: { series: 1, unit: 'm/s' }, area: { series: 0, unit: 'm' } } }, { recipeId: 'displacement-path', params: { points: [[0, 0], [3, 0], [3, 4], [0, 0]] } }]) {
      const res = checkScenePlan({ ...plan([{ id: 'r', ...r }]), aspect });
      expect(res.ok, JSON.stringify(res.errors)).toBe(true);
    }
  });
  it('lowers to an ordinary lesson', () => {
    const l = planToLesson(plan([{ id: 'k', recipeId: 'key-points', params: { title: 'T', points: ['a', 'b'] } }]));
    expect(l.schemaVersion).toBe(1); expect(l.scenes).toHaveLength(1);
  });
});

const sha = (c) => c.repeat(64);
const pic = (c, extra = {}) => ({ sha: sha(c), mime: 'image/png', size: 1000, w: 1280, h: 720, rights: true, ...extra });
const story = { id: 'st', title: 'Milo', language: 'en-IN', scenes: [{ id: 'sc-1', seconds: 6, purpose: 'Milo meets Pip', narration: 'Milo spots Pip. He decides to race.' }, { id: 'sc-2', seconds: 6, purpose: 'Pip dashes ahead', narration: 'Pip dashes past.' }], bible: { characters: { milo: { name: 'Milo', identity: 'golden-brown monkey' } }, locations: {} } };

describe('V02 pictures: coverage is the person\'s word, never a stand-in', () => {
  it('sanitises: bad hashes, types and duplicates are dropped; a picture is only confirmed when rights are declared', () => {
    const list = sanitizePictures([pic('a'), pic('a'), pic('b', { mime: 'image/gif' }), { ...pic('c'), sha: 'zz' }, pic('d', { rights: false, confirmed: true })]);
    expect(list.map((p) => p.id)).toEqual([pictureId(sha('a')), pictureId(sha('d'))]); expect(list[1].confirmed).toBe(false);
    expect(Object.keys(pictureAssets(list))).toEqual([pictureId(sha('a'))]); // no rights, no asset
  });
  it('a missing, unconfirmed or rights-less picture blocks the plan with a plain next step', () => {
    expect(coverage(story, []).rows.map((r) => r.status)).toEqual(['missing', 'missing']);
    let ps = assignPicture([], 'sc-1', pic('a')); expect(coverage(story, ps).rows[0].status).toBe('unconfirmed');
    const refused = illustratedPlan(story, ps); expect(refused.ok).toBe(false); expect(refused.errors.join(' ')).toMatch(/Scene sc-1.*confirm/); expect(refused.errors.join(' ')).toMatch(/Scene sc-2.*add a picture/);
  });
  it('builds a valid 2.5D plan, exact length, with captions cues from the story\'s own words', () => {
    let ps = assignPicture([], 'sc-1', pic('a')); ps = assignPicture(ps, 'sc-2', pic('b')); ps = confirmPicture(confirmPicture(ps, 'sc-1', 'meets'), 'sc-2', 'dash');
    const out = illustratedPlan(story, ps, { narration: true, aspect: '16:9' }); expect(out.ok).toBe(true);
    expect(out.plan.durationFrames).toBe(360); expect(out.plan.scenes[1].transition.type).toBe('fade');
    expect(out.plan.audio.cues.map((c) => c.text)).toEqual(['Milo spots Pip.', 'He decides to race.', 'Pip dashes past.']);
    const assets = pictureAssets(ps), res = checkScenePlan(out.plan, { assets }); expect(res.ok, JSON.stringify(res.errors)).toBe(true);
    const lesson = planToLesson(out.plan, { assets }); expect(lesson.assets.map((a) => a.sha256).sort()).toEqual([sha('a'), sha('b')]);
  });
  it('replacing one scene\'s picture leaves the other scene\'s picture and confirmation untouched', () => {
    let ps = assignPicture(assignPicture([], 'sc-1', pic('a')), 'sc-2', pic('b')); ps = confirmPicture(confirmPicture(ps, 'sc-1', 'x'), 'sc-2', 'y');
    const before = ps.find((p) => p.scene === 'sc-2'); ps = assignPicture(ps, 'sc-1', pic('c'));
    expect(ps.find((p) => p.scene === 'sc-2')).toEqual(before); expect(ps.find((p) => p.scene === 'sc-1').sha).toBe(sha('c')); expect(ps.find((p) => p.scene === 'sc-1').confirmed).toBe(false);
  });
  it('a plan cannot reach a hash that is not this project\'s own picture', () => {
    const own = pictureAssets([pic('a')]), p = plan([], 12); p.scenes[0].objects = [{ id: 'x', type: 'image', assetId: pictureId(sha('f')), x: 0.5, y: 0.5, w: 1, h: 1 }];
    const res = checkScenePlan(p, { assets: own }); expect(res.ok).toBe(false); expect(res.errors[0].field).toBe('assetId');
  });
  it('the brief names the scene, characters and the caption area, and asks for no text or logos', () => {
    const b = pictureBrief(story, 'sc-2', { aspect: '9:16' });
    expect(b).toMatch(/scene 2 of 2/); expect(b).toMatch(/Milo: golden-brown monkey/); expect(b).toMatch(/Tall portrait/); expect(b).toMatch(/No text, logos or watermarks/);
  });
});

describe('library places and the explicit simple-drawings choice', () => {
  it('matches a place only when the story names the picture\'s whole label, preferring the most specific', async () => {
    const { ASSETS } = await import('../recipes.mjs'), { placePicture, pictureList } = await import('../sceneroute.mjs');
    expect(placePicture('country path', ASSETS)?.label).toBe('Country path');
    expect(placePicture('forest', ASSETS)?.label).toBe('Forest');
    expect(placePicture('a winter forest', ASSETS)?.label).toBe('Winter forest');
    expect(placePicture('winter', ASSETS)).toBeNull(); // partial label: never a stand-in
    expect(placePicture('school gate', ASSETS)).toBeNull();
    expect(pictureList(ASSETS, 3, 'walk along the country path')[0].label).toBe('Country path');
    expect(pictureList(ASSETS, 80, '').length).toBeGreaterThan(40); // nothing is hidden by a cap of 40
  });
  it('simple drawings lift only place and prop gaps, never a character gap', async () => {
    const { ASSETS } = await import('../recipes.mjs'), { sceneNeeds } = await import('../sceneroute.mjs');
    const story = { id: 's', revision: 1, title: 't', bible: { characters: { a: { name: 'Asha', identity: 'a girl' }, m: { name: 'Momo', identity: 'a monkey' } }, props: { r: { name: 'rocket' } }, locations: { p: { name: 'country path' }, g: { name: 'moon base' } } },
      scenes: [{ id: 'sc1', seconds: 4, purpose: 'Asha finds a rocket', location: 'p', participants: ['a'], needs: { props: ['rocket'] } }, { id: 'sc2', seconds: 4, purpose: 'at the base', location: 'g', participants: ['a'] }] };
    expect(sceneNeeds(story, { assets: ASSETS }).gaps.map((g) => g.kind).sort()).toEqual(['character', 'environment', 'prop']); // a country path is composed; a moon base and a rocket are not recognised
    const on = sceneNeeds(story, { plainPlaces: true, assets: ASSETS });
    expect(on.gaps.map((g) => g.kind)).toEqual(['character']);
  });
  it('the plan prompt documents own shapes and the person\'s choice, and names the approved place pictures', async () => {
    const { ASSETS } = await import('../recipes.mjs'), { buildPlanPrompt } = await import('../sceneroute.mjs');
    const story = { id: 's', revision: 1, title: 't', bible: { characters: {}, props: {}, locations: {} }, scenes: [{ id: 'sc1', seconds: 4, purpose: 'x', participants: [] }] };
    const p = buildPlanPrompt(story, '2.5d', { assets: ASSETS, plainPlaces: true, matches: [{ place: 'country path', assetId: 'bg-paint-15' }] });
    expect(p).toContain('Your own shapes'); expect(p).toContain('The person chose simple drawings'); expect(p).toContain('bg-paint-15');
    expect(buildPlanPrompt(story, '2.5d', { assets: ASSETS })).not.toContain('The person chose simple drawings');
  });
});
