// Creator 03: template compatibility, applying a template, the shared file's import rules, and headline fitting.
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { SHARE_LIMITS, exportTemplate, importTemplate } from '../../site/kits.mjs';
import { reblock, sanitizeProject } from '../../site/project.mjs';
import { buildLesson, fitHeadline, headlineFit } from '../../site/recipes.mjs';
import { planStoryboard, suggestHeadline } from '../../site/storyboard.mjs';
import { STARTERS, applyComposition, compositionFromProject, resolveComposition } from '../../site/templates.mjs';

const SCRIPT = 'A gardener opened the gate. The path was quiet. A letter waited. She read it twice.';
const planned = (composition, extra = {}) => {
  const base = sanitizeProject({ id: 'p1', templateId: composition.templateId, script: SCRIPT, blocks: reblock(SCRIPT), ...extra });
  const chosen = sanitizeProject({ ...base, ...applyComposition(base, composition) });
  return sanitizeProject({ ...chosen, scenes: planStoryboard(chosen) });
};
const story = STARTERS.find((s) => s.id === 'story-painted');

describe('template compatibility', () => {
  it('accepts and compiles every starter in both shapes', () => {
    for (const starter of STARTERS) {
      expect(resolveComposition(starter)).toMatchObject({ ok: true, diagnostics: [] });
      for (const aspect of ['16:9', '9:16']) {
        const project = planned(starter, { aspect });
        // An evidence slot is empty until the author supplies rows and a source.
        const result = compile(JSON.stringify(buildLesson(project)));
        expect(result.bytes?.length, `${starter.id} ${aspect}`).toBeGreaterThan(0);
      }
    }
  });
  it('names what is wrong instead of substituting', () => {
    expect(resolveComposition({ ...story, themeId: 'whiteboard' }).diagnostics.join(' ')).toMatch(/does not work with the Whiteboard/);
    expect(resolveComposition({ ...story, shape: [{ block: 'wide-scene', picks: { subject: 'nobody' } }] }).ok).toBe(false);
    expect(resolveComposition({ ...story, contract: 2 }).ok).toBe(false);
    expect(resolveComposition({ ...story, aspect: '1:1' }).ok).toBe(false);
  });
  it('keeps the script and hand-made choices, and carries no words or uploads', () => {
    const project = planned(story);
    const scenes = project.scenes.map((s, i) => (i ? s : { ...s, layout: 'left', own: ['layout'] }));
    const next = sanitizeProject({ ...project, ...applyComposition({ ...project, scenes }, STARTERS[0]) });
    expect(next.script).toBe(SCRIPT);
    expect(next.scenes[0].layout).toBe('left');
    expect(JSON.stringify(compositionFromProject(next, { id: 't1', title: 'Walk' }))).not.toMatch(/gardener|letter|sc1|b1/);
  });
});

describe('shared template file', () => {
  const file = async () => (await exportTemplate(compositionFromProject(planned(story), { id: 't1', title: 'Walk' }))).text;
  it('imports what it exported, and keeps an existing record', async () => {
    const text = await file();
    const first = await importTemplate(text);
    expect(first).toMatchObject({ ok: true, already: false });
    expect(await importTemplate(text, [first.record])).toMatchObject({ already: true });
    expect((await importTemplate(text, [{ ...first.record, digest: 'other' }])).record.id).not.toBe(first.record.id);
  });
  it('refuses changed, unknown, hostile and oversized files', async () => {
    const good = JSON.parse(await file());
    const refused = async (change) => { const copy = JSON.parse(JSON.stringify(good)); change(copy); expect((await importTemplate(JSON.stringify(copy))).ok).toBe(false); };
    await refused((f) => { f.template.title = 'Changed after export'; });
    await refused((f) => { f.extra = 1; });
    await refused((f) => { f.template.script = 'a story'; });
    await refused((f) => { f.formatVersion = 2; });
    await refused((f) => { f.template.title = 'https://example.invalid'; });
    await refused((f) => { f.template.title = '<img>'; });
    await refused((f) => { f.template.shape[0].picks.subject = '../x'; });
    expect((await importTemplate('{"__proto__":{"a":1}}')).ok).toBe(false);
    expect((await importTemplate('x'.repeat(SHARE_LIMITS.bytes + 1))).ok).toBe(false);
  });
});

describe('long headlines', () => {
  const long = 'A made-up postman crossed the cold hills at dawn with one last parcel in a worn canvas bag on his shoulder';
  it('wraps, then shrinks, and shows every word', () => {
    for (const [w, h] of [[1280, 720], [720, 1280]]) {
      const fit = fitHeadline(long, w, h, 'painterly-storybook');
      expect(fit.cut).toBe(false);
      expect(fit.lines.join(' ')).toBe(long);
    }
    expect(fitHeadline('Short one', 1280, 720, 'editorial-cartoon')).toMatchObject({ size: 54, cut: false });
    expect(headlineFit('word '.repeat(60).trim(), '16:9', 'editorial-cartoon').cut).toBe(true);
  });
  it('suggests only lines that keep numbers, names and negations', () => {
    const any = (t) => t.length < 60;
    // Cutting to the first clause would drop "one", so nothing is offered.
    expect(suggestHeadline(long, any)).toBeNull();
    expect(suggestHeadline('Sales grew in the first quarter, but only 12 of 40 shops in Pune did not report any growth', any)).toBeNull();
    expect(suggestHeadline('Check the axis before you judge a change, because short axes exaggerate small steps', any).text).toBe('Check the axis before you judge a change');
  });
});
