// The one template contract. A starter and a saved template are the same record, a "composition": a goal, a look,
// a shape, and one reusable setting per scene position. Applying it writes ordinary scene fields into a project, so
// the existing recipes, compiler and player render it and an old project never changes when a starter does.
// Pure data. A composition never holds script, sources, uploaded pictures or brand files.
import { DATA_KINDS } from './data.mjs';
import { LAYER_ROLES, MOTIONS, sanitizeShape } from './project.mjs';
import { ASSETS, brandTokens, headlineFits } from './recipes.mjs';
import { findTemplate, resolveSelection } from './registry.mjs';

export const CONTRACT = 1;
const PICTURES = ['editorial-cartoon', 'painterly-storybook', 'product-showcase'];

/** Reusable scene blocks: a bounded arrangement of the slots the recipes already draw. */
const block = (label, themes, slots, patch) => Object.freeze({ label, themes, slots, patch: Object.freeze({ layout: 'auto', adjust: {}, motion: '', ...patch }) });
export const BLOCKS = Object.freeze({
  'wide-scene': block('Wide scene', PICTURES, ['midground', 'subject', 'foreground', 'headline'], {}),
  'close-up': block('Character close-up', PICTURES, ['midground', 'subject', 'headline'], { layout: 'center', adjust: { subject: { dx: 0, dy: 25, scale: 160 }, foreground: { hidden: true } } }),
  'foreground-reveal': block('Foreground reveal', PICTURES, ['midground', 'subject', 'foreground', 'headline'], { layout: 'right', adjust: { foreground: { scale: 150 } }, motion: 'reveal' }),
  'product-hero': block('Product hero', PICTURES, ['subject', 'headline'], { adjust: { subject: { scale: 122 }, foreground: { hidden: true } }, motion: 'enter' }),
  'side-by-side': block('Side by side comparison', PICTURES, ['subject', 'foreground', 'headline'], { layout: 'left', adjust: { subject: { scale: 90 }, foreground: { dx: 20, dy: -3, scale: 185 } } }),
  'title-card': block('Title or recap card', PICTURES, ['midground', 'headline'], { adjust: { subject: { hidden: true }, foreground: { hidden: true } }, motion: 'still' }),
  'worked-example': block('Whiteboard worked example', ['whiteboard'], ['headline'], {}),
  evidence: block('Evidence: chart, timeline or map', [...PICTURES, 'whiteboard'], ['data', 'headline'], {}),
});
export const blocksFor = (themeId) => Object.entries(BLOCKS).filter(([, b]) => b.themes.includes(themeId));

const s = (blockId, extra = {}) => ({ block: blockId, ...BLOCKS[blockId].patch, ...extra });
const starter = (id, title, description, templateId, themeId, shape, extra = {}) => Object.freeze({
  contract: CONTRACT, kind: 'starter', id, version: 1, title, description, templateId, themeId, aspect: '16:9', accent: null,
  shape: Object.freeze(sanitizeShape(shape)), ...extra,
});

export const STARTERS = Object.freeze([
  starter('story-cartoon', 'Cartoon story', 'Places, a character and one clear action.', 'illustrated-story', 'editorial-cartoon',
    [s('wide-scene', { motion: 'enter' }), s('close-up'), s('foreground-reveal'), s('wide-scene', { motion: 'drift' }), s('title-card')]),
  starter('story-painted', 'Painted journey', 'Painted landscapes with a slow parallax pan.', 'illustrated-story', 'painterly-storybook',
    [s('wide-scene', { motion: 'pan' }), s('wide-scene', { motion: 'drift' }), s('close-up'), s('wide-scene', { motion: 'pan' })]),
  starter('news-desk', 'News desk', 'The event, its context, your evidence and the takeaway.', 'news-explainer', 'editorial-cartoon',
    [s('wide-scene', { motion: 'enter' }), s('side-by-side'), s('evidence', { dataKind: 'timeline' }), s('title-card')]),
  starter('history-painted', 'History in pictures', 'Painted places and dated events in order.', 'history-explainer', 'painterly-storybook',
    [s('title-card'), s('wide-scene', { motion: 'pan' }), s('evidence', { dataKind: 'timeline' }), s('close-up')]),
  starter('launch-clean', 'Clean product launch', 'Problem, product up close, benefits and one next step.', 'product-launch', 'product-showcase',
    [s('wide-scene'), s('product-hero'), s('foreground-reveal'), s('product-hero')]),
  starter('launch-story', 'Product in a story', 'The same launch told with a character and places.', 'product-launch', 'editorial-cartoon',
    [s('wide-scene', { motion: 'enter' }), s('product-hero'), s('side-by-side'), s('close-up')]),
  starter('sales-clean', 'Need to next step', 'A need, your answer, an example and what to do.', 'sales-explainer', 'product-showcase',
    [s('wide-scene'), s('product-hero'), s('side-by-side'), s('wide-scene')]),
  starter('welcome-cartoon', 'Friendly welcome', 'A welcome, the steps, who to ask and a recap.', 'hr-onboarding', 'editorial-cartoon',
    [s('close-up'), s('wide-scene', { motion: 'enter' }), s('side-by-side'), s('title-card')]),
  starter('class-board', 'Whiteboard class', 'Objective, explanation, worked example and recap.', 'class-lesson', 'whiteboard',
    [s('worked-example'), s('worked-example'), s('worked-example'), s('worked-example')]),
  starter('class-illustrated', 'Illustrated class', 'The same lesson with a teacher and a classroom.', 'class-lesson', 'editorial-cartoon',
    [s('close-up'), s('wide-scene'), s('side-by-side'), s('title-card')]),
  starter('course-board', 'Course steps', 'A concept, its steps, an example and the takeaway.', 'course-explainer', 'whiteboard',
    [s('worked-example'), s('worked-example'), s('worked-example'), s('worked-example')]),
  starter('data-lesson', 'Read the evidence', 'A question, your sourced chart and what it means.', 'data-explainer', 'editorial-cartoon',
    [s('close-up'), s('evidence', { dataKind: 'line' }), s('wide-scene'), s('title-card')]),
]);

