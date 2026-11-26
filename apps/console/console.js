// Vession Console page. All text from the server or from a lesson is shown with textContent only;
// nothing is parsed as HTML or evaluated.
import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer } from '@vession/player';

const TOKEN = document.querySelector('meta[name="console-token"]')?.getAttribute('content') ?? '';
const $ = (id) => document.getElementById(id);
const state = { ref: null, player: null, shotUrl: null };
const BUSY_BUTTONS = ['doctor', 'validate', 'compile', 'cplay', 'review', 'create', 'load', 'save'];

async function api(path, body) {
  const options = body === undefined
    ? { headers: { 'x-console-token': TOKEN } }
    : { method: 'POST', headers: { 'x-console-token': TOKEN, 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const response = await fetch(path, options);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try { message = (await response.json()).error ?? message; } catch { /* not JSON */ }
    throw new Error(message);
  }
  return path.startsWith('/api/shot') || path.startsWith('/api/output') ? response.blob() : response.json();
}

function say(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

/** A failure: a short headline, and the full multi-line reason in the output box. */
function problem(message) {
  const [first, ...rest] = String(message).split('\n');
  say(first, 'bad');
  if (rest.length > 0) { $('log').hidden = false; $('log').textContent = message; }
}

function setBusy(busy) {
  for (const id of BUSY_BUTTONS) { const button = $(id); if (button) button.disabled = busy; }
}

function setCurrent(ref) {
  state.ref = ref;
  $('current').textContent = ref ?? 'none chosen yet';
}

function showNotes(notes) {
  const list = $('notes-list');
  list.replaceChildren();
  for (const note of notes ?? []) {
    const item = document.createElement('li');
    item.textContent = note;
    list.append(item);
  }
  $('notes').hidden = !notes || notes.length === 0;
}

async function refreshLessons(select) {
  const { lessons } = await api('/api/lessons');
  const pick = $('lessons');
  pick.replaceChildren();
  for (const lesson of lessons) {
    const option = document.createElement('option');
    option.value = lesson.ref;
    option.textContent = lesson.dir === 'local' ? `${lesson.id}  (mine)` : `${lesson.id}  (${lesson.dir})`;
    pick.append(option);
  }
  if (select) pick.value = select;
}

async function openLesson(ref) {
  const { text } = await api(`/api/lesson?ref=${encodeURIComponent(ref)}`);
  $('source').value = text;
  setCurrent(ref);
  showNotes([]);
}

/** Send lesson text to the server, which converts it if needed, validates the id and saves it. */
async function saveText(text, from) {
  try {
    const saved = await api('/api/lesson', { text });
    await refreshLessons(saved.ref);
    setCurrent(saved.ref);
    $('source').value = saved.text;
    $('log').hidden = true;
    showNotes(saved.notes);
    const how = saved.converted ? ' (converted from the proposal format)' : saved.unwrapped ? ' (taken from the AI reply)' : '';
    say(`Opened ${from ?? saved.ref}${how}. Now press “Compile and play”.`, 'ok');
    return saved;
  } catch (error) {
    showNotes([]);
    problem(error.message);
    return null;
  }
}

async function readFile(file) {
  if (!file) return;
  if (file.size > 10_000_000) { problem('That file is larger than 10 MB.'); return; }
  say(`Reading ${file.name}…`);
  const text = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(String(reader.result ?? '')));
    reader.addEventListener('error', () => reject(new Error('The file could not be read.')));
    reader.readAsText(file);
  }).catch((error) => { problem(error.message); return null; });
  if (text !== null) await saveText(text, file.name);
}

// --- running a command and following its output --------------------------------------------------

async function runJob(payload) {
  setBusy(true);
  $('log').hidden = false;
  $('log').textContent = '';
  $('result').hidden = true;
  say('Running…');
  try {
    let job = await api('/api/run', payload);
    while (job.status === 'running') {
      $('log').textContent = job.output || 'Started…';
      await new Promise((resolve) => setTimeout(resolve, 700));
      job = await api(`/api/job?id=${encodeURIComponent(job.id)}`);
    }
    $('log').textContent = job.output;
    say(`${job.label}: ${job.exitCode === 0 ? 'finished' : `stopped (exit ${job.exitCode}); see the output below`}`, job.exitCode === 0 ? 'ok' : 'bad');
    await showResult(job);
    return job;
  } catch (error) {
    problem(error.message);
    return null;
  } finally {
    setBusy(false);
  }
}

async function showResult(job) {
  if (!job.runId) return;
  try {
    const { text } = await api(`/api/report?run=${encodeURIComponent(job.runId)}`);
    $('result').hidden = false;
    $('report').hidden = false;
    $('report').textContent = text;
  } catch { $('report').hidden = true; }
  if (job.action === 'review') await showShots(job.runId);
  if (job.action === 'create') await showDrafts(job.runId);
}

async function showShots(run) {
  const { files } = await api(`/api/shots?run=${encodeURIComponent(run)}`);
  $('shots').hidden = files.length === 0;
  const pick = $('shot-pick');
  pick.replaceChildren();
  for (const file of files) {
    const option = document.createElement('option');
    option.value = file;
    option.textContent = file.replace(/\.png$/, '');
    pick.append(option);
  }
  pick.dataset.run = run;
  if (files.length > 0) await showShot();
}

