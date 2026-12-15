// V03: composition replaces the fixed presets; one generic attachment; one-scene correction; the lever numbers are computed.
import { describe, expect, it } from 'vitest';
import { checkScenePlan, planToLesson } from '../scenes.mjs';
import { valueAt } from '../motion.mjs';
import { buildPlanPrompt, buildSceneFixPrompt, checkPlanReply, checkSceneFixReply, sceneDigest, sceneHints, sceneNeeds } from '../sceneroute.mjs';
import { expandPlan } from '../expand.mjs';
import { placeParts, propPart } from '../place.mjs';

const R = (id, recipeId, params) => ({ id, recipeId, params });
const plan = (mode, scenes, frames = 180) => ({ id: 'p', title: 'T', revision: 1, mode, aspect: '16:9', fps: 30, durationFrames: frames, audio: { mode: 'none' }, scenes });
const fair = (extra = {}) => ({ id: 's1', start: 0, end: 180, recipes: [R('land', 'landscape', {}), R('h1', 'building', { x: 0.2, base: 0.63, height: 0.3, depth: 0.23 }), R('rd', 'road', { x: 0.5, base: 1, height: 0.45, nearWidth: 0.75, depth: 0.4 }),
  R('st1', 'stall', { x: 0.22, base: 0.72, height: 0.34, depth: 0.5, goods: 'balloons' }), R('st2', 'stall', { x: 0.8, base: 0.71, height: 0.3, depth: 0.52, goods: 'fruit' }), R('fnt', 'fountain', { x: 0.5, base: 0.62, height: 0.2, depth: 0.45 }),
  R('bal', 'balloon', { x: 0.64, base: 0.5, height: 0.15, depth: 0.67, color: '#D62828' }), R('fol', 'foliage', { x: 0.04, base: 1, height: 0.25, depth: 0.9 })], objects: [], ...extra });

describe('composed scenes (no fixed preset)', () => {
  it('a village fair is built from independent pieces in flat 2D and in layered 2.5D, with true depth', () => {
    for (const mode of ['2d', '2.5d']) {
      const r = checkScenePlan(plan(mode, [mode === '2d' ? fair() : fair({ camera: { zoom: [{ frame: 0, value: 1 }, { frame: 179, value: 1.06 }] } })]), {});
      expect(r.errors ?? []).toEqual([]); expect(r.ok).toBe(true);
    }
    const ex = expandPlan(plan('2.5d', [fair()]), {}); expect(ex.ok).toBe(true);
    const depths = new Set(ex.plan.scenes[0].objects.map((o) => Math.round((o.depth ?? 0) * 10) / 10)); expect(depths.size).toBeGreaterThan(5); // real separate planes
    expect(new Set(ex.plan.scenes[0].objects.map((o) => o.id.split('-')[0])).size).toBeGreaterThanOrEqual(8); // at least 8 distinct components
    expect(planToLesson(plan('2d', [fair()]), {}).scenes[0].durationTicks).toBe(60);
  });
  it('refuses a balloon without a colour and unknown parameters (nothing is assumed or ignored)', () => {
    expect(checkScenePlan(plan('2d', [{ id: 's1', start: 0, end: 90, recipes: [R('b', 'balloon', { x: 0.5, base: 0.5, height: 0.2 })] }]), {}).ok).toBe(false);
    expect(checkScenePlan(plan('2d', [{ id: 's1', start: 0, end: 90, recipes: [R('b', 'tree', { x: 0.5, base: 0.8, height: 0.3, bark: 'x' })] }]), {}).ok).toBe(false);
  });
});

