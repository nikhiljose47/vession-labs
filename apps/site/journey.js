/* global window, navigator, Blob, URL, document, setTimeout, clearTimeout, structuredClone */
// Unified Create journey: the parts of the four stages that use the ONE accepted story (served by /api/c35, the CF03.5 production store)
// and the route that makes the video. Rendered inside the Quick Create page (quick.js), so the purpose card, the progress line and the
// one-question-at-a-time layout stay as they are. Native 2D keeps using the Create project and its own look/scene/export steps; the
// 3D object route builds a Production (production.mjs) from the story; the character route uses the CF04 job API. Nothing is sent to
// any AI: prompts are copied by the person and replies are pasted back, then checked on the server or by story.mjs.
import { api, compileLessonText } from './generation.js';
import { playBytes } from './player.js';
import { composeProduction } from './production.mjs';
import { OBJECT_LOOKS, OBJECT_MOVES, OBJECT_VIEWS, blenderEligibility, fit2D, storyTo2D, keepUnchanged, storyDigests } from './story.mjs';
import { buildSceneDesignPrompt, buildScenePlanPrompt, capabilityReport, checkSceneDesignReply, checkScenePlanReply, sceneProduction } from './scene3d.mjs';
import { buildPlanPart, planParts, runFilmJob } from './film.js';
import { FIX_CHOICES, MODES, buildPlanPrompt, buildSceneFixPrompt, checkPlanReply, checkSceneFixReply, lessonOf, pinsOf, reviewFacts, sceneNeeds, stalePins, storyPart, workshopDraft } from './sceneroute.mjs';
import { addCutout, assignPicture, coverage, cutoutAssets, illustratedPlan, pictureAssets, pictureBrief, sanitizeCutouts, sanitizePictures, subjectBrief } from './pictures.mjs';
import { uploadPhoto } from './editor.js';
import { currentKind, nativeOnly } from './nav.js';
import { kindById } from './workspace.mjs';
import { ASSETS } from './recipes.mjs';
import { PURPOSE_CARDS } from './purposes.mjs';
import { h, toast } from './ui.js';
import { videoName } from './file-name.mjs';
import { titleOf } from './project.mjs';

