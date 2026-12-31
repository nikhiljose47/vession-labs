/* global document, window, sessionStorage, URLSearchParams, Blob, URL, Audio */
// Teacher Studio > Library (experimental): the one place to find, play, edit, vary, narrate, revise and export lessons. Every rule and every write is on the server
// side (apps/console/studio-library.mjs); this file shows it. One lesson opens in a drawer; many lessons run one by one, so one failure never stops the rest.
import { downloadName } from './file-name.mjs';
import { TYPES, VISUAL_LABEL, typeChoices } from './bulk.mjs';
import { api } from './generation.js';
import { bulkRun, choicePicker, dialog, empty, exportDialog, videoDialog, field, plural, popup, action, namesOf, preview, put, saveBytes, section, select, table, th } from './studio-ui.js';
import { layoutPanel } from './studio-layout.js';
import { DRAWING, STATUS, actionsFor, audioText, fileUrl, filterRows, lengthText, libraryRows, matchRecordings, nameOf, optionsOf, scriptCsv, stateText } from './teacher-studio.mjs';
import { currentKind } from './nav.js';
import { characterChoices } from './teacher.mjs';
import { h } from './ui.js';
import { studioPath } from './workspace.mjs';

const DRAFT_KEY = 'vession.teacher.v4.draft', PAGE = 50, studio = (name, body) => api(`/api/studio/${name}`, body);
const tutor = (id) => (id === 'none' ? 'No tutor' : characterChoices().find((c) => c.id === id)?.label ?? id), STYLE = { whiteboard: 'Whiteboard', coloured: 'Coloured' };
const LOOKS = { styles: [['', 'Keep the style'], ...Object.entries(STYLE)], tutors: () => [['', 'Keep the tutor'], ...characterChoices().filter((c) => c.id !== 'photo').map((c) => [c.id, c.id === 'none' ? 'No tutor' : c.label])] };
/** Read a file as base64 for the local server. */
export const base64 = async (file) => { const b = new Uint8Array(await file.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return window.btoa(s); };
const bytesOf = (b64) => Uint8Array.from(window.atob(b64), (c) => c.charCodeAt(0));
const play = (r, revision = null, name = nameOf(r)) => preview(name, () => api(fileUrl(r, 'lesson.ves', revision)), r.kind === 'saved' ? null : (sha) => fileUrl(r, `assets/${sha}`, revision));

export async function viewLibrary(say, { status: first = 'all', why }) {
  const params = new URLSearchParams(window.location.search), host = h('div', {}), f = { status: first, query: '', classLevel: '', subject: '', collection: params.get('collection') ?? '', source: '', drawing: '', section: currentKind(), archived: false }, picked = new Set();
  let rows = [], page = 0, home = null;
  async function load() { const [data, batch, h_] = await Promise.all([api('/api/curriculum'), studio('lessons'), studio('home')]); home = h_; rows = libraryRows(data, batch.lessons, batch.imports ?? []); if (!rows.some((r) => r.collection === f.collection)) f.collection = ''; }
  const again = async (message) => { await load(); drawFilters(); draw(); if (message) say(message); };
  const chosen = () => rows.filter((r) => picked.has(r.key)), live = () => home.collections.filter((c) => !c.archived), itemsOf = (list) => list.map((r) => (r.import ? { import: r.import } : { job: r.job, lesson: r.lessonId }));
  const report = (done, bad, verb) => `${plural(done, 'lesson')} ${verb}${bad ? `, ${bad} not` : ''}.`;

  // ---- one lesson: the drawer -----------------------------------------------------------------------------------------------------------------
  async function open(r, tab = 'details') {
    if (r.kind !== 'batch') return openOther(r);
    let d; try { d = await studio(`lesson?job=${r.job}&id=${r.lessonId}`); } catch (e) { say(e.message); return null; }
    const body = h('div', { class: 'ts-form' }), msg = h('p', { class: 'ts-why', role: 'status' }), foot = h('p', { class: 'ts-why', 'aria-hidden': 'true' }), tell = (t) => { msg.textContent = t; foot.textContent = t; }, heads = h('ul', { class: 'ts-status', 'aria-label': 'Lesson sections' }), dlg = dialog(nameOf(r), h('div', {}, heads, msg, body), () => {}, 'ts-drawer');
    const renew = async (message, next = tab) => { d = await studio(`lesson?job=${r.job}&id=${r.lessonId}`); await again(); r = rows.find((x) => x.key === r.key) ?? r; show(next); tell(message); };
    const attempt = async (work) => { tell('Working…'); try { return await work(); } catch (e) { tell(e.message); return null; } };
    const outcome = (x, words) => (x.ok ? renew([`${words} Saved as revision ${x.revision}. It is a draft until a person approves it.`, ...(x.notes ?? [])].join(' ')) : tell(`Not saved. ${x.errors.join(' ')}`));
    function show(id) {
      tab = id; put(heads, [['details', 'Details'], ['edit', 'Edit'], ['layout', 'Layout'], ['sound', 'Voice'], ['history', 'Versions']].map(([k, t]) => h('li', {}, h('button', { type: 'button', 'aria-pressed': String(k === id), 'data-tab': k, onclick: () => { show(k); heads.querySelector(`[data-tab="${k}"]`).focus(); } }, t)))); tell(''); put(body, { details, edit, layout, sound, history }[id]());
    }
    function details() {
      const facts = [['Status', stateText(r)], ['Revision', d.playable ? `${d.playable}${d.waiting ? `, and revision ${d.revision} is waiting to be made` : ''}` : 'None made yet'], ['Collection', r.collectionName], ['Kind of picture', DRAWING[r.drawing || 'unknown']], ['Chapter', d.chapter], ['Class', r.classLevel], ['Language', d.locale], ['Look', d.look ? `${STYLE[d.look.style] ?? 'Coloured'}, ${tutor(d.look.character).toLowerCase()}, ${VISUAL_LABEL[d.look.visual]}` : 'Set in the source'], ['Length', lengthText(r.seconds)], ['Voice', audioText(r)], ['Made', d.made || 'Not known'], ['Source', d.source?.path ?? 'None']];
      const style = select(LOOKS.styles, '', null, 'Style'), who = select(LOOKS.tutors(), '', null, 'Tutor'), look = () => ({ ...(style.value ? { style: style.value } : {}), ...(who.value ? { character: who.value } : {}) });
      const change = () => attempt(async () => {
        const seen = await studio('look', { job: r.job, lesson: r.lessonId, choices: look() });
        if (!seen.ok) { put(msg, `${seen.errors.join(' ')} `, seen.remake && d.canRemake ? h('button', { class: 'btn sm', type: 'button', onclick: () => remake(look()) }, 'Make it again in this look') : null); return; }
        tell(''); await preview(`${nameOf(r)}, new look`, async () => bytesOf(seen.ves)); put(msg, 'This is a preview. ', h('button', { class: 'btn sm primary', type: 'button', onclick: () => attempt(async () => outcome(await studio('look', { job: r.job, lesson: r.lessonId, choices: look(), keep: true }), 'The look was changed.')) }, 'Keep this look'));
      });
      const remake = (choices) => attempt(async () => { const x = await studio('remake', { job: r.job, lesson: r.lessonId, choices }); await renew(`Revision ${x.revision} is waiting in Create. Start the batch there, or export its prompt. The earlier revision stays playable.`); });
      return [d.error ? h('p', { class: 'ts-bad', text: d.error }) : null, d.note ? h('p', { class: 'small', text: d.note }) : null, h('dl', { class: 'ts-facts' }, facts.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
        h('div', { class: 'row' }, d.playable ? h('button', { class: 'btn primary', type: 'button', onclick: () => play(r) }, 'Play') : null, h('button', { class: 'btn', type: 'button', onclick: () => remake({}) }, 'Make again'), d.playable ? h('button', { class: 'btn', type: 'button', onclick: () => videoDialog(r) }, 'Make a video (MP4)') : null),
        d.warnings.length ? h('details', {}, h('summary', { text: `Layout notes (${d.warnings.length})` }), h('ul', { class: 'small' }, d.warnings.slice(0, 30).map((w) => h('li', { text: w })))) : null,
        h('h3', { text: 'Look' }), h('div', { class: 'ts-fields' }, field('Style', style), field('Tutor', who)), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: change }, 'Preview this look')),
        d.approve ? [h('h3', { text: 'Approval' }), h('p', { class: 'small', text: 'After you have watched the whole lesson, and listened to it, a person records the approval in a terminal:' }), h('pre', { class: 'ts-code', tabindex: '0', text: d.approve })] : null];
    }
    function edit() {
      if (!d.fields.length) return h('p', { text: 'There is no source to edit yet.' });
      const now = new Map(), groups = new Map(); for (const x of d.fields) groups.set(x.group, [...(groups.get(x.group) ?? []), x]);
      const box = (x) => { const long = x.value.length > 60, el = x.number ? h('input', { type: 'number', min: 1, max: x.max, value: x.value }) : long ? h('textarea', { rows: Math.min(6, Math.ceil(x.value.length / 60) + 1), maxlength: x.max }, x.value) : h('input', { type: 'text', value: x.value, maxlength: x.max }); el.addEventListener('input', () => { if (el.value === String(x.value)) now.delete(x.path); else now.set(x.path, el.value); left.textContent = now.size ? plural(now.size, 'change') : 'No changes'; }); return field(x.label, el); };
      const left = h('span', { class: 'ts-count', text: 'No changes' }), send = (keep) => studio('edit', { job: r.job, lesson: r.lessonId, changes: Object.fromEntries(now), keep });
      const words = d.mode === 'reply' ? 'The lesson is timed again after a change, so the board and the tutor stay together.' : 'The tutor’s words cannot be changed here, because this lesson has no matching reply to time them from.';
      return [h('p', { class: 'small', text: `${words} Vession checks the structure, not the mathematics: check numbers and the right option yourself.` }), h('div', { class: 'ts-act' }, h('button', { class: 'btn', type: 'button', onclick: () => attempt(async () => { const x = await send(false); if (!x.ok) { tell(`This cannot be used. ${x.errors.join(' ')}`); return; } tell(`Preview only, ${lengthText(x.seconds)}. Nothing is saved yet.`); await preview(`${nameOf(r)}, changed`, async () => bytesOf(x.ves)); }) }, 'Preview'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => attempt(async () => outcome(await send(true), 'Your changes were kept.')) }, 'Save as a new revision'), h('button', { class: 'btn', type: 'button', onclick: () => { show('edit'); tell('Changes discarded.'); } }, 'Discard'), left),
      [...groups].map(([g, list], i) => h('details', { class: 'ts-card', open: i < 2 }, h('summary', { text: g }), list.map(box)))];
    }
    function layout() {
      if (!d.fields.length) return h('p', { text: 'There is no source to change yet.' });
      return layoutPanel({ job: r.job, lesson: r.lessonId, name: nameOf(r), assetUrl: (sha) => fileUrl(r, `assets/${sha}`), tell, saved: (x) => outcome(x, 'The layout was changed.') });
    }
    function sound() {
      const s = d.sound; if (!s) return h('p', { text: 'There is no source to narrate yet.' }); if (!s.cues.length) return h('p', { text: 'This lesson has no spoken lines.' });
      const scripts = {}, drop = new Set(), from = select([['files', 'My own recordings (free)'], ['voice', 'Computer voice (Sarvam, paid)']], s.source, () => drawFrom(), 'Whose voice to use'), voice = select(s.voices.map((v) => [v, v.replace(/_/g, ' ')]), s.voice), pace = h('input', { type: 'number', min: 0.5, max: 2, step: 0.05, value: s.pace }), paidBox = h('div', {});
      const body_ = (more) => ({ job: r.job, lesson: r.lessonId, source: from.value, voice: voice.value, pace: pace.value, scripts, drop: [...drop], ...more });
      const agree = h('input', { type: 'checkbox' }), budget = h('input', { type: 'number', min: 1, max: 500, value: 20 }), paid = () => ({ confirm: agree.checked, budgetInr: Number(budget.value) });
      const drawFrom = () => put(paidBox, from.value === 'voice' ? [h('div', { class: 'ts-fields' }, field('Voice', voice), field('Pace', pace), field('Budget for this action, in rupees', budget)), h('label', { class: 'ts-check' }, agree, 'I agree to pay for the lines that need it, up to this budget'), s.key ? null : h('p', { class: 'small ts-bad', text: 'The paid voice is not set up on this computer, so it cannot run.' }),
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => attempt(async () => { const x = await studio('sample', body_({ paid: paid() })); tell(`Sample ready. Estimated cost INR ${x.costInr}.`); new Audio(URL.createObjectURL(new Blob([bytesOf(x.audio)], { type: x.mime }))).play(); }) }, 'Hear one sample line'))] : null);
      const put_ = async (cue, file) => { await studio('recording', { job: r.job, lesson: r.lessonId, cue, name: file.name, data: await base64(file) }); };
      const line = (c, i) => {
        const words = h('textarea', { rows: 2, maxlength: 2500, 'aria-label': `Spoken words, line ${i + 1}`, oninput: (e) => { scripts[c.id] = e.target.value; } }, c.text), file = h('input', { type: 'file', accept: 'audio/*,.wav,.mp3,.ogg,.m4a', hidden: true, 'aria-label': `Recording for line ${i + 1}`, onchange: () => attempt(async () => { await put_(c.id, file.files[0]); await renew(`Recording for line ${i + 1} saved. Press “Save this voice” to use it.`, 'sound'); }) });
        return h('li', {}, h('strong', { text: `Line ${i + 1}` }), words, c.text !== c.board ? h('small', { class: 'muted', text: 'Different from the board. The board does not change.' }) : null, h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => file.click() }, c.file ? 'Replace recording' : 'Upload recording'), file, c.file ? h('span', { class: 'small', text: `${c.file.name}, ${c.file.seconds.toFixed(1)} s` }) : h('span', { class: 'small muted', text: 'No recording: shown as text' }), c.file ? h('button', { class: 'btn sm', type: 'button', onclick: (e) => { drop.add(c.id); e.target.previousSibling.textContent = 'Will be left out'; } }, 'Leave out') : null));
      };
      drawFrom();
      return [h('p', { class: 'small', text: `${r.audio ? 'This lesson has a voice.' : 'This lesson has no voice yet. Its words are shown as text.'} It has ${plural(s.cues.length, 'spoken line')}, ${s.cues.filter((c) => c.file).length} with a recording.` }),
        section('1. Choose whose voice', null, h('div', { class: 'ts-fields' }, field('Voice from', from)), paidBox),
        section('2. Check each line', 'You can change the words that are spoken. For your own voice, record each line as a separate file (WAV, MP3, OGG or M4A) and upload it.', h('ol', { class: 'ts-lines' }, s.cues.map(line))),
        section('3. Save the voice', 'The lesson is timed again to fit the voice. It is saved as a new draft version, so you can go back. Listen to the whole lesson before you approve it.', h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => attempt(async () => outcome(await studio('sound', body_({ paid: paid() })), 'The voice was added.')) }, 'Save this voice'), h('button', { class: 'btn', type: 'button', onclick: () => attempt(async () => { const x = await studio('sound-plan', body_({})); tell(x.lines ? `${x.lines} of ${plural(x.of, 'line')}. ${x.requests ? `${plural(x.requests, 'paid request')}, about INR ${x.costInr} (an estimate, not a bill). ` : 'Free. '}Length ${lengthText(x.before)} before, ${lengthText(x.after)} after${x.requests ? ' (estimated)' : ''}.` : 'No line has a recording yet.'); }) }, 'Check cost and length')), h('div', {}, foot)),
        r.audio ? section('Remove the voice', 'The lesson goes back to text only. Your uploaded recordings are kept.', h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => attempt(async () => outcome(await studio('sound', { job: r.job, lesson: r.lessonId, remove: true }), 'The voice was removed.')) }, 'Remove voice'))) : null];
    }
    const history = () => [h('p', { class: 'small', text: 'No revision is overwritten. An approved one stays approved until a person approves a newer one.' }), table('Revisions', [th('Revision'), th('Status'), th('Length', 'hide-s'), th('Sound', 'hide-s'), th('Action')], h('tbody', {}, d.revisions.map((x) => h('tr', {}, h('td', { text: `r${x.revision}` }), h('td', { class: 'w' }, x.status === 'approved' ? `Approved by ${x.approvedBy}` : x.playable ? 'Draft' : 'Not made', x.note ? h('small', { class: 'muted', text: ` ${x.note}` }) : null), h('td', { class: 'hide-s', text: lengthText(x.seconds) }), h('td', { class: 'hide-s', text: x.audio ? 'Yes' : 'No' }),
      h('td', { class: 'ts-do' }, x.playable ? h('button', { class: 'btn sm', type: 'button', 'aria-label': `Play revision ${x.revision}`, onclick: () => play(r, x.revision, `${nameOf(r)}, revision ${x.revision}`) }, 'Play') : null, x.source ? h('button', { class: 'btn sm', type: 'button', 'aria-label': `Restore revision ${x.revision}`, onclick: () => attempt(async () => outcome(await studio('restore', { job: r.job, lesson: r.lessonId, revision: x.revision }), `Revision ${x.revision} was brought back.`)) }, 'Restore') : null)))))];
    show(tab); return dlg;
  }
  function openOther(r) {
    const msg = h('p', { class: 'ts-why', role: 'status' }), file = h('input', { type: 'file', accept: '.json', onchange: async () => { try { await studio('attach-source', { id: r.import, text: await file.files[0].text() }); dlg.close(); await again('Source added. Press “Copy to a collection” to edit it or add a voice.'); } catch (e) { msg.textContent = e.message; } } });
    const facts = [['Status', stateText(r)], ['Lesson id', r.itemId], ['Class', r.classLevel], ['Subject', r.subject], ['Length', lengthText(r.seconds)], ['Voice', audioText(r)], ['Source', r.source]];
    const dlg = dialog(r.title, h('div', { class: 'ts-form' }, h('dl', { class: 'ts-facts' }, facts.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])), h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => play(r) }, 'Play'), r.kind === 'saved' || r.sourced ? h('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); copyTo([r]); } }, 'Copy to a collection') : null),
      r.kind === 'saved' ? section('Edit it or add a voice', 'This lesson belongs to Curriculum and is not changed here. Press “Copy to a collection” and work on the copy.')
        : r.sourced ? section('Edit it or add a voice', 'Its source is added. Press “Copy to a collection” and work on the copy.')
          : section('Edit it or add a voice', 'This is a finished lesson (.ves), so it can only be played. To change it, add the .json file it was made from. The two must match exactly.', field('Lesson source (.json)', file)), msg), () => {}, 'ts-drawer'); return dlg;
  }

  // ---- many lessons ------------------------------------------------------------------------------------------------------------------------------
  const collectionPick = () => select([['', 'Choose'], ...live().map((c) => [c.id, c.name])], live().length === 1 ? live()[0].id : '');
  function askCollection(title, text, label, go) {
    const pick = collectionPick(), msg = h('p', { class: 'ts-why', role: 'status' }); if (!live().length) { say('Make a collection in Create first.'); return; }
    const dlg = dialog(title, h('div', { class: 'ts-form' }, h('p', { text }), field('Collection', pick), msg, h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (!pick.value) { msg.textContent = 'Choose a collection.'; return; } dlg.close(); try { await go(pick.value); } catch (e) { say(e.message); } } }, label))));
  }
  const copyTo = (list, texts = null) => askCollection('Copy to a collection', `${plural(texts?.length ?? list.length, 'lesson')} will be added as new drafts with their own ids. The originals are not changed.`, 'Copy', async (collection) => {
    say('Copying…'); const from = texts ?? list.map((r) => (r.kind === 'saved' ? { manifestId: r.manifestId, itemId: r.itemId } : r.kind === 'import' ? { import: r.import } : { job: r.job, lesson: r.lessonId }));
    const bad = [], done = await studio('copy', { collection, from }), failed = done.results.filter((x) => !x.ok); for (const x of failed) bad.push([x.title, x.errors[0]]); picked.clear(); f.drawing = f.section = ''; await again(report(done.results.length - failed.length, failed.length, 'copied')); if (bad.length) dialog('Not copied', h('ul', { class: 'small ts-form' }, bad.map(([n, e]) => h('li', { text: `${n}: ${e}` }))));
  });
  const moveTo = (list) => askCollection('Move to a collection', `${plural(new Set(list.map((r) => r.topicId)).size, 'topic')} will move with all their variants. Ids, files and revisions stay the same.`, 'Move', async (to) => {
    const topics = [...new Map(list.filter((r) => r.collection !== to).map((r) => [r.topicId, r])).values()], r = await bulkRun('Moving topics', topics, nameOf, (x) => studio('topic', { collection: x.collection, id: x.topicId, to })); await again(report(r.ok, r.bad, 'moved'));
  });
  const remakeAll = async (list, choices) => { const r = await bulkRun('Putting lessons back in the queue', list, nameOf, (x) => studio('remake', { job: x.job, lesson: x.lessonId, choices })); await again(`${report(r.ok, r.bad, 'waiting in Create')} Nothing is sent until you start the batch there.`); };
  function look(list) {
    const style = select(LOOKS.styles, ''), who = select(LOOKS.tutors(), ''), msg = h('p', { class: 'ts-why', role: 'status' });
    const dlg = dialog('Change look', h('div', { class: 'ts-form' }, h('p', { text: `${plural(list.length, 'lesson')}. Each change is a new revision. Where the board was drawn for the old look, the lesson has to be made again, and you are asked first.` }), h('div', { class: 'ts-fields' }, field('Style', style), field('Tutor', who)), msg, h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const choices = { ...(style.value ? { style: style.value } : {}), ...(who.value ? { character: who.value } : {}) }; if (!Object.keys(choices).length) { msg.textContent = 'Choose a style or a tutor.'; return; } dlg.close(); const redo = [];
      const r = await bulkRun('Changing the look', list, nameOf, async (x) => { const a = await studio('look', { job: x.job, lesson: x.lessonId, choices, keep: true }); if (!a.ok) { if (a.remake && !x.copy) redo.push(x); throw new Error(a.errors.join(' ')); } }); await again(report(r.ok, r.bad, 'changed'));
      if (redo.length) { const ask = dialog('Make these again?', h('div', { class: 'ts-form' }, h('p', { text: `${plural(redo.length, 'lesson')} can only get this look if an AI makes the lesson again. The words will differ. The present revisions stay.` }), h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => { ask.close(); remakeAll(redo, choices); } }, 'Put them in the queue')))); }
    } }, 'Change'))));
  }
  function variants(list) {
    const choices = {}, count = select([1, 2, 3, 4].map((n) => [n, plural(n, 'variant')]), 1), type = select([['', 'Same type'], ...TYPES.map((t) => [t.id, t.label])], '', (v) => { delete choices.card; delete choices.approach; Object.assign(choices, typeChoices(v) ?? {}); }), msg = h('p', { class: 'ts-why', role: 'status' });
    const dlg = dialog('Make variants', h('div', { class: 'ts-form' }, h('p', { text: `New lessons on ${plural(new Set(list.map((r) => r.topicId)).size, 'topic')}, planned as batches in Create. The present lessons are not changed.` }), h('div', { class: 'ts-fields' }, field('How many', count), field('Type', type), choicePicker(choices)), msg, h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      dlg.close(); const by = new Map(); for (const r of list) by.set(r.collection, { name: r.collectionName, topics: new Set([...(by.get(r.collection)?.topics ?? []), r.topicId]) }); let made = 0; const left = [];
      const r = await bulkRun('Planning variants', [...by], ([, g]) => g.name, async ([collection, g]) => { const x = await studio('batch', { collection, topics: [...g.topics], settings: { again: true, variants: Number(count.value), mode: 'mix', choices } }); made += x.lessons; left.push(...x.left); }); await again(`${plural(made, 'variant')} planned in ${plural(r.ok, 'batch', 'batches')}. Start them in Create, or export their prompts.${left.length ? ` Left out: ${left.map((l) => `${l.title} (${l.reason})`).join('; ').slice(0, 300)}` : ''}`);
    } }, 'Plan them'))));
  }
  async function voices(list) {
    const files = h('input', { type: 'file', multiple: true, accept: 'audio/*,.wav,.mp3,.ogg,.m4a' }), agree = h('input', { type: 'checkbox' }), budget = h('input', { type: 'number', min: 1, max: 500, value: 20 }), msg = h('p', { class: 'ts-why', role: 'status', text: 'Reading the lines…' }), body = h('div', { class: 'ts-form' }, msg), dlg = dialog(`Add voice to ${plural(list.length, 'lesson')}`, body);
    const read = []; for (const r of list) { try { const d = await studio(`lesson?job=${r.job}&id=${r.lessonId}`); read.push({ ...r, title: nameOf(r), cues: d.sound?.cues ?? [], voices: d.sound?.voices ?? [], key: d.sound?.key }); } catch (e) { msg.textContent = e.message; } } msg.textContent = '';
    const voice = select((read[0]?.voices ?? []).map((v) => [v, v.replace(/_/g, ' ')]), ''), run = async (title, items, fn) => { dlg.close(); const r = await bulkRun(title, items, (x) => x.title, async (x) => { const a = await fn(x); if (!a.ok) throw new Error(a.errors.join(' ')); }); await again(`${report(r.ok, r.bad, 'done')} Each one is a new draft revision.`); };
    put(body, h('p', { text: `${plural(read.reduce((n, l) => n + l.cues.length, 0), 'spoken line')} in ${plural(read.length, 'lesson')}.` }), section('Use your own recordings (free)', null, h('ol', { class: 'ts-steps' }, h('li', { text: 'Save the script. It lists every line and the file name to use.' }), h('li', { text: 'Record each line and save it under that file name.' }), h('li', { text: 'Choose all the recordings below and add them.' })),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => saveBytes(scriptCsv(read), downloadName({ ...(read.length === 1 ? namesOf(read[0]) : { title: `${plural(read.length, 'lesson')}` }), part: 'NARRATION-SCRIPT', id: read.map((x) => x.key).join(), ext: 'csv' })) }, 'Save the script')), field('Your recordings', files, 'WAV, MP3, OGG or M4A. Lines without a recording stay as text.'), h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const all = [...files.files], m = matchRecordings(all.map((x) => x.name), read); if (!m.hit.length) { msg.textContent = 'No file name matches a line. Use the names in the script.'; return; }
        const by = new Map(); for (const x of m.hit) by.set(x.lessonId, [...(by.get(x.lessonId) ?? []), x]); if (m.miss.length) say(`Not used: ${m.miss.slice(0, 5).join(', ')}${m.miss.length > 5 ? '…' : ''}`);
        await run('Adding recordings', read.filter((l) => by.has(l.lessonId)), async (l) => { for (const x of by.get(l.lessonId)) await studio('recording', { job: x.job, lesson: x.lessonId, cue: x.cue, name: all[x.i].name, data: await base64(all[x.i]) }); return studio('sound', { job: l.job, lesson: l.lessonId, source: 'files' }); });
      } }, 'Add these recordings'))), section('Use the computer voice (Sarvam, paid)', 'Nothing is sent and nothing is paid until you agree below and press “Make the voice”.', read.some((l) => l.key) ? null : h('p', { class: 'small ts-bad', text: 'The paid voice is not set up on this computer, so it cannot run.' }), h('div', { class: 'ts-fields' }, field('Voice', voice), field('Budget for all, in rupees', budget)), h('label', { class: 'ts-check' }, agree, 'I agree to pay for these lines, up to this budget'),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: async () => { msg.textContent = 'Counting…'; let n = 0, inr = 0; try { for (const l of read) { const x = await studio('sound-plan', { job: l.job, lesson: l.lessonId, source: 'voice', voice: voice.value }); n += x.requests; inr += x.costInr; } msg.textContent = `${plural(n, 'paid request')}, about INR ${inr.toFixed(2)}. An estimate, not a bill.`; } catch (e) { msg.textContent = e.message; } } }, 'Check the cost'),
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (!agree.checked) { msg.textContent = 'Confirm the payment first. Nothing was sent.'; return; } let left = Number(budget.value); await run('Making the voice', read, async (l) => { const x = await studio('sound-plan', { job: l.job, lesson: l.lessonId, source: 'voice', voice: voice.value }); if (x.costInr > left) throw new Error('Your budget is used up. Nothing was sent for this lesson.'); const a = await studio('sound', { job: l.job, lesson: l.lessonId, source: 'voice', voice: voice.value, paid: { confirm: true, budgetInr: left } }); left -= x.costInr; return a; }); } }, 'Make the voice'))),
      section('Remove the voice', 'These lessons go back to text only.', h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => run('Removing the voice', read, (l) => studio('sound', { job: l.job, lesson: l.lessonId, remove: true })) }, 'Remove voice'))), msg);
  }
  function bringIn() {
    const one = h('input', { type: 'file', accept: '.ves', multiple: true }), dir = h('input', { type: 'file', multiple: true }), src = h('input', { type: 'file', accept: '.json', multiple: true }); dir.webkitdirectory = true;
    const pack = async (list) => Promise.all(list.map(async (x) => ({ path: x.webkitRelativePath || x.name, data: await base64(x) })));
    /** A chosen folder may hold many lesson folders; each lesson.ves with its own manifest and assets is one import. */
    const groups = (all) => { const at = (x) => (x.webkitRelativePath || x.name).split('/').slice(0, -1).join('/'), heads = all.filter((x) => x.name.endsWith('.ves')); return heads.map((v) => ({ name: at(v) || v.name, files: all.filter((x) => x === v || (at(x) === at(v) && x.name === 'manifest.json') || at(x) === `${at(v)}/assets`) })); };
    const go = async (list) => { if (!list.length) return; dlg.close(); const r = await bulkRun('Importing', list, (x) => x.name, async (x) => studio('import-ves', { name: x.name, files: await pack(x.files) })); f.archived = false; f.drawing = f.section = ''; await again(report(r.ok, r.bad, 'imported for preview')); };
    const msg = h('p', { class: 'ts-why', role: 'status' }), button = (text, cls, onclick) => h('div', { class: 'row' }, h('button', { class: cls, type: 'button', onclick }, text));
    const dlg = dialog('Import lessons', h('div', { class: 'ts-form' }, h('p', { text: 'Bring in lessons that were made somewhere else. Choose by the kind of file you have.' }), msg,
      section('Lesson source (.json)', 'You can play it, edit it, add a voice and export it. Each file becomes a new draft in a collection you choose.', field('Choose .json files', src),
        button('Import to edit', 'btn primary', async () => { const texts = await Promise.all([...src.files].map(async (x) => ({ name: x.name, text: await x.text() }))); if (!texts.length) { msg.textContent = 'Choose one or more .json files first.'; return; } dlg.close(); copyTo([], texts); })),
      section('Finished lesson (.ves)', 'You can only play it. To edit it or add a voice, you also need the .json file it was made from.', field('Choose .ves files', one), field('Or choose a folder', dir, 'Use this when the lesson has sound or pictures, so that they come with it.'),
        button('Import to play', 'btn', () => { const all = [...[...one.files].map((x) => ({ name: x.name, files: [x] })), ...groups([...dir.files])]; if (!all.length) { msg.textContent = dir.files.length ? 'That folder has no .ves file.' : 'Choose a .ves file or a folder first.'; return; } void go(all); })),
      section('Answer from an AI', 'This is a third kind of file. For one lesson, paste it in Quick Teacher. For a batch, press “Import replies” in Teacher Studio, Create.')));
  }

  const run = async (id) => {
    const list = chosen(), [r] = list;
    try {
      if (id === 'preview') await play(r); else if (id === 'edit' || id === 'layout') await open(r, id); else if (id === 'video') videoDialog(r); else if (id === 'audio') { if (list.length === 1) await open(r, 'sound'); else await voices(list); }
      else if (id === 'export') exportDialog({ lessons: itemsOf(list) }, plural(list.length, 'selected lesson'), say); else if (id === 'variants') variants(list); else if (id === 'look') look(list); else if (id === 'remake') await remakeAll(list, {}); else if (id === 'copy') copyTo(list); else if (id === 'move') moveTo(list);
      else if (id === 'archive') { const on = !list.every((x) => x.archived), n = (await studio('archive', { items: itemsOf(list), on })).changed; picked.clear(); await again(on ? `${plural(n, 'lesson')} archived. Nothing was deleted; Filters can show them.` : `${plural(n, 'lesson')} restored.`); }
      else if (id === 'quick') { say('Opening the lesson…'); const d = await api('/api/curriculum/draft', { manifestId: r.manifestId, itemId: r.itemId }); sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, flowVersion: 1, updatedAt: Date.now() })); window.location.href = '/create/explanation?teacher=4'; }
      else { const ves = id === 'saveVes', name = ves ? 'lesson.ves' : 'manifest.json', file = downloadName({ ...namesOf(r), part: [r.variant, r.revision ? `R${r.revision}` : '', ves ? '' : 'MANIFEST'].filter(Boolean).join('-'), id: r.key, ext: ves ? 'ves' : 'json' }); saveBytes(await api(fileUrl(r, name)), file); say(`Saved ${file}.`); }
    } catch (e) { say(`That did not work: ${e.message}`); }
  };

  // ---- the table ------------------------------------------------------------------------------------------------------------------------------------
  const status = h('ul', { class: 'ts-status', 'aria-label': 'Status' }), list = h('div', {}), bar = h('div', { class: 'ts-act', role: 'group', 'aria-label': 'Actions for the selected lessons' }), count = h('span', { class: 'ts-count', role: 'status' }), change = () => { page = 0; draw(); };
  const kindLine = h('p', { class: 'small muted', role: 'status' }), menu = h('div', { class: 'ts-menu' }), filters = popup('ts-filters', 'Filters', menu), filterButton = filters.querySelector('summary'), KEYS = [['drawing', 'Kind of picture'], ['classLevel', 'Class'], ['subject', 'Subject'], ['collection', 'Collection'], ['source', 'Source']];
  const drawFilters = () => put(menu, KEYS.map(([key, text]) => field(text, select([['', 'All'], ...(key === 'drawing' ? Object.entries(DRAWING) : optionsOf(rows, key))], f[key], (v) => { f[key] = v; if (key === 'drawing') f.section = ''; change(); }))), h('label', { class: 'ts-check' }, h('input', { type: 'checkbox', checked: f.archived, onchange: (e) => { f.archived = e.target.checked; picked.clear(); change(); } }), 'Show archived lessons'),
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { Object.assign(f, { classLevel: '', subject: '', collection: '', source: '', drawing: '', section: '', archived: false }); drawFilters(); change(); menu.querySelector('select').focus(); } }, 'Clear'), h('button', { class: 'btn primary', type: 'button', onclick: () => { filters.open = false; filterButton.focus(); } }, 'Done')));
  function drawBar(here) {
    const n = picked.size, a = actionsFor(chosen()), away = n - here; bar.classList.toggle('none', !n);
    put(bar, h('strong', { text: `${n} selected${away > 0 ? `, ${away} on other pages` : ''}` }), a.bar.map((x) => action(x, run, say)), popup('ts-more', 'More', h('div', { class: 'ts-menu' }, a.more.map((x) => h('button', { type: 'button', 'aria-disabled': x.reason ? 'true' : false, onclick: () => (x.reason ? say(x.reason) : run(x.id)) }, x.label, x.reason && n ? h('small', { text: x.reason }) : null)))), n ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { picked.clear(); draw(); } }, 'Clear') : null, why);
    say(n ? '' : 'Tick lessons to work on them, or press a name to open one.');
  }
  function draw() {
    const base = filterRows(rows, { ...f, status: 'all' }), shown = filterRows(rows, f), current = STATUS.find((s) => s.id === f.status), set = KEYS.filter(([k]) => f[k]).length + Number(f.archived), pages = Math.ceil(shown.length / PAGE), keys = new Set(shown.map((r) => r.key)); page = Math.min(page, Math.max(0, pages - 1));
    for (const k of [...picked]) if (!keys.has(k)) picked.delete(k); // an action never touches a lesson that a filter hides
    const focus = status.contains(document.activeElement) ? f.status : null; put(status, STATUS.map((s) => h('li', {}, h('button', { type: 'button', 'data-status': s.id, 'aria-pressed': String(s.id === f.status), onclick: () => { f.status = s.id; change(); } }, s.label, h('span', { class: 'n', text: String(filterRows(base, { status: s.id, archived: f.archived }).length) })))));
    const other = f.section ? filterRows(rows, { ...f, section: '' }).length - shown.length : 0;
    put(kindLine, other > 0 ? [`You are in the ${DRAWING[f.section]} section. ${plural(other, 'lesson')} of another kind ${other === 1 ? 'is' : 'are'} hidden. `, h('button', { class: 'btn sm', type: 'button', onclick: () => { f.section = ''; change(); } }, 'Show all kinds')] : null);
    if (focus) status.querySelector(`[data-status="${focus}"]`)?.focus(); filterButton.textContent = set ? `Filters (${set})` : 'Filters'; count.textContent = `${shown.length} of ${rows.length} lessons`;
    const now = shown.slice(page * PAGE, (page + 1) * PAGE), all = h('input', { type: 'checkbox', 'aria-label': `Select all ${plural(shown.length, 'lesson')} in this list`, onchange: () => { for (const r of shown) { if (all.checked) picked.add(r.key); else picked.delete(r.key); } paintAll(); } });
    const paint = [() => { const n = shown.filter((r) => picked.has(r.key)).length; all.checked = n > 0 && n === shown.length; all.indeterminate = n > 0 && n < shown.length; }], paintAll = () => { for (const p of paint) p(); drawBar(now.filter((r) => picked.has(r.key)).length); };
    const line = (r) => {
      const box = h('input', { type: 'checkbox', 'aria-label': `Select ${nameOf(r)}`, onchange: () => { if (box.checked) picked.add(r.key); else picked.delete(r.key); paintAll(); } });
      const tr = h('tr', {}, h('td', { class: 'c' }, box), h('td', { class: 't', title: nameOf(r) }, h('button', { class: 'ts-name', type: 'button', onclick: () => open(r) }, nameOf(r)), r.error ? h('details', { class: 'ts-err' }, h('summary', { text: r.failed ? 'What went wrong' : 'Note' }), h('p', { text: r.error })) : null), h('td', { class: 'hide-s', text: r.classLevel }), h('td', { class: 'hide-s', text: r.collectionName }), h('td', {}, h('span', { class: `ts-state${r.stale || r.failed ? ' stale' : ''}`, text: stateText(r) })), h('td', { class: 'hide-s', text: audioText(r) }), h('td', { class: 'hide-s', text: r.revision ? `r${r.revision}` : '—' }), h('td', { class: 'hide-s', text: lengthText(r.seconds) }));
      paint.push(() => { box.checked = picked.has(r.key); tr.setAttribute('aria-selected', String(box.checked)); }); return tr;
    };
    const turn = (d) => h('button', { class: 'btn sm', type: 'button', disabled: d < 0 ? page === 0 : page >= pages - 1, onclick: () => { page += d; draw(); } }, d < 0 ? 'Previous' : 'Next');
    put(list, shown.length ? table('Lessons', [h('th', { scope: 'col', class: 'c' }, all), th('Lesson'), th('Class', 'hide-s'), th('Collection', 'hide-s'), th('Status'), th('Voice', 'hide-s'), th('Version', 'hide-s'), th('Length', 'hide-s')], h('tbody', {}, now.map(line))) : rows.length ? empty(current.note ? `${current.label}: nothing to show.` : 'No lessons match.', current.note ?? 'Change the search or the filters.') : empty('No saved lessons yet.', 'Lessons made in Create or from Curriculum appear here.', h('a', { href: studioPath('create'), text: 'Open Create' })),
      pages > 1 ? h('div', { class: 'row ts-pages' }, turn(-1), h('span', { text: `Page ${page + 1} of ${pages}` }), turn(1)) : null);
    bar.hidden = !shown.length; paintAll();
  }
  await load(); drawFilters(); draw();
  put(host, status, h('div', { class: 'ts-bar' }, h('input', { type: 'search', 'aria-label': 'Search lessons', placeholder: 'Search lessons', oninput: (e) => { f.query = e.target.value; change(); } }), filters, h('button', { class: 'btn', type: 'button', onclick: bringIn }, 'Import a file'), count), kindLine, bar, list);
  window.addEventListener('vession:kind', function follow() { if (!host.isConnected) { window.removeEventListener('vession:kind', follow); return; } f.section = currentKind(); f.drawing = ''; drawFilters(); change(); });
  // links from the home page: ?do=import opens the form; ?do=voice and ?do=export say what to press
  const todo = params.get('do'); if (todo === 'import') window.setTimeout(bringIn, 0); else if (todo === 'voice') say('To add a voice: tick one or more lessons in the list, then press Add voice.'); else if (todo === 'export') say('To export: tick one or more lessons in the list, then press Export.');
  const asked = params.get('open'), row = asked && rows.find((r) => r.key === asked); if (row) window.setTimeout(() => open(row, params.get('tab') ?? 'details'), 0);
  return host;
}
