// Creator 01: the project record, local drafts, scene plan, reply check and visual recipes.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { createDraftStore } from '../../site/drafts.mjs';
import { SAMPLE_POPULATION, parseData } from '../../site/data.mjs';
import { LAND } from '../../site/land.mjs';
import { LIBRARY } from '../../site/library.mjs';
import { PROJECT_LIMITS, newProject, reblock, sanitizeProject, splitScript } from '../../site/project.mjs';
import { ASSETS, buildLesson } from '../../site/recipes.mjs';
import { LOOKS, TEMPLATES, isCompatible, looksFor, resolveSelection, validateRegistry } from '../../site/registry.mjs';
import { buildScenePrompt, checkSceneReply, editScene, planStoryboard, syncScenes } from '../../site/storyboard.mjs';

const SCRIPT = 'A student walks to the library. They put a bag down. Today 2 × 3 makes 6.\nThe book is 1/2 read.';
const make = (templateId = 'illustrated-story', script = SCRIPT, extra = {}) => {
  const base = sanitizeProject({ id: 'p1', templateId, script, blocks: reblock(script), ...extra });
  return sanitizeProject({ ...base, scenes: planStoryboard(base) });
};
const covered = (p) => p.scenes.flatMap((s) => s.blockIds);
const memoryStorage = (start = {}) => { const map = new Map(Object.entries(start)); return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }; };

describe('catalog', () => {
  it('is consistent and offers new looks without naming them in a template', () => {
    expect(validateRegistry()).toEqual([]);
    for (const t of TEMPLATES) expect(looksFor(t.id).length).toBe(LOOKS.length);
    expect(isCompatible(TEMPLATES[0], { ...LOOKS[0], id: 'new-look', purposeIds: ['education'] })).toBe(false);
    expect(resolveSelection({ templateId: 'class-lesson', themeId: 'nope' }).ok).toBe(false);
    expect(resolveSelection({ templateId: 'class-lesson', overrides: { accent: 'url(x)' } }).tokens.accent).toBe('#000000');
  });
});

describe('project and drafts', () => {
  it('keeps the script exactly and block ids across edits', () => {
    expect(splitScript(SCRIPT).map((b) => b.text).join('')).toBe(SCRIPT);
    const first = reblock('One. Two.');
    expect(reblock('Zero. One. Two.', first).map((b) => b.id).slice(1)).toEqual(first.map((b) => b.id));
    expect(sanitizeProject({ templateId: 'class-lesson', script: 'x'.repeat(PROJECT_LIMITS.script + 5) }).script).toHaveLength(PROJECT_LIMITS.script);
    expect(sanitizeProject({ templateId: 'unknown' })).toBeNull();
  });
  it('saves, duplicates, deletes and sets unreadable data aside', () => {
    const storage = memoryStorage();
    const store = createDraftStore(storage);
    const project = make();
    expect(store.save(project)).toBe('');
    expect(store.get('p1').script).toBe(SCRIPT);
    expect(store.duplicate('p1').id).not.toBe('p1');
    store.remove('p1');
    expect(store.get('p1')).toBeNull();
    const broken = memoryStorage({ 'vession.create.projects.v1': '{oops' });
    expect(createDraftStore(broken).list()).toEqual([]);
    expect(broken.map.get('vession.create.projects.v1.unreadable')).toBe('{oops');
    expect(createDraftStore({ getItem: () => null, setItem: () => { throw new Error('full'); } }).save(newProject('class-lesson', 'p2'))).toMatch(/did not allow/);
  });
});