describe('what a story needs is read by meaning', () => {
  const story = (extra = {}) => ({ id: 's', revision: 1, title: 'Pip', bible: { characters: { pip: { name: 'Pip', identity: 'a small white dog with black ears' } }, props: { b: { name: 'red balloon' } }, locations: { v: { name: 'Village fair lane', description: 'a road past a balloon stall, a fruit stall and a fountain square' } } },
    scenes: [{ id: 'sc1', seconds: 6, purpose: 'Pip arrives at the fair', location: 'v', participants: ['pip'], needs: { props: ['red balloon'] } }], ...extra });
  it('the village, road, stalls, fountain and balloon are composable; only the missing dog picture remains, never a person', () => {
    const n = sceneNeeds(story(), { assets: {} });
    expect(n.gaps.map((g) => g.kind)).toEqual(['character']);
    expect(n.gaps[0]).toMatchObject({ need: 'Pip (dog)', scenes: ['sc1'] });
    expect(n.composed.find((c) => c.place === 'Village fair lane').parts).toEqual(expect.arrayContaining(['landscape', 'building', 'road', 'stall', 'fountain']));
    expect(n.composed.some((c) => c.prop && c.parts[0] === 'balloon')).toBe(true);
    expect(n.cast.length).toBe(0);
  });
  it('an approved dog picture covers the dog; a cat or a person picture never does', () => {
    const own = (subtype) => ({ a: { sha: 'a'.repeat(64), bytes: 10, mime: 'image/png', w: 100, h: 80, label: `${subtype} - standing`, credit: 'c', kind: 'object', subtype } });
    expect(sceneNeeds(story(), { assets: own('dog') }).gaps).toEqual([]);
    expect(sceneNeeds(story(), { assets: own('cat') }).gaps.map((g) => g.kind)).toEqual(['character']);
    const hints = sceneHints(story(), sceneNeeds(story(), { assets: own('dog') }));
    expect(hints[0].cast[0]).toMatchObject({ name: 'Pip', kind: 'dog', image: 'a' });
  });
  it('an unrecognised place stays visible and is never guessed; an action needs the explicit picture choice', () => {
    expect(placeParts('Moon laboratory')).toBeNull(); expect(propPart('rocket')).toBeNull(); expect(propPart('Notebook')).toEqual({ kind: 'rig' });
    const s = story({ scenes: [{ id: 'sc1', seconds: 6, purpose: 'Pip eats an apple', location: 'v', participants: ['pip'], needs: { actions: ['eat'] } }] });
    const own = { a: { sha: 'a'.repeat(64), bytes: 10, mime: 'image/png', w: 100, h: 80, label: 'dog', credit: 'c', kind: 'object', subtype: 'dog' } };
    expect(sceneNeeds(s, { assets: own }).gaps.map((g) => g.kind)).toEqual(['action']);
    const on = sceneNeeds(s, { assets: own, stills: true }); expect(on.gaps).toEqual([]); expect(on.notes[0]).toMatch(/not continuous animation/);
  });
});

