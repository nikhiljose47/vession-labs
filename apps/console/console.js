/* global TextDecoder, TextEncoder, crypto */
// Vession Console page. All text from the server or from a lesson is shown with textContent only;
// nothing is parsed as HTML or evaluated.
import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer } from '@vession/player';

const TOKEN = document.querySelector('meta[name="console-token"]')?.getAttribute('content') ?? '';
const $ = (id) => document.getElementById(id);
const state = { ref: null, player: null, shotUrl: null };
const BUSY_BUTTONS = ['demo', 'audio-plan', 'inspect', 'doctor', 'validate', 'compile', 'cplay', 'review', 'create', 'load', 'save'];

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
  if ($('audio-paid')) $('audio-paid').checked = false;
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

for (const action of ['validate', 'review', 'audio-plan', 'inspect']) {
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

$('demo').addEventListener('click', async () => {
  setBusy(true);
  try {
    const { lessons } = await api('/api/lessons');
    const demo = lessons.find((lesson) => lesson.id === 'circle-starter') ?? lessons[0];
    if (!demo) throw new Error('No sample lesson found. Choose a lesson file first.');
    await openLesson(demo.ref);
    const job = await runJob({ action: 'compile', ref: demo.ref });
    if (job?.exitCode === 0 && await preview()) state.player.play();
  } catch (error) { problem(error.message); }
  finally { setBusy(false); }
});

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

// Group actions by the teacher's workflow, keeping existing handlers intact.
const lessonActions = $('cplay').parentElement;
for (const [title, ids] of [['Build and preview', ['cplay', 'validate']], ['Review and download', ['review', 'inspect', 'dl-ves', 'dl-manifest']]]) {
  const group = document.createElement('div'); group.className = 'action-group';
  const heading = document.createElement('h3'); heading.textContent = title;
  const row = document.createElement('div'); row.className = 'row';
  group.append(heading, row); lessonActions.before(group);
  for (const id of ids) row.append($(id));
}
$('audio-plan').hidden = true;
$('cplay').textContent = 'Build and open player';
let audio = null;
let audioRef = null;
const audioButtons = ['audio-open', 'audio-save', 'audio-estimate', 'audio-generate', 'audio-import', 'audio-export', 'audio-play', 'audio-download'];
BUSY_BUTTONS.push(...audioButtons);
const audioSay = (text) => { $('audio-status').textContent = text; };

function renderAudio() {
  $('audio-scenes').replaceChildren();
  for (const scene of audio.plan.scenes) {
    const box = document.createElement('div'); box.className = 'audio-scene';
    const heading = document.createElement('h3'); heading.textContent = `${scene.sceneId} (${audio.durations[scene.sceneId] / 10} seconds)`; box.append(heading);
    for (const cue of scene.cues) {
      const row = document.createElement('div'); row.className = 'audio-cue';
      const label = document.createElement('label'); label.textContent = `Spoken text · ${cue.id}`;
      const text = document.createElement('textarea'); text.rows = 3; text.value = cue.text; text.setAttribute('aria-label', `Spoken text for ${cue.id}`); text.addEventListener('input', () => { cue.text = text.value; });
      row.append(label, text);
      const timing = document.createElement('div'); timing.className = 'row';
      for (const [key, name] of [['fromTick', 'Start (seconds)'], ['toTick', 'End (seconds)']]) {
        const wrap = document.createElement('label'); wrap.textContent = name;
        const input = document.createElement('input'); input.type = 'number'; input.min = '0'; input.step = '0.1'; input.max = String(audio.durations[scene.sceneId] / 10); input.value = String(cue[key] / 10);
        input.addEventListener('input', () => { cue[key] = Math.round(Number(input.value) * 10); }); wrap.append(input); timing.append(wrap);
      }
      const remove = document.createElement('button'); remove.textContent = 'Remove cue'; remove.onclick = () => { scene.cues.splice(scene.cues.indexOf(cue), 1); renderAudio(); }; timing.append(remove); row.append(timing);
      const recording = document.createElement('input'); recording.type = 'file'; recording.accept = '.wav,.mp3,.ogg,.m4a'; recording.setAttribute('aria-label', `Recording for ${cue.id}`);
      recording.onchange = async () => {
        const file = recording.files?.[0]; if (!file) return;
        if (file.size > 7_000_000) { audioSay('Choose a recording under 7 MB.'); return; }
        try {
          await saveAudio();
          const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file); });
          await api('/api/audio-recording', { ref: audioRef, cue: cue.id, extension: file.name.split('.').pop().toLowerCase(), data });
          audioSay(`Uploaded ${file.name} for ${cue.id}. Process recordings when all cues are ready.`);
        } catch (error) { audioSay(error.message); }
      };
      const fileLabel = document.createElement('label'); fileLabel.textContent = 'Or upload your recording'; fileLabel.append(recording); row.append(fileLabel); box.append(row);
    }
    const add = document.createElement('button'); add.textContent = 'Add cue'; add.onclick = () => {
      const used = new Set(audio.plan.scenes.flatMap(s => s.cues.map(c => c.id)));
      let n = 1; while (used.has(`cue-${n}`)) n++;
      scene.cues.push({ id: `cue-${n}`, fromTick: scene.cues.at(-1)?.toTick ?? 0, toTick: audio.durations[scene.sceneId], text: '' }); renderAudio();
    }; box.append(add); $('audio-scenes').append(box);
  }
}

