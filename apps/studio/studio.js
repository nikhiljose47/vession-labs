import { decodeLessonStrict } from '@vession/codec';
import { ensureSimulationModule, mountPlayer, prepareLesson } from '@vession/player';
// Authoring preview: previews any lesson, so it loads the solver module up front (ADR 0070 phase A). The student path loads it only on demand.
await ensureSimulationModule();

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
  for (const group of ['examples', 'local']) {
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
  try { state.lesson = decodeLessonStrict(state.ves); await prepareLesson(state.lesson); } catch (error) { say(`Compiled but could not be decoded: ${error.message}`); return; }
  mount(fresh ? 0 : state.tick);
  say(`Valid · ${state.ves.length} bytes`);
}

const runtimeModule = (name) => () => import(/* @vite-ignore */ `@vession/runtime/${name}`);

function mount(resumeTick) {
  state.player?.destroy();
  state.player = null;
  $('player').replaceChildren();
  state.selected = null;
  $('inspector').textContent = 'Click an object on the board to inspect it.';
  const lesson = state.lesson;
  const needs = new Set(lesson.metadata?.requiredCapabilities ?? []);
  const modules = {
    ...(needs.has('deformcache1') ? { loadDeform: runtimeModule('deform') } : {}),
    ...(needs.has('cloth1') ? { loadCloth: runtimeModule('cloth'), ...(window.innerWidth >= 1024 ? { clothProfile: 'desktop' } : {}) } : {}),
    ...(needs.has('particles1') ? { loadParticles: runtimeModule('particles') } : {}),
    ...(needs.has('coupling1') ? { loadCoupling: runtimeModule('coupling') } : {}),
    ...(needs.has('regions1') ? { loadRegions: runtimeModule('regions') } : {}),
    ...(needs.has('physics1') ? { loadPhysics: runtimeModule('physics'), loadRapier: () => import('@dimforge/rapier3d-deterministic-compat') } : {}),
    ...(needs.has('meshopt1') ? { loadMeshopt: async () => (await import('meshoptimizer')).MeshoptDecoder } : {}),
  };
  const player = mountPlayer($('player'), lesson, { ...modules, reducedMotion: false, loadGpu: () => import('@vession/gpu3d') });
  state.player = player;
  const byId = new Map(lesson.scenes.map((s) => [s.id, s]));
  let start = 0;
  state.starts = lesson.metadata.main.map((id, i) => { const s = byId.get(id); const entry = { index: i, start, duration: s.durationTicks }; start += s.durationTicks; return entry; });
  const total = lesson.metadata.durationTicks;
  $('scrub').max = String(total); $('tick').max = String(total);
  buildSceneButtons();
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

// The Studio host survives preview remounts, so register its listeners once.
const previewHost = $('player');
previewHost.addEventListener('timeupdate', (event) => { state.tick = Math.floor(event.detail.currentTick); syncScrubber(); });
previewHost.addEventListener('scenechange', (event) => { state.sceneIndex = event.detail.sceneIndex; state.selected = null; });
previewHost.addEventListener('error', (event) => say(event.detail?.message ?? 'Player error'));
previewHost.addEventListener('click', inspect);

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
      observed: $('fb-observed').value, expected: $('fb-expected').value, evidence: $('fb-ref').value.trim() ? [$('fb-ref').value.trim()] : [],
    });
    $('fb-result').textContent = `Recorded ${record.id} in local/feedback/feedback.jsonl`;
    $('fb-observed').value = ''; $('fb-expected').value = ''; $('fb-ref').value = '';
  } catch (error) { $('fb-result').textContent = error.message; }
});

async function attachShot(file) {
  if (!file || !/^image\/(png|jpeg)$/.test(file.type)) { $('fb-result').textContent = 'Only PNG or JPEG screenshots.'; return; }
  const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  try { const { reference } = await api('/api/feedback-shot', 'POST', { dataUrl }); $('fb-ref').value = reference; $('fb-result').textContent = `Screenshot saved as ${reference}`; }
  catch (error) { $('fb-result').textContent = error.message; }
}
$('fb-shot').addEventListener('change', () => void attachShot($('fb-shot').files[0]));
for (const id of ['fb-observed', 'fb-expected', 'fb-ref']) $(id).addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files ?? [])][0]; if (f) { e.preventDefault(); void attachShot(f); } });