describe('generic attachment', () => {
  const holder = (extra = {}) => ({ id: 'h', type: 'rect', x: 0.2, y: 0.5, w: 0.06, h: 0.12, fill: '#336699', depth: 0.6, ...extra });
  const sc = (objects, tracks, recipes) => ({ id: 's1', start: 0, end: 120, objects, tracks, ...(recipes ? { recipes } : {}) });
  const move = [{ target: 'h', property: 'x', interpolation: 'linear', keys: [{ frame: 0, value: 0.2 }, { frame: 119, value: 0.6 }] }];
  it('a kite string follows a moving parent between explicit frames, then stays where it was released', () => {
    const k = R('kt', 'kite', { x: 0.2, base: 0.3, height: 0.2, depth: 0.6, color: '#E74C3C', attach: { to: 'h', anchor: 'top', from: 20, until: 80 } });
    const out = expandPlan(plan('2d', [sc([holder()], move, [k])], 120), {}); expect(out.errors ?? []).toEqual([]);
    const s = out.plan.scenes[0], body = s.tracks.find((t) => t.target === 'kt-body' && t.property === 'x');
    expect(body).toBeTruthy();
    const dx = valueAt(body, 80) - valueAt(body, 20), parentDx = valueAt(move[0], 80) - valueAt(move[0], 20);
    expect(dx).toBeCloseTo(parentDx, 6); // same movement as the parent
    expect(valueAt(body, 119)).toBeCloseTo(valueAt(body, 80), 9); // released: holds its place
    expect(s.objects.every((o) => o.attach === undefined)).toBe(true);
  });
  it('refuses a missing parent, a cycle, an undeclared picture anchor and a parent that scales', () => {
    const refuse = (objects, tracks, recipes, re) => { const r = checkScenePlan(plan('2d', [sc(objects, tracks, recipes)], 120), {}); expect(r.ok).toBe(false); expect(JSON.stringify(r.errors)).toMatch(re); };
    refuse([], [], [R('kt', 'kite', { x: 0.5, base: 0.3, height: 0.2, color: '#E74C3C', attach: { to: 'nobody', anchor: 'top' } })], /same scene/);
    refuse([holder({ attach: { to: 'g', anchor: 'top' } }), { ...holder({ id: 'g', attach: { to: 'h', anchor: 'top' } }) }], [], undefined, /loop|cycle|acyclic/);
    refuse([{ id: 'dog', type: 'image', assetId: 'a', x: 0.3, y: 0.6, w: 0.2, h: 0.15 }, holder({ id: 'hh', attach: { to: 'dog', anchor: 'mouth' } })], [], undefined, /declare|mouth|assetId|picture/);
    refuse([holder()], [{ target: 'h', property: 'scale', interpolation: 'linear', keys: [{ frame: 0, value: 1 }, { frame: 99, value: 2 }] }], [R('kt', 'kite', { x: 0.2, base: 0.3, height: 0.2, color: '#E74C3C', attach: { to: 'h', anchor: 'top' } })], /only moves|scale/);
  });
});

describe('one scene at a time', () => {
  const story = { id: 'st', revision: 3, title: 'T', scenes: [{ id: 'a', seconds: 2, purpose: 'one' }, { id: 'b', seconds: 2, purpose: 'two' }] };
  const base = plan('2d', [{ id: 'a', start: 0, end: 60, recipes: [R('l', 'landscape', {})] }, { id: 'b', start: 60, end: 120, recipes: [R('l', 'landscape', { palette: 'evening' })] }], 120);
  const reply = (scene, extra = {}) => JSON.stringify({ version: 1, storyId: 'st', revision: 3, plan: { ...base, scenes: [scene], ...extra } });
  it('replaces only the chosen scene; every other scene is unchanged byte for byte', () => {
    const next = { id: 'b', start: 60, end: 120, recipes: [R('l', 'landscape', { palette: 'overcast' }), R('t', 'tree', { x: 0.5, base: 0.8, height: 0.3 })] };
    const r = checkSceneFixReply(story, base, 'b', reply(next), { assets: {} });
    expect(r.ok).toBe(true); expect(r.changed).toEqual(['b']); expect(r.unchanged).toBe(1);
    expect(sceneDigest(r.plan.scenes[0])).toBe(sceneDigest(base.scenes[0]));
  });
  it('refuses another scene id, shifted frames, a stale story and a prompt for a missing scene', () => {
    expect(checkSceneFixReply(story, base, 'b', reply({ id: 'a', start: 0, end: 60, recipes: [] }), {}).ok).toBe(false);
    expect(checkSceneFixReply(story, base, 'b', reply({ id: 'b', start: 60, end: 90, recipes: [R('l', 'landscape', {})] }), {}).ok).toBe(false);
    expect(checkSceneFixReply({ ...story, revision: 4 }, base, 'b', reply({ id: 'b', start: 60, end: 120, recipes: [] }), {}).ok).toBe(false);
    expect(buildSceneFixPrompt(story, base, 'zzz', 'object', '', {})).toBe('');
    expect(buildSceneFixPrompt(story, base, 'b', 'object', 'the tree is the wrong size', {})).toMatch(/ONLY the corrected scene "b"/);
  });
});