describe('scene plan', () => {
  it('covers every block once through scene edits', () => {
    let project = make();
    expect(covered(project)).toEqual(project.blocks.map((b) => b.id));
    for (const [action, index] of [['down', 0], ['duplicate', 1], ['merge', 0], ['split', 0], ['delete', 2]]) {
      project = sanitizeProject({ ...project, ...editScene(project, action, index) });
      expect(covered(project)).toEqual(project.blocks.map((b) => b.id));
      expect(project.blocks.map((b) => b.text).join('')).toBe(project.script);
    }
  });
  it('refreshes only the headlines the author has not written', () => {
    const project = make();
    const blocks = project.blocks.map((b, i) => (i < 2 ? { ...b, text: `Changed ${i}. ` } : b));
    const scenes = project.scenes.map((s, i) => (i === 1 ? { ...s, onScreenText: 'Mine', autoText: false } : s));
    const next = syncScenes(sanitizeProject({ ...project, scenes, blocks, script: blocks.map((b) => b.text).join('') }));
    expect(next[0].onScreenText).toBe('Changed 0');
    expect(next[1].onScreenText).toBe('Mine');
  });
  it('accepts a good reply and refuses stale, invented or unknown content', () => {
    const project = make();
    const reply = (scene, extra = {}) => JSON.stringify({ version: 1, projectId: project.id, revision: project.revision, scenes: [{ id: 'sc1', onScreenText: 'A walk', visualNote: '', recipeId: 'hook', assetId: 'prop-bag', durationMs: 4000, ...scene }], ...extra });
    expect(buildScenePrompt(project)).toContain('sc1');
    const good = checkSceneReply(project, reply({}));
    expect(good.ok).toBe(true);
    expect(good.scenes[0].layers[0].assetId).toBe('prop-bag');
    expect(good.scenes[1]).toEqual(project.scenes[1]);
    for (const bad of [reply({ onScreenText: '500 books' }), reply({ assetId: 'x' }), reply({ onScreenText: 'see http://x.y' }), reply({}, { revision: 99 }), 'not json']) {
      expect(checkSceneReply(project, bad).ok).toBe(false);
    }
  });
});

describe('recipes', () => {
  it('compiles every look in both shapes through the ordinary compiler', () => {
    for (const look of LOOKS) {
      for (const aspect of ['16:9', '9:16']) {
        const project = make('illustrated-story', SCRIPT, { themeId: look.id, aspect });
        const result = compile(JSON.stringify(buildLesson(project)));
        expect(result.diagnostics ?? [], `${look.id} ${aspect}`).toEqual([]);
        expect(result.bytes?.length).toBeGreaterThan(0);
      }
    }
  });
  it('compiles every picture', () => {
    for (const [id, asset] of Object.entries(ASSETS)) {
      const project = make();
      const scenes = project.scenes.map((s) => ({ ...s, layers: [{ role: asset.role, assetId: id, motion: 'none' }] }));
      expect(compile(JSON.stringify(buildLesson(sanitizeProject({ ...project, scenes })))).bytes?.length, id).toBeGreaterThan(0);
    }
  });
});

describe('library pictures and evidence', () => {
  const art = (p) => new URL(`../../site/art/${p}`, import.meta.url);
  it('ships every library picture under its own digest', () => {
    for (const a of Object.values(LIBRARY)) {
      const bytes = readFileSync(art(a.sha));
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(a.sha);
      expect(bytes.length).toBe(a.bytes);
    }
  });
  it('compiles a painterly video with chart and map, crediting the art and reporting bad rows', () => {
    const base = make('illustrated-story', 'A walk over the hills. Then the numbers.', { themeId: 'painterly-storybook' });
    const scenes = base.scenes.map((s, i) => (i ? { ...s, data: { ...SAMPLE_POPULATION } } : s));
    const lesson = buildLesson(sanitizeProject({ ...base, scenes }), { land: LAND });
    expect(lesson.assets.length).toBeGreaterThan(0);
    expect(JSON.stringify(lesson)).toContain('CC BY 4.0');
    expect(compile(JSON.stringify(lesson)).diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(parseData({ kind: 'bar', source: 's', text: 'a, -1\nb, x' }).errors).toHaveLength(2);
    expect(parseData({ kind: 'map', source: '', text: 'x, 200, 0' }).errors.length).toBeGreaterThan(1);
  });
});