$('tab-export').addEventListener('click', async () => {
  try { const { markdown } = await api('/api/feedback-export'); await navigator.clipboard.writeText(markdown); $('fb-result').textContent = 'Brief for an external coding agent copied to the clipboard.'; }
  catch (error) { $('fb-result').textContent = error.message; }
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
$('save').addEventListener('click', () => { if (!state.name.startsWith('local/')) { say('Examples are read-only. Use Save copy.'); return; } void save(state.name).catch((e) => say(e.message)); });
$('save-copy').addEventListener('click', () => { const base = $('save-as').value.trim(); void save(`local/${base}.json`).catch((e) => say(e.message)); });
fill($('fb-category'), CATEGORIES.map((c) => [c, c.replace('-', ' ')]));
fill($('fb-severity'), SEVERITIES.map((s) => [s, s]));

/* ---------- training & progress panel ---------- */
const LIFECYCLE = ['open', 'triaged', 'proposed', 'implemented', 'verified', 'approved'];

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderKpis(items) {
  const counts = Object.fromEntries(LIFECYCLE.map((s) => [s, 0]));
  for (const it of items) if (counts[it.state] !== undefined) counts[it.state]++;
  const total = items.length;
  const kpis = $('kpis');
  kpis.replaceChildren();
  const def = [
    ['Total', total, 'k-total'],
    ['Open', counts.open, 'k-open'],
    ['In progress', counts.triaged + counts.proposed + counts.implemented, 'k-wip'],
    ['Verified', counts.verified, 'k-verified'],
    ['Approved', counts.approved, 'k-approved'],
  ];
  for (const [label, n, cls] of def) {
    const box = el('div', `kpi ${cls}`);
    box.append(el('span', 'n', String(n)), el('span', 'l', label));
    kpis.append(box);
  }
  const bar = $('pbar');
  bar.replaceChildren();
  if (total === 0) { bar.style.display = 'none'; return; }
  bar.style.display = '';
  for (const state of LIFECYCLE) {
    if (!counts[state]) continue;
    const seg = el('div', `seg-${state}`);
    seg.style.width = `${(counts[state] / total) * 100}%`;
    seg.title = `${state}: ${counts[state]}`;
    bar.append(seg);
  }
}

function renderLifecycle(current) {
  const bar = el('div', 'lifecycle');
  const idx = LIFECYCLE.indexOf(current);
  LIFECYCLE.forEach((state, i) => {
    const step = el('span', `step${i < idx ? ' on' : ''}${i === idx ? ' cur' : ''}`, state);
    bar.append(step);
    if (i < LIFECYCLE.length - 1) bar.append(el('span', 'arrow', '→'));
  });
  return bar;
}

function renderFeedbackItem(item) {
  const row = el('div', 'fb-row');
  const head = el('div', 'fb-head');
  head.append(el('span', 'fb-id', item.id));
  const sev = el('span', `badge b-${item.severity || 'minor'}`, item.severity || '—');
  head.append(sev);
  head.append(el('span', 'badge', (item.category || '—').replace('-', ' ')));
  head.append(el('span', `badge s-${item.state}`, item.state));
  const where = el('span', 'fb-where', `${item.lessonId} · ${item.scene} @ tick ${item.tick} · ${item.device}`);
  head.append(where);
  head.addEventListener('click', () => row.classList.toggle('open'));
  row.append(head);

  const body = el('div', 'fb-body');
  body.append(renderLifecycle(item.state));

  const addField = (label, value) => {
    const f = el('div', 'fb-field');
    f.append(el('b', '', `${label}:`));
    f.append(document.createTextNode(' ' + (value || '—')));
    body.append(f);
  };
  addField('Observed', item.observed);
  addField('Expected', item.expected);
  if (item.object) addField('Object', item.object);

  if (Number.isInteger(item.tick)) {
    const seek = el('button', 'seek', `Seek player to tick ${item.tick}`);
    seek.type = 'button';
    seek.addEventListener('click', () => {
      $('tick').value = String(item.tick);
      $('tick').dispatchEvent(new Event('change'));
    });
    const f = el('div', 'fb-field');
    f.append(seek);
    body.append(f);
  }

  if (item.events && item.events.length > 0) {
    body.append(el('div', 'fb-field').appendChild(el('b', '', 'History:')).parentNode);
    const ul = el('ul');
    for (const e of item.events) {
      const li = el('li', 'evt', `${e.at?.slice(0, 19).replace('T', ' ') ?? ''}  ${e.from} → ${e.to}  (${e.by})  ${e.reason || ''}`);
      ul.append(li);
    }
    body.append(ul);
    const improveRun = item.events.find((e) => e.runId && e.runId.endsWith('-improve'));
    if (improveRun) {
      const link = el('button', 'seek', `View improve run ${improveRun.runId}`);
      link.type = 'button';
      link.addEventListener('click', () => void openRun(improveRun.runId));
      const f = el('div', 'fb-field');
      f.append(link);
      body.append(f);
    }
  }

  const shots = (item.evidence ?? []).filter((e) => /^shot:[0-9a-f]{16}\.(png|jpg)$/.test(e));
  for (const s of shots) { const img = document.createElement('img'); img.src = `/api/feedback-shot?name=${s.slice(5)}`; img.alt = 'Screenshot attached to this feedback'; img.style.maxWidth = '240px'; img.style.display = 'block'; body.append(img); }

  if (!['verified', 'approved', 'rejected'].includes(item.state)) {
    const act = el('div', 'fb-field');
    const reason = document.createElement('input'); reason.type = 'text'; reason.placeholder = 'Reason / what was done'; reason.maxLength = 500; reason.setAttribute('aria-label', 'Reason');
    const evidence = document.createElement('input'); evidence.type = 'text'; evidence.placeholder = 'Clean review run id (for verified)'; evidence.setAttribute('aria-label', 'Review run id');
    const say = el('span', 'muted', '');
    const mk = (label, to) => { const b = el('button', 'seek', label); b.type = 'button'; b.addEventListener('click', async () => { try { await api('/api/feedback-mark', 'POST', { id: item.id, to, reason: reason.value, evidence: evidence.value.trim() }); await refreshFeedback(); } catch (error) { say.textContent = error.message; } }); return b; };
    act.append(reason);
    if (item.state === 'implemented') act.append(evidence, mk('Mark verified (I checked it)', 'verified'));
    else act.append(mk('Mark implemented (external agent)', 'implemented'));
    act.append(mk('Reject', 'rejected'), say);
    body.append(act);
  }

  row.append(body);
  return row;
}

async function refreshFeedback() {
  try {
    const { items } = await api('/api/feedback-list');
    renderKpis(items);
    const list = $('fb-list');
    list.replaceChildren();
    if (items.length === 0) {
      list.append(el('p', 'muted', 'No feedback yet. Record one above to start training the lesson.'));
      return;
    }
    for (const item of items.slice().reverse()) list.append(renderFeedbackItem(item));
  } catch (error) {
    $('fb-list').replaceChildren(el('p', 'muted', `Could not load feedback: ${error.message}`));
  }
}

async function openRun(runId) {
  showPane('runs');
  try {
    const run = await api(`/api/improve-run?id=${encodeURIComponent(runId)}`);
    const list = $('run-list');
    list.replaceChildren();
    const details = el('details', 'run');
    details.open = true;
    const sum = el('summary', '', `${runId} — ${run.report?.lessonId ?? ''} — ${run.report?.decision ?? ''}`);
    details.append(sum);
    const inner = el('div');
    if (run.plan) { inner.append(el('h3', '', 'Plan')); const p = el('pre', 'plan', run.plan); inner.append(p); }
    if (run.diff) { inner.append(el('h3', '', 'Diff')); const p = el('pre', 'diff', run.diff); inner.append(p); }
    if (run.report?.checks) {
      inner.append(el('h3', '', 'Checks'));
      const ul = el('ul');
      for (const c of run.report.checks) ul.append(el('li', '', `${c.status} — ${c.name}: ${c.detail}`));
      inner.append(ul);
    }
    details.append(inner);
    list.append(details);
  } catch (error) {
    $('run-list').replaceChildren(el('p', 'muted', `Could not load run: ${error.message}`));
  }
}

async function refreshRuns() {
  try {
    const { runs } = await api('/api/improve-runs');
    const list = $('run-list');
    list.replaceChildren();
    if (runs.length === 0) { list.append(el('p', 'muted', 'No improve runs yet. Run: npm run caretaker -- improve --feedback <id>')); return; }
    for (const r of runs) {
      const details = el('details', 'run');
      const sum = el('summary', '', `${r.runId} — ${r.lessonId} — ${r.decision}`);
      details.append(sum);
      details.addEventListener('toggle', async () => {
        if (!details.open || details.dataset.loaded) return;
        details.dataset.loaded = '1';
        const inner = el('div');
        inner.append(el('p', 'muted', 'Loading…'));
        details.append(inner);
        try {
          const run = await api(`/api/improve-run?id=${encodeURIComponent(r.runId)}`);
          inner.replaceChildren();
          if (run.plan) { inner.append(el('h3', '', 'Plan')); inner.append(el('pre', 'plan', run.plan)); }
          if (run.diff) { inner.append(el('h3', '', 'Diff')); inner.append(el('pre', 'diff', run.diff)); }
        } catch (e) { inner.replaceChildren(el('p', 'muted', e.message)); }
      });
      list.append(details);
    }
  } catch (error) {
    $('run-list').replaceChildren(el('p', 'muted', `Could not load runs: ${error.message}`));
  }
}

function showPane(which) {
  const fb = which === 'fb';
  $('pane-fb').hidden = !fb;
  $('pane-runs').hidden = fb;
  $('tab-fb').classList.toggle('active', fb);
  $('tab-runs').classList.toggle('active', !fb);
  if (!fb) void refreshRuns();
}
$('tab-fb').addEventListener('click', () => showPane('fb'));
$('tab-runs').addEventListener('click', () => showPane('runs'));
$('tab-refresh').addEventListener('click', () => { void refreshFeedback(); if (!$('pane-runs').hidden) void refreshRuns(); });

// Refresh feedback after recording so the new item shows up.
$('fb-send').addEventListener('click', () => setTimeout(refreshFeedback, 200));
window.addEventListener('pagehide', () => state.player?.destroy(), { once: true });

try {
  const first = 'examples/smoke-circle-starter.json';
  const names = await refreshSources(first);
  if (names.includes(first)) await openSource(first);
  else say('No lesson sources found.');
} catch (error) { say(error.message); }
void refreshFeedback();
