// Pure guided-creation logic: draft -> starter outline -> checks -> authoring brief. No DOM, no network, no storage.
// Everything typed by a visitor or pasted from an AI is untrusted text; it is only ever put into plain-text fields.
import { AUDIENCES, DURATIONS, FAMILIES, LANGUAGES, MAX_PROMPT_MINUTES, MIN_PROMPT_MINUTES, NARRATIONS, OUTPUTS, THEMES, audienceById, findCategory, findUse } from './registry.mjs';

export const LIMITS = Object.freeze({ title: 120, goal: 600, point: 200, points: 12, source: 60_000, answer: 1500, sections: 14, sectionTitle: 120, note: 300 });
export const SOURCE_FILE_TYPES = Object.freeze(['.txt', '.md', '.csv']);
export const SOURCE_FILE_MAX_BYTES = 200_000;

/* eslint-disable-next-line no-control-regex */
const clip = (v, n) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
const line = (v, n) => clip(v, n).replace(/\s+/g, ' ');
const pick = (list, id, fallback) => (list.some((x) => x.id === id) ? id : fallback);

/** A fresh draft for a use case, prefilled from its preset. Never includes private data. */
export function newDraft(catId, useId) {
  const category = findCategory(catId); const use = findUse(catId, useId);
  if (!category || !use) return null;
  return {
    category: catId, useCase: useId, title: use.defaultTitle ?? '', goal: '', points: [''], source: '', refs: '', answers: {},
    audience: use.audience ?? 'general', minutes: use.minutes ?? 2, theme: use.theme ?? 'AUTO',
    output: use.output ?? 'lesson', narration: 'none', locale: 'en-IN', outline: null, outlineEdited: false,
  };
}

/** Clamp every field to the registry and limits. Unknown ids fall back to preset defaults; text is trimmed and capped. */
export function sanitizeDraft(input) {
  const d = input && typeof input === 'object' ? input : {};
  const base = newDraft(d.category, d.useCase);
  if (!base) return null;
  const points = (Array.isArray(d.points) ? d.points : []).map((p) => line(p, LIMITS.point)).slice(0, LIMITS.points);
  const family = FAMILIES[findUse(base.category, base.useCase).family];
  const answers = {};
  for (const q of family.questions) if (d.answers && d.answers[q.id] !== undefined) answers[q.id] = clip(d.answers[q.id], LIMITS.answer);
  const draft = {
    ...base, title: line(d.title ?? base.title, LIMITS.title), goal: clip(d.goal, LIMITS.goal), points: points.length ? points : [''],
    source: clip(d.source, LIMITS.source), refs: clip(d.refs, 1000), answers,
    audience: pick(AUDIENCES, d.audience, base.audience), minutes: DURATIONS.some((x) => x.id === Number(d.minutes)) ? Number(d.minutes) : base.minutes,
    theme: pick(THEMES, d.theme, base.theme), output: pick(OUTPUTS, d.output, base.output),
    narration: pick(NARRATIONS, d.narration, 'none'), locale: pick(LANGUAGES, d.locale, 'en-IN'), outlineEdited: d.outlineEdited === true,
  };
  draft.outline = Array.isArray(d.outline) ? sanitizeOutline(d.outline) : null;
  return draft;
}

export function sanitizeOutline(list) {
  return list.slice(0, LIMITS.sections).map((s, i) => ({
    id: line(s?.id, 30) || `s${i + 1}`, title: line(s?.title, LIMITS.sectionTitle), seconds: Math.max(5, Math.min(900, Math.round(Number(s?.seconds) || 30))),
    points: (Array.isArray(s?.points) ? s.points : []).map((p) => line(p, LIMITS.point)).filter(Boolean).slice(0, 6),
    visual: line(s?.visual, LIMITS.note), narration: line(s?.narration, LIMITS.note), interaction: line(s?.interaction, LIMITS.note),
  }));
}

export const filledPoints = (draft) => draft.points.map((p) => p.trim()).filter(Boolean);

/** Step-level problems that block moving on. Empty array = fine. */
export function stepErrors(draft, step) {
  const errs = [];
  const use = findUse(draft.category, draft.useCase); const fam = FAMILIES[use.family];
  if (step >= 1) {
    if (!draft.title.trim()) errs.push('Give your project a title.');
    if (filledPoints(draft).length === 0 && !draft.goal.trim()) errs.push('Add a goal or at least one main point.');
    if (fam.needsSource && !draft.source.trim()) errs.push(use.family === 'news' ? 'News explainers need your evidence: paste the supplied facts or article text, or choose an evergreen topic instead.' : 'This use case needs your approved procedure or source text.');
  }
  return errs;
}

