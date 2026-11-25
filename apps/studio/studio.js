import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer } from '@vession/player';

// Everything authored is shown with textContent only; nothing here builds markup from lesson data.
const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="studio-token"]').content;
const CATEGORIES = ['correctness', 'pedagogy', 'pacing', 'visual-layout', 'accessibility', 'interaction', 'audio-sync', 'data-size', 'performance', 'bug-security', 'reusable-capability'];
const SEVERITIES = ['blocker', 'major', 'minor', 'enhancement'];

const state = { name: '', saved: '', lesson: null, player: null, ves: null, sceneIndex: 0, tick: 0, selected: null, source: null, preset: 'fit', starts: [] };
let compileTimer = 0;
let compileSerial = 0;

const say = (text) => { $('status').textContent = text; };
async function api(path, method = 'GET', body) {
  const response = await fetch(path, {
    method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Studio-Token': token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
}
const fill = (select, items) => { select.replaceChildren(...items.map(([value, label]) => { const o = document.createElement('option'); o.value = value; o.textContent = label; return o; })); };

/* ---------- source list, open, save ---------- */
async function refreshSources(select) {
  const { names } = await api('/api/sources');
  const picker = $('source-select');
  picker.replaceChildren();
  for (const group of ['fixtures', 'examples', 'local']) {
    const members = names.filter((n) => n.startsWith(`${group}/`));
    if (members.length === 0) continue;
    const og = document.createElement('optgroup');
    og.label = group === 'local' ? 'local/ (editable)' : `${group}/ (read-only)`;
    for (const n of members) { const o = document.createElement('option'); o.value = n; o.textContent = n.split('/')[1]; og.append(o); }
    picker.append(og);
  }
  if (select) picker.value = select;
  return names;
}
async function refreshBaselines(names) {
  const items = [['', '(choose a baseline)']];
  for (const n of names) items.push([`src:${n}`, `source ${n}`]);
  if (state.name.startsWith('local/')) {
    const { entries } = await api(`/api/history?name=${encodeURIComponent(state.name)}`);
    for (const e of entries) items.push([`hist:${e}`, `saved revision ${e.replace('.json', '')}`]);
  }
  fill($('baseline'), items);
}
async function openSource(name) {
  const { text } = await api(`/api/source?name=${encodeURIComponent(name)}`);
  state.name = name; state.saved = text;
  $('source').value = text;
  $('source').readOnly = !name.startsWith('local/');
  updateDirty();
  await refreshBaselines((await api('/api/sources')).names);
  await compileNow(true);
}
function updateDirty() {
  const dirty = $('source').value !== state.saved;
  $('dirty').textContent = dirty ? (state.name.startsWith('local/') ? 'Unsaved changes' : 'Edited copy: use Save copy to keep it') : '';
}
window.addEventListener('beforeunload', (event) => { if ($('source').value !== state.saved && state.name.startsWith('local/')) event.preventDefault(); });
async function save(name) {
  await api('/api/source', 'PUT', { name, text: $('source').value });
  state.name = name; state.saved = $('source').value;
  const names = await refreshSources(name);
  $('source').readOnly = false;
  updateDirty();
  await refreshBaselines(names);
  say(`Saved ${name}`);
}

/* ---------- compile and preview ---------- */
function showDiagnostics(diagnostics) {
  const list = document.createElement('ul');
  const sorted = [...diagnostics].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
  for (const d of sorted.slice(0, 200)) {
    const li = document.createElement('li');
    li.className = d.severity;
    li.textContent = `${d.severity} ${d.code} ${d.path || '(root)'}: ${d.message}`;
    list.append(li);
  }
  $('diagnostics').replaceChildren(...(sorted.length ? [list] : [document.createTextNode('No problems found.')]));
}
function showStats(stats, ves) {
  const rows = [['Source bytes', stats.sourceBytes], ['Canonical bytes', stats.canonicalBytes], ['Scenes', stats.scenes], ['Events', stats.events],
    ['Questions', stats.questions], ['Simulations', stats.simulations], ['Assets', stats.assets], ['Duration (ticks)', stats.durationTicks],
    ['Capabilities', stats.capabilities.join(', ') || 'none']];
  $('stats').replaceChildren(...rows.map(([k, v]) => { const tr = document.createElement('tr'); const th = document.createElement('th'); const td = document.createElement('td'); th.textContent = k; td.textContent = String(v); tr.append(th, td); return tr; }));
  $('export-ves').disabled = !ves;
}
function parseSource() { try { return JSON.parse($('source').value); } catch { return null; } }

async function compileNow(fresh = false) {
  const serial = ++compileSerial;
  say('Compiling…');
  let result;
  try { result = await api('/api/compile', 'POST', { text: $('source').value }); }
  catch (error) { say(error.message); return; }
  if (serial !== compileSerial) return; // a newer edit superseded this one
  showDiagnostics(result.diagnostics);
  showStats(result.stats, result.ves);
  state.source = parseSource();
  if (!result.ves) { say('Not valid yet; the preview shows the last valid version.'); return; }
  state.ves = Uint8Array.from(atob(result.ves), (c) => c.charCodeAt(0));
  try { state.lesson = decodeLessonStrict(state.ves); } catch (error) { say(`Compiled but could not be decoded: ${error.message}`); return; }
  mount(fresh ? 0 : state.tick);
  say(`Valid · ${state.ves.length} bytes`);
}

function mount(resumeTick) {
  state.player?.destroy();
  state.player = null;
  $('player').replaceChildren();
  state.selected = null;
  $('inspector').textContent = 'Click an object on the board to inspect it.';
  const lesson = state.lesson;
  const player = mountPlayer($('player'), lesson, { reducedMotion: false });
  state.player = player;
  const byId = new Map(lesson.scenes.map((s) => [s.id, s]));
  let start = 0;
  state.starts = lesson.metadata.main.map((id, i) => { const s = byId.get(id); const entry = { index: i, start, duration: s.durationTicks }; start += s.durationTicks; return entry; });
  const total = lesson.metadata.durationTicks;
  $('scrub').max = String(total); $('tick').max = String(total);
  buildSceneButtons();
  $('player').addEventListener('timeupdate', (event) => { state.tick = Math.floor(event.detail.currentTick); syncScrubber(); });
  $('player').addEventListener('scenechange', (event) => { state.sceneIndex = event.detail.sceneIndex; state.selected = null; });
  $('player').addEventListener('error', (event) => say(event.detail?.message ?? 'Player error'));
  $('player').addEventListener('click', inspect);
  state.tick = 0; state.sceneIndex = 0;
  if (resumeTick > 0 && resumeTick <= total) goTo(resumeTick); else syncScrubber();
}

/* ---------- time ---------- */
function sceneAt(tick) {
  let found = state.starts[0];
  for (const entry of state.starts) if (tick >= entry.start) found = entry;
  return found;
}
function syncScrubber() {
  $('scrub').value = String(state.tick); $('tick').value = String(state.tick);
  $('time').textContent = `${(state.tick / 10).toFixed(1)} s of ${((state.lesson?.metadata.durationTicks ?? 0) / 10).toFixed(1)} s`;
}
function goTo(tick) {
  const total = state.lesson?.metadata.durationTicks ?? 0;
  const exact = Math.max(0, Math.min(total, Math.round(Number(tick))));
  if (!Number.isFinite(exact)) return;
  state.tick = exact;
  state.selected = null; // a selection belongs to the moment it was made
  state.sceneIndex = sceneAt(exact)?.index ?? 0;
  syncScrubber();
  void state.player?.seek(exact / 10); // the player works in seconds; one tick is 100 ms
}
function buildSceneButtons() {
  const slugs = state.source?.main ?? [];
  $('scenes').replaceChildren(...state.starts.map((entry) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${slugs[entry.index] ?? `scene ${entry.index + 1}`} @${entry.start}`;
    b.addEventListener('click', () => goTo(entry.start));
    return b;
  }));
}
$('scrub').addEventListener('input', () => goTo($('scrub').value));
$('tick').addEventListener('change', () => goTo($('tick').value));

/* ---------- inspector: object ids resolve back to authoring names ---------- */
// Object ids are assigned in ADD order within a scene (ADR 0005), so id N is the Nth ADD.
function objectName(sceneIndex, id) {
  const slug = state.source?.main?.[sceneIndex];
  const scene = state.source?.scenes?.find((s) => s.id === slug);
  const adds = (scene?.events ?? []).filter((e) => e.op === 'ADD');
  const add = adds[id - 1];
  return { scene: slug ?? null, object: add?.id ?? null, kind: add?.kind ?? null };
}
function inspect(event) {
  const el = event.target instanceof Element ? event.target.closest('[data-object-id]') : null;
  if (!el) { state.selected = null; $('inspector').textContent = 'No object here.'; return; }
  const id = Number(el.getAttribute('data-object-id'));
  const sceneIndex = sceneAt(state.tick)?.index ?? state.sceneIndex;
  const info = objectName(sceneIndex, id);
  state.selected = { id, sceneIndex, ...info };
  $('inspector').textContent = `${info.object ?? 'object'} (id ${id}${info.kind ? `, ${info.kind}` : ''}) in scene ${info.scene ?? sceneIndex + 1} at tick ${state.tick}`;
}

/* ---------- viewport presets ---------- */
for (const button of document.querySelectorAll('[data-w]')) {
  button.addEventListener('click', () => {
    const w = Number(button.dataset.w);
    const stage = $('stage');
    stage.style.width = w ? `${w}px` : '';
    stage.style.height = w ? `${button.dataset.h}px` : '';
    state.preset = w ? `${w}x${button.dataset.h}` : 'fit';
  });
}

/* ---------- feedback ---------- */
$('fb-send').addEventListener('click', async () => {
  if (!state.lesson) { $('fb-result').textContent = 'Compile a valid lesson first.'; return; }
  const meta = state.lesson.metadata;
  const sceneIndex = sceneAt(state.tick)?.index ?? 0;
  // A hidden or collapsed pane measures zero, which would record a meaningless device.
  const measured = `${Math.round($('stage').clientWidth)}x${Math.round($('stage').clientHeight)}`;
  const device = state.preset !== 'fit' ? state.preset : measured.startsWith('0x') ? `${innerWidth}x${innerHeight}` : measured;
  try {
    const record = await api('/api/feedback', 'POST', {
      lessonId: meta.lessonId, lessonRevision: meta.revision, scene: state.source?.main?.[sceneIndex] ?? `scene-${sceneIndex + 1}`,
      tick: state.tick, object: state.selected ? state.selected.object : null, device,
      category: $('fb-category').value, severity: $('fb-severity').value,
      observed: $('fb-observed').value, expected: $('fb-expected').value,
    });
    $('fb-result').textContent = `Recorded ${record.id} in local/feedback/feedback.jsonl`;
    $('fb-observed').value = ''; $('fb-expected').value = '';
  } catch (error) { $('fb-result').textContent = error.message; }
});

/* ---------- compare and export ---------- */
async function statsFor(text) { const r = await api('/api/compile', 'POST', { text }); return { stats: r.stats, errors: r.diagnostics.filter((d) => d.severity === 'error').length }; }
$('compare').addEventListener('click', async () => {
  const choice = $('baseline').value;
  if (!choice) return;
  const [kind, ...rest] = choice.split(':'); const value = rest.join(':');
  const path = kind === 'src' ? `/api/source?name=${encodeURIComponent(value)}` : `/api/history-entry?name=${encodeURIComponent(state.name)}&entry=${encodeURIComponent(value)}`;
  try {
    const { text: oldText } = await api(path);
    const [before, after] = await Promise.all([statsFor(oldText), statsFor($('source').value)]);
    const oldLines = new Set(oldText.split('\n')); const newLines = $('source').value.split('\n');
    const changed = newLines.filter((l) => !oldLines.has(l)).length;
    const rows = [['Canonical bytes', 'canonicalBytes'], ['Scenes', 'scenes'], ['Events', 'events'], ['Questions', 'questions'], ['Simulations', 'simulations'], ['Duration (ticks)', 'durationTicks']];
    const table = document.createElement('table');
    const head = document.createElement('tr');
    for (const h of ['', 'Baseline', 'Current', 'Change']) { const th = document.createElement('th'); th.textContent = h; head.append(th); }
    table.append(head);
    const addRow = (label, a, b) => { const tr = document.createElement('tr'); for (const v of [label, a, b, typeof a === 'number' ? (b - a > 0 ? '+' : '') + (b - a) : '']) { const td = document.createElement('td'); td.textContent = String(v); tr.append(td); } table.append(tr); };
    for (const [label, key] of rows) addRow(label, before.stats[key], after.stats[key]);
    addRow('Errors', before.errors, after.errors);
    const note = document.createElement('p'); note.textContent = `${changed} source line(s) in the current text are not in the baseline.`;
    $('comparison').replaceChildren(table, note);
  } catch (error) { $('comparison').textContent = error.message; }
});
const download = (name, data, type) => { const a = document.createElement('a'); const url = URL.createObjectURL(new Blob([data], { type })); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
$('export-json').addEventListener('click', () => download(`${state.lesson?.metadata.lessonId ?? 'lesson'}.json`, $('source').value, 'application/json'));
$('export-ves').addEventListener('click', () => { if (state.ves) download(`${state.lesson.metadata.lessonId}.ves`, state.ves, 'application/octet-stream'); });

/* ---------- wiring ---------- */
$('source').addEventListener('input', () => { updateDirty(); clearTimeout(compileTimer); compileTimer = setTimeout(() => void compileNow(), 500); });
$('source-select').addEventListener('change', () => {
  if ($('source').value !== state.saved && state.name.startsWith('local/') && !confirm('Discard unsaved changes?')) { $('source-select').value = state.name; return; }
  void openSource($('source-select').value);
});
$('save').addEventListener('click', () => { if (!state.name.startsWith('local/')) { say('Fixtures are read-only. Use Save copy.'); return; } void save(state.name).catch((e) => say(e.message)); });
$('save-copy').addEventListener('click', () => { const base = $('save-as').value.trim(); void save(`local/${base}.json`).catch((e) => say(e.message)); });
fill($('fb-category'), CATEGORIES.map((c) => [c, c.replace('-', ' ')]));
fill($('fb-severity'), SEVERITIES.map((s) => [s, s]));
window.addEventListener('pagehide', () => state.player?.destroy(), { once: true });

try {
  const names = await refreshSources('fixtures/circle-starter.json');
  if (names.includes('fixtures/circle-starter.json')) await openSource('fixtures/circle-starter.json');
  else say('No lesson sources found.');
} catch (error) { say(error.message); }