export const startersFor = (templateId) => STARTERS.filter((c) => c.templateId === templateId);

/** Scene position -> shape entry: first, last, and the middle ones in turn. */
export const shapeAt = (shape, i, n) => (shape.length === n ? shape[i] : i === 0 ? shape[0] : i === n - 1 ? shape[shape.length - 1] : shape[1 + ((i - 1) % Math.max(1, shape.length - 2))] ?? shape[0]);

const roleOf = (id) => (id === 'photo' || id === null ? 'subject' : ASSETS[id]?.role);

/** One scene with a shape entry applied. Fields the author set by hand (scene.own) are kept. */
export function applyToScene(scene, entry, { force = false } = {}) {
  if (!entry) return scene;
  const own = new Set(force ? [] : scene.own);
  const next = { ...scene, block: entry.block };
  if (!own.has('layout')) next.layout = entry.layout;
  if (!own.has('adjust')) next.adjust = entry.adjust;
  if (!own.has('cast') && entry.cast) next.cast = entry.cast;
  const picks = own.has('pictures') ? scene.layers.filter((l) => l.assetId)
    : [...scene.layers.filter((l) => l.assetId === 'photo'), ...Object.entries(entry.picks ?? {}).map(([role, assetId]) => ({ role, assetId, motion: 'none' }))];
  const motion = own.has('motion') ? scene.layers.find((l) => l.motion !== 'none')?.motion : entry.motion;
  next.layers = [...picks.map((l) => ({ ...l, motion: 'none' })), ...(motion ? [{ role: 'overlay', assetId: null, motion }] : [])];
  // An evidence slot arrives empty: facts are never part of a template.
  if (!own.has('data') && entry.dataKind) next.data = scene.data ?? { kind: entry.dataKind, title: '', unit: '', source: '', text: '', route: false };
  return next;
}

/** A layout the author picks for one scene: it replaces the arrangement, not the pictures, words or evidence. */
export function chooseBlock(scene, blockId) {
  const b = BLOCKS[blockId];
  if (!b) return { ...scene, block: '' };
  const keep = ['pictures', 'cast', ...(scene.data ? ['data'] : [])];
  const next = applyToScene({ ...scene, own: keep }, { block: blockId, ...b.patch, dataKind: blockId === 'evidence' ? 'line' : '' });
  return { ...next, own: [...new Set([...scene.own, 'layout', 'adjust', 'motion'])] };
}

/** Back to the template's own arrangement. Words, timing, evidence and uploads stay. */
export function resetVisuals(project, only = null) {
  const n = project.scenes.length;
  return project.scenes.map((scene, i) => {
    if (only !== null && scene.id !== only) return scene;
    const plain = { ...scene, block: '', own: [], layout: 'auto', adjust: {}, cast: { pose: 'stand', expression: 'neutral' }, layers: scene.layers.filter((l) => l.assetId === 'photo') };
    return project.shape.length ? applyToScene(plain, shapeAt(project.shape, i, n)) : plain;
  });
}

export const applyShape = (project, scenes) => (project.shape.length ? scenes.map((scene, i) => applyToScene(scene, shapeAt(project.shape, i, scenes.length))) : scenes);

/** Choose a composition for a project. Script, sources and hand-made scene choices stay. */
export function applyComposition(project, composition) {
  const shape = sanitizeShape(composition.shape);
  const next = {
    templateId: composition.templateId, themeId: composition.themeId, shape,
    templateRef: { id: composition.id, version: composition.version, title: composition.title },
    overrides: composition.accent ? { accent: composition.accent } : {},
  };
  return { ...next, scenes: applyShape({ ...project, ...next }, project.scenes) };
}

