// Vession Console page. All text from the server or from a lesson is shown with textContent only;
// nothing is parsed as HTML or evaluated.
import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer } from '@vession/player';

const TOKEN = document.querySelector('meta[name="console-token"]')?.getAttribute('content') ?? '';
const $ = (id) => document.getElementById(id);
const state = { ref: null, player: null, busy: false, shotUrl: null };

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
  const status = $('status');
  status.textContent = text;
  status.className = kind;
}

function setBusy(busy) {
  state.busy = busy;
  for (const id of ['doctor', 'validate', 'compile', 'review', 'create', 'load', 'save']) $(id).disabled = busy;
}

function setCurrent(ref) {
  state.ref = ref;
  $('current').textContent = ref ?? 'none chosen';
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
    say(`${job.label}: ${job.exitCode === 0 ? 'finished' : `stopped (exit ${job.exitCode})`}`, job.exitCode === 0 ? 'ok' : 'bad');
    await showResult(job);
    return job;
  } catch (error) {
    say(error.message, 'bad');
    return null;
  } finally {
    setBusy(false);
  }
}

async function showResult(job) {
  if (!job.runId) return;
  $('result').hidden = false;
  try {
    const { text } = await api(`/api/report?run=${encodeURIComponent(job.runId)}`);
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
  for (const file of files) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = file.endsWith('.model.json') ? 'Use the AI draft as my lesson' : 'Use the starter skeleton as my lesson';
    button.addEventListener('click', async () => {
      try {
        const saved = await api('/api/adopt', { run, file });
        await refreshLessons(saved.ref);
        await openLesson(saved.ref);
        say(`Saved as ${saved.ref}. Now validate, compile and review it.`, 'ok');
      } catch (error) { say(error.message, 'bad'); }
    });
    box.append(button);
  }
}

// --- actions ----------------------------------------------------------------------------------------

async function ensureLesson() {
  if (!state.ref) { say('Open or save a lesson first (step 1).', 'bad'); return null; }
  return state.ref;
}

for (const action of ['validate', 'compile', 'review']) {
  $(action).addEventListener('click', async () => {
    const ref = await ensureLesson();
    if (ref) await runJob({ action, ref });
  });
}
$('doctor').addEventListener('click', () => runJob({ action: 'doctor' }));

$('load').addEventListener('click', async () => {
  const ref = $('lessons').value;
  if (!ref) { say('There are no lessons yet. Paste one below.', 'warn'); return; }
  try { await openLesson(ref); say(`Opened ${ref}.`, 'ok'); } catch (error) { say(error.message, 'bad'); }
});

$('file').addEventListener('change', () => {
  const file = $('file').files?.[0];
  if (!file) return;
  if (file.size > 10_000_000) { say('That file is larger than 10 MB.', 'bad'); return; }
  const reader = new FileReader();
  reader.addEventListener('load', () => { $('source').value = String(reader.result ?? ''); say(`Loaded ${file.name}. Save it to use it.`); });
  reader.readAsText(file);
});

$('save').addEventListener('click', async () => {
  try {
    const saved = await api('/api/lesson', { text: $('source').value });
    await refreshLessons(saved.ref);
    setCurrent(saved.ref);
    say(saved.unwrapped ? `Saved as ${saved.ref} (taken from the AI reply’s lessonSource).` : `Saved as ${saved.ref}.`, 'ok');
  } catch (error) { say(error.message, 'bad'); }
});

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
    if (job && mode() === 'prompt' && job.exitCode === 0) say('Brief saved and hand-off prompt written. Give it to an AI, then come back and paste the reply.', 'ok');
  } catch (error) { say(error.message, 'bad'); }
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
    const ref = await ensureLesson();
    if (!ref) return;
    try { download(await api(`/api/output?ref=${encodeURIComponent(ref)}&kind=${kind}`), `${ref.split('/')[1]}.${extension}`); }
    catch { say('Compile the lesson first.', 'bad'); }
  });
}

$('preview').addEventListener('click', async () => {
  const ref = await ensureLesson();
  if (!ref) return;
  try {
    const blob = await api(`/api/output?ref=${encodeURIComponent(ref)}&kind=ves`);
    const lesson = decodeLessonStrict(new Uint8Array(await blob.arrayBuffer()));
    state.player?.destroy();
    $('player').replaceChildren();
    $('player-box').hidden = false;
    state.player = mountPlayer($('player'), lesson);
    say('Ready. Press Play in the player below. It makes no network calls.', 'ok');
  } catch (error) { say(error.message === 'not compiled yet' ? 'Compile the lesson first.' : error.message, 'bad'); }
});

$('shot-pick').addEventListener('change', () => { showShot().catch((error) => say(error.message, 'bad')); });
window.addEventListener('pagehide', () => state.player?.destroy(), { once: true });

refreshLessons().catch((error) => say(error.message, 'bad'));
