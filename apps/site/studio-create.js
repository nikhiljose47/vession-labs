/* global document, window, history, URLSearchParams, setTimeout, clearTimeout */
// Teacher Studio > Create (experimental): one page that takes a list of topics to playable drafts. Choose a collection, add topics, choose the settings, preview the
// plan, then either take the prompts to any AI and import the replies, or start the local AI tool. Every rule lives on the server side (apps/console/studio-hub.mjs)
// and in bulk.mjs; this file only shows it.
import { downloadName } from './file-name.mjs';
import { audienceLabel } from '@vession/protocol';
import { MINUTE_CHOICES } from './coach-timing.mjs';
import { INTAKE_LIMITS, MAX_VARIANTS, PROFILES, TYPES, VISUAL_LABEL, audienceOf, profileOfLabel, typeChoices, typeOf } from './bulk.mjs';
import { api } from './generation.js';
import { action, choicePicker, dialog, empty, exportDialog, field, plural, popup, preview, put, saveBytes, select, table, th } from './studio-ui.js';
import { AUDIENCE_KINDS, ENGINEERING_CHOICES, OTHER_STAGES, PROFICIENCIES } from './teacher-flow.mjs';
import { characterChoices } from './teacher.mjs';
import { currentKind } from './nav.js';
import { h } from './ui.js';

const PAGE = 50, INPUTS = [['paste', 'Paste topics'], ['file', 'CSV / JSON'], ['curriculum', 'Curriculum'], ['sources', 'Existing sources']];
const tutorName = (id) => characterChoices().find((c) => c.id === id)?.label ?? id, STYLE = { whiteboard: 'Whiteboard', coloured: 'Coloured' };
const TYPE_OPTIONS = [['', 'Concept explanation (usual)'], ...TYPES.filter((t) => t.id !== 'concept').map((t) => [t.id, t.label])], typeName = (id) => TYPES.find((t) => t.id === id)?.label ?? id;
const studio = (name, body) => api(`/api/studio/${name}`, body), enc = encodeURIComponent;