async function saveAudio() {
  if (!audio || audioRef !== state.ref) throw new Error('Load the narration script for the selected lesson first.');
  await api('/api/audio-plan', { ref: audioRef, plan: audio.plan });
  audioSay('Script saved. Estimate the cost or upload recordings.');
}

$('audio-open').onclick = async () => {
  const ref = ensureLesson(); if (!ref) return;
  try {
    audio = await api(`/api/audio-plan?ref=${encodeURIComponent(ref)}`); audioRef = ref;
    $('audio-voice').replaceChildren();
    for (const voice of audio.voices) { const option = document.createElement('option'); option.value = voice; option.textContent = voice.replaceAll('_', ' '); $('audio-voice').append(option); }
    renderAudio(); audioSay('Write spoken text for each cue, then save. Empty scenes can stay silent.');
    $('audio-box').scrollIntoView({ block: 'start' });
  } catch (error) { audioSay(error.message); }
};
$('audio-save').onclick = () => saveAudio().catch(error => audioSay(error.message));
for (const action of ['audio-estimate', 'audio-generate', 'audio-import', 'audio-export']) {
  $(action).onclick = async () => {
    try {
      await saveAudio();
      const job = await runJob({ action, ref: audioRef, voice: $('audio-voice').value, budget: Number($('audio-budget').value), confirmPaid: $('audio-paid').checked });
      if (action === 'audio-generate') $('audio-paid').checked = false;
      audioSay(job?.exitCode === 0 ? `${job.label} finished. ${action === 'audio-export' ? 'Play with audio or download the bundle.' : 'See command output above.'}` : 'Command stopped. See output above; no automatic retry.');
    } catch (error) { audioSay(error.message); }
  };
}

async function bundleFile(file, ref = state.ref) {
  const response = await fetch(`/api/audio-bundle?ref=${encodeURIComponent(ref)}&file=${encodeURIComponent(file)}`, { headers: { 'x-console-token': TOKEN } });
  if (!response.ok) throw new Error('Export the audio bundle first.');
  return new Uint8Array(await response.arrayBuffer());
}
$('audio-play').onclick = async () => {
  const ref = ensureLesson(); if (!ref) return;
  setBusy(true);
  try {
    const manifest = JSON.parse(new TextDecoder().decode(await bundleFile('manifest.json', ref)));
    const lessonBytes = await bundleFile('lesson.ves', ref);
    const canonicalHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', lessonBytes)), b => b.toString(16).padStart(2, '0')).join('');
    if (canonicalHash !== manifest.canonical.sha256 || lessonBytes.length !== manifest.canonical.sizeBytes) throw new Error('Lesson integrity check failed. Export the bundle again.');
    const lesson = decodeLessonStrict(lessonBytes);
    state.player?.destroy(); $('player').replaceChildren(); $('player-box').hidden = false;
    state.player = mountPlayer($('player'), lesson, { resolveAudioAsset: async id => {
      const asset = manifest.assets.find(a => a.id === id); if (!asset) return null;
      const bytes = await bundleFile(`assets/${asset.sha256}`, ref);
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
      return hash === asset.sha256 && bytes.length === asset.sizeBytes ? bytes : null;
    } });
    state.player.setVoiceMode('recorded'); $('player-box').scrollIntoView({ block: 'start' });
    audioSay('Audio lesson loaded. Press Play in the player to listen.');
  } catch (error) { audioSay(error.message); } finally { setBusy(false); }
};

// A standard ZIP with stored entries keeps bundles portable without another dependency.
function zipFiles(files) {
  const chunks = [], directory = []; let offset = 0;
  const crc32 = bytes => { let crc = -1; for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); } return (crc ^ -1) >>> 0; };
  for (const [name, data] of files) {
    const encoded = new TextEncoder().encode(name), crc = crc32(data);
    const local = new Uint8Array(30 + encoded.length), l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint32(14, crc, true); l.setUint32(18, data.length, true); l.setUint32(22, data.length, true); l.setUint16(26, encoded.length, true); local.set(encoded, 30);
    const central = new Uint8Array(46 + encoded.length), c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, encoded.length, true); c.setUint32(42, offset, true); central.set(encoded, 46);
    chunks.push(local, data); directory.push(central); offset += local.length + data.length;
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer), size = directory.reduce((n, d) => n + d.length, 0);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end], { type: 'application/zip' });
}
$('audio-download').onclick = async () => {
  const ref = ensureLesson(); if (!ref) return; setBusy(true);
  try {
    const manifestBytes = await bundleFile('manifest.json', ref), manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    if (manifest.assets.reduce((total, asset) => total + asset.sizeBytes, manifest.canonical.sizeBytes) > 64_000_000) throw new Error('Bundle exceeds the 64 MB browser download limit. Copy the exported folder from local/console instead.');
    const files = [['manifest.json', manifestBytes], ['lesson.ves', await bundleFile('lesson.ves', ref)]];
    for (const hash of new Set(manifest.assets.map(a => a.sha256))) files.push([`assets/${hash}`, await bundleFile(`assets/${hash}`, ref)]);
    download(zipFiles(files), `${ref.split('/')[1]}-audio-bundle.zip`); audioSay('Bundle downloaded. Listen and review before distribution.');
  } catch (error) { audioSay(error.message); } finally { setBusy(false); }
};