/** What a finished project can share: its look and arrangement, never its words, facts or private pictures. */
export function compositionFromProject(project, { id, title, description = '', version = 1 }) {
  const shape = sanitizeShape(project.scenes.map((scene) => ({
    block: scene.block, layout: scene.layout, adjust: scene.adjust, cast: scene.cast,
    motion: scene.layers.find((l) => l.motion !== 'none')?.motion ?? '',
    picks: Object.fromEntries(scene.layers.filter((l) => l.assetId && l.assetId !== 'photo' && ASSETS[l.assetId]).map((l) => [ASSETS[l.assetId].role, l.assetId])),
    dataKind: scene.data?.kind ?? '',
  })));
  return { contract: CONTRACT, kind: 'saved', id, version, title: title.slice(0, 80), description: description.slice(0, 200), templateId: project.templateId, themeId: project.themeId, aspect: project.aspect, accent: project.overrides.accent ?? null, shape };
}

/** The single compatibility check used by the picker, saved templates and import. Never substitutes silently. */
export function resolveComposition(composition, { aspect } = {}) {
  const diagnostics = [];
  const say = (text, scene = null) => diagnostics.push(scene === null ? text : `Scene ${scene + 1}: ${text}`);
  if (composition?.contract !== CONTRACT) return { ok: false, diagnostics: ['This template was made by a version of Vession this one cannot read.'] };
  const template = findTemplate(composition.templateId);
  if (!template) return { ok: false, diagnostics: [`The goal “${String(composition.templateId).slice(0, 40)}” is not installed.`] };
  const selection = resolveSelection({ templateId: template.id, themeId: composition.themeId, aspect: aspect ?? composition.aspect });
  if (!selection.ok) return { ok: false, diagnostics: selection.diagnostics };
  const requiredInputs = ['script'];
  const assets = new Set();
  (composition.shape ?? []).forEach((entry, i) => {
    const b = BLOCKS[entry.block];
    if (entry.block && !b) say(`the layout “${entry.block}” is not installed.`, i);
    else if (b && !b.themes.includes(selection.theme.id)) say(`“${b.label}” does not work with the ${selection.theme.displayName} look.`, i);
    if (entry.motion && !MOTIONS.includes(entry.motion)) say('unsupported movement.', i);
    if (entry.dataKind && !DATA_KINDS[entry.dataKind]) say('unsupported kind of evidence.', i);
    else if (entry.dataKind) requiredInputs.push(`Scene ${i + 1}: rows and a source for the ${DATA_KINDS[entry.dataKind].label.toLowerCase()}`);
    for (const [role, id] of Object.entries(entry.picks ?? {})) {
      if (!LAYER_ROLES.includes(role) || !Object.hasOwn(ASSETS, id) || ASSETS[id].role !== role) say(`the picture “${String(id).slice(0, 40)}” is not installed.`, i);
      else assets.add(id);
    }
  });
  return { ok: diagnostics.length === 0, diagnostics, requiredInputs, assets: [...assets], template, theme: selection.theme, format: selection.format };
}

/** Warnings tied to a scene, for the current shape of the video. */
export function layoutProblems(project) {
  const out = [];
  project.scenes.forEach((scene, i) => {
    const b = BLOCKS[scene.block];
    if (b && !b.themes.includes(project.themeId)) out.push(`Scene ${i + 1}: “${b.label}” has no effect with this look. Choose another layout.`);
    if (!headlineFits(scene.onScreenText, project.aspect, project.themeId, Boolean(scene.data))) out.push(`Scene ${i + 1}: the words on screen are cut off in ${project.aspect}. Shorten them.`);
    if (project.themeId !== 'product-showcase' && scene.layers.some((l) => roleOf(l.assetId) === 'subject' && l.assetId === 'photo' && scene.adjust.subject?.hidden)) out.push(`Scene ${i + 1}: your picture is hidden by this layout.`);
  });
  if (project.brand && !brandTokens(project).applied) out.push('This look keeps its own colours; the channel kit adds only its logo.');
  if (project.brand?.cta && project.themeId !== 'product-showcase') out.push('The kit’s call to action is drawn only by the clean product showcase look.');
  return out;
}

/** Operations, object kinds and picture types the compiled source really uses. */
export function closureOf(lesson) {
  const ops = new Set(); const kinds = new Set();
  for (const scene of lesson.scenes) for (const e of scene.events) { ops.add(e.op); if (e.kind) kinds.add(e.kind); }
  return { ops: [...ops].sort(), kinds: [...kinds].sort(), mimes: [...new Set((lesson.assets ?? []).map((a) => a.mime))].sort() };
}