async function showShot() {
  const pick = $('shot-pick');
  const blob = await api(`/api/shot?run=${encodeURIComponent(pick.dataset.run)}&file=${encodeURIComponent(pick.value)}`);
  if (state.shotUrl) URL.revokeObjectURL(state.shotUrl);
  state.shotUrl = URL.createObjectURL(blob);
  $('shot').src = state.shotUrl;
}

async function showDrafts(run) {
  const { files } = await api(`/api/draft?run=${encodeURIComponent(run)}`);
  const box = $('drafts');
  box.replaceChildren();
  box.hidden = files.length === 0;
  if (files.length > 0) $('result').hidden = false;
  for (const file of files) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = file.endsWith('.model.json') ? 'Use the AI draft as my lesson' : 'Use the starter skeleton as my lesson';
    button.addEventListener('click', async () => {
      try {
        const saved = await api('/api/adopt', { run, file });
        await refreshLessons(saved.ref);
        await openLesson(saved.ref);
        say(`Saved as ${saved.ref}. Now compile and play it.`, 'ok');
      } catch (error) { problem(error.message); }
    });
    box.append(button);
  }
}

// --- actions ----------------------------------------------------------------------------------------

function ensureLesson() {
  if (state.ref) return state.ref;
  say('Choose a lesson file first (the big button at the top).', 'bad');
  return null;
}

async function preview() {
  const ref = ensureLesson();
  if (!ref) return false;
  try {
    const blob = await api(`/api/output?ref=${encodeURIComponent(ref)}&kind=ves`);
    const lesson = decodeLessonStrict(new Uint8Array(await blob.arrayBuffer()));
    state.player?.destroy();
    $('player').replaceChildren();
    $('player-box').hidden = false;
    state.player = mountPlayer($('player'), lesson);
    $('player-box').scrollIntoView({ block: 'nearest' });
    say('Playing below. Press Play in the player. It makes no network calls.', 'ok');
    return true;
  } catch (error) {
    problem(error.message === 'not compiled yet' ? 'Compile the lesson first.' : error.message);
    return false;
  }
}

for (const action of ['validate', 'review']) {
  $(action).addEventListener('click', async () => {
    const ref = ensureLesson();
    if (ref) await runJob({ action, ref });
  });
}

$('cplay').addEventListener('click', async () => {
  const ref = ensureLesson();
  if (!ref) return;
  const job = await runJob({ action: 'compile', ref });
  if (job?.exitCode === 0) await preview();
});

$('doctor').addEventListener('click', () => runJob({ action: 'doctor' }));

$('load').addEventListener('click', async () => {
  const ref = $('lessons').value;
  if (!ref) { say('There are no saved lessons yet. Choose a file instead.', 'warn'); return; }
  try { await openLesson(ref); say(`Opened ${ref}. Now press “Compile and play”.`, 'ok'); } catch (error) { problem(error.message); }
});

$('file').addEventListener('change', async () => {
  await readFile($('file').files?.[0]);
  $('file').value = '';
});

const drop = $('drop');
drop.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (event) => {
  event.preventDefault();
  drop.classList.remove('over');
  await readFile(event.dataTransfer?.files?.[0]);
});

$('save').addEventListener('click', async () => { await saveText($('source').value, null); });

function mode() { return document.querySelector('input[name="mode"]:checked')?.value ?? 'prompt'; }
for (const radio of document.querySelectorAll('input[name="mode"]')) {
  radio.addEventListener('change', () => {
    $('reply-box').hidden = mode() !== 'reply';
    $('send-box').hidden = mode() !== 'provider';
  });
}

$('create').addEventListener('click', async () => {
  const brief = {
    lessonId: $('b-id').value, classLevel: Number($('b-class').value), subject: $('b-subject').value, chapter: $('b-chapter').value,
    division: $('b-division').value, locale: $('b-locale').value, seconds: Number($('b-seconds').value),
    assessmentCount: Number($('b-questions').value), objectives: $('b-objectives').value,
  };
  try {
    const written = await api('/api/brief', { brief, notes: $('b-notes').value, reply: mode() === 'reply' ? $('b-reply').value : '' });
    const job = await runJob({ action: 'create', lessonId: written.lessonId, mode: mode(), confirmSend: $('b-confirm').checked });
    if (job && mode() === 'prompt' && job.exitCode === 0) say('Brief saved and hand-off prompt written. Give it to an AI, then paste the reply here.', 'ok');
  } catch (error) { problem(`Cannot create yet: ${error.message}`); }
});

// --- output: downloads and a local player ----------------------------------------------------------------

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

for (const [id, kind, extension] of [['dl-ves', 'ves', 'ves'], ['dl-manifest', 'manifest', 'manifest.json']]) {
  $(id).addEventListener('click', async () => {
    const ref = ensureLesson();
    if (!ref) return;
    try { download(await api(`/api/output?ref=${encodeURIComponent(ref)}&kind=${kind}`), `${ref.split('/')[1]}.${extension}`); }
    catch { say('Press “Compile and play” first, then download.', 'bad'); }
  });
}

$('shot-pick').addEventListener('change', () => { showShot().catch((error) => problem(error.message)); });
window.addEventListener('pagehide', () => state.player?.destroy(), { once: true });

refreshLessons().catch((error) => problem(error.message));