const trimTitle = (s) => { const t = s.replace(/[.:;,\s]+$/, ''); return t.length > 70 ? `${t.slice(0, 67).trimEnd()}…` : t; };

/**
 * Deterministic starter outline from the template structure and the visitor's own points. Labelled a template draft by the UI.
 * It invents no facts: titles are the visitor's words; visual suggestions are generic.
 */
export function starterOutline(draft) {
  const use = findUse(draft.category, draft.useCase);
  const total = Math.round(draft.minutes * 60);
  const points = filledPoints(draft);
  const goalLine = draft.goal.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const topics = points.length ? points : [goalLine || draft.title];
  const visualFor = (t) => `A clear labelled drawing or animation showing: ${t}`;
  const teaching = ['lesson', 'science', 'engineering', 'data', 'industrial', 'training'].includes(use.family);
  const secs = [];
  const intro = Math.max(5, Math.round(total * 0.12)); const outro = Math.max(5, Math.round(total * 0.12));
  secs.push({ id: 'intro', title: use.family === 'reel' ? 'Hook' : 'Introduction', seconds: intro, points: [goalLine || draft.title].filter(Boolean),
    visual: `Title and the idea in one picture: ${draft.title || use.title}`, narration: 'Say what this is about and why it matters.', interaction: '' });
  const bodyTotal = Math.max(topics.length * 5, total - intro - outro - (teaching && total >= 120 ? Math.round(total * 0.15) : 0));
  const groups = topics.length > 8 ? 8 : topics.length;
  const per = topics.length / groups;
  for (let g = 0; g < groups; g += 1) {
    const slice = topics.slice(Math.round(g * per), Math.round((g + 1) * per));
    secs.push({ id: `p${g + 1}`, title: trimTitle(slice[0] ?? ''), seconds: Math.max(5, Math.round(bodyTotal / groups)), points: slice,
      visual: visualFor(slice[0] ?? ''), narration: 'Explain the point in plain words, one idea at a time.', interaction: '' });
  }
  if (teaching && total >= 120) secs.push({ id: 'check', title: use.family === 'lesson' ? 'Worked example and check' : 'Example and check', seconds: Math.round(total * 0.15),
    points: [draft.answers.worked || 'A short example, then one check question.'].filter(Boolean), visual: 'The example drawn step by step.', narration: 'Work through the example, then ask the check question.', interaction: 'One check question with feedback next to the object.' });
  secs.push({ id: 'recap', title: use.family === 'reel' ? 'Call to action' : 'Recap', seconds: outro, points: [draft.answers.cta || draft.answers.insight || 'The key takeaway.'].filter(Boolean),
    visual: 'One summary picture.', narration: 'Repeat the key message.', interaction: '' });
  return sanitizeOutline(secs);
}

export const outlineTotal = (outline) => (outline ?? []).reduce((n, s) => n + s.seconds, 0);

/** Advice about the outline: unsupported features, missing sources, unrealistic scope, inconsistent totals. */
export function outlineChecks(draft) {
  const out = []; const outline = draft.outline ?? [];
  const target = Math.round(draft.minutes * 60); const sum = outlineTotal(outline);
  const use = findUse(draft.category, draft.useCase); const fam = FAMILIES[use.family];
  if (outline.length === 0) out.push({ kind: 'problem', text: 'The outline is empty. Add at least one section.' });
  if (outline.some((s) => !s.title.trim())) out.push({ kind: 'problem', text: 'Every section needs a title.' });
  if (sum && Math.abs(sum - target) > Math.max(10, target * 0.1)) out.push({ kind: 'warning', text: `Sections add up to ${sum} s but the chosen length is ${target} s. Adjust a section or change the length.` });
  const perMin = outline.reduce((n, s) => n + s.points.length, 0) / Math.max(1, sum / 60);
  if (perMin > 8) out.push({ kind: 'warning', text: 'That is a lot of ideas for the time. Viewers learn more from fewer points; consider a longer length or fewer points.' });
  if (fam.needsSource && !draft.source.trim()) out.push({ kind: 'problem', text: 'No source text supplied. This use case needs it.' });
  if (!draft.source.trim() && !fam.needsSource) out.push({ kind: 'note', text: 'No source material supplied. The AI is told to use only well-known facts and not to invent figures or quotes; check the result yourself.' });
  if (outline.some((s) => s.interaction) ) out.push({ kind: 'note', text: 'Interactions are requests; the AI may use only the interactions Vession currently supports and will say when it cannot.' });
  if (draft.minutes < MIN_PROMPT_MINUTES) out.push({ kind: 'note', text: `Lengths under a minute are requested as ${MIN_PROMPT_MINUTES} minute in the generator; the outline keeps your shorter timing as guidance.` });
  const o = OUTPUTS.find((x) => x.id === draft.output);
  if (o && !o.native) out.push({ kind: 'note', text: o.note });
  return out;
}

