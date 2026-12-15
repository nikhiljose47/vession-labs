/* global setTimeout */
// A long Create film made in parts. The story's own sequences (cut further only when one would not fit a single 2D video) become parts; each part is
// built with the SAME story-to-2D step, project look and compiler as a short video, then apps/console/server.mjs renders them one at a time
// (tools/film/film-run.mjs: saved state, resume, one part made again alone, sound and picture joined exactly). Nothing here talks to any AI.
import { api, compileLessonText } from './generation.js';
import { PROJECT_LIMITS, sanitizeProject } from './project.mjs';
import { buildLesson } from './recipes.mjs';
import { storyTo2D } from './story.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** "Part 2 of the journey" -> "the journey": the part number is added once, by planParts. */
const tidy = (g) => String(g).split(' ').filter((w, i) => !(i === 0 && w.toLowerCase() === 'part') && !(i === 1 && /^[0-9]+:?$/.test(w))).join(' ').replace(/^(of|-|:)\s+/i, '');
export const filmIdOf = (storyId) => `s-${String(storyId).replace(/[^A-Za-z0-9-]/g, '').slice(0, 40)}`;
export const PART_SECONDS = 240; // under the 300 s a single 2D lesson may have, so a part never needs trimming
const twoDScenes = (s) => Math.ceil(s.seconds / (PROJECT_LIMITS.maxSceneMs / 1000));

/** Story (id, title, scenes[], sequences[]) -> ordered parts { id, label, sceneIds, seconds, carry }. Every scene lands in exactly one part, in story order. */
export function planParts(story) {
  const byId = new Map(story.scenes.map((s) => [s.id, s]));
  const groups = (story.sequences?.length ? story.sequences : [{ id: 'all', goal: story.title, scenes: story.scenes.map((s) => s.id) }])
    .map((q) => ({ goal: q.goal || q.id, scenes: q.scenes.map((id) => byId.get(id)).filter(Boolean) })).filter((g) => g.scenes.length);
  const placed = new Set(groups.flatMap((g) => g.scenes.map((s) => s.id))), strays = story.scenes.filter((s) => !placed.has(s.id));
  if (strays.length) groups.push({ goal: 'Remaining scenes', scenes: strays });
  const parts = [];
  for (const g of groups) {
    let cur = null;
    for (const s of g.scenes) {
      if (!cur || cur.seconds + s.seconds > PART_SECONDS || cur.n + twoDScenes(s) > PROJECT_LIMITS.scenes - 2) { cur = { goal: g.goal, scenes: [], seconds: 0, n: 0 }; parts.push(cur); }
      cur.scenes.push(s); cur.seconds += s.seconds; cur.n += twoDScenes(s);
    }
  }
  return parts.map((p, i) => ({ id: `p${String(i + 1).padStart(2, '0')}`, label: `Part ${i + 1}: ${tidy(p.goal).slice(0, 60) || 'the story continues'}`, sceneIds: p.scenes.map((s) => s.id), seconds: p.seconds,
    carry: { enter: p.scenes[0].entry ?? {}, exit: p.scenes.at(-1).exit ?? {} } }));
}

/** One part -> compiled lesson ref, through the normal pipeline. The part has its own project id so its saved source is never overwritten by the next. */
export async function buildPart(story, base, part) {
  const r = storyTo2D(story, base, { only: part.sceneIds });
  if (!r.ok) throw new Error(`${part.label}: ${r.reasons.join(' ')}`);
  const project = sanitizeProject({ ...base, ...r.patch, id: `${String(base.id).slice(0, 26)}-${part.id}`.replace(/[^A-Za-z0-9_-]/g, '-'), revision: 1, stills: undefined });
  if (!project) throw new Error(`${part.label}: the project could not be built`);
  const text = JSON.stringify(buildLesson(project, { land: null }));
  let made = await compileLessonText(text);
  // the console runs one command at a time and the page's own preview may be compiling: wait for the slot, do not fail
  for (let k = 0; !made.ok && /still running/i.test(made.errors.join(' ')) && k < 90; k++) { await wait(2000); made = await compileLessonText(text); }
  if (!made.ok) throw new Error(`${part.label}: ${made.errors.slice(0, 2).join(' ')}`);
  return { ref: made.ref, seconds: r.patch.scenes.reduce((n, s) => n + s.durationMs, 0) / 1000 };
}

/**
 * Build every part's lesson, then start (or resume) the film job. `on` receives { phase, text, percent, parts[] } for a simple progress display.
 * Calling it again for the same film resumes: parts already rendered from identical input are kept (the server compares digests).
 */
export async function makeFilm({ story, base, settings, redo = [], on = () => {} }) {
  const parts = planParts(story);
  const built = [];
  for (const [i, p] of parts.entries()) { on({ phase: 'prepare', text: `Preparing part ${i + 1} of ${parts.length}`, percent: Math.round((100 * i) / parts.length / 4) }); built.push({ ...p, ...(await buildPart(story, base, p)) }); }
  return runFilmJob({ story, built, settings, redo, on });
}

/** Start (or resume) the film job for parts that already have compiled lessons. Shared by the template route and the scene-plan route. */
export async function runFilmJob({ story, built, settings, redo = [], on = () => {} }) {
  const filmId = filmIdOf(story.id);
  // the console runs one command at a time (the page's own preview may still be compiling): wait for the slot instead of failing
  const startJob = async (body) => { for (let k = 0; ; k++) { try { return await api('/api/run', body); } catch (e) { if (!/still running/i.test(e.message) || k > 90) throw e; on({ phase: 'prepare', text: 'Waiting for the previous step to finish', percent: 25 }); await wait(2000); } } };
  let j = await startJob({ action: 'export-film', filmId, title: story.title, parts: built.map((p) => ({ id: p.id, label: p.label, ref: p.ref, seconds: p.seconds, carry: p.carry })), redo, ...settings });
  const status = async () => api(`/api/film-status?id=${encodeURIComponent(filmId)}`).catch(() => null);
  while (j.status === 'running') {
    await wait(2000);
    j = await api(`/api/job?id=${encodeURIComponent(j.id)}`);
    const pct = [...j.output.matchAll(/progress\s+(\d+)%/g)].pop()?.[1], st = await status();
    on({ phase: 'render', text: pct ? `Making your film: ${pct}%` : 'Starting', percent: pct ? Number(pct) : 0, parts: st?.parts ?? [], warnings: st?.warnings ?? [] });
  }
  const st = await status();
  if (j.exitCode === 0 && j.file) return { ok: true, file: j.file, parts: st?.parts ?? [], warnings: st?.warnings ?? [], assembled: st?.assembled ?? null, filmId };
  return { ok: false, error: String(j.output).split('\n').map((l) => l.trim()).filter((l) => /^FILM (FAILED|PAUSED|REFUSED)|FAILED|REFUSED/.test(l)).pop() ?? 'The film could not be finished. What was finished is kept.', parts: st?.parts ?? [], warnings: st?.warnings ?? [], filmId };
}

/** One part's scene plan -> compiled lesson ref (the same lowering and compile as the single-video route). */
export async function buildPlanPart(lesson) {
  let made = await compileLessonText(JSON.stringify(lesson));
  for (let k = 0; !made.ok && /still running/i.test(made.errors.join(' ')) && k < 90; k++) { await wait(2000); made = await compileLessonText(JSON.stringify(lesson)); }
  if (!made.ok) throw new Error(made.errors.slice(0, 2).join(' '));
  return { ref: made.ref, seconds: lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10 };
}

export const STATE_TEXT = { pending: 'waiting', rendering: 'being made', done: 'done', failed: 'needs another go' };