export async function viewCreate(say) {
  const host = h('div', {}), params = new URLSearchParams(window.location.search);
  const st = { home: await studio('home'), col: null, jobId: null, input: 'paste', page: 0, picked: new Set(), query: '', settings: { mode: 'recommended', variants: 1, seed: 'vession-1', again: false, choices: currentKind() === 'native' ? {} : { visual: currentKind() } } }; // the drawing starts from the kind of picture chosen in the sidebar
  let timer = null;
  const attempt = async (work) => { try { return await work(); } catch (e) { say(e.message); return null; } };
  const jobs = () => st.home.jobs.filter((j) => j.collectionId === st.col?.id), job = () => jobs().find((j) => j.id === st.jobId) ?? null;
  async function load(id) {
    st.home = await studio('home'); const live = st.home.collections.filter((c) => !c.archived), next = live.find((c) => c.id === id) ?? live[0] ?? null;
    if (next?.id !== st.col?.id) { st.picked.clear(); st.page = 0; st.jobId = null; }
    st.col = next ? await studio(`collection?id=${next.id}`) : null;
    if (!job()) st.jobId = jobs()[0]?.id ?? null;
    if (st.col) history.replaceState(history.state, '', `${window.location.pathname}?collection=${st.col.id}`);
  }
  const refresh = async () => { await load(st.col?.id); drawTopics(); drawJob(); poll(); };
  /** While a batch runs, read it again and redraw only what changed, so open details and the keyboard focus stay where they are. */
  function poll() {
    clearTimeout(timer); if (!['running', 'pausing'].includes(job()?.run.state)) return;
    timer = setTimeout(() => host.isConnected && attempt(async () => { const sign = () => [JSON.stringify(job()), JSON.stringify(st.col?.rows)], was = sign(); await load(st.col?.id); const now = sign(); if (now[1] !== was[1]) drawTopics(); if (now[0] !== was[0]) drawJob(); poll(); }), 1500);
  }

  // ---- collection ---------------------------------------------------------------------------------------------------------------------
  function editCollection(c) {
    const a = { kind: 'school', class: 10, year: '', discipline: '', other: 'postgraduate', proficiency: 'beginner', ...c?.audience }, d = c?.details ?? {}, msg = h('p', { class: 'ts-why', role: 'status' });
    const name = h('input', { type: 'text', value: c?.name, maxlength: 80, placeholder: 'Class 10 science, term 1' }), subject = h('input', { type: 'text', value: c?.subject, maxlength: 60, placeholder: 'Physics' });
    const method = select([['', 'Choose from the subject'], ...PROFILES.map((p) => [p.id, p.id === 'general' ? 'General method (no subject checks)' : p.label])], c?.profile), more = h('div', { class: 'ts-fields' }), extra = ['course', 'branch', 'semester'].map((k) => [k, h('input', { type: 'text', value: d[k], maxlength: 80 })]);
    const advise = () => { const p = profileOfLabel(subject.value); msg.textContent = !subject.value.trim() || method.value ? '' : p ? `Teaching method: ${PROFILES.find((x) => x.id === p).label}.` : `No teaching method recognises “${subject.value.trim()}”. Choose the nearest one.`; };
    subject.addEventListener('input', advise); method.addEventListener('change', advise);
    const year = () => field('Year', select([['', 'Any'], ...[1, 2, 3, 4, 5, 6].map((y) => [y, `Year ${y}`])], a.year, (v) => { a.year = v; }));
    const drawAudience = () => put(more, ...({
      school: () => [field('Class', select(Array.from({ length: 12 }, (_, i) => [i + 1, `Class ${i + 1}`]), a.class, (v) => { a.class = Number(v); }))],
      degree: () => [year(), field('Field of study', h('input', { type: 'text', value: a.discipline, maxlength: 60, oninput: (e) => { a.discipline = e.target.value; } }))],
      engineering: () => [year(), field('Engineering branch', select([['', 'Choose'], ...ENGINEERING_CHOICES.map((x) => [x.id, x.label])], a.discipline, (v) => { a.discipline = v; }))],
      other: () => [field('Stage', select(OTHER_STAGES.map((x) => [x.id, x.label]), a.other, (v) => { a.other = v; })), field('Level', select(PROFICIENCIES.map((x) => [x, x[0].toUpperCase() + x.slice(1)]), a.proficiency, (v) => { a.proficiency = v; }))],
    }[a.kind] ?? (() => []))());
    const go = (patch) => async () => { try { const { id } = await studio('collection', { ...(c ? { id: c.id } : {}), ...patch() }); dlg.close(); await load(id); draw(); say(patch().archived ? 'Archived. Nothing was deleted.' : 'Saved.'); } catch (e) { msg.textContent = e.message; } };
    const dlg = dialog(c ? 'Edit collection' : 'New collection', h('div', { class: 'ts-form' }, h('div', { class: 'ts-fields' }, field('Name', name), field('Subject', subject), field('Who is it for?', select(AUDIENCE_KINDS.map((k) => [k.id, k.label]), a.kind, (v) => { a.kind = v; drawAudience(); }))), more,
      h('details', { open: !!c && !c.profile }, h('summary', { text: 'Teaching method and course details' }), h('div', { class: 'ts-fields' }, field('Teaching method', method, 'How Vession teaches this subject.'), extra.map(([k, el]) => field(`${k[0].toUpperCase()}${k.slice(1)} (optional)`, el)))), msg,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: go(() => ({ name: name.value, subject: subject.value, profile: method.value || null, audience: a, details: Object.fromEntries(extra.map(([k, el]) => [k, el.value])) })) }, 'Save'), c ? h('button', { class: 'btn', type: 'button', onclick: go(() => ({ archived: true })) }, 'Archive') : null)));
    drawAudience(); advise(); name.focus();
  }
  function drawCollection() {
    const live = st.home.collections.filter((c) => !c.archived), old = st.home.collections.filter((c) => c.archived), c = st.col;
    put(colHost, h('div', { class: 'ts-bar' },
      live.length ? select(live.map((x) => [x.id, x.name]), c?.id, (id) => attempt(async () => { await load(id); draw(); say(''); }), 'Collection') : null, h('button', { class: `btn${live.length ? '' : ' primary'}`, type: 'button', onclick: () => editCollection(null) }, 'New collection'),
      c ? h('button', { class: 'btn', type: 'button', onclick: () => editCollection(c) }, 'Edit collection') : null, c ? h('span', { class: 'ts-count', text: [audienceLabel(audienceOf(c)), c.subject, ...Object.values(c.details)].join(' · ') }) : null,
      old.length ? popup('ts-more', `Archived (${old.length})`, h('div', { class: 'ts-menu' }, old.map((x) => h('button', { type: 'button', onclick: () => attempt(async () => { await studio('collection', { id: x.id, archived: false }); await load(x.id); draw(); say(`Restored “${x.name}”.`); }) }, `Restore ${x.name}`)))) : null));
  }

  // ---- adding topics --------------------------------------------------------------------------------------------------------------------
  let inputHost = null;
  function drawInput() {
    const c = st.col, area = h('textarea', { rows: 5, spellcheck: 'false' }), result = h('div', { role: 'status' }), file = h('input', { type: 'file', accept: '.csv,.json,.txt' }), chapters = h('select', {}); let kind = st.input === 'file' ? 'csv' : st.input;
    const body = () => ({ collection: c.id, kind, ...(kind === 'curriculum' ? { manifestId: chapters.value } : kind === 'sources' ? {} : { text: area.value }) });
    async function check() {
      if (st.input === 'file') kind = /^\s*[[{]/.test(area.value) ? 'json' : 'csv';
      put(result, h('p', { class: 'small muted', text: 'Checking…' }));
      const seen = await attempt(() => studio('check', body())); if (!seen) { put(result); return; }
      if (seen.error) { put(result, h('p', { class: 'ts-bad', text: seen.error })); return; }
      const n = seen.counts, answers = {}, odd = seen.rows.filter((r) => ['ask', 'error', 'update'].includes(r.state)), left = () => odd.filter((r) => r.state === 'ask' && !answers[r.n]).length, sent = body();
      const save = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        if (left()) { say(`Choose what to do with ${plural(left(), 'topic')} first.`); return; }
        const done = await attempt(() => studio('import', { ...sent, digest: seen.digest, answers })); if (!done) return;
        say(`Added ${done.added}, updated ${done.updated}, unchanged ${done.same}, skipped ${done.skipped}, not read ${done.errors}.`); inputHost.open = false; await refresh();
      } }, 'Import');
      put(result, h('p', {}, h('strong', { text: `${plural(n.topics, 'topic')} | ${n.needMaterial} need${n.needMaterial === 1 ? 's' : ''} teaching material` }), ` · ${n.new} new, ${n.update} to update, ${n.same} unchanged, ${n.ask} to decide, ${n.error} with errors`), seen.notes.filter(Boolean).map((t) => h('p', { class: 'small muted', text: t })),
        ...(odd.length ? [table('Rows to look at', [th('Row'), th('Topic'), th('What happens')], h('tbody', {}, odd.slice(0, 100).map((r) => h('tr', {}, h('td', { text: String(r.n) }), h('td', { class: 't' }, h('span', { text: r.title || '(no title)' })), h('td', { class: 'w' }, r.state === 'error' ? h('span', { class: 'ts-bad', text: r.message }) : r.message,
          r.state === 'ask' ? select([['', 'Choose'], ...(r.match ? [['same', 'Same topic: update it']] : []), ['new', 'Different topic: add it'], ['skip', 'Skip']], '', (v) => { if (v) answers[r.n] = v; else delete answers[r.n]; }, `Row ${r.n}: what to do`) : null)))))] : []),
        odd.length > 100 ? h('p', { class: 'small muted', text: `Showing the first 100 of ${odd.length} rows.` }) : null, h('div', { class: 'row' }, save, n.ask > 3 ? h('button', { class: 'btn', type: 'button', onclick: () => { for (const s of result.querySelectorAll('select')) { s.value = 'skip'; s.dispatchEvent(new window.Event('change')); } } }, 'Skip all with equal titles') : null));
    }
    file.addEventListener('change', async () => { const f = file.files[0]; if (!f) return; if (f.size > INTAKE_LIMITS.bytes) { say('This file is too large. Split it into smaller files.'); return; } area.value = await f.text(); check(); });
    if (st.input === 'curriculum') attempt(async () => { const d = await api('/api/curriculum'); put(chapters, ...d.chapters.map((x) => h('option', { value: x.manifestId, text: `Class ${x.class}: ${x.title} (${plural(x.items.length, 'item')}, ${x.items.filter((i) => i.location).length} saved)` }))); });
    const help = { paste: 'One topic on each line. “Title | material” adds material. A line starting with # names a chapter.', file: 'Columns: title, key, chapter, material, objectives, type, minutes. Only title is required. The same key updates the same topic next time.', curriculum: 'Draft chapters already in Vession. Their knowledge checks are kept.', sources: 'Links the saved lessons whose editable source compiles to exactly the saved file. Nothing is copied or changed.' }[st.input];
    const tabs = h('ul', { class: 'ts-status', 'aria-label': 'Where the topics come from' }, INPUTS.map(([id, label]) => h('li', {}, h('button', { type: 'button', 'data-input': id, 'aria-pressed': String(id === st.input), onclick: () => { st.input = id; drawInput(); inputHost.open = true; inputHost.querySelector(`[data-input="${id}"]`).focus(); } }, label))));
    const next = h('details', { class: 'ts-card', open: !c.rows.length }, h('summary', { text: 'Add topics' }), tabs, st.input === 'file' ? field('File', file) : null,
      st.input === 'paste' || st.input === 'file' ? field(st.input === 'paste' ? 'Topics' : 'Or paste the CSV or JSON text', area, help) : h('p', { class: 'small muted', text: help }), st.input === 'curriculum' ? field('Chapter', chapters) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: check }, 'Check & import')), result);
    inputHost?.replaceWith(next); inputHost = next; return next;
  }

  // ---- settings and plan --------------------------------------------------------------------------------------------------------------------
  function choiceFields(c, set) {
    return [field('Type', select(TYPE_OPTIONS, typeOf(c), (v) => { const t = typeChoices(v) ?? {}; set('card', t.card ?? ''); set('approach', t.approach ?? ''); })), ...choicePicker(c),
      field('Activities', select([['', 'On (usual)'], ['off', 'Off']], c.interactive === false ? 'off' : '', (v) => set('interactive', v === 'off' ? false : ''))), field('Length', select([['', 'Automatic'], ...MINUTE_CHOICES.map((m) => [m, `${m} min`])], c.minutes, (v) => set('minutes', v ? Number(v) : '')))];
  }
  const setter = (c) => (k, v) => { if (v === '') delete c[k]; else c[k] = v; };
  function drawSetup() {
    const s = st.settings, set = setter(s.choices), menu = h('div', { class: 'ts-menu ts-fields' }, choiceFields(s.choices, set), field('Pace', select([['', 'Vession decides'], ['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], s.choices.pace, (v) => set('pace', v))), field('Detail', select([['', 'Standard'], ['less', 'Less'], ['more', 'More']], s.choices.detail, (v) => set('detail', v))),
      field('Difficulty', select([['', 'Standard'], ['easier', 'Easier'], ['harder', 'Harder']], s.choices.difficulty, (v) => set('difficulty', v))), field('Mix number', h('input', { type: 'text', value: s.seed, maxlength: 32, oninput: (e) => { s.seed = e.target.value.trim(); } }), 'The same words give the same mix of looks. An AI reply can still differ.'),
      h('label', { class: 'ts-check' }, h('input', { type: 'checkbox', checked: s.again, onchange: (e) => { s.again = e.target.checked; } }), 'Include topics already in a batch'), h('p', { class: 'small muted', text: 'Optional examples are not made in a batch. Add them to one lesson in Quick Teacher. Sound is added later, in Library.' }));
    put(setupHost, h('div', { class: 'ts-bar ts-setup', role: 'group', 'aria-label': 'Settings for the next batch' },
      select([['recommended', 'Same look'], ['mix', 'Auto mix']], s.mode, (v) => { s.mode = v; }, 'Look of the lessons'), select(Array.from({ length: MAX_VARIANTS }, (_, i) => [i + 1, plural(i + 1, 'variant')]), s.variants, (v) => { s.variants = Number(v); }, 'Variants of each topic'),
      select(TYPE_OPTIONS, typeOf(s.choices), (v) => { const t = typeChoices(v) ?? {}; set('card', t.card ?? ''); set('approach', t.approach ?? ''); drawSetup(); }, 'Type of lesson'), select(Object.entries(VISUAL_LABEL), s.choices.visual, (v) => { set('visual', v); drawSetup(); }, 'Drawing'),
      popup('ts-options', 'More options', menu), h('button', { class: 'btn primary', type: 'button', onclick: showPlan }, 'Preview plan')));
  }
  async function showPlan() {
    const b = { collection: st.col.id, settings: st.settings, topics: [...st.picked] }, plan = await attempt(() => studio('plan', b)); if (!plan) return;
    const looks = (l) => `${typeName(l.type)}, ${STYLE[l.style].toLowerCase()}${l.visual ? `, ${VISUAL_LABEL[l.visual]}` : ''}, ${l.tutor === 'none' ? 'no tutor' : tutorName(l.tutor)}`, method = (id) => PROFILES.find((p) => p.id === id)?.label ?? id, msg = h('p', { class: 'ts-why', role: 'status' });
    const odd = plan.lessons.filter((l) => l.method !== plan.profile).length;
    const dlg = dialog('Plan', h('div', { class: 'ts-form' }, h('p', {}, h('strong', { text: `${plural(plan.lessons.length, 'lesson')} will be planned` }), plan.left.length ? `, ${plural(plan.left.length, 'topic')} left out` : ''), h('p', { class: 'small muted', text: 'Nothing is sent and no lesson is made yet. The plan fixes the permanent ids and the exact requests.' }),
      odd ? h('p', { class: 'small', text: `${plural(odd, 'lesson')} will use a different teaching method because of the words in the title. See the Method column.` }) : null,
      plan.lessons.length ? table('Planned lessons', [th('Topic'), th('Look'), th('Method')], h('tbody', {}, plan.lessons.slice(0, 200).map((l) => h('tr', {}, h('td', { class: 't' }, h('span', { text: `${l.title}${st.settings.variants > 1 || l.variant !== 'v1' ? ` (${l.variant})` : ''}` })), h('td', { text: looks(l) }), h('td', { text: method(l.method) }))))) : null,
      plan.lessons.length > 200 ? h('p', { class: 'small muted', text: `Showing the first 200 of ${plan.lessons.length}.` }) : null,
      plan.left.length ? h('details', {}, h('summary', { text: `Left out (${plan.left.length})` }), h('ul', { class: 'small' }, plan.left.slice(0, 200).map((l) => h('li', { text: `${l.title}: ${l.reason}` })))) : null, msg,
      h('div', { class: 'row' }, action({ label: 'Create batch', reason: plan.lessons.length ? null : 'No topic is ready. Add teaching material first.' }, async () => { try { const r = await studio('batch', b); dlg.close(); st.picked.clear(); st.jobId = r.job; await refresh(); say(`Batch created with ${plural(r.lessons, 'lesson')}. Export the prompts, or start your local AI tool.`); } catch (e) { msg.textContent = e.message; } }, (t) => { msg.textContent = t; }, 'btn primary'))));
  }

  // ---- the batch -------------------------------------------------------------------------------------------------------------------------------
  function drawJob() {
    const j = job(); if (!j) { put(jobHost); return; }
    const k = j.counts, made = (k.review ?? 0) + (k.approved ?? 0), going = ['running', 'pausing'].includes(j.run.state), wait = (k.waiting ?? 0) + (k.compile ?? 0), no = (ok, reason) => (ok ? null : reason), ai = st.home.provider;
    const replies = h('input', { type: 'file', multiple: true, accept: '.json,.txt,.md', hidden: true, 'aria-label': 'Reply files', onchange: () => importReplies([...replies.files]) });
    const text = [`${made} of ${j.total} ready to review`, k.working ? '1 being made' : '', wait ? `${wait} waiting` : '', k.failed ? `${k.failed} failed` : '', k.cancelled ? `${k.cancelled} cancelled` : ''].filter(Boolean).join(' · ');
    const focus = jobHost.contains(document.activeElement) ? document.activeElement.textContent : null;
    const acts = { control: (what) => attempt(async () => { const r = await studio('control', { job: j.id, action: what, lessons: [] }); await refresh(); say({ pause: 'Pausing after the lesson that is being made.', cancel: `Cancelled ${plural(r.changed ?? 0, 'waiting lesson')}. Finished drafts are kept.`, retry: `Put ${plural(r.changed ?? 0, 'lesson')} back in the queue. Nothing is sent until you start or import.` }[what]); }) };
    put(jobHost, h('div', { class: 'ts-act ts-job', role: 'group', 'aria-label': 'Batch' },
      jobs().length > 1 ? select(jobs().map((x) => [x.id, x.name]), j.id, (id) => { st.jobId = id; drawJob(); poll(); }, 'Batch') : h('strong', { text: j.name }), h('span', { class: 'ts-count', role: 'status', text }), h('progress', { max: j.total, value: made, 'aria-label': 'Drafts made' }),
      action({ label: 'Export prompts', reason: no(made < j.total, 'Every lesson in this batch already has a draft.') }, () => attempt(async () => { saveBytes(await api(`/api/studio/prompts?id=${j.id}`), downloadName({ title: j.name ?? j.title ?? 'Batch', part: 'PROMPTS', id: j.id, ext: 'zip' })); say('Saved a ZIP with one prompt for each open lesson. Give each one to an AI, save the replies as files, then import them together.'); }), say),
      action({ label: 'Import replies', reason: no(made < j.total, 'Every lesson in this batch already has a draft.') }, () => replies.click(), say), replies,
      going ? action({ label: 'Pause', reason: no(j.run.state === 'running', 'Already pausing. It stops after this lesson.') }, () => acts.control('pause'), say, 'btn primary')
        : action({ label: j.run.startedAt && wait ? 'Resume' : 'Start batch', reason: !wait ? 'No lesson is waiting.' : !ai.configured ? 'No local AI tool is set up on this computer. Export the prompts and import the replies instead.' : null }, () => showStart(j), say, 'btn primary'),
      popup('ts-more', 'More', h('div', { class: 'ts-menu' }, [['retry', 'Retry failed and cancelled', (k.failed ?? 0) + (k.cancelled ?? 0), 'Nothing failed or was cancelled.'], ['cancel', 'Cancel waiting lessons', wait, 'No lesson is waiting.']].map(([id, label, n, why]) => h('button', { type: 'button', 'aria-disabled': n ? false : 'true', onclick: () => (n ? acts.control(id) : say(why)) }, label, n ? null : h('small', { text: why }))),
        h('button', { type: 'button', onclick: () => attempt(async () => { const all = await studio(`job?id=${j.id}`); exportDialog({ lessons: all.lessons.map((l) => ({ job: j.id, lesson: l.lessonId })) }, j.name, say); }) }, 'Export this batch'))),
      j.run.message ? h('p', { class: 'ts-why', text: j.run.message }) : null));
    if (focus) [...jobHost.querySelectorAll('button')].find((b) => b.textContent === focus || (focus === 'Pause' && b.textContent === 'Resume'))?.focus();
  }
  async function importReplies(files) {
    const j = job(), bad = []; let ok = 0;
    for (const [i, f] of files.entries()) { say(`Checking reply ${i + 1} of ${files.length}…`); const r = f.size > 4_000_000 ? { ok: false, errors: ['The file is too large.'] } : await studio('reply', { job: j.id, name: f.name, text: await f.text() }).catch((e) => ({ ok: false, errors: [e.message] })); if (r.ok) ok++; else bad.push([f.name, r.errors[0] ?? 'Refused.']); }
    await attempt(refresh); say(`${plural(ok, 'reply', 'replies')} accepted${bad.length ? `, ${bad.length} refused` : ''}.`);
    if (bad.length) dialog('Refused replies', h('div', { class: 'ts-form' }, h('p', { text: 'The other lessons were not affected. Ask the AI to correct these and import them again.' }), h('ul', { class: 'small' }, bad.map(([n, e]) => h('li', { text: `${n}: ${e}` })))));
  }
  async function showStart(j) {
    const e = await attempt(() => studio(`estimate?id=${j.id}`)); if (!e) return;
    const use = h('input', { type: 'checkbox' }), share = h('input', { type: 'checkbox' }), limit = h('input', { type: 'number', min: 1, max: e.lessons, value: Math.min(e.lessons, 10) }), msg = h('p', { class: 'ts-why', role: 'status' });
    const dlg = dialog('Start this batch', h('div', { class: 'ts-form' }, h('p', { text: `${plural(e.lessons, 'lesson')} waiting. ${e.provider.name} is asked once for each lesson, and once more only if its reply is refused: at most ${e.maxCalls} requests, about ${Math.round(e.promptChars / 1000)} thousand characters of prompts.` }),
      h('p', {}, h('strong', { text: e.costInr === null ? 'Cost or usage: UNKNOWN. ' : `Estimated prompt cost: about INR ${e.costInr}. ` }), e.costInr === null ? 'This tool does not report it. Your own plan’s limits apply.' : 'Replies are not included. This is an estimate, not a bill.'), field('Most lessons to make now', limit),
      h('label', { class: 'ts-check' }, use, `Use ${e.provider.name} for this batch`), h('label', { class: 'ts-check' }, share, 'Send the teaching material of this batch to that tool. I have the right to share it.'), h('p', { class: 'small muted', text: 'Lessons are made one at a time and stop at your review. No narration is made. You can pause at any time.' }), msg,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => { try { await studio('start', { job: j.id, authorise: use.checked, shareMaterial: share.checked, maxLessons: Number(limit.value) || 1 }); dlg.close(); await refresh(); say('Started. You can leave this page; the Console must stay open.'); } catch (x) { msg.textContent = x.message; } } }, 'Start'))));
  }

  // ---- topics ------------------------------------------------------------------------------------------------------------------------------------
  async function editTopic(id, focusMaterial) {
    const t = await attempt(() => studio(`topic?collection=${st.col.id}&id=${id}`)); if (!t) return;
    const c = { ...t.choices }, msg = h('p', { class: 'ts-why', role: 'status' }), title = h('input', { type: 'text', value: t.title, maxlength: 120 }), chapter = h('input', { type: 'text', value: t.chapter, maxlength: 120 }), material = h('textarea', { rows: 8, maxlength: 20000 }, t.material), objectives = h('textarea', { rows: 3 }, t.objectives.join('\n'));
    const send = (b, done) => async () => { try { await studio('topic', { collection: st.col.id, id, ...b() }); dlg.close(); await refresh(); say(done); } catch (e) { msg.textContent = e.message; } }, others = st.home.collections.filter((x) => !x.archived && x.id !== st.col.id);
    const dlg = dialog('Edit topic', h('div', { class: 'ts-form' }, h('div', { class: 'ts-fields' }, field('Title', title), field('Chapter (optional)', chapter)), t.curriculum ? h('p', { class: 'small muted', text: 'The material comes from Curriculum.' }) : [field('Teaching material', material, 'The exact question, notes or facts to teach. Vession does not add facts of its own.'), field('Objectives, one on each line (optional)', objectives)],
      h('details', { open: Object.keys(c).length > 0 }, h('summary', { text: 'Choices for this topic only' }), h('div', { class: 'ts-fields' }, choiceFields(c, setter(c)))), t.variants.length ? h('p', { class: 'small muted', text: 'This topic is already in a batch. Changes apply to the next batch; lessons already planned keep their own request.' }) : null, msg,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: send(() => ({ patch: { title: title.value, chapter: chapter.value, material: material.value, objectives: objectives.value.split('\n').map((x) => x.trim()).filter(Boolean), choices: c } }), 'Saved.') }, 'Save'),
        h('button', { class: 'btn', type: 'button', onclick: send(() => ({ move: 'up' }), 'Moved up.') }, 'Move up'), h('button', { class: 'btn', type: 'button', onclick: send(() => ({ move: 'down' }), 'Moved down.') }, 'Move down'), h('button', { class: 'btn', type: 'button', onclick: send(() => ({ archived: !t.archived }), t.archived ? 'Restored.' : 'Archived. Nothing was deleted.') }, t.archived ? 'Restore' : 'Archive'),
        others.length ? select([['', 'Move to…'], ...others.map((x) => [x.id, x.name])], '', (to) => to && send(() => ({ to }), 'Moved. Its permanent id is the same.')(), 'Move to another collection') : null)));
    (focusMaterial ? material : title).focus();
  }
  /** What one row says: the newest lesson decides the words, and every made draft can be played. */
  function rowState(t) {
    if (t.linked) return { label: t.linked.changed ? 'Saved lesson, source changed' : 'Saved lesson', cls: t.linked.changed ? 'stale' : 'plain', error: '', plays: [{ name: t.title, url: `/api/curriculum/file?manifestId=${enc(t.linked.manifestId)}&itemId=${enc(t.linked.itemId)}&name=lesson.ves` }] };
    const v = t.variants, last = v.at(-1), made = v.filter((x) => x.state === 'review' || x.state === 'approved'), plays = made.map((x) => ({ name: v.length > 1 ? `${t.title} (${x.id})` : t.title, tag: x.id, url: `/api/studio/file?job=${x.job}&lesson=${x.lessonId}&name=lesson.ves` }));
    if (!last) return { label: 'Not planned', cls: 'plain', error: '', plays };
    const bad = v.find((x) => x.state === 'failed'); return { label: v.length > 1 ? `${made.length} of ${v.length} ready` : last.label, cls: bad ? 'stale' : 'plain', error: v.map((x) => x.error).filter(Boolean)[0] ?? '', plays };
  }
  function drawTopics() {
    const all = st.col.rows.filter((t) => !t.archived), hiddenCount = st.col.rows.length - all.length, words = st.query.toLowerCase().split(/\s+/).filter(Boolean), found = all.filter((t) => words.every((w) => `${t.title} ${t.chapter}`.toLowerCase().includes(w)));
    st.page = Math.min(st.page, Math.max(0, Math.ceil(found.length / PAGE) - 1)); const rows = found.slice(st.page * PAGE, (st.page + 1) * PAGE), need = all.filter((t) => t.material === 'needed').length;
    count.textContent = `${plural(all.length, 'topic')} | ${need} need${need === 1 ? 's' : ''} teaching material${st.picked.size ? ` | ${st.picked.size} selected` : ''}${hiddenCount ? ` | ${hiddenCount} archived` : ''}`; tools.hidden = !st.col.rows.length;
    const MATERIAL = { ready: 'Ready', needed: 'Needed', linked: 'Saved source' };
    const line = (t) => { const s = rowState(t), box = h('input', { type: 'checkbox', checked: st.picked.has(t.id), disabled: !!t.linked, 'aria-label': `Select ${t.title}`, onchange: () => { if (box.checked) st.picked.add(t.id); else st.picked.delete(t.id); drawTopics(); } });
      return h('tr', { 'aria-selected': String(st.picked.has(t.id)) }, h('td', { class: 'c' }, box), h('td', { class: 't', title: t.title }, h('span', { text: t.title }), s.error ? h('details', { class: 'ts-err' }, h('summary', { text: 'What went wrong' }), h('p', { text: s.error })) : null), h('td', { class: 'hide-s', text: t.chapter || '—' }), h('td', { class: 'hide-s' }, h('span', { class: `ts-state${t.material === 'needed' ? ' stale' : ''}`, text: MATERIAL[t.material] })), h('td', {}, h('span', { class: `ts-state ${s.cls}`, text: s.label })),
        h('td', { class: 'ts-do' }, s.plays.map((p) => h('button', { class: 'btn sm', type: 'button', 'aria-label': `Play ${p.name}`, onclick: () => preview(p.name, () => api(p.url)) }, s.plays.length > 1 ? `Play ${p.tag}` : 'Play')), t.linked ? null : h('button', { class: 'btn sm', type: 'button', 'aria-label': `${t.material === 'needed' ? 'Add material to' : 'Edit'} ${t.title}`, onclick: () => editTopic(t.id, t.material === 'needed') }, t.material === 'needed' ? 'Add material' : 'Edit'))); };
    const focus = topicHost.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null, pages = Math.ceil(found.length / PAGE), turn = (d) => h('button', { class: 'btn sm', type: 'button', disabled: d < 0 ? st.page === 0 : st.page >= pages - 1, onclick: () => { st.page += d; drawTopics(); } }, d < 0 ? 'Previous' : 'Next');
    put(topicHost, rows.length ? table('Topics', [h('th', { scope: 'col', class: 'c' }), th('Topic'), th('Chapter', 'hide-s'), th('Material', 'hide-s'), th('Status'), th('Action', 'ts-do')], h('tbody', {}, rows.map(line))) : empty(st.col.rows.length ? 'No topics match.' : 'No topics yet.', st.col.rows.length ? 'Change the search.' : 'Add topics above. A title is enough to start; teaching material is needed before a lesson can be made.'),
      ...(pages > 1 ? [h('div', { class: 'row ts-pages' }, turn(-1), h('span', { text: `Page ${st.page + 1} of ${pages}` }), turn(1))] : []));
    if (focus) [...topicHost.querySelectorAll('[aria-label]')].find((x) => x.getAttribute('aria-label') === focus)?.focus();
  }

  const colHost = h('div', {}), setupHost = h('div', {}), jobHost = h('div', {}), topicHost = h('div', {}), inHost = h('div', {}), count = h('span', { class: 'ts-count' });
  const archived = popup('ts-more', 'Topics', h('div', { class: 'ts-menu' }, h('button', { type: 'button', onclick: () => { for (const t of st.col.rows) if (!t.archived && !t.linked) st.picked.add(t.id); drawTopics(); } }, 'Select all'), h('button', { type: 'button', onclick: () => { st.picked.clear(); drawTopics(); } }, 'Clear selection'),
    h('button', { type: 'button', onclick: () => attempt(async () => { const off = st.col.rows.filter((t) => t.archived); for (const t of off) await studio('topic', { collection: st.col.id, id: t.id, archived: false }); await refresh(); say(off.length ? `Restored ${plural(off.length, 'topic')}.` : 'No topic is archived.'); }) }, 'Restore archived topics')));
  const tools = h('div', { class: 'ts-bar' }, h('input', { type: 'search', 'aria-label': 'Search topics', placeholder: 'Search topics', oninput: (e) => { st.query = e.target.value; st.page = 0; drawTopics(); } }), archived, count);
  function draw() {
    clearTimeout(timer); drawCollection();
    if (!st.col) { put(host, colHost, empty('Start with a collection.', 'A collection is one course, subject or class. It keeps your topics, and every lesson made from them, on this computer.')); return; }
    put(inHost, drawInput()); drawSetup(); drawJob(); drawTopics(); poll();
    put(host, colHost, inHost, setupHost, jobHost, tools, topicHost);
  }
  window.addEventListener('vession:kind', function follow() { if (!host.isConnected) { window.removeEventListener('vession:kind', follow); return; } if (currentKind() === 'native') delete st.settings.choices.visual; else st.settings.choices.visual = currentKind(); if (st.col) drawSetup(); });
  await load(params.get('collection')); draw();
  return host;
}