const storage = (() => { try { return window.localStorage; } catch { return null; } })();
const recKey = (id) => `vession.journey.v1.${id}`;
export const loadRecord = (id) => { try { const v = JSON.parse(storage?.getItem(recKey(id)) ?? 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const saveRecord = (id, rec) => { try { storage?.setItem(recKey(id), JSON.stringify(rec)); } catch { /* optional */ } };
/** What is typed before a story exists is kept per purpose, so a reload or a visit to another page does not lose it. Cleared once the story is saved. */
const draftKey = (cat) => `vession.journey.v1.draft.${cat}`;
const loadDraft = (cat) => { try { const v = JSON.parse(storage?.getItem(draftKey(cat)) ?? 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const saveDraft = (cat, form) => { try { storage?.setItem(draftKey(cat), JSON.stringify(form)); } catch { /* optional */ } };
export const clearDraft = (cat) => { try { storage?.removeItem(draftKey(cat)); } catch { /* optional */ } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LENGTHS = [[30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes']];
const FICTION = new Set(['storytelling', 'content']);
/** Mathematics, science, engineering and school lessons explain with a persistent canvas; Step 3 is "How should we explain it?", not a list of scenes. */
export const EXPLAIN = new Set(['education', 'science', 'engineering', 'finance', 'training']);
const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${Math.round(s % 60)} s` : ''}` : `${Math.round(s)} s`);

/**
 * ctx: { project(), purpose, cat, commit2D(patch, info), redraw(), goStage(n), toVideo(step, extra), say(text), status(text) }
 * Returns the view functions quick.js calls for the stages it hands over.
 */
export function createJourney(ctx) {
  const id = () => ctx.project().id;
  let rec = loadRecord(id());
  const keep = (patch) => { rec = { ...rec, ...patch }; saveRecord(id(), rec); };
  const thumbs = new Map();
  /** A picture the person uploaded, shown through the same token-carrying fetch the editor uses (an <img src> cannot send the token). */
  const thumb = (p) => { const img = h('img', { alt: `Picture for ${p.label || 'this scene'}`, width: '180' }); const set = (u) => { img.src = u; }; if (thumbs.has(p.sha)) set(thumbs.get(p.sha)); else api(`/api/image-asset?sha=${p.sha}`).then((b) => { const u = URL.createObjectURL(new Blob([b], { type: p.mime })); thumbs.set(p.sha, u); set(u); }, () => { img.alt = 'The picture could not be loaded'; }); return img; };
  const S = { story: null, caps: null, loading: false, view1: rec.storyId ? 'result' : 'question', ex: {}, error: '', objView: 'plan', job: null, prodNote: '' };
  const err = (t) => { S.error = t; ctx.redraw(); };
  const busy = async (fn) => { S.error = ''; S.loading = true; ctx.redraw(); try { await fn(); } catch (e) { S.error = e.message; } finally { S.loading = false; ctx.redraw(); } };
  const c35 = async (route, body) => api(`/api/c35/${route}`, body === undefined ? undefined : { id: rec.storyId, ...body });
  /** Keep the accepted AI reply for debugging (server file under local/). A failure is recorded, never silent, and never blocks the person. */
  const logReply = async (record) => { try { const r = await c35('reply-log', { stage: record.stage, record }); if (!r.ok) throw new Error(r.reason ?? 'not saved'); keep({ replyLog: { ...(rec.replyLog ?? {}), [record.stage]: r.file } }); } catch (e) { keep({ replyLog: { ...(rec.replyLog ?? {}), [record.stage]: `NOT SAVED: ${String(e.message).slice(0, 120)}` } }); } };
  const refresh = async () => { if (!rec.storyId) return; const v = await api(`/api/c35/state?id=${encodeURIComponent(rec.storyId)}`); S.story = v; if (v.execution && v.execution !== rec.route) keep({ route: v.execution }); };
  const caps = async () => { S.caps ??= await api('/api/c35/capabilities'); S.approved2d ??= (await api('/api/assets2d').catch(() => ({ assets: {} }))).assets ?? {}; return S.caps; };
  const accepted = () => S.story?.stages?.[1]?.status === 'accepted';
  const errorBox = () => (S.error ? h('p', { class: 'note bad', role: 'alert', text: S.error }) : null);
  /** A real progress bar for one export: the percent comes from the exporter's own "progress NN%" lines, never from elapsed time. */
  const progressView = () => S.prog ?? (S.prog = makeProgress());
  const makeProgress = () => { const bar = h('progress', { max: '100', value: '0', 'aria-label': 'Video progress' }), txt = h('p', { class: 'small', text: '' }), el = h('div', { role: 'status', 'aria-live': 'polite', class: 'export-progress' }, bar, txt); bar.style.width = '100%'; bar.hidden = true;
    el.set = ({ text, percent }) => { txt.textContent = text ?? ''; bar.hidden = !text; bar.value = Number.isFinite(percent) ? percent : 0; }; return el; };
  /** Start one video export and follow it. The console runs one command at a time, so wait for the slot instead of failing with a 409. */
  async function exportVideo(out, body) {
    out.set({ text: 'Starting…', percent: 0 });
    let j; for (let k = 0; ; k++) { try { j = await api('/api/run', body); break; } catch (e) { if (!/still running|Wait for the current/i.test(e.message) || k > 90) throw e; out.set({ text: 'Waiting for the previous step to finish…', percent: 0 }); await wait(2000); } }
    while (j.status === 'running') { await wait(1500); j = await api(`/api/job?id=${encodeURIComponent(j.id)}`); const o = String(j.output ?? ''), pct = [...o.matchAll(/progress\s+(\d+)%/g)].pop()?.[1]; out.set({ text: pct ? `Making your video: ${pct}%` : (o.trim().split('\n').pop() || 'Preparing…'), percent: pct ? Number(pct) : 0 }); }
    out.set({ text: j.exitCode === 0 ? 'Done.' : 'Stopped.', percent: j.exitCode === 0 ? 100 : 0 });
    return j;
  }
  const loading = () => (S.loading ? h('p', { class: 'small muted', role: 'status', text: 'Working…' }) : null);
  const copy = async (text, host) => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { host.replaceChildren(h('p', { class: 'small', text: 'Select and copy this:' }), h('pre', { class: 'out', text })); } };
  if (rec.storyId && !S.story) refresh().then(() => ctx.redraw(), () => { S.error = 'Your saved story could not be opened. Is Vession running?'; ctx.redraw(); });

  // ---------------------------------------------------------------- Stage 1: Story
  const form = { idea: '', audience: '', seconds: 60, language: 'en', fictional: FICTION.has(ctx.cat), sources: '', script: '', lockScript: false, ...(rec.form ?? (rec.storyId ? null : loadDraft(ctx.cat)) ?? {}) };
  // An earlier draft's script is brought in only for a person's own words: never a purpose's sample text, and never once they type a different idea (it would be sent to the AI as "SCRIPT SUPPLIED").
  let adopted = false;
  if (!form.idea && ctx.project().script.trim() && !rec.storyId && !PURPOSE_CARDS.some((p) => p.example === ctx.project().script.trim())) { form.script = ctx.project().script; form.idea = ctx.project().title || ''; adopted = true; }
  async function ensureStory() {
    const brief = { original: form.idea, purpose: ctx.cat, audience: form.audience || 'general', requestedSeconds: Number(form.seconds), language: form.language, fictional: form.fictional, sources: form.sources.split('\n').map((x) => x.trim()).filter(Boolean) };
    const same = S.story && S.story.brief?.original === form.idea && S.story.script?.text === form.script.trim() && S.story.scriptLocked === form.lockScript;
    if (same) { // only the adjustable parts changed: one brief edit (the original idea never changes)
      if (S.story.requestedSeconds !== brief.requestedSeconds || S.story.brief.audience !== brief.audience || S.story.brief.fictional !== brief.fictional || JSON.stringify(S.story.brief.sources) !== JSON.stringify(brief.sources)) { const r = await c35('brief', { brief }); if (!r.ok) throw new Error(r.reason); S.story = r.state; }
      return;
    }
    const r = await api('/api/c35/new', { journey: true, title: (form.idea.split(/[.!?\n]/)[0] || ctx.purpose.exampleTitle).slice(0, 60), brief, script: form.script, scriptLocked: form.lockScript && !!form.script.trim(), linked: id() });
    if (!r.ok) throw new Error(r.reason);
    keep({ storyId: r.id, form, route: null, derived: null }); S.story = r.state;
  }
  /** A refused answer in plain words: where it is (scene 2 of part 1), what is wrong, what to do. Raw field paths never reach the person. */
  const placeOf = (path) => {
    const parts = String(path).replace(/^\/proposals\/\d+/, '').split('/').filter(Boolean), out = [];
    for (let i = 0; i < parts.length; i++) { const k = parts[i], n = Number(parts[i + 1]); const num = Number.isInteger(n) && parts[i + 1] !== undefined && /^\d+$/.test(parts[i + 1]);
      const word = { sequences: 'part', scenes: 'scene', characters: 'character', locations: 'place', events: 'event', claims: 'fact' }[k];
      if (word && num) { out.unshift(`${word} ${n + 1}`); i++; } else if (!/^\d+$/.test(k)) out.push(k); }
    return out.length ? out.join(' › ') : '';
  };
  const FORMAT_CODES = { NOT_JSON: 'The answer is not in the expected format. Paste only the story data the AI gave you, with no sentences before or after it.', NOT_OBJECT: 'The answer is not in the expected format. Paste the whole answer, starting with its first bracket.',
    BAD_VERSION: 'These instructions look out of date. Copy fresh instructions and ask again.', WRONG_PRODUCTION: 'This answer belongs to a different story. Copy fresh instructions and ask again.', STALE_REVISION: 'You changed something after copying the instructions. Copy fresh instructions and ask again.', STALE_DEPENDENCY: 'You changed something after copying the instructions. Copy fresh instructions and ask again.', WRONG_STAGE: 'This answer is for a different step. Copy fresh instructions and ask again.', TOO_LARGE: 'The answer is too long to check in one go. Ask the AI for a shorter version, or for one part at a time.' };
  const plainProblem = (d) => { if (FORMAT_CODES[d.code]) return FORMAT_CODES[d.code]; const where = placeOf(d.path); const msg = String(d.message).split(d.path || '\u0000').join('this text').replace(/\/proposals\/\d+\//g, '');
    return `${where ? `${where[0].toUpperCase()}${where.slice(1)}: ` : ''}${msg}${d.fix ? ` To fix: ${d.fix}.` : ''}`; };
  function storyQuestion() {
    const idea = h('textarea', { id: 'idea', class: 'big', rows: '5', maxlength: '4000', 'aria-label': 'Your idea', placeholder: ctx.purpose.example }); idea.value = form.idea;
    const closeAI = () => { if (S.ex[1] && !S.ex[1].sequence) { S.ex[1] = null; const p = document.getElementById('ai-panel'); if (p) p.hidden = true; } };
    const edited = () => { if (rec.storyId) keep({ form }); else saveDraft(ctx.cat, form); closeAI(); };
    idea.addEventListener('input', () => { form.idea = idea.value; const pb = document.getElementById('prepare'); if (pb) pb.textContent = aiLabel(); if (adopted) { adopted = false; form.script = ''; form.lockScript = false; const sc = document.getElementById('script-in'); if (sc) sc.value = ''; } edited(); });
    const field = (label, el) => h('label', {}, label, el);
    const audience = h('input', { type: 'text', id: 'audience', maxlength: '80', value: form.audience, placeholder: 'for example: 10-year-olds, new staff' }); audience.addEventListener('input', () => { form.audience = audience.value; edited(); });
    const length = h('select', { id: 'length' }, LENGTHS.map(([v, t]) => h('option', { value: String(v), text: t, selected: Number(form.seconds) === v })), h('option', { value: 'other', text: 'Other…', selected: !LENGTHS.some(([v]) => v === Number(form.seconds)) }));
    const other = h('input', { type: 'number', id: 'length-other', min: '10', max: '1200', value: String(form.seconds), hidden: LENGTHS.some(([v]) => v === Number(form.seconds)), 'aria-label': 'Length in seconds' });
    length.addEventListener('change', () => { other.hidden = length.value !== 'other'; if (length.value !== 'other') form.seconds = Number(length.value); edited(); });
    other.addEventListener('input', () => { form.seconds = Number(other.value); edited(); });
    const kind = h('fieldset', { class: 'plain' }, h('legend', { text: 'Is it a made-up story or about real facts?' }), h('div', { class: 'choices' },
      [[true, 'Made-up story', 'New characters and events may be invented.'], [false, 'Real facts', 'Nothing is invented; claims are listed for checking.']].map(([v, t, hint]) => h('label', {}, h('input', { type: 'radio', name: 'kind', checked: form.fictional === v, onchange: () => { form.fictional = v; edited(); ctx.redraw(); } }), h('span', {}, t, h('small', { text: hint }))))));
    const sources = h('textarea', { id: 'sources', rows: '3', maxlength: '2000', 'aria-label': 'Sources, one per line' }); sources.value = form.sources; sources.addEventListener('input', () => { form.sources = sources.value; edited(); });
    const script = h('textarea', { id: 'script-in', rows: '5', maxlength: '12000', 'aria-label': 'Your script (optional)' }); script.value = form.script; script.addEventListener('input', () => { form.script = script.value; edited(); });
    const lock = h('input', { type: 'checkbox', id: 'lock-script', checked: form.lockScript, onchange: (e) => { form.lockScript = e.target.checked; edited(); } });
    const need = () => { if (form.idea.trim().length < 10) { err('Tell us your idea in a sentence or two.'); idea.focus(); return false; } if (!(form.seconds >= 10 && form.seconds <= 1200)) { err('Choose a length between 10 seconds and 20 minutes.'); return false; } return true; };
    const aiLabel = () => (form.idea.trim() ? `Improve the above “${form.idea.trim().replace(/\s+/g, ' ').slice(0, 24)}” story with AI` : 'Have script/AI prompt ready?');
    // No idea typed: open the paste box only; the story is created from the pasted answer (placeholder brief), the prompt is rebuilt then.
    const startAI = () => (!form.idea.trim() ? (S.ex[1] = { prompt: '', reply: '', blank: true }, ctx.redraw()) : need()) && busy(async () => { await ensureStory(); const r = await c35('prompt', { stage: 1 }); if (!r.ok) throw new Error(r.reason); S.ex[1] = { prompt: r.text, reply: '' }; keep({ form }); });
    // After the main button: copy the instructions, paste the whole answer. A complete answer is checked by itself and, if it is good, saved and followed by Stage 2.
    const aiPanel = () => {
      const ex = S.ex[1]; if (!ex || ex.sequence) return null;
      if (S.saved) return h('div', { class: 'story-ok', id: 'ai-panel', role: 'status' }, h('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }), h('span', { text: 'Story saved' }));
      const note = h('div', { 'aria-live': 'polite' });
      const reply = h('textarea', { id: 'reply', class: 'mono', rows: '4', maxlength: '400000', 'aria-label': 'Paste the AI’s whole answer here', placeholder: 'Paste the AI’s whole answer here' }); reply.value = ex.reply;
      const submit = () => busy(async () => {
        // A pasted answer carries the production id, revision and digest of the instructions it answered, so it can only be checked against the story those instructions were copied from. Never start a new story for it.
        if (ex.blank && !S.story) { ex.diag = [{ code: 'NO_STORY', path: '', message: 'There is no story yet for this answer to belong to. Type your idea, press the AI button, copy the instructions, then paste the answer here.' }]; ex.correction = null; return; }
        if (ex.blank) { const p0 = await c35('prompt', { stage: 1 }); if (!p0.ok) throw new Error(p0.reason); ex.prompt = p0.text; ex.blank = false; }
        const r = await c35('apply', { stage: 1, text: ex.reply, prompt: ex.prompt });
        if (!r.ok) { ex.diag = r.diagnostics; ex.correction = r.correction; return; }
        ex.diag = null; ex.correction = null; S.story = r.state; S.ex[1] = null; keep({ storySource: 'ai' });
        if (r.state.partsLeft?.length) { S.view1 = 'result'; return; } // a long film is finished part by part before Stage 2
        clearDraft(ctx.cat); S.saved = true; ctx.redraw(); await wait(1000); S.saved = false; ctx.shell(r.state.title, r.state.script.text); keep({ storyAcceptedRevision: r.state.revision }); ctx.goStage(2);
      });
      reply.addEventListener('input', () => { ex.reply = reply.value; clearTimeout(ex.timer); if (ex.diag) { ex.diag = null; ex.correction = null; document.querySelector('.ai-panel .note.bad')?.remove(); }
        ex.timer = setTimeout(() => { const t = ex.reply.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim(); if (t.length < 40) return; let whole = false; try { JSON.parse(t); whole = true; } catch { whole = /[}\]]$/.test(t); } if (whole) submit(); }, 600); });
      return h('div', { class: 'ai-panel', id: 'ai-panel' },
        h('p', { class: 'small', text: ex.blank ? 'Paste the AI’s whole answer below, for the instructions you copied earlier for this story. We check it for you.' : 'Copy the instructions into your AI assistant, then paste its whole answer below. We check it for you.' }),
        ex.blank ? null : h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'copy', onclick: () => copy(ex.prompt, note) }, 'Copy AI instructions')), note,
        reply,
        S.loading ? h('p', { class: 'small muted', role: 'status', text: 'Checking your answer…' }) : null,
        ex.diag ? h('div', { class: 'note bad', role: 'alert' }, h('p', { text: ex.diag.length === 1 ? 'One thing needs fixing before we can use this answer:' : `${Math.min(ex.diag.length, 6)}${ex.diag.length > 6 ? ' of the first' : ''} things need fixing before we can use this answer:` }),
          h('ul', { class: 'list' }, ex.diag.slice(0, 6).map((d) => h('li', { text: plainProblem(d) }))), ex.diag.length > 6 ? h('p', { class: 'small', text: `${ex.diag.length - 6} more are in the correction request.` }) : null,
          ex.correction ? h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'copy-fix', onclick: (e) => copy(ex.correction, e.target.parentNode) }, 'Copy correction request for my AI'), h('span', { class: 'small muted', text: 'Paste it to the same AI, then paste its new answer above.' })) : null) : null);
    };
    const hasStory = Boolean(rec.storyId);
    return [h('h1', { id: 'stage-h', text: ctx.cat === 'education' ? 'What would you like to teach?' : 'What would you like to show?' }),
      idea,
      h('div', { class: 'row small idea-row' }, h('label', { for: 'length', class: 'inline', text: 'Length ' }), length, other),
      h('details', { class: 'adv' }, h('summary', { text: 'Options' }), field('Who is it for? ', audience), kind,
        form.fictional ? null : h('div', {}, h('label', { for: 'sources', text: 'Sources you trust (one per line; optional)' }), sources),
        h('label', { for: 'script-in', text: 'Already have a script? Paste it here (optional)' }), script, h('label', { class: 'row small' }, lock, ' Keep my script word for word')),
      errorBox(),
      S.ex[1] && !S.ex[1].sequence ? null : loading(),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.go('/create') }, 'Back'),
        h('button', { class: 'btn primary', type: 'button', id: 'prepare', disabled: S.loading, onclick: startAI }, aiLabel())),
      aiPanel(),
      hasStory ? h('p', { class: 'small' }, h('button', { class: 'btn link', type: 'button', id: 'to-story', onclick: () => { S.view1 = 'result'; ctx.redraw(); } }, 'Back to my story')) : null,
      !hasStory && ctx.project().script.trim() ? h('p', { class: 'small' }, h('button', { class: 'btn link', type: 'button', id: 'keep-legacy', onclick: () => ctx.legacy() }, 'Keep my earlier version as it is (illustrated 2D, no structured story)')) : null];
  }
  /** One external exchange for a server stage (2 design, 3 direction, or one part of a long story): copy, paste; a complete answer is checked and saved by itself. */
  function exchange(stage, title, after) {
    const ex = S.ex[stage]; const note = h('div', { 'aria-live': 'polite' });
    if (S.saved) return [h('h1', { id: 'stage-h', text: title }), h('div', { class: 'story-ok', role: 'status' }, h('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }), h('span', { text: 'Saved' }))];
    const reply = h('textarea', { id: 'reply', class: 'mono', rows: '4', maxlength: '400000', 'aria-label': 'Paste the AI’s whole answer here', placeholder: 'Paste the AI’s whole answer here' }); reply.value = ex.reply;
    const submit = () => busy(async () => {
      const r = await c35('apply', { stage, text: ex.reply, sequence: ex.sequence, prompt: ex.prompt });
      if (!r.ok) { ex.diag = r.diagnostics; ex.correction = r.correction; return; }
      S.story = r.state; S.ex[stage] = null; keep({ storySource: stage === 1 ? 'ai' : rec.storySource });
      S.saved = true; ctx.redraw(); await wait(900); S.saved = false; after();
    });
    reply.addEventListener('input', () => { ex.reply = reply.value; clearTimeout(ex.timer); if (ex.diag) { ex.diag = null; ex.correction = null; document.querySelector('.ai-panel .note.bad')?.remove(); }
      ex.timer = setTimeout(() => { const t = ex.reply.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim(); if (t.length < 40) return; let whole = false; try { JSON.parse(t); whole = true; } catch { whole = /[}\]]$/.test(t); } if (whole) submit(); }, 600); });
    return [h('h1', { id: 'stage-h', text: title }),
      h('div', { class: 'ai-panel' }, h('p', { class: 'small', text: 'Copy the instructions into your AI assistant, then paste its whole answer below. We check it for you.' }),
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'copy', onclick: () => copy(ex.prompt, note) }, 'Copy AI instructions')), note, reply,
        S.loading ? h('p', { class: 'small muted', role: 'status', text: 'Checking your answer…' }) : null,
        ex.diag ? h('div', { class: 'note bad', role: 'alert' }, h('p', { text: ex.diag.length === 1 ? 'One thing needs fixing before we can use this answer:' : `${Math.min(ex.diag.length, 6)} things need fixing before we can use this answer:` }),
          h('ul', { class: 'list' }, ex.diag.slice(0, 6).map((d) => h('li', { text: plainProblem(d) }))),
          ex.correction ? h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'copy-fix', onclick: (e) => copy(ex.correction, e.target.parentNode) }, 'Copy correction request for my AI')) : null) : null),
      errorBox(), h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => { S.ex[stage] = null; if (stage === 1) S.view1 = 'question'; ctx.redraw(); } }, '← Back'))];
  }
  function storyResult() {
    const d = S.story;
    if (!d) return [h('h1', { id: 'stage-h', text: 'Opening your story…' }), errorBox()];
    if (!accepted()) { S.view1 = 'question'; return storyQuestion(); }
    const edit = (field, target, value) => busy(async () => { const r = await c35('edit/apply', { field, target, value }); if (!r.ok) throw new Error(r.reason); S.story = r.state; });
    const chars = Object.entries(d.bible.characters ?? {}), locs = Object.entries(d.bible.locations ?? {});
    const scene = (s, i) => {
      const say = h('textarea', { id: `say-${s.id}`, rows: '3', maxlength: '2500', 'aria-label': `Words for scene ${i + 1}` }); say.value = s.narration ?? '';
      say.addEventListener('change', () => edit('scene.narration', s.id, say.value));
      const secs = h('input', { type: 'number', id: `secs-${s.id}`, min: '3', max: '90', step: '0.5', value: String(s.seconds), 'aria-label': `Seconds for scene ${i + 1}`, disabled: s.shots?.length > 0 });
      secs.addEventListener('change', () => edit('scene.seconds', s.id, Number(secs.value)));
      return h('li', {}, h('strong', { text: `Scene ${i + 1} · ${fmt(s.seconds)} · ` }), s.purpose,
        s.participants?.length || s.location ? h('p', { class: 'small muted', text: [s.location && `Where: ${d.bible.locations?.[s.location]?.name ?? s.location}`, s.participants?.length && `Who: ${s.participants.map((c) => d.bible.characters?.[c]?.name ?? c).join(', ')}`].filter(Boolean).join(' · ') }) : null,
        s.events?.length ? h('p', { class: 'small', text: `What happens: ${s.events.join('; ')}` }) : null,
        h('details', {}, h('summary', { text: 'Edit words and length' }), say, h('label', {}, 'Seconds ', secs)));
    };
    return [h('h1', { id: 'stage-h', text: 'Here is your story' }),
      h('p', { class: 'small muted', text: `Your idea, kept as you wrote it: “${String(d.brief.original ?? '').slice(0, 300)}”` }),
      d.logline ? h('p', { class: 'lead', text: d.logline }) : null, d.objective ? h('p', { text: `Goal: ${d.objective}` }) : null,
      h('p', { class: d.notes?.length ? 'note warn' : 'note ok', text: `${d.scenes.length} scenes, ${fmt(d.seconds)} in total. You asked for ${fmt(d.requestedSeconds)}.` }), ...(d.notes ?? []).map((t) => h('p', { class: 'note warn', text: t })),
      chars.length ? h('p', { text: `Characters: ${chars.map(([, c]) => `${c.name}${c.identity ? ` (${c.identity})` : ''}`).join('; ')}` }) : null,
      locs.length > 1 || (locs[0] && locs[0][0] !== 'main') ? h('p', { text: `Places: ${locs.map(([, l]) => l.name).join(', ')}` }) : null,
      (d.claims ?? []).length ? h('details', {}, h('summary', { text: `Facts to check (${d.claims.length})` }), h('ul', { class: 'list' }, d.claims.map((c) => h('li', { text: `${c.text} — ${c.status === 'sourced' ? `source: ${c.source}` : 'needs checking'}` })))) : null,
      ...partsPanel(d),
      h('ol', { class: 'scene-list' }, d.scenes.map(scene)), errorBox(), loading(),
      h('div', { class: 'row small' }, h('button', { class: 'btn sm', type: 'button', id: 'undo', disabled: !d.canUndo, onclick: () => busy(async () => { const r = await c35('undo', {}); S.story = r.state; }) }, 'Undo'), h('button', { class: 'btn sm', type: 'button', id: 'redo', disabled: !d.canRedo, onclick: () => busy(async () => { const r = await c35('redo', {}); S.story = r.state; }) }, 'Redo')),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => { S.view1 = 'question'; ctx.redraw(); } }, 'Change my idea'), d.partsLeft?.length ? h('p', { class: 'small muted', text: 'Finish the words of every part first.' }) : h('button', { class: 'btn primary', type: 'button', id: 'use-1', onclick: () => { ctx.shell(d.title, d.script.text); keep({ storyAcceptedRevision: d.revision }); ctx.goStage(2); } }, 'Use this story →'))];
  }
  /** A long film is planned as an outline, then one part (sequence) at a time: each part its own instructions and checked answer. */
  function partsPanel(d) {
    if (!d.outline || !d.sequences?.length) return [];
    const left = d.partsLeft ?? [], seq = left[0], q = d.sequences.find((x) => x.id === seq), n = d.sequences.findIndex((x) => x.id === seq) + 1;
    const ai = () => busy(async () => { const r = await c35('prompt', { stage: 1, sequence: seq }); if (!r.ok) throw new Error(r.reason); S.ex[1] = { prompt: r.text, reply: '', sequence: seq }; S.view1 = 'exchange'; });
    return [h('div', { class: left.length ? 'note warn' : 'note ok' },
      h('p', { text: left.length ? `Your ${fmt(d.seconds)} story is planned in ${d.sequences.length} parts. ${d.sequences.length - left.length} of ${d.sequences.length} have their words.` : `All ${d.sequences.length} parts have their words.` }),
      h('ol', { class: 'small' }, d.sequences.map((x) => h('li', { text: `${x.goal || x.id} — ${left.includes(x.id) ? 'outline only' : 'words written'}` }))),
      seq ? h('p', { text: `Next: part ${n}, “${q?.goal || seq}”.` }) : null,
      seq ? h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', id: 'part-ai', onclick: ai }, `Write part ${n} with my AI assistant`)) : null)];
  }
  const storyStage = () => (S.view1 === 'exchange' && S.ex[1]?.sequence ? exchange(1, 'Let’s develop your story', () => { S.view1 = 'result'; }) : S.view1 === 'result' && rec.storyId ? storyResult() : storyQuestion());

  // ---------------------------------------------------------------- Stage 2: route + appearance
  const storyForAdapters = () => ({ id: S.story.id, revision: S.story.revision, title: S.story.title, scenes: S.story.scenes });
  async function chooseRoute(route) {
    const r = await c35('execution', { route }); if (!r.ok) throw new Error(r.reason); S.story = r.state; S.kindUsed = true;
    // Animated diagrams start flat in the Native section and layered elsewhere; a style that was already chosen is kept.
    keep({ route, ...(route === 'native25d' && !rec.planMode ? { planMode: currentKind() === 'native' ? '2d' : '2.5d' } : {}), design: null, plan: null, built: null, exported: null });
  }
  /** Native 2D: derive the Create project from the story (whole story, or an explicitly accepted shorter part). */
  function derive2D(only, { film = false } = {}) {
    const r = storyTo2D(storyForAdapters(), ctx.project(), { only });
    if (!r.ok) throw new Error(r.reasons.join(' '));
    const digests = storyDigests(storyForAdapters());
    const k = keepUnchanged(r.patch.scenes, r.map, ctx.project().scenes, rec.derived?.map, rec.derived?.digests, digests);
    ctx.commit2D({ ...r.patch, scenes: k.scenes }, { summary: `Story “${S.story.title}” (${r.patch.scenes.length} scenes${k.kept.length ? `, ${k.kept.length} unchanged kept as they were` : ''})` });
    keep({ film, derived: { storyRevision: S.story.revision, map: r.map, digests, scope: r.scope, notes: r.notes, kept: k.kept } });
    api('/api/c35/link', { id: rec.storyId, linked: id() }).catch(() => {});
  }
  /** Stage 2: three kinds of picture as visual cards. Only what this computer can make is selectable; the rest say why. Nothing is substituted. */
  function modeCards(total) {
    const R = S.caps.routes, hybrid = (S.caps.unavailable ?? []).find((u) => /Hybrid/i.test(u.label));
    const looks = (ctx.looks?.() ?? []).slice(0, 3).map((l) => l.displayName).join(', ');
    const sub = (r, note) => h('label', { class: r.available ? '' : 'muted' }, h('input', { type: 'radio', name: 'route', value: r.id, disabled: !r.available, checked: rec.route === r.id, onchange: () => busy(async () => { await chooseRoute(r.id); }) }),
      h('span', {}, r.label, h('small', { text: r.available ? `${r.seconds ? `Length ${fmt(r.seconds[0])} to ${fmt(r.seconds[1])}. ` : ''}${note ?? ''} Sound: ${r.sound ?? 'none'}.${r.seconds && total > r.seconds[1] ? (r.id === 'native2d' ? ` Your story is ${fmt(total)}: it is made in parts, one after another, and joined.` : ` Your story is ${fmt(total)}: too long for this kind; shorten the story first.`) : ''}` : `Not available: ${r.reasons.join(' ')}` }),
        r.detail ? h('details', {}, h('summary', { class: 'small', text: 'Technical detail' }), h('small', { style: 'overflow-wrap:anywhere', text: r.detail })) : null));
    const card = (id, title, blurb, img, styles, body, off) => h('section', { class: `kind-card${off ? ' muted' : ''}`, 'aria-labelledby': `k-${id}` },
      img ? h('img', { src: img, alt: `A real frame made with ${title}`, width: '320', height: '180' }) : h('div', { class: 'kind-none', role: 'img', 'aria-label': 'No sample available' }, 'No sample'),
      h('div', {}, h('h2', { id: `k-${id}`, text: title }), id === mine ? h('p', { class: 'small', text: `Matches your section: ${kindById(currentKind()).title}` }) : null, h('p', { text: blurb }), styles ? h('p', { class: 'small', text: `Styles: ${styles}` }) : null, ...body));
    const three = [R.object3d, R.character3d, R.mechanism].filter(Boolean), mine = { native: '2d', layered: '25d', solid: '3d' }[currentKind()];
    const first = (list) => { const at = { '2d': 0, '25d': 1, '3d': 2 }[mine]; return [list[at], ...list.filter((_, i) => i !== at)]; }; // the sidebar's kind of picture comes first; the others stay available
    const cards = first([
      card('2d', 'Simple 2D slides', 'Flat illustrations with your words as on-screen text over drawn scenes.', '/apps/site/samples/mode-2d.jpg', looks || 'recommended for your purpose', [sub(R.native2d, 'Drawn scenes with text.')], !R.native2d.available),
      card('25d', 'Animated diagrams · Illustrated videos · Layered 2.5D', 'Animated diagrams: mathematics, science, engineering and school lessons drawn step by step on one canvas, with graphs, geometry, equations and linear-programming regions computed by Vession. Illustrated videos: stories and cartoons from drawn parts or your own pictures. Layered 2.5D: the same scenes with depth and camera movement (choose it under Picture style).', null, 'math-plane, function-plot, circle-geometry, lever, graphs, circuits', [sub(R.native25d, 'You paste one AI plan; it is checked, then drawn.')], !R.native25d?.available),
      card('3d', 'Existing 3D', 'Supported technical demonstrations: three-dimensional characters, objects and environments.', '/apps/site/samples/mode-3d.jpg', 'Studio, Technical, Explainer lighting', three.map((r) => sub(r, r.id === 'character3d' ? 'People in rooms, a garden or a street.' : r.id === 'object3d' ? 'One approved object, moving camera.' : '')), three.every((r) => !r.available)),
      card('hybrid', 'Hybrid 2D and 3D (upcoming)', 'Drawn and 3D scenes in one film.', null, null, [h('p', { class: 'note warn', text: `Upcoming capability, not available yet: ${hybrid?.reason ?? 'one film cannot mix the 2D and 3D pipelines yet.'} Nothing is made in its place.` })], true)]);
    return nativeOnly() ? cards.slice(0, 2) : cards; // Native comes first there, so these are the two drawn kinds
  }
  function appearanceIntro() {
    const total = S.story?.seconds ?? 0;
    if (!S.caps) { caps().then(() => ctx.redraw(), (e) => err(e.message)); return [h('h1', { id: 'stage-h', text: 'How should your video look and sound?' }), h('p', { role: 'status', text: 'Checking what this computer can make…' })]; }
    // 2.5D has one way to make a video, so that section chooses it once. A person can still pick another, or press Change.
    if (!rec.route && !S.kindUsed && currentKind() === 'layered' && S.caps.routes.native25d?.available) { S.kindUsed = true; setTimeout(() => { if (!rec.route) busy(async () => { await chooseRoute('native25d'); }); }, 0); }
    const lead = h('p', { class: 'lead', text: 'Choose the kind of picture. Only kinds this computer can really make are offered; the rest say why.' });
    window.addEventListener('vession:kind', function follow() { if (!lead.isConnected) { window.removeEventListener('vession:kind', follow); return; } if (!rec.route) ctx.redraw(); });
    return [h('h1', { id: 'stage-h', text: 'How should your video look and sound?' }), lead,
      ...modeCards(total),
      errorBox(), loading()];
  }
  /** The part of stage 2 that comes after the route; quick.js draws the native 2D look itself. */
  function appearanceStage() {
    const head = appearanceIntro();
    if (!S.caps || !rec.route) return [...head, h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(1) }, 'Back'))];
    if (rec.route === 'native2d') {
      // The illustrated 2D recipes draw generic people and rooms. A story whose characters are something else (an animal, a robot) is reported, never drawn as a person.
      const stop = sceneNeeds(S.story).gaps.filter((g) => g.kind === 'character');
      if (stop.length) return [...head, h('div', { class: 'note warn', role: 'alert' }, h('p', { text: 'Illustrated 2D cannot show these characters, and nothing will be drawn in their place:' }), h('ul', { class: 'list' }, stop.map((g) => h('li', { text: `${g.need}: ${g.why}` }))),
        h('button', { class: 'btn', type: 'button', id: 'copy-request', onclick: (e) => copy(JSON.stringify(workshopDraft(S.story, stop), null, 1), e.target.parentNode) }, 'Copy a Workshop request (a draft; nothing is sent)')),
        h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(1) }, 'Back'))];
      const f = fit2D(storyForAdapters());
      const current = rec.derived?.storyRevision === S.story.revision;
      if (current) return null; // quick.js shows the 2D look choices for the derived project
      return [...head, f.ok ? h('p', { class: 'note', text: `Your ${S.story.scenes.length} scenes become an illustrated 2D video of ${fmt(f.total)}. Your words stay as written.` })
        : h('div', { class: 'note warn' }, h('p', { text: `Your story is ${fmt(f.total)}; an illustrated 2D video can be at most ${fmt(f.max)}. Nothing is cut without your say.` }),
          h('button', { class: 'btn primary', type: 'button', id: 'make-film', onclick: () => { try { const parts = planParts({ ...storyForAdapters(), sequences: S.story.sequences }); derive2D(parts[0].sceneIds, { film: true }); ctx.redraw(); } catch (e) { err(e.message); } } }, `Make the whole film (${planParts({ ...storyForAdapters(), sequences: S.story.sequences }).length} parts, ${fmt(f.total)})`),
          f.fits.length ? h('button', { class: 'btn', type: 'button', id: 'accept-part', onclick: () => { try { derive2D(f.fits); ctx.redraw(); } catch (e) { err(e.message); } } }, `Make the first ${f.fits.length} scenes (${fmt(f.fitsSeconds)}) and keep the rest for later`) : null),
        h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(1) }, 'Back'), f.ok ? h('button', { class: 'btn primary', type: 'button', id: 'use-2d', onclick: () => { try { derive2D(null); ctx.redraw(); } catch (e) { err(e.message); } } }, 'Continue with illustrated 2D →') : null)];
    }
    if (rec.route === 'native25d') return [...head, ...sceneDesign()];
    if (rec.route === 'object3d') return [...head, ...objectDesign()];
    if (rec.route === 'character3d') return [...head, ...serverStage(2, 'Choose the places, people and things for each scene')];
    return [...head, h('p', { class: 'note warn', text: S.caps.routes.mechanism.note })];
  }
  /** One AI exchange kept in the page: copy the instructions, paste a complete answer; a complete answer is checked by itself and, if good, applied. */
  function inlineAI(key, { prompt, check, apply, title, onBack }) {
    // The instructions are rebuilt on every draw: a cached copy went stale when the story or settings changed, so a correct answer to it was refused round after round.
    const fresh = prompt(); if (S.ex[key] && S.ex[key].prompt !== fresh) S.ex[key] = null;
    const ex = S.ex[key] ??= { prompt: fresh, reply: '' }; const note = h('div', { 'aria-live': 'polite' });
    if (S.saved) return [h('h1', { id: 'stage-h', text: title }), h('div', { class: 'story-ok', role: 'status' }, h('span', { class: 'tick', 'aria-hidden': 'true', text: '✓' }), h('span', { text: 'Saved' }))];
    // A whole scene plan is often longer than 60 000 characters; the old limit cut the pasted answer silently, so it could never be valid JSON.
    const reply = h('textarea', { id: 'reply', class: 'mono', rows: '4', maxlength: '400000', 'aria-label': 'Paste the AI’s whole answer here', placeholder: 'Paste the AI’s whole answer here' }); reply.value = ex.reply;
    const run = async () => { const r = check(reply.value); if (!r.ok) { ex.errors = r.errors; ctx.redraw(); return; } ex.errors = null; S.saved = true; ctx.redraw(); await wait(900); S.saved = false; S.ex[key] = null; apply(r); };
    reply.addEventListener('input', () => { ex.reply = reply.value; clearTimeout(ex.timer); if (ex.errors) { ex.errors = null; document.querySelector('.ai-panel .note.bad')?.remove(); }
      ex.timer = setTimeout(() => { const t = ex.reply.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim(); if (t.length < 40) return; let whole = false; try { JSON.parse(t); whole = true; } catch { whole = /[}\]]$/.test(t); } if (whole) run(); }, 600); });
    const fix = () => ['Your previous answer was refused. Fix ONLY these problems and send the whole corrected answer again:', ...ex.errors.slice(0, 20).map((t, i) => `${i + 1}. ${t}`), '', 'ORIGINAL INSTRUCTIONS:', ex.prompt].join('\n');
    return [h('h1', { id: 'stage-h', text: title }), h('div', { class: 'ai-panel' }, h('p', { class: 'small', text: 'Copy the instructions into your AI assistant, then paste its whole answer below. We check it for you.' }),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'copy', onclick: () => copy(ex.prompt, note) }, 'Copy AI instructions')), note, reply,
      ex.errors ? h('div', { class: 'note bad', role: 'alert' }, h('p', { text: 'This answer needs fixing before we can use it:' }), h('ul', { class: 'list' }, ex.errors.slice(0, 12).map((t) => h('li', { text: String(t) }))),
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'copy-fix', onclick: (e) => copy(fix(), e.target.parentNode) }, 'Copy correction request for my AI'))) : null),
    errorBox(), h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => { S.ex[key] = null; if (onBack) onBack(); ctx.redraw(); } }, '← Back'))];
  }
  /** Stage 2 of the 3D route: the AI chooses approved assets, lighting and floor from the few that match the story. Shape is a preference of the person. */
  function objectDesign() {
    const listing = S.caps.routes.object3d.assets, total = S.story.seconds, max = S.caps.routes.object3d.seconds[1];
    const d = rec.design ?? { aspect: '16:9', look: 'studio' };
    const report = capabilityReport(S.story, listing);
    if (S.ex.design) return inlineAI('design', { title: 'Choose the 3D assets', prompt: () => buildSceneDesignPrompt(S.story, listing, { intel: S.intelBlock }), check: (t) => checkSceneDesignReply(S.story, listing, t),
      apply: (r) => { keep({ design: { ...d, ...r.design, aspect: d.aspect, confirmed: S.story.revision }, plan: null, built: null }); logReply(r.record); ctx.goStage(3); } });
    const done = rec.design?.assets?.length ? h('p', { class: 'note ok', text: `Chosen: ${rec.design.assets.map((a) => a.title).join(', ')}. Lighting: ${OBJECT_LOOKS[rec.design.look]}. ${rec.design.assets.some((a) => a.kind === 'environment') ? 'Environment from the library.' : `Floor: ${rec.design.floor.colour} ${rec.design.floor.material.toLowerCase()}.`}` }) : null;
    return [h('fieldset', { class: 'plain' }, h('legend', { text: 'Shape' }), h('div', { class: 'choices' }, [['16:9', 'Wide'], ['9:16', 'Tall']].map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: 'shape', checked: d.aspect === v, onchange: () => keep({ design: { ...d, aspect: v }, built: null }) }), h('span', { text: t }))))),
      report.ok ? null : h('div', { class: 'note warn', id: 'gaps', role: 'alert' }, h('p', { text: 'This story cannot be made with the approved 3D library yet. Nothing is substituted. Missing:' }), h('ul', { class: 'list' }, report.gaps.map((g) => h('li', { text: g.text }))),
        h('p', { class: 'small', text: 'Ask for these assets to be added and approved in Workshop, or change the story or the kind of video.' })),
      report.notes.length ? h('details', {}, h('summary', { text: 'Not checked' }), h('ul', { class: 'list' }, report.notes.map((t) => h('li', { text: t })))) : null,
      h('p', { class: 'small muted', text: `Object videos are silent; captions from your story can be shown on the picture.${total > max ? ` Your story is ${fmt(total)}; this route makes at most ${fmt(max)}.` : ''}` }), done,
      h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => ctx.goStage(1) }, '← Back'),
        h('button', { class: 'btn primary', type: 'button', id: 'prepare', disabled: total > max || !report.ok, onclick: () => busy(async () => { S.intelBlock = (await c35('intel', {})).block ?? ''; keep({ design: { ...d } }); S.ex.design = { prompt: buildSceneDesignPrompt(S.story, listing, { intel: S.intelBlock }), reply: '' }; }) }, 'Prepare AI instructions'),
        rec.design?.confirmed === S.story.revision ? h('button', { class: 'btn', type: 'button', id: 'use-2', onclick: () => ctx.goStage(3) }, 'Continue →') : null)];
  }

  // ---------------------------------------------------------------- Stages 2/3 on the server (character route): design and direction
  function serverStage(stage, title) {
    if (S.ex[stage]) return exchange(stage, title, () => ctx.goStage(stage + 1));
    const st = S.story.stages[stage];
    const prep = () => busy(async () => { const r = await c35('prompt', { stage }); if (!r.ok) throw new Error(r.reason); S.ex[stage] = { prompt: r.text, reply: '' }; });
    return [h('p', { text: `Status: ${st.status}.` }), S.story.coverage ? h('p', { class: 'small', text: `Ready shots: ${S.story.coverage.ready} of ${S.story.coverage.total}.${S.story.coverage.missing.length ? ` Missing: ${S.story.coverage.missing.join(', ')}` : ''}` }) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(stage - 1) }, 'Back'), st.status === 'accepted' ? h('button', { class: 'btn', type: 'button', id: 'prepare', onclick: prep }, 'Redo with my AI assistant') : h('button', { class: 'btn primary', type: 'button', id: 'prepare', onclick: prep }, 'Prepare AI instructions →'),
        st.status === 'accepted' ? h('button', { class: 'btn primary', type: 'button', id: 'continue', onclick: () => ctx.goStage(stage + 1) }, stage === 3 ? 'Continue to my video →' : 'Continue →') : null)];
  }

  // ---------------------------------------------------------------- 2D / 2.5D scene-plan route (P01-P08)
  const picturesOn = () => rec.pictureMode === true;
  /** The assets a plan may use: the approved library plus THIS project's own pictures (never anyone else's hash). */
  const assetsNow = () => ({ ...ASSETS, ...(S.approved2d ?? {}), ...cutoutAssets(rec.cutouts), ...pictureAssets(rec.pictures) });
  const planMode = () => (picturesOn() || rec.planMode !== '2d' ? '2.5d' : '2d');
  /** The shape of the video: the person's choice in Stage 2 (wide or tall), else the Create project's. */
  const planAspect = () => (rec.sceneAspect === '9:16' || rec.sceneAspect === '16:9' ? rec.sceneAspect : ctx.project().aspect === '9:16' ? '9:16' : '16:9');
  /** Stage 2: what the scene recipes can and cannot show for THIS story. A gap stops the route; a Workshop request can be copied, nothing is substituted. */
  function sceneDesign() {
    if (!S.caps) { caps().then(() => ctx.redraw()); return [h('p', { role: 'status', text: 'Loading…' })]; }
    const stills = !!rec.stills, assets = assetsNow(), n = sceneNeeds(S.story, { plainPlaces: !!rec.plainPlaces, assets, stills }), raw = sceneNeeds(S.story, { assets, stills }), placeOnly = raw.gaps.length > 0 && raw.gaps.every((g) => g.kind === 'environment' || g.kind === 'prop');
    const patch = (change) => { keep({ ...change, plans: null, built: null }); ctx.redraw(); };
    const cut = sanitizeCutouts(rec.cutouts), setCut = (list) => patch({ cutouts: sanitizeCutouts(list) });
    const sceneNo = (id) => `Scene ${S.story.scenes.findIndex((x) => x.id === id) + 1}`;
    const gapRow = (g) => { const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', id: `cut-${(g.subject ?? g.need).replace(/[^a-z0-9]+/gi, '-')}`, 'aria-label': `Picture of ${g.need}` }), note = h('div', { 'aria-live': 'polite' });
      const add = () => busy(async () => { if (!file.files[0]) throw new Error('Choose a PNG picture first (a transparent background works best).'); const saved = await uploadPhoto(file.files[0], 0, ''); setCut(addCutout(rec.cutouts, { ...saved, subtype: g.subject ?? g.need, kind: 'object', pose: '', label: g.need })); });
      return h('li', {}, h('strong', { text: `${g.scenes?.length ? `${g.scenes.map((id) => sceneNo(id)).join(', ')} — ` : ''}${g.need}: ` }), g.why, h('div', { class: 'row' },
        g.kind === 'character' || g.kind === 'prop' ? [file, h('button', { class: 'btn sm', type: 'button', onclick: add }, 'Add picture')] : null,
        h('button', { class: 'btn sm link', type: 'button', onclick: () => copy(subjectBrief(S.story, g), note) }, 'Copy image instructions')), note); };
    const cutRow = (p) => h('li', { class: 'pic-row' }, thumb(p), h('span', { text: ` ${p.subtype}` }), h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: p.rights, onchange: (e) => setCut(cut.map((x) => (x.sha === p.sha ? { ...x, rights: e.target.checked } : x))) }), ' I made this picture or may use and share it'),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: p.confirmed, disabled: !p.rights, onchange: (e) => setCut(cut.map((x) => (x.sha === p.sha ? { ...x, confirmed: e.target.checked } : x))) }), ` This picture really shows a ${p.subtype}`),
      h('button', { class: 'btn sm link', type: 'button', onclick: () => setCut(cut.filter((x) => x.sha !== p.sha)) }, 'Remove'));
    const modeChoice = h('fieldset', { class: 'plain', id: 'plan-mode-set' }, h('legend', { text: 'Picture style' }), h('div', { class: 'choices' }, Object.entries(MODES).map(([k, v]) => h('label', {}, h('input', { type: 'radio', name: 'plan-mode', value: k, checked: planMode() === k, disabled: picturesOn(), onchange: () => patch({ planMode: k }) }), h('span', {}, h('strong', { text: v }), h('span', { class: 'small muted', text: k === '2d' ? ' Flat pictures in front of each other.' : ' Separate layers that move by different amounts when the camera moves.' }))))));
    return [h('p', { class: 'lead', text: `${MODES[planMode()]}. ${n.covered.length ? `Covered: ${n.covered.join('; ')}.` : ''}` }),
      h('fieldset', { class: 'plain', id: 'pic-source' }, h('legend', { text: 'Where do the pictures come from?' }), h('div', { class: 'choices' }, [[false, 'Draw scenes from the library', 'Scenes assembled from drawn places, props, approved pictures and your own cut-out pictures.'], [true, 'Add my own illustrations', 'One picture per scene, made by you or your AI image tool. Vession adds gentle camera moves, fades and captions.']].map(([v, t, hint]) => h('label', {}, h('input', { type: 'radio', name: 'pic-src', value: String(v), checked: picturesOn() === v, onchange: () => { keep({ pictureMode: v, plans: null, built: null }); ctx.redraw(); } }), h('span', {}, h('strong', { text: t }), h('span', { class: 'small muted', text: ` ${hint}` })))))),
      modeChoice,
      h('fieldset', { class: 'plain', id: 'shape-set' }, h('legend', { text: 'Shape' }), h('div', { class: 'choices' }, [['16:9', 'Wide'], ['9:16', 'Tall']].map(([v, t]) => h('label', {}, h('input', { type: 'radio', name: 'scene-shape', value: v, checked: planAspect() === v, onchange: () => patch({ sceneAspect: v }) }), h('span', { text: t }))))),
      !picturesOn() && (raw.gaps.some((g) => g.kind === 'action') || n.notes.length) ? h('label', { class: 'row', id: 'stills' }, h('input', { type: 'checkbox', checked: stills, onchange: (e) => patch({ stills: e.target.checked }) }), ' Show actions Vession cannot animate as pictures (shown as a picture, not continuous animation)') : null,
      n.notes.length && !picturesOn() ? h('ul', { class: 'list small' }, n.notes.map((t) => h('li', { text: t }))) : null,
      !picturesOn() && placeOnly ? h('label', { class: 'row', id: 'plain-places' }, h('input', { type: 'checkbox', checked: !!rec.plainPlaces, onchange: (e) => patch({ plainPlaces: e.target.checked }) }), ` Draw these with simple original shapes on a plain background: ${raw.gaps.map((g) => g.need).join('; ')}. Nothing else is shown in their place.`) : null,
      !picturesOn() && n.gaps.length ? h('div', { class: 'note warn', role: 'alert', id: 'gaps' }, h('p', { text: 'These parts of your story still need something. Nothing is drawn in their place:' }),
        h('ul', { class: 'list' }, n.gaps.map(gapRow)),
        h('button', { class: 'btn', type: 'button', id: 'copy-request', onclick: (e) => copy(JSON.stringify(workshopDraft(S.story, n.gaps), null, 1), e.target.parentNode) }, 'Copy a Workshop request (a draft; nothing is sent)')) : null,
      cut.length && !picturesOn() ? h('div', {}, h('h3', { class: 'mini', text: 'Your pictures (this video only)' }), h('ul', { class: 'list' }, cut.map(cutRow))) : null,
      errorBox(), loading(), h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => ctx.goStage(1) }, '← Back'),
        h('button', { class: 'btn primary', type: 'button', id: 'use-scene', disabled: !picturesOn() && n.gaps.length > 0, onclick: () => { keep({ design: { confirmed: S.story.revision }, plans: null, built: null }); ctx.goStage(3); } }, 'Continue →'))];
  }
  /** One plan per part of the story (a story over 240 s is planned part by part, each part told what came before). Pins tie each plan to the exact pictures it used. */
  const sceneParts = () => (S.story.seconds > 240 ? planParts({ ...storyForAdapters(), sequences: S.story.sequences }) : [{ id: 'p01', label: 'The whole video', sceneIds: S.story.scenes.map((x) => x.id) }]);
  const planOk = (e) => e && e.storyRevision === S.story.revision && e.mode === planMode() && e.plan?.aspect === planAspect() && stalePins(e.pins, assetsNow()).length === 0;
  const plansNow = () => sceneParts().map((p) => ({ part: p, e: rec.plans?.[p.id] }));
  const sceneDigest = () => JSON.stringify([plansNow().map((x) => x.e?.plan), S.story.revision]);
  /** Stage 3 with the person's own pictures: one picture per scene, rights and "this shows the scene" stated by the person; nothing is substituted for a missing one. */
  function pictureScenes() {
    const story = S.story, asp = planAspect(), cov = coverage(story, rec.pictures), list = sanitizePictures(rec.pictures);
    const patch = (sceneId, change) => { keep({ pictures: sanitizePictures(list.map((p) => (p.scene === sceneId ? { ...p, ...change } : p))), plans: null, built: null }); ctx.redraw(); };
    const rows = cov.rows.map((r, i) => {
      const p = list.find((x) => x.scene === r.sceneId), file = h('input', { type: 'file', accept: 'image/png,image/jpeg', id: `pic-file-${r.sceneId}`, 'aria-label': `Picture for scene ${i + 1}` }), note = h('div', { 'aria-live': 'polite' });
      const add = () => busy(async () => { if (!file.files[0]) throw new Error('Choose a PNG or JPEG first.'); const saved = await uploadPhoto(file.files[0], asp === '9:16' ? 9 / 16 : 16 / 9, ''); keep({ pictures: assignPicture(rec.pictures, r.sceneId, { ...saved, label: `Scene ${i + 1}`, rights: false }), plans: null, built: null }); });
      const state = { missing: 'Needs a picture', 'no-rights': 'Say that you may use this picture', unconfirmed: 'Confirm that it shows this scene', covered: 'Ready' }[r.status];
      return h('li', { class: 'pic-row', id: `pic-${r.sceneId}` }, h('p', {}, h('strong', { text: `Scene ${i + 1} (${r.seconds} s): ` }), r.purpose), p ? thumb(p) : null,
        h('p', { class: r.status === 'covered' ? 'small ok' : 'small warn', role: 'status', text: state }),
        h('div', { class: 'row' }, file, h('button', { class: 'btn sm', type: 'button', onclick: add }, p ? 'Replace picture' : 'Add picture'), h('button', { class: 'btn sm link', type: 'button', onclick: () => copy(pictureBrief(story, r.sceneId, { aspect: asp }), note) }, 'Copy a brief for my AI image tool')), note,
        p ? h('div', {}, h('label', { class: 'row' }, 'Credit and licence ', h('input', { type: 'text', maxlength: '160', value: p.credit, onchange: (e) => patch(r.sceneId, { credit: e.target.value }) })),
          h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: p.rights, onchange: (e) => patch(r.sceneId, { rights: e.target.checked }) }), ' I made this picture or may use and share it'),
          h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: p.confirmed, disabled: !p.rights, onchange: (e) => patch(r.sceneId, { confirmed: e.target.checked }) }), ' This picture shows what this scene needs')) : null);
    });
    const make = () => busy(async () => { const plans = {}; for (const part of sceneParts()) { const out = illustratedPlan(storyPart(story, part.sceneIds), rec.pictures, { aspect: asp, narration: !!rec.narr }); if (!out.ok) throw new Error(out.errors.slice(0, 3).join(' ')); plans[part.id] = { plan: { ...out.plan, id: `${out.plan.id}-${part.id}`.slice(0, 38) }, pins: pinsOf(out.plan, assetsNow()), storyRevision: story.revision, mode: planMode(), source: 'pictures' }; } keep({ plans, built: null }); });
    return [h('h1', { id: 'stage-h', text: 'Add a picture for each scene' }), h('p', { class: 'small', text: `${cov.covered} of ${cov.total} scenes ready. Each picture needs the right shape (${asp === '9:16' ? 'tall' : 'wide'}); we crop to fit. Vession adds the camera moves, fades and captions.` }),
      h('label', { class: 'row' }, h('input', { type: 'checkbox', id: 'narr-pic', checked: !!rec.narr, onchange: (e) => keep({ narr: e.target.checked, plans: null, built: null }) }), ' Add captions and narration cues from my story'),
      h('ol', { class: 'list' }, rows), errorBox(), h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => ctx.goStage(2) }, '← Back'), h('button', { class: 'btn primary', type: 'button', id: 'use-pictures', disabled: !cov.ready, onclick: make }, 'Use these pictures →'))];
  }
  function sceneScenes() {
    if (!S.caps) { caps().then(() => ctx.redraw()); return [h('p', { role: 'status', text: 'Loading…' })]; }
    if (picturesOn() && plansNow().some((x) => !planOk(x.e))) return pictureScenes();
    const story = S.story, mode = planMode(), all = plansNow(), todo = all.find((x) => !planOk(x.e));
    if (todo) {
      const i = all.indexOf(todo), carry = all.slice(0, i).map((x) => `${x.part.label}: ${x.e.plan.scenes.map((q) => q.id).join(', ')}`).join('\n');
      return [...(all.length > 1 ? [h('p', { class: 'small', text: `Part ${i + 1} of ${all.length}: ${todo.part.label}` })] : []),
        h('details', { class: 'adv' }, h('summary', { text: 'Fine controls' }), h('label', { class: 'row' }, h('input', { type: 'checkbox', id: 'narr', checked: !!rec.narr, onchange: (e) => { keep({ narr: e.target.checked }); S.ex['scene-' + todo.part.id] = null; ctx.redraw(); } }), ' Plan narration cues from the story words (recordings are added separately)')),
        ...inlineAI('scene-' + todo.part.id, { title: EXPLAIN.has(ctx.cat) ? 'How should we explain it?' : 'Plan your scenes', prompt: () => buildPlanPrompt(storyPart(story, todo.part.sceneIds), mode, { outline: carry, narration: !!rec.narr, assets: assetsNow(), plainPlaces: !!rec.plainPlaces, matches: sceneNeeds(S.story, { plainPlaces: !!rec.plainPlaces, assets: assetsNow(), stills: !!rec.stills }).matches, needs: sceneNeeds(S.story, { plainPlaces: !!rec.plainPlaces, assets: assetsNow(), stills: !!rec.stills }), aspect: planAspect() }), check: (t) => checkPlanReply(storyPart(story, todo.part.sceneIds), mode, t, { assets: assetsNow(), aspect: planAspect() }),
          apply: (r) => { keep({ plans: { ...(rec.plans ?? {}), [todo.part.id]: { plan: r.plan, pins: r.pins, storyRevision: story.revision, mode, source: 'ai' } }, built: null }); logReply(r.record); ctx.redraw(); } })];
    }
    return [h('h1', { id: 'stage-h', text: EXPLAIN.has(ctx.cat) ? 'Your teaching steps' : 'Your scenes' }), h('p', { class: 'small', text: `${all.length} part${all.length > 1 ? 's' : ''}, ${all.reduce((n, x) => n + x.e.plan.scenes.length, 0)} scenes, ${all.reduce((n, x) => n + x.e.plan.durationFrames / 30, 0)} s.` }), errorBox(), loading(),
      h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => ctx.goStage(2) }, '← Back'), h('button', { class: 'btn', type: 'button', id: 'again', onclick: () => { keep({ plans: null, built: null }); ctx.redraw(); } }, picturesOn() ? 'Change my pictures' : 'Paste different plans'),
        h('button', { class: 'btn primary', type: 'button', id: 'use-scene-plan', onclick: () => busy(async () => { await buildScene(); ctx.goStage(4); }) }, 'Make my preview →'))];
  }
  /** Plans -> the one existing lowering step -> compile, one lesson per part. Stored with a digest of what it came from, so a changed plan, story or picture is never shown as current. */
  async function buildScene() {
    const parts = [];
    for (const { part, e } of plansNow()) { const lesson = lessonOf(e.plan, assetsNow()), made = await buildPlanPart(lesson); parts.push({ id: part.id, label: part.label, ref: made.ref, seconds: made.seconds, carry: { enter: {}, exit: {} } }); }
    S.bytes = new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(parts[0].ref)}&kind=ves`));
    keep({ built: { ref: parts[0].ref, parts, digest: sceneDigest(), seconds: parts.reduce((n, x) => n + x.seconds, 0) } });
  }
  /** Review: a stepper of the scenes with their times, and "Improve this scene": the correction replaces ONE scene of the accepted plan; every other scene is kept as it is. */
  function sceneFixPage() {
    const f = S.fixScene, owner = plansNow().find((x) => x.e?.plan.scenes.some((q) => q.id === f.id)); if (!owner) { S.fixScene = null; return null; }
    const assets = assetsNow(), needs = sceneNeeds(S.story, { plainPlaces: !!rec.plainPlaces, assets, stills: !!rec.stills }), plan = owner.e.plan;
    return inlineAI('fix-' + f.id, { title: `Improve ${EXPLAIN.has(ctx.cat) ? 'step' : 'scene'} ${plan.scenes.findIndex((q) => q.id === f.id) + 1}`, onBack: () => { S.fixScene = null; },
      prompt: () => buildSceneFixPrompt(S.story, plan, f.id, f.choice, f.note, { assets, needs }), check: (t) => checkSceneFixReply(S.story, plan, f.id, t, { assets }),
      apply: (r) => { keep({ plans: { ...(rec.plans ?? {}), [owner.part.id]: { ...owner.e, plan: r.plan, pins: r.pins, source: 'ai-scene-fix' } }, built: null }); S.fixed = { id: f.id, changed: r.changed, unchanged: r.unchanged, text: r.summary }; S.fixScene = null; ctx.redraw(); } });
  }
  function sceneFixer() {
    const rows = plansNow().flatMap(({ part, e }) => (e?.plan.scenes ?? []).map((sc) => ({ part, sc }))), f = S.fixScene, secs = (n) => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}`;
    const purpose = (id) => S.story.scenes.find((x) => x.id === id)?.purpose ?? '';
    return h('details', { class: 'adv', id: 'improve', open: !!S.fixed }, h('summary', { text: EXPLAIN.has(ctx.cat) ? 'Improve this step' : 'Improve this scene' }),
      S.fixed ? h('p', { class: 'note ok', role: 'status', text: `${S.fixed.text} Make the preview again to see it. Your earlier video file is kept until a new one is made.` }) : null,
      h('ol', { class: 'scene-list' }, rows.map(({ sc }, i) => h('li', {}, `Scene ${i + 1} · ${secs(sc.start / 30)}–${secs(sc.end / 30)} · ${purpose(sc.id).slice(0, 70)} `,
        h('button', { class: 'btn sm', type: 'button', id: `fix-${sc.id}`, onclick: () => { S.fixed = null; S.fixScene = { id: sc.id, choice: f?.id === sc.id ? f.choice : 'object', note: '', open: true }; ctx.redraw(); } }, 'Improve this scene')))),
      f?.open ? h('div', { class: 'ai-panel', id: 'fix-panel' }, h('label', { class: 'row' }, 'What is wrong? ', h('select', { id: 'fix-choice', onchange: (e) => { f.choice = e.target.value; } }, Object.entries(FIX_CHOICES).map(([k, v]) => h('option', { value: k, selected: f.choice === k }, v)))),
        h('label', {}, 'Say what should change (optional)', h('textarea', { id: 'fix-note', rows: '2', maxlength: '400', oninput: (e) => { f.note = e.target.value; } })),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', id: 'fix-go', onclick: () => { f.go = true; S.ex['fix-' + f.id] = null; ctx.redraw(); } }, 'Prepare AI instructions for this scene'),
          h('button', { class: 'btn sm link', type: 'button', id: 'fix-request', onclick: (e) => copy(JSON.stringify(workshopDraft(S.story, [{ kind: 'recipe-or-picture', need: `Scene ${f.id}: ${FIX_CHOICES[f.choice]} ${f.note}`.slice(0, 160), why: 'A reusable picture or component may be missing or faulty.' }]), null, 1), e.target.parentNode) }, 'Copy a Workshop request (a draft; nothing is sent)'))) : null,
      h('p', { class: 'small muted', text: 'Only the chosen scene is replaced; the other scenes are not changed. Exporting still makes the whole video (or the smallest existing part of a long film again), so a changed scene is not cached on its own.' }));
  }
  function sceneReview() {
    if (!S.caps) { caps().then(() => ctx.redraw()); return [h('p', { role: 'status', text: 'Loading…' })]; }
    if (S.fixScene?.go) { const page = sceneFixPage(); if (page) return page; }
    const cur = rec.built && rec.built.digest === sceneDigest() && plansNow().every((x) => planOk(x.e));
    if (!cur) return [h('h1', { id: 'stage-h', text: 'Are you happy with your video?' }), h('p', { class: 'note warn', text: rec.built ? 'Your plan, story or a picture changed since the last preview. Make the preview again (or plan again).' : 'There is no preview yet.' }), plansNow().every((x) => x.e) ? sceneFixer() : null, errorBox(), loading(),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(3) }, 'Back'), h('button', { class: 'btn primary', type: 'button', id: 'rebuild', disabled: !plansNow().every((x) => planOk(x.e)), onclick: () => busy(buildScene) }, 'Make my preview'))];
    const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Video preview' }), out = progressView(), many = rec.built.parts.length > 1;
    (async () => { try { const bytes = S.bytes ?? new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(rec.built.ref)}&kind=ves`)); S.bytes = bytes; await playBytes(host, bytes, {}); } catch (e) { host.replaceChildren(h('p', { class: 'note bad', text: `The preview could not be shown: ${e.message}` })); } })();
    const planned = plansNow().reduce((n, x) => n + x.e.plan.durationFrames / 30, 0), facts = reviewFacts({ requestedSeconds: S.story.brief?.requestedSeconds ?? null, story: S.story, plan: { durationFrames: planned * 30 }, renderedSeconds: rec.built.seconds }), ex = rec.exported, exCurrent = ex && ex.digest === rec.built.digest;
    const exportRun = (redo = []) => busy(async () => {
      const digest = rec.built.digest, settings = { resolution: '720p', aspect: planAspect(), fps: '30', preset: 'preview' };
      if (many) {
        const r = await runFilmJob({ story: S.story, built: rec.built.parts, settings, redo, on: (p) => { out.set({ text: p.text ?? '', percent: p.percent }); } });
        if (!r.ok) throw new Error(r.error); keep({ exported: { file: r.file, digest, parts: r.parts } }); ctx.shell(S.story?.title ?? '', S.story?.script?.text ?? ''); return;
      }
      const j = await exportVideo(out, { action: 'export-video', ref: rec.built.ref, resolution: '720p', aspect: planAspect(), fps: 30 });
      if (j.exitCode !== 0 || !j.file) throw new Error(`The video could not be made. ${String(j.output).split('\n').filter((l) => /REFUSED|FAILED|rror/.test(l)).pop() ?? ''}`);
      keep({ exported: { file: j.file, digest } }); ctx.shell(S.story?.title ?? '', S.story?.script?.text ?? '');
    });
    const edit = () => { const parts = rec.built.parts; return h('details', { class: 'adv' }, h('summary', { text: 'Change one part' }), h('ol', { class: 'scene-list' }, parts.map((p) => h('li', {}, `${p.label} (${fmt(p.seconds)}) `,
      h('button', { class: 'btn sm', type: 'button', id: `replan-${p.id}`, onclick: () => { const next = { ...rec.plans }; delete next[p.id]; keep({ plans: next, built: null, exported: null }); S.ex['scene-' + p.id] = null; ctx.goStage(3); } }, 'Plan this part again'),
      many && ex?.parts ? h('button', { class: 'btn sm', type: 'button', id: `redo-${p.id}`, onclick: () => exportRun([p.id]) }, 'Make this part again') : null)))); };
    return [h('h1', { id: 'stage-h', text: 'Are you happy with your video?' }), host, many ? h('p', { class: 'small', text: 'The preview shows part 1; the finished film joins every part.' }) : null,
      h('p', { class: 'small', text: `Length: requested ${facts.requestedSeconds ?? 'not given'}${facts.requestedSeconds ? ' s' : ''} · approved story ${facts.approvedSeconds} s · planned ${facts.plannedSeconds} s · parts built ${facts.renderedSeconds} s. Plan source: ${facts.promptSource}. ${MODES[planMode()]}.` }), sceneFixer(), edit(),
      errorBox(), loading(), out, ex ? h('p', { class: exCurrent ? 'note ok' : 'note warn', text: exCurrent ? `Your video is ready: ${ex.file}` : 'Your last video is out of date. Make it again; the old file is not offered as current.' }) : null,
      exCurrent ? h('a', { class: 'btn link', href: '/create/video', id: 'my-videos', text: 'Go to My videos (saved here)' }) : null,
      exCurrent ? h('button', { class: 'btn', type: 'button', id: 'download', onclick: async () => { const bytes = await api(`/api/video?name=${encodeURIComponent(ex.file)}`); const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })), download: videoName(titleOf(ctx.project()), ex.file) }); document.body.append(a); a.click(); a.remove(); } }, 'Download video') : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(3) }, 'Back'), h('button', { class: 'btn primary', type: 'button', id: 'export', onclick: () => exportRun() }, many ? 'Make my film' : 'Make my video'))];
  }

  // ---------------------------------------------------------------- Stage 3/4: 3D object route
  const designAssets = () => rec.design?.assets ?? [];
  const assetOf = () => designAssets().find((a) => a.kind !== 'environment') ?? designAssets()[0];
  const designKey = () => designAssets().map((a) => `${a.assetId}@${a.revision}:${a.sha256}`).join(',');
  function objectScenes() {
    if (!S.caps) { caps().then(() => ctx.redraw()); return [h('p', { role: 'status', text: 'Loading…' })]; }
    const story = S.story;
    if (!designAssets().length || rec.design?.confirmed === undefined) return [h('h1', { id: 'stage-h', text: 'What should happen in each scene?' }), h('p', { class: 'note warn', text: 'Choose the assets and look first.' }), h('button', { class: 'btn', type: 'button', onclick: () => ctx.goStage(2) }, 'Back to appearance')];
    const stale = rec.plan && rec.plan.storyRevision !== story.revision;
    if (S.objView === 'exchange') return inlineAI('obj', { title: 'Plan your scenes', prompt: () => buildScenePlanPrompt(story, rec.design, { intel: S.intelBlock }), check: (t) => checkScenePlanReply(story, rec.design, t),
      apply: (r) => { keep({ plan: { ...r.plan, storyRevision: story.revision, source: 'ai' }, built: null }); logReply(r.record); S.objView = 'plan'; busy(buildObject).then(() => { if (!S.error) ctx.goStage(4); }); } });
    const plan = rec.plan;
    return [h('h1', { id: 'stage-h', text: 'What should happen in each scene?' }),
      h('p', { class: 'lead', text: `Each scene of your story is shot with ${designAssets().map((a) => a.title).join(', ')}.` }),
      stale ? h('p', { class: 'note warn', text: 'Needs updating: your story changed after these scenes were planned. Plan them again.' }) : null,
      plan && !stale ? h('ol', { class: 'scene-list' }, plan.scenes.map((p, i) => { const s = story.scenes[i]; return h('li', {}, h('strong', { text: `Scene ${i + 1} · ${fmt(s.seconds)} · ` }), s.purpose,
        h('p', { class: 'small muted', text: `${OBJECT_VIEWS[p.view]} · ${OBJECT_MOVES[p.move]} · on screen: ${p.actors.map((x) => `${designAssets().find((a) => a.assetId === x.assetId)?.title ?? x.assetId} (${x.at}${x.clip ? `, ${x.clip}` : ''})`).join('; ')}${p.caption ? ` · caption: ${p.caption}` : ''}` })); })) : null,
      errorBox(), loading(),
      h('div', { class: 'actions' }, h('button', { class: 'btn link', type: 'button', id: 'back', onclick: () => ctx.goStage(2) }, '← Back'),
        h('button', { class: 'btn primary', type: 'button', id: 'prepare', onclick: () => busy(async () => { S.intelBlock = (await c35('intel', {})).block ?? ''; S.ex.obj = null; S.objView = 'exchange'; }) }, 'Prepare AI instructions'),
        plan && !stale ? h('button', { class: 'btn', type: 'button', id: 'use-3', onclick: () => busy(async () => { await buildObject(); ctx.goStage(4); }) }, 'Make my preview →') : null)];
  }
  /** Story + plan -> Production -> pin every chosen approved asset on the server (in design order) -> compile. Stored by content digest so stale output is refused. */
  async function buildObject() {
    const story = S.story;
    const base = sceneProduction(story, rec.design, rec.plan, { aspect: rec.design.aspect, id: `cj-${rec.storyId}`.slice(0, 40) });
    let prod = base;
    for (const a of designAssets()) {
      const pinned = await api('/api/external-pin', { production: prod, choice: { assetId: a.assetId, revision: a.revision, sha256: a.sha256 } });
      prod = { ...pinned.production, worlds: pinned.production.worlds.map((w) => ({ ...w, motion: base.worlds.find((x) => x.id === w.id)?.motion ?? [] })) };
    }
    const made = composeProduction(prod);
    if (!made.ok) throw new Error(made.diagnostics.map((d) => d.message).join(' '));
    const compiled = await compileLessonText(JSON.stringify(made.lesson));
    if (!compiled.ok) throw new Error(compiled.errors.slice(0, 3).join(' '));
    const digest = JSON.stringify([rec.plan, rec.design, story.revision, designKey()]);
    keep({ built: { ref: compiled.ref, digest, seconds: made.lesson.scenes.reduce((n, s) => n + s.durationTicks, 0) / 10, sourceMap: made.sourceMap, production: prod }, history: [...(rec.history ?? []), rec.plan].slice(-10) });
    S.bytes = compiled.bytes;
  }
  const builtCurrent = () => rec.built && rec.built.digest === JSON.stringify([rec.plan, rec.design, S.story?.revision, designKey()]);
  function objectReview() {
    if (!S.caps) { caps().then(() => ctx.redraw()); return [h('p', { role: 'status', text: 'Loading…' })]; }
    const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Video preview' });
    const out = progressView();
    if (!builtCurrent()) return [h('h1', { id: 'stage-h', text: 'Are you happy with your video?' }), h('p', { class: 'note warn', text: rec.built ? 'Your plan changed since the last preview. Make the preview again.' : 'There is no preview yet.' }), errorBox(), loading(),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(3) }, 'Back'), h('button', { class: 'btn primary', type: 'button', id: 'rebuild', onclick: () => busy(buildObject) }, 'Make my preview'))];
    (async () => { try { const bytes = S.bytes ?? new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(rec.built.ref)}&kind=ves`)); S.bytes = bytes; await playBytes(host, bytes, { lighting: rec.design.look }); } catch (e) { host.replaceChildren(h('p', { class: 'note bad', text: `The preview could not be shown: ${e.message}` })); } })();
    const be = S.caps.backends.blender, elig = blenderEligibility(rec.built.production, be, { acceptSilentNoCaptions: !!rec.noCaptionsOk });
    const exportRun = (backend) => busy(async () => {
      const digest = rec.built.digest;
      const j = await exportVideo(out, { action: 'export-video', ref: rec.built.ref, resolution: '720p', aspect: rec.design.aspect, fps: 30, ...(backend === 'blender' ? { backend: 'blender', look: 'studio' } : {}) });
      if (j.exitCode !== 0 || !j.file) throw new Error(`The video could not be made. ${String(j.output).split('\n').filter((l) => /REFUSED|FAILED|rror/.test(l)).pop() ?? ''}`);
      keep({ exported: { file: j.file, digest, backend } }); ctx.shell(S.story?.title ?? '', S.story?.script?.text ?? '');
    });
    const ex = rec.exported, exCurrent = ex && ex.digest === rec.built.digest;
    const scenes = rec.plan.scenes;
    const undo = () => { const prev = (rec.history ?? []).at(-2); if (!prev) return; keep({ plan: prev, history: rec.history.slice(0, -2), built: null }); S.bytes = null; busy(buildObject); };
    return [h('h1', { id: 'stage-h', text: 'Are you happy with your video?' }), host,
      h('p', { class: 'small', text: `Preview of story revision ${S.story.revision}: ${rec.built.seconds} s, ${scenes.length} shots of ${assetOf().title}. Silent.` }),
      h('details', { class: 'adv' }, h('summary', { text: 'Change a shot' }), h('ol', { class: 'scene-list' }, scenes.map((p, i) => h('li', {}, `Scene ${i + 1}: ${OBJECT_VIEWS[p.view]}, ${OBJECT_MOVES[p.move]}`,
        h('button', { class: 'btn sm', type: 'button', id: `closer-${i}`, onclick: () => { const next = structuredClone(rec.plan); next.scenes[i].view = p.view === 'close' ? 'three-quarter' : 'close'; keep({ plan: next }); S.bytes = null; busy(buildObject); } }, p.view === 'close' ? 'Show the whole object' : 'Move the camera closer'))))),
      h('div', { class: 'row small' }, h('button', { class: 'btn sm', type: 'button', id: 'undo', disabled: (rec.history ?? []).length < 2, onclick: undo }, 'Undo last change')),
      errorBox(), loading(), out,
      ex ? h('p', { class: exCurrent ? 'note ok' : 'note warn', text: exCurrent ? `Your video is ready (${ex.backend === 'blender' ? 'Professional' : 'Standard'}): ${ex.file}` : 'Your last video is out of date: it was made before your latest change. Make it again; the old file is not offered as current.' }) : null,
      exCurrent ? h('button', { class: 'btn', type: 'button', id: 'download', onclick: async () => { const bytes = await api(`/api/video?name=${encodeURIComponent(ex.file)}`); const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })), download: videoName(titleOf(ctx.project()), ex.file) }); document.body.append(a); a.click(); a.remove(); } }, 'Download video') : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(3) }, 'Back'), h('button', { class: 'btn primary', type: 'button', id: 'export', onclick: () => exportRun('native') }, 'Make my video (Standard)')),
      h('details', { class: 'adv' }, h('summary', { text: 'Professional rendering (Blender)' }),
        elig.dropsCaptions ? h('label', { class: 'row' }, h('input', { type: 'checkbox', id: 'no-captions-ok', checked: !!rec.noCaptionsOk, onchange: (e) => { keep({ noCaptionsOk: e.target.checked }); ctx.redraw(); } }), ' Make it without the caption cards') : null,
        elig.ok ? h('button', { class: 'btn', type: 'button', id: 'export-pro', onclick: () => exportRun('blender') }, `Make it with Blender ${be.version}`) : h('ul', { class: 'list' }, elig.reasons.map((t) => h('li', { text: t }))))];
  }

  // ---------------------------------------------------------------- character route, stage 3/4 (CF04 jobs)
  function characterScenes() { return [h('h1', { id: 'stage-h', text: 'What should happen in each scene?' }), ...serverStage(3, 'Let’s direct your scenes')]; }
  function characterReview() {
    const poll = async () => { const j = await api(`/api/c04/status?id=${encodeURIComponent(rec.storyId)}`); S.job = j; ctx.redraw(); if (j.running) setTimeout(poll, 2000); };
    const start = (kind, clip) => busy(async () => { const r = await api('/api/c04/start', { id: rec.storyId, kind, revision: S.story.revision, ...(clip ? { clip } : {}) }); if (!r.ok) throw new Error((r.reasons ?? []).join(' ')); poll(); });
    // one scene at a time: a clip job (3-30 s) bakes and renders only that stretch, so a changed scene is checked without rebuilding the film
    let t = 0; const scenes = (S.story?.scenes ?? []).map((s) => { const from = t; t += s.seconds; return { s, from, to: Math.min(t, from + 30) }; });
    const j = S.job;
    return [h('h1', { id: 'stage-h', text: 'Are you happy with your video?' }), j ? h('p', { class: j.ok === false ? 'note bad' : 'note', text: j.none ? 'No preview has been made yet.' : `Stage: ${j.stage}${j.stale ? ' (made for an older revision: not current)' : ''}${j.error ? `. ${j.error}` : ''}${(j.diagnostics ?? []).length ? `. ${j.diagnostics.join(' ')}` : ''}` }) : null,
      j?.video && !j.stale ? h('video', { controls: true, src: `${j.video}&token=${encodeURIComponent(document.querySelector('meta[name="vession-api-token"]')?.content ?? '')}`, 'aria-label': 'Your video' }) : null, errorBox(), loading(),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => ctx.goStage(3) }, 'Back'), h('button', { class: 'btn primary', type: 'button', id: 'preview', onclick: () => start('preview') }, 'Make a preview'), h('button', { class: 'btn', type: 'button', id: 'export', onclick: () => start('export') }, 'Make my video')),
      h('details', {}, h('summary', { text: 'Check one scene' }), h('ol', { class: 'scene-list' }, scenes.map(({ s, from, to }, i) => h('li', {}, h('strong', { text: `Scene ${i + 1} · ${fmt(s.seconds)} · ` }), s.purpose, ' ',
        to - from >= 3 ? h('button', { class: 'btn sm', type: 'button', id: `clip-${s.id}`, onclick: () => start('clip', { from, to }) }, s.seconds > 30 ? 'Preview its first 30 s' : 'Preview this scene') : null))))];
  }

  /** Progress for the 3D routes (native 2D keeps quick.js's own bookkeeping after stage 1). */
  function progress() {
    const d = S.story;
    const one = d?.stages?.[1]?.status === 'accepted';
    if (rec.route === 'native25d') return { 1: one, 2: rec.design?.confirmed === d?.revision, 3: !!d && plansNow().every((x) => planOk(x.e)), 4: !!rec.exported && !!rec.built && rec.exported.digest === rec.built.digest };
    if (rec.route === 'object3d') return { 1: one, 2: rec.design?.confirmed === d?.revision, 3: !!rec.plan && rec.plan.storyRevision === d?.revision, 4: !!rec.exported && rec.exported.digest === rec.built?.digest && builtCurrent() };
    if (rec.route === 'character3d') return { 1: one, 2: d?.stages?.[2]?.status === 'accepted', 3: d?.stages?.[3]?.status === 'accepted', 4: !!S.job?.ok && !S.job.stale };
    return { 1: one };
  }
  const routeLine = () => h('p', { class: 'small' }, `Kind of picture: ${S.caps?.routes?.[rec.route]?.label ?? rec.route}${rec.film ? ' · the whole film, made in parts' : rec.derived?.scope ? ` · a shorter part: ${rec.derived.scope.scenes.length} scenes, ${fmt(rec.derived.scope.seconds)} of ${fmt(rec.derived.scope.of)}` : ''} · `,
    h('button', { class: 'btn link', type: 'button', id: 'change-route', onclick: () => busy(async () => { await chooseRoute(null); }) }, 'Change'), ...(rec.derived?.notes ?? []).map((t) => h('span', { class: 'note warn', text: ` ${t}` })));
  /** The approved story and live capability report, for the structured Stage 2 request (null for drafts that have no story). */
  const lookContext = () => (rec.storyId && S.story && S.caps ? { story: S.story, caps: S.caps, route: rec.route } : null);
  return { lookContext, routeLine, record: () => rec, story: () => S.story, storyStage, appearanceStage, sceneScenes, sceneReview, objectScenes, objectReview, characterScenes, characterReview, progress, refresh, derived2DCurrent: () => rec.route === 'native2d' && rec.derived?.storyRevision === S.story?.revision };
}