describe('lever recipe', () => {
  it('computes both moments from the four numbers: 2 N at 3 m and 6 N at 1 m are 6 N·m each, so it balances', () => {
    const ex = expandPlan(plan('2d', [{ id: 's1', start: 0, end: 120, recipes: [R('lv', 'lever', { effort: 2, effortArm: 3, load: 6, loadArm: 1 })] }], 120), {});
    expect(ex.ok).toBe(true); expect(ex.plan.recipeFacts['s1/lv']).toMatchObject({ effortMoment: 6, loadMoment: 6, balanced: true, mechanicalAdvantage: 3 });
    const off = expandPlan(plan('2d', [{ id: 's1', start: 0, end: 120, recipes: [R('lv', 'lever', { effort: 2, effortArm: 2, load: 6, loadArm: 1 })] }], 120), {});
    expect(off.plan.recipeFacts['s1/lv']).toMatchObject({ effortMoment: 4, loadMoment: 6, balanced: false });
  });
});

describe('enter and leave, lever stages, and the shape of the video', () => {
  it('`show` makes a component appear and disappear on stated frames and refuses frames outside the scene', () => {
    const ok = expandPlan(plan('2d', [{ id: 's1', start: 0, end: 120, recipes: [R('kt', 'kite', { x: 0.5, base: 0.4, height: 0.2, color: '#E74C3C', show: { from: 30, until: 90 } })] }], 120), {});
    expect(ok.ok).toBe(true); const vis = ok.plan.scenes[0].tracks.find((t) => t.target === 'kt-body' && t.property === 'visible');
    expect(vis.keys).toEqual([{ frame: 0, value: false }, { frame: 30, value: true }, { frame: 90, value: false }]);
    expect(expandPlan(plan('2d', [{ id: 's1', start: 0, end: 120, recipes: [R('kt', 'kite', { x: 0.5, base: 0.4, height: 0.2, color: '#E74C3C', show: { from: 30, until: 200 } })] }], 120), {}).ok).toBe(false);
  });
  it('lever stages teach one part at a time and never tilt the beam before the load is shown', () => {
    const at = (stage) => expandPlan(plan('2d', [{ id: 's1', start: 0, end: 120, recipes: [R('lv', 'lever', { effort: 2, effortArm: 2, load: 6, loadArm: 1, stage })] }], 120), {});
    const ids = (r) => r.plan.scenes[0].objects.map((o) => o.id);
    expect(ids(at('setup'))).not.toContain('lv-block'); expect(ids(at('effort'))).toContain('lv-ea'); expect(ids(at('effort'))).not.toContain('lv-la'); expect(ids(at('load'))).toContain('lv-la');
    expect(at('effort').plan.scenes[0].tracks.some((t) => t.target === 'lv-beam' && t.property === 'rotation')).toBe(false);
    expect(at('load').plan.scenes[0].tracks.some((t) => t.target === 'lv-beam' && t.property === 'rotation')).toBe(true); // 4 N·m against 6 N·m is really unbalanced
    expect(at('nonsense').ok).toBe(false);
  });
  it('a tall plan is asked for and checked as 9:16; a wide reply is refused for it', () => {
    const story = { id: 'st', revision: 1, title: 'T', scenes: [{ id: 'sc-1', seconds: 2, purpose: 'one' }] };
    expect(buildPlanPrompt(story, '2d', { aspect: '9:16' })).toMatch(/plan\.aspect is "9:16"/);
    const reply = (aspect) => JSON.stringify({ version: 1, storyId: 'st', revision: 1, plan: { id: 'plan', title: 'T', revision: 1, mode: '2d', aspect, fps: 30, durationFrames: 60, audio: { mode: 'none' }, scenes: [{ id: 'sc-1', start: 0, end: 60, recipes: [R('l', 'landscape', {})], objects: [] }] } });
    expect(checkPlanReply(story, '2d', reply('9:16'), { aspect: '9:16' }).ok).toBe(true);
    expect(checkPlanReply(story, '2d', reply('16:9'), { aspect: '9:16' }).ok).toBe(false);
  });
});