export const outlineIsReady = (draft) => outlineChecks(draft).every((c) => c.kind !== 'problem');

const block = (title, lines) => (lines.length ? `${title}\n${lines.map((l) => `- ${l}`).join('\n')}` : '');

/** Map a confirmed draft to the body of the existing `/api/authoring-prompt` endpoint. */
export function toAuthoringBrief(draft) {
  const use = findUse(draft.category, draft.useCase); const cat = findCategory(draft.category); const fam = FAMILIES[use.family];
  const aud = audienceById(draft.audience);
  const theme = THEMES.find((t) => t.id === draft.theme);
  const out = OUTPUTS.find((o) => o.id === draft.output);
  const outline = draft.outline ?? [];
  const objectives = [draft.goal.split('\n')[0], ...filledPoints(draft)].map((s) => s.trim()).filter(Boolean).slice(0, 14);
  const plan = outline.map((s, i) => [`Objective ${i + 1}: ${s.title} (${s.seconds} s)`,
    s.points.length ? `  Draw: ${s.visual || s.points.join('; ')}` : (s.visual ? `  Draw: ${s.visual}` : ''),
    s.narration ? `  Move: ${s.narration}` : '', s.interaction ? `  Learner tries: ${s.interaction}` : ''].filter(Boolean).join('\n')).join('\n');
  const answers = fam.questions.map((q) => [q.label, draft.answers[q.id]]).filter(([, v]) => v && v.trim()).map(([l, v]) => `${l.replace(/\s*\(.*\)\s*$/, '')}: ${v.replace(/\s+/g, ' ')}`);
  const requirements = [
    block('Project', [`Use case: ${cat.title} / ${use.title}`, `Length: ${draft.minutes < 1 ? `${draft.minutes * 60} seconds` : `${draft.minutes} minute(s)`}`, `Audience: ${aud.grade}`]),
    block('Look', [theme && theme.id !== 'AUTO' ? `Theme: ${theme.label}. ${theme.hint}` : 'Default look: white board, black text and drawings.', `Requested output: ${out.label}`, `Narration: ${draft.narration === 'script' ? 'write a narration script alongside the scenes' : 'none'}`]),
    block('Details from the author', answers),
    block('Scene durations (seconds)', outline.map((s) => `${s.title}: ${s.seconds}`)),
    block('Rules for this use case', [...fam.guard, ...(use.note ? [use.note] : []), 'Use only features marked IMPLEMENTED in the contract; for anything else write a passive version and say so.']),
  ].filter(Boolean).join('\n\n');
  const refs = draft.refs.trim() ? `Source references (nothing is fetched):\n${draft.refs.trim()}\n\n` : '';
  return {
    title: draft.title, grade: aud.grade, locale: draft.locale, minutes: Math.max(MIN_PROMPT_MINUTES, Math.min(MAX_PROMPT_MINUTES, Math.ceil(draft.minutes))),
    objectives: objectives.join('\n'), chapter: `${refs}${draft.source}`.trim(), plan, feedback: requirements,
  };
}

/** A copy-ready correction request for an AI whose reply did not validate. Contains the errors only, never the source text. */
export function repairRequest(errors) {
  return ['Your previous reply could not be used as a Vession lesson.', 'Fix these problems and reply again with ONE complete JSON object only (no commentary, no code fence):',
    ...errors.slice(0, 20).map((e) => `- ${String(e).slice(0, 300)}`), 'Keep schemaVersion 1 and the same lesson id and locale.'].join('\n');
}

/** Short, plain summary of a validate/compile job's raw output for non-technical visitors. */
export function friendlyDiagnostics(output) {
  const lines = String(output ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const errors = lines.filter((l) => /error|invalid|must|expected|unknown|cannot|failed/i.test(l)).slice(0, 12);
  return errors.length ? errors : lines.slice(-6);
}
