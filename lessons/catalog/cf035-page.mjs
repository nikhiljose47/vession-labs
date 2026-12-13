// The /create page. Plain DOM, no framework; every piece of project, reply or author text is written with textContent / value only.
/** opts.token: the Console API token (sent as a header; the page then runs inside the Console). opts.embedded hides links that only the review server can serve. */
export const createPage = (opts = {}) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vession Create: story production</title>
<style>
:root{--bg:#f6f4ef;--ink:#1d1d1f;--mut:#666;--line:#d9d4c8;--card:#fff;--acc:#1f5f8b;--ok:#1b7a3a;--bad:#b3261e;--warn:#9a6a00}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--ink)}
header{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#fff;border-bottom:1px solid var(--line)}
header h1{font-size:1.05rem;margin:0}a{color:var(--acc)}button,select,input,textarea{font:inherit}
button{min-height:44px;padding:6px 14px;border:1px solid var(--line);background:#fff;border-radius:6px;cursor:pointer}button.primary{background:var(--acc);color:#fff;border-color:var(--acc)}button:disabled{opacity:.5;cursor:default}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #f0b400;outline-offset:1px}
textarea,input[type=text],input[type=number],select{width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:#fff}textarea{min-height:110px;font:13px/1.4 ui-monospace,Consolas,monospace}
main{display:grid;grid-template-columns:minmax(380px,1.15fr) minmax(320px,1fr);gap:14px;padding:14px 16px;max-width:1400px;margin:0 auto}@media(max-width:900px){main{grid-template-columns:1fr}}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:12px}.card h2{font-size:1rem;margin:0 0 8px}.mut{color:var(--mut)}.small{font-size:.85rem}
ol.steps{display:flex;gap:8px;list-style:none;padding:0;margin:0 0 12px;flex-wrap:wrap}ol.steps li{flex:1;min-width:130px}ol.steps button{width:100%;text-align:left;padding:8px}ol.steps button[aria-current=step]{border-color:var(--acc);box-shadow:inset 0 0 0 2px var(--acc)}
.badge{display:inline-block;padding:1px 8px;border-radius:99px;font-size:.78rem;background:#eee}.b-accepted{background:#d7f0de;color:var(--ok)}.b-rejected{background:#fbe0de;color:var(--bad)}.b-needs{background:#fff0c9;color:var(--warn)}.b-awaiting{background:#dde9f4;color:var(--acc)}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}.row>*{flex:0 0 auto}.grow{flex:1 1 200px!important}
.diag{border-left:4px solid var(--bad);padding:4px 8px;margin:4px 0;background:#fdf1f0;font-size:.88rem}.diag.warn{border-color:var(--warn);background:#fff8e6}.diag code{font-size:.8rem}
ul.tree{list-style:none;margin:0;padding:0}ul.tree li{margin:2px 0}ul.tree button{border:0;background:none;padding:3px 6px;text-align:left;width:100%;border-radius:6px}ul.tree button[aria-pressed=true]{background:#e3eef6;font-weight:600}ul.tree ul{list-style:none;padding-left:18px}
.fx{background:#fff6d6;border:1px dashed var(--warn);padding:4px 8px;border-radius:6px;font-size:.82rem}.READY{color:var(--ok)}.MISSING,.UNSUPPORTED{color:var(--bad)}
details summary{cursor:pointer}table{border-collapse:collapse;width:100%;font-size:.88rem}td,th{border-bottom:1px solid var(--line);padding:3px 6px;text-align:left}
#toast{position:fixed;bottom:12px;left:12px;background:#222;color:#fff;padding:8px 12px;border-radius:8px;display:none;max-width:70vw}
</style>
<header><h1>Vession Create · story production</h1><label class="small">Project <select id="proj" style="width:auto"></select></label><button id="new">New project…</button>
<span class="small mut" id="save" role="status" aria-live="polite"></span><span style="flex:1"></span>
<button id="undo">Undo</button><button id="redo">Redo</button>${opts.embedded ? '<a href="/create" class="small">Back</a>' : '<a href="/" class="small">Review page (CF03 films)</a>'}</header>
<main><section id="left" aria-label="Stage workflow"></section><section id="right" aria-label="Scenes and inspector"></section></main><div id="toast" role="status"></div>
<script type="module">
const HDR = ${JSON.stringify(opts.token ? { 'x-console-token': opts.token } : {})}, EMBED = ${opts.embedded === true}, TOKEN = ${JSON.stringify(opts.token ?? '')};
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v === true) n.setAttribute(k, ''); else if (v !== false && v != null) n.setAttribute(k, v); } for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c))); return n; };
const api = async (path, body) => { const r = await fetch('/api/c35/' + path, { headers: HDR, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }); return r.json(); };
let S = null, id = new URLSearchParams(location.search).get('id'), stage = Number((location.hash.match(/stage=(\\d)/) || [])[1]) || 1, sel = null, last = {};
const toast = (t) => { const n = $('#toast'); n.textContent = t; n.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => { n.style.display = 'none'; }, 4000); };
const setStage = (n) => { stage = n; location.hash = 'stage=' + n; draw(); };
async function refresh() { const l = await api('projects'); const p = $('#proj'); p.replaceChildren(...l.projects.map((x) => el('option', { value: x.id, selected: x.id === id }, x.title + (x.fixture ? ' [fixture]' : '') + ' (r' + x.revision + ')'))); if (!id && l.projects[0]) id = l.projects[0].id; if (id) { p.value = id; S = await api('state?id=' + encodeURIComponent(id)); if (S.error) { S = null; } } draw(); }
$('#proj').addEventListener('change', (e) => { id = e.target.value; history.replaceState({}, '', '?id=' + id + location.hash); sel = null; refresh(); });
$('#new').addEventListener('click', async () => { const title = prompt('Title of the new production'); if (!title) return; const r = await api('new', { title, brief: { topic: '', seconds: 180 } }); if (r.id) { id = r.id; history.replaceState({}, '', '?id=' + id); stage = 1; await refresh(); } else toast(r.error || 'Could not create'); });
$('#undo').addEventListener('click', () => act('undo', {})); $('#redo').addEventListener('click', () => act('redo', {}));
async function act(route, body, ok) { const r = await api(route, { id, ...body }); if (r.state) { S = r.state; $('#save').textContent = 'Saved (revision ' + S.revision + ')'; } if (r.ok === false) toast(r.reason || 'Not applied'); else if (ok) toast(ok); draw(); return r; }
const badge = (st) => { const c = st === 'accepted' ? 'b-accepted' : st === 'rejected' ? 'b-rejected' : st === 'needs update' ? 'b-needs' : st.startsWith('awaiting') ? 'b-awaiting' : ''; return el('span', { class: 'badge ' + c }, st); };
const diags = (list) => list.map((d) => el('div', { class: 'diag' }, el('strong', {}, d.code + ' '), el('code', {}, d.path || '/'), ' ' + d.message, d.fix ? el('div', { class: 'small' }, 'Fix: ' + d.fix) : null));

function draw() {
  const left = $('#left'), right = $('#right');
  $('#undo').disabled = !S || !S.canUndo; $('#redo').disabled = !S || !S.canRedo;
  if (!S) { left.replaceChildren(el('div', { class: 'card' }, el('h2', {}, 'No project yet'), el('p', {}, 'Create a project to start the four-stage workflow. Nothing is generated until you copy a prompt, paste a reply and approve it.'))); right.replaceChildren(); return; }
  left.replaceChildren(...[
    el('div', { class: 'card' }, el('div', {}, el('strong', {}, S.title), ' ', el('span', { class: 'mut small' }, S.mode + ' · revision ' + S.revision + ' · ' + S.scenes.length + ' scenes · ' + S.seconds + ' s' + (S.fixture ? ' · FIXTURE PROJECT' : '')))),
    el('ol', { class: 'steps', 'aria-label': 'Stages' }, [1, 2, 3, 4].map((n) => el('li', {}, el('button', { 'aria-current': n === stage ? 'step' : false, onclick: () => setStage(n) }, el('strong', {}, n + '. ' + S.stages[n].name), el('br'), badge(S.stages[n].status))))),
    S.impacted.length ? el('div', { class: 'card' }, el('strong', {}, 'Needs update: '), S.impacted.map((i) => i.stage + ' ' + i.name).join(', '), el('div', { class: 'small mut' }, 'An earlier stage changed. Earlier accepted work is kept; copy a fresh prompt for these stages.')) : null,
    stagePanel()].filter(Boolean));
  right.replaceChildren(overview(), videoPanel(), tree(), inspector(), profilesPanel(), exchangesPanel());
}

function stagePanel() {
  const n = stage, st = S.stages[n];
  const card = el('div', { class: 'card' }, el('h2', {}, ['Tell your story', 'Choose how it looks and sounds', 'Plan your scenes', 'Watch your video and make changes'][n - 1] + ' '), el('p', { class: 'small mut' }, 'Stage ' + n + ' of 4: ' + st.name), badge(st.status));
  const help = { 1: 'Describe what happens or add the words you want to use.', 2: 'Choose the places, people, objects and style of your video. Local software decides what actually exists; the AI cannot certify it.', 3: 'Choose what happens in each part of the video and how it is shown.', 4: 'Select the part you want to improve, or download your video. This stage is optional.' };
  card.append(el('p', { class: 'mut small' }, help[n]));
  if (n > 1 && S.stages[n - 1].status === 'todo') { card.append(el('p', { class: 'diag warn' }, 'Finish stage ' + (n - 1) + ' first.')); return card; }
  if (n === 1) card.append(briefForm());
  const notes = el('input', { type: 'text', id: 'notes', maxlength: '600', placeholder: 'Optional notes for the prompt (pacing, camera style, preferences)', 'aria-label': 'Prompt notes' });
  const promptBox = el('textarea', { id: 'prompt', readonly: true, 'aria-label': 'Prompt to copy', placeholder: 'Choose "Prepare instructions" to build the instructions for this part of your video.' });
  const info = el('div', { class: 'small mut', id: 'pinfo' });
  const paste = el('textarea', { id: 'reply', 'aria-label': 'Reply from the external AI', placeholder: 'Paste the answer from your AI assistant here.' });
  const out = el('div', { id: 'out', 'aria-live': 'polite' });
  if (S.stages[n].status === 'rejected' && last.rejected?.[n]) out.append(el('div', { class: 'small' }, 'This answer needs changing before Vession can use it:'), diags(last.rejected[n]));
  let batch = 0;
  const gen = async () => { const r = await api('prompt', { id, stage: n, notes: notes.value, batch }); if (r.ok === false) { toast(r.reason); return; } S = r.state; promptBox.value = r.text; info.textContent = r.chars + ' characters, revision ' + r.revision + ', ' + r.targetIds.length + ' scenes' + (r.batches > 1 ? ', batch ' + (batch + 1) + ' of ' + r.batches : ''); if (r.batches > 1) card.dataset.batches = r.batches; refreshBadges(); };
  const refreshBadges = () => { $('#left ol.steps').replaceWith(el('ol', { class: 'steps', 'aria-label': 'Stages' }, [1, 2, 3, 4].map((k) => el('li', {}, el('button', { 'aria-current': k === stage ? 'step' : false, onclick: () => setStage(k) }, el('strong', {}, k + '. ' + S.stages[k].name), el('br'), badge(S.stages[k].status)))))); };
  card.append(el('h3', { style: 'font-size:1rem;margin:10px 0 4px' }, 'Make a plan with your AI assistant'), el('p', { class: 'small mut' }, 'Copy the instructions, paste them into your AI assistant, then paste its answer here. Vession checks it before using it. Nothing is sent for you.'), el('div', { class: 'row' }, notes), el('div', { class: 'row' }, el('button', { class: 'primary', onclick: gen }, 'Prepare instructions'),
    el('button', { onclick: async () => { if (!promptBox.value) await gen(); try { await navigator.clipboard.writeText(promptBox.value); toast('Instructions copied. Open your AI assistant and paste them there.'); } catch { promptBox.select(); toast('Select and copy the text (clipboard blocked)'); } } }, 'Copy instructions'),
    n === 3 ? el('label', { class: 'small' }, 'Batch ', el('input', { type: 'number', min: '0', max: '2', value: '0', style: 'width:60px', onchange: (e) => { batch = Number(e.target.value) || 0; } })) : null), promptBox, info,
    el('h3', { style: 'font-size:.95rem;margin:10px 0 4px' }, 'Paste the answer here'), paste, out,
    el('div', { class: 'row' }, el('button', { onclick: async () => { const r = await api('check', { id, stage: n, text: paste.value }); out.replaceChildren(...(r.ok ? [el('div', { class: 'small' }, 'Vession can use this answer. Preview: ' + JSON.stringify(r.preview))] : diags(r.diagnostics))); } }, 'Check answer'),
      el('button', { class: 'primary', onclick: async () => { const r = await api('apply', { id, stage: n, text: paste.value, fixture: card.dataset.fx === '1' }); if (r.state) { S = r.state; if (!r.ok) (last.rejected ??= {})[n] = r.diagnostics; else if (last.rejected) delete last.rejected[n]; } if (r.ok) { toast('Stage ' + n + ' accepted (revision ' + S.revision + ')'); draw(); } else { draw(); setTimeout(() => { $('#out')?.replaceChildren(...diags(r.diagnostics)); }, 0); } } }, 'Use this plan'),
      el('button', { onclick: async () => { const r = await api('fixture', { id, stage: n }); if (r.ok === false) { toast(r.reason); return; } paste.value = r.text; card.dataset.fx = '1'; out.replaceChildren(el('div', { class: 'fx' }, r.label)); } }, 'Sample answer (example only)')));
  if (n === 4 && S.findings.length) card.append(el('h3', { style: 'font-size:.95rem' }, 'Findings'), S.findings.map((f) => el('div', { class: 'diag warn' }, el('strong', {}, f.severity + ' · ' + f.target), ' ' + f.rationale, f.patch ? el('div', { class: 'row' }, el('button', { onclick: async () => { const p = f.patch; if (p.op === 'set-shot' && p.framing) await act('edit/apply', { field: 'shot.framing', target: p.shot, value: p.framing }, 'Patch applied'); else toast('This patch needs a manual edit'); } }, 'Apply this patch (undoable)')) : null)));
  return card;
}

function briefForm() {
  const b = S.brief, f = {};
  const field = (k, label, type = 'text') => el('label', { class: 'small grow' }, label, f[k] = el('input', { type, value: b[k] ?? '', id: 'b-' + k }));
  const mode = el('select', { id: 'b-mode' }, ['full3d', 'hybrid', 'illustrated'].map((m) => el('option', { value: m, selected: m === S.mode }, m)));
  const script = el('textarea', { id: 'script', 'aria-label': 'Script' }); script.value = S.script.text;
  const outline = el('textarea', { id: 'outline', placeholder: 'seq-1 | Goal of the sequence\\nsc-1 | Purpose of the scene | 20 | location' });
  return el('details', { open: S.stages[1].status === 'todo' }, el('summary', {}, 'Brief, script and manual outline'),
    el('div', { class: 'row' }, field('topic', 'Topic / idea'), field('genre', 'Genre')), el('div', { class: 'row' }, field('audience', 'Audience'), field('seconds', 'Length (s)', 'number'), field('language', 'Language'), field('ending', 'Ending')),
    el('div', { class: 'row' }, el('label', { class: 'small' }, 'Rendering mode (never substituted silently) ', mode), el('button', { onclick: () => act('brief', { brief: Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value])), mode: mode.value }, 'Brief saved') }, 'Save brief')),
    el('label', { class: 'small' }, 'Script (read-only to the external AI after you lock it)', script), el('div', { class: 'row' }, el('button', { onclick: () => act('script', { text: script.value }, 'Script saved') }, 'Save script'), el('button', { onclick: () => act('lock', { path: '/script', on: !S.locks.includes('/script') }) }, S.locks.includes('/script') ? 'Unlock script' : 'Lock script')),
    el('label', { class: 'small' }, 'Manual outline (no external reply needed)', outline), el('div', { class: 'row' }, el('button', { onclick: async () => { const r = await api('outline', { id, text: outline.value, script: script.value }); if (r.ok) { S = r.state; toast('Stage 1 approved from your outline'); draw(); } else $('#outline').after(...diags(r.diagnostics)); } }, 'Approve manual outline')));
}

const covLine = () => el('div', { class: 'small' }, 'Coverage: ' + S.coverage.ready + ' of ' + S.coverage.total + ' shots READY · requested ' + S.coverage.requested + ' · effective ' + S.coverage.effective);
function overview() {
  const errs = S.validation.errors, warns = S.validation.warnings;
  return el('div', { class: 'card' }, el('h2', {}, 'Coverage and checks'), S.coverage.total ? covLine() : el('div', { class: 'small mut' }, 'No shots yet (stage 3).'),
    S.coverage.missing.length ? el('div', { class: 'small MISSING' }, 'Missing: ' + S.coverage.missing.join(', ') + '. These shots cannot be compiled; choose an approved alternative or supply the asset. The mode is not downgraded silently.') : null,
    errs.length || warns.length ? el('details', {}, el('summary', {}, errs.length + ' errors, ' + warns.length + ' warnings'), diags(errs), warns.map((w) => el('div', { class: 'diag warn' }, el('strong', {}, w.code + ' '), el('code', {}, w.path), ' ' + w.message))) : el('div', { class: 'small READY' }, 'No validation problems.'),
    el('div', { class: 'small' }, EMBED ? 'Native preview opens in the review server (npm run create).' : 'Native preview: ', EMBED ? null : S.native ? [el('a', { href: '/native.html?film=' + S.native.film + '&profile=' + (S.native.profile || 'garden'), target: '_blank' }, 'open (' + S.native.seconds + ' s, revision ' + S.native.revision + (S.native.revision !== S.revision ? ', STALE: compile again' : '') + ')')] : 'not compiled yet.'), el('div', { class: 'row' }, el('button', { onclick: async () => { const r = await act('compile', {}); if (r.ok) toast('Compiled to a native lesson'); else if (r.reasons) { const o = $('#cres'); o.replaceChildren(...r.reasons.map((x) => el('div', { class: 'diag' }, x))); } } }, 'Compile native lesson'), el('button', { disabled: !S.native, onclick: async () => { await act('export', { tag: '16x9' }, 'Export started'); poll(); } }, 'Export 1080p MP4'), el('span', { class: 'small', id: 'estate' })), el('div', { id: 'cres' }), el('details', {}, el('summary', {}, 'What exists locally'), el('table', {}, ['worlds', 'characters', 'props', 'actions'].map((k) => el('tr', {}, el('th', {}, k), el('td', {}, Object.entries(S.inventory[k]).map(([a, b]) => el('span', { class: b === 'READY' ? 'READY' : 'MISSING', style: 'margin-right:8px' }, a + ' (' + b + ')'))))))));
}
function tree() {
  const ul = el('ul', { class: 'tree' });
  for (const q of S.sequences) { const li = el('li', {}, el('strong', {}, q.id), el('span', { class: 'mut small' }, ' ' + q.goal)); const sub = el('ul'); for (const sid of q.scenes) { const s = S.scenes.find((x) => x.id === sid); if (!s) continue; const sl = el('li', {}, el('button', { 'aria-pressed': sel === 'scene:' + s.id, onclick: () => { sel = 'scene:' + s.id; draw(); } }, s.id + ' · ' + s.world + ' · ' + s.seconds + ' s' + (S.locks.includes('/scenes/' + s.id) ? ' 🔒' : ''))); const sh = el('ul'); for (const h of s.shots) sh.append(el('li', {}, el('button', { 'aria-pressed': sel === 'shot:' + h.id, onclick: () => { sel = 'shot:' + h.id; draw(); } }, h.id + ' · ' + h.framing + ' · ' + h.start + '–' + h.end + ' s ', el('span', { class: h.status === 'READY' ? 'READY' : 'MISSING' }, h.status)))); sl.append(sh); sub.append(sl); } li.append(sub); ul.append(li); }
  return el('div', { class: 'card' }, el('h2', {}, 'Story: sequences, scenes, shots'), S.sequences.length ? ul : el('p', { class: 'small mut' }, 'Nothing here until stage 1 is accepted.'));
}
function inspector() {
  const card = el('div', { class: 'card' }, el('h2', {}, 'Inspector'));
  if (!sel) return card.append(el('p', { class: 'small mut' }, 'Select a scene or shot to see its stable id, values and controls.')), card;
  const [kind, tid] = sel.split(':');
  const scene = kind === 'scene' ? S.scenes.find((s) => s.id === tid) : S.scenes.find((s) => s.shots.some((h) => h.id === tid));
  const shot = kind === 'shot' ? scene?.shots.find((h) => h.id === tid) : null;
  if (!scene) return card;
  const path = kind === 'scene' ? '/scenes/' + tid : '/shots/' + tid;
  const locked = S.locks.includes(path);
  card.append(el('div', {}, el('code', {}, kind + ' id: ' + tid), ' ', locked ? el('span', { class: 'badge b-needs' }, 'locked') : null));
  const ctl = (field, label, current, kindOf = 'text', options) => {
    const input = options ? el('select', { id: 'c-' + field }, options.map((o) => el('option', { value: o, selected: String(o) === String(current) }, o))) : el('input', { type: kindOf, id: 'c-' + field, value: current ?? '' });
    const out = el('div', { class: 'small' });
    const val = () => (kindOf === 'number' ? Number(input.value) : input.value);
    return el('div', { class: 'row' }, el('label', { class: 'small grow' }, label, input), el('button', { onclick: async () => { const r = await api('edit', { id, field, target: tid, value: val() }); out.replaceChildren(el('span', {}, r.ok ? 'Preview: ' + JSON.stringify(r.changes) + (r.impacted?.length ? ' · makes stage ' + r.impacted.map((i) => i.stage).join(', ') + ' need an update' : '') + (r.shifted?.length ? ' · ' + r.shifted[0] : '') : 'Not applied: ' + r.reason)); } }, 'Preview'), el('button', { class: 'primary', onclick: () => act('edit/apply', { field, target: tid, value: val() }, 'Applied (undoable)') }, 'Apply'), out);
  };
  if (shot) card.append(el('div', { class: 'small mut' }, shot.purpose + ' · ' + shot.subject + ' · action ' + (shot.action ?? 'none') + ' · ' + shot.status), ctl('shot.framing', 'Framing', shot.framing, 'text', ['wide', 'medium', 'insert']), ctl('shot.move', 'Camera move', shot.camera?.move, 'text', ['static', 'push-in', 'track']), ctl('shot.side', 'Camera side', shot.camera?.side, 'text', ['side', 'three-quarter', 'front']), ctl('shot.exposure', 'Exposure (stops, -2..2)', shot.exposure ?? 0, 'number'), ctl('shot.duration', 'Duration (s)', +(shot.end - shot.start).toFixed(2), 'number'));
  else card.append(el('div', { class: 'small mut' }, scene.purpose), ctl('scene.purpose', 'Scene goal', scene.purpose), ctl('scene.world', 'World / environment', scene.world, 'text', ['room', 'courtyard', 'street']), ctl('scene.look', 'Look', scene.look ?? ''), ctl('scene.time', 'Time of day', scene.time ?? ''), ctl('scene.weather', 'Weather', scene.weather ?? ''), ctl('scene.ambience', 'Ambient sound', scene.ambience ?? ''), ctl('scene.door', 'Street door after the knock', scene.door ?? 'opens', 'text', ['opens', 'closed']), ctl('scene.doorAngle', 'Door opening angle (degrees)', scene.doorAngle ?? 80), ctl('scene.parcelOpens', 'Parcel opened on the joy reaction', scene.parcelOpens ?? 'yes', 'text', ['yes', 'no']), ctl('scene.walkCurve', 'Arrival walk curve (m sideways bow)', scene.walkCurve ?? 0), ctl('scene.wardrobe', 'Wardrobe (who=outfit)', Object.entries(scene.wardrobe ?? {}).map(([a, b]) => a + '=' + b)[0] ?? 'maya=student-default'),
    el('p', { class: 'small mut' }, 'Disabled (not supported yet): standalone character pose editing, facial expression sliders, material roughness. Motion and object timing are set by the baked action clips, so they are chosen by action, not dragged.'));
  card.append(el('div', { class: 'row' }, el('button', { onclick: () => act('lock', { path, on: !locked }, locked ? 'Unlocked' : 'Locked') }, locked ? 'Unlock this ' + kind : 'Lock this ' + kind + ' against edits and replies')));
  // Workshop V1 (Console: npm run console, default port 4175): the component page for this scene's environment or this shot's camera.
  const dash = 'http://127.0.0.1:4175/workshop?component=' + (shot ? 'camera' : scene.world === 'courtyard' ? 'environment' : 'lighting');
  card.append(el('div', { class: 'small' }, el('a', { href: dash, target: '_blank', rel: 'noopener' }, 'Improve this ' + kind + ' in Workshop…'), ' ', el('span', { class: 'mut' }, '(opens the Console on port 4175; a reviewer approves, then you pin the version here)')));
  const req = el('input', { type: 'text', id: 'improve', maxlength: '500', placeholder: 'Improve this… (describe the change)' });
  const box = el('textarea', { id: 'patchbox', placeholder: 'Prompt text appears here; paste the reply below.' }), rep = el('textarea', { id: 'patchreply', placeholder: 'Paste the patch reply here.' }), res = el('div', { class: 'small' });
  card.append(el('details', {}, el('summary', {}, 'Improve this… (scoped external prompt)'), el('div', { class: 'row' }, req, el('button', { onclick: async () => { const r = await api('patch-prompt', { id, scope: kind, target: tid, request: req.value }); if (r.ok) { box.value = r.text; try { await navigator.clipboard.writeText(r.text); toast('Prompt copied'); } catch { /* manual copy */ } } else toast(r.reason); } }, 'Build and copy prompt')), box, rep,
    el('div', { class: 'row' }, el('button', { onclick: async () => { const r = await api('patch-check', { id, text: rep.value }); res.replaceChildren(...(r.ok ? [el('span', {}, 'Preview ' + JSON.stringify(r.changes) + ' · ' + r.rationale)] : diags(r.diagnostics))); } }, 'Preview patch'), el('button', { class: 'primary', onclick: async () => { const r = await act('patch-apply', { text: rep.value }, 'Patch applied (undoable)'); if (r.ok === false) res.replaceChildren(...diags(r.diagnostics ?? [])); } }, 'Apply patch')), res));
  return card;
}
function profilesPanel() {
  const card = el('div', { class: 'card' }, el('h2', {}, 'Reusable quality profiles'), el('p', { class: 'small mut' }, 'Improve one scene type once; other productions may adopt an approved version only when you opt in. Pinned versions never change silently. This is authoring knowledge, not AI training.'));
  const pins = Object.entries(S.profiles);
  card.append(pins.length ? el('div', { class: 'small' }, 'Pinned here: ' + pins.map(([k, v]) => k + ' v' + v.version + ' → ' + v.scenes.join(', ')).join('; ')) : el('div', { class: 'small mut' }, 'No profile pinned in this production.'));
  const list = el('div', { class: 'small' }); card.append(list);
  api('profiles').then((r) => { list.replaceChildren(...r.all.map((p) => el('div', {}, el('strong', {}, p.id), ' (' + p.kind + ') ', p.versions.map((v) => el('span', { class: 'badge ' + (v.review === 'approved' ? 'b-accepted' : v.review === 'rejected' ? 'b-rejected' : '') }, 'v' + v.version + ' ' + v.review + (v.evidence.length ? ' · ' + v.evidence.length + ' evidence' : '')))))); });
  return card;
}
function exchangesPanel() {
  const ex = S.exchanges, count = (k) => ex.filter((e) => e.kind === k).length;
  return el('div', { class: 'card' }, el('h2', {}, 'Exchanges so far'), el('div', { class: 'small' }, 'Prompts copied: ' + count('prompt') + ' · replies accepted: ' + count('accepted') + ' · rejected pastes: ' + count('rejected') + ' · scoped patch prompts: ' + count('patch-prompt') + ' · manual approvals: ' + count('manual')), el('div', { class: 'small mut' }, 'Accepted replies marked fixture were sample text, not an external AI.'), el('details', {}, el('summary', {}, 'Recent changes'), el('ul', {}, S.log.map((l) => el('li', {}, 'r' + l.revision + ' ' + l.what)))));
}

let JOB = null, jobTimer = null;
const c04 = async (path, body) => { const r = await fetch('/api/c04/' + path, { headers: HDR, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }); return r.json(); };
const withToken = (u) => (TOKEN ? u + (u.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(TOKEN) : u);
async function jobPoll() { JOB = await c04('status?id=' + encodeURIComponent(id)); const box = $('#jobbox'); if (box) fillJob(box); clearTimeout(jobTimer); if (JOB && JOB.running) jobTimer = setTimeout(jobPoll, 3000); }
function fillJob(box) {
  if (!JOB || JOB.none) { box.textContent = 'No video job yet for this project.'; return; }
  const rows = [el('div', { class: 'small' }, 'Job ' + JOB.jobId + ' · revision ' + JOB.revision + (JOB.stale ? ' · STALE (project is at revision ' + JOB.current + ')' : '') + ' · ' + JOB.kind)];
  rows.push(el('div', { class: 'small' }, 'Stages: ' + JOB.stages.map((x) => (x === JOB.stage ? '[' + x + ']' : x)).join(' > ') + (JOB.cached === true ? ' · bake reused from cache' : JOB.cached === false ? ' · bake computed' : '')));
  if (JOB.running) rows.push(el('div', { class: 'small' }, 'Running: ' + JOB.stage + (JOB.frames ? ' (' + JOB.frames + ' frames to bake)' : '') + '. ' + JOB.note));
  if (JOB.error) rows.push(el('div', { class: 'diag' }, JOB.error));
  if (JOB.diagnostics) JOB.diagnostics.forEach((x) => rows.push(el('div', { class: 'diag' }, x)));
  if (JOB.done && JOB.ok && JOB.previewName && !EMBED) rows.push(el('div', { class: 'small' }, el('a', { href: '/native.html?film=' + JOB.previewName + '&profile=street', target: '_blank' }, 'Open native preview (play, seek, restart)')));
  if (JOB.video) rows.push(el('div', { class: 'small' }, el('a', { href: withToken(JOB.video), target: '_blank' }, 'Open 1080p MP4'), ' · ', el('a', { href: withToken(JOB.video), download: id + '.mp4' }, 'download')));
  if (JOB.metrics) rows.push(el('div', { class: 'small mut' }, 'Measured in the baker: ' + JSON.stringify(JOB.metrics.penetrationMm) + ' mm penetration, foot slip ' + JOB.metrics.footSlipMm + ' mm.'));
  if (JOB.audio) rows.push(el('div', { class: 'small mut' }, 'Audio: ' + JOB.audio.beds + ' ambience beds, ' + JOB.audio.cues + ' handling cues, ' + JOB.audio.loudnessLufs + ' LUFS, peak ' + JOB.audio.peakDbfs + ' dBFS. Not yet sounded (no recording in the library): ' + (JOB.audio.pending.join(', ') || 'none') + '; footsteps (' + JOB.audio.footstepContacts + ' baked contacts, none sounded). Listening review NOT RUN.'));
  if (JOB.running && JOB.part) rows.push(el('div', { class: 'small' }, 'Rendering world ' + JOB.part + ' of ' + JOB.parts));
  box.replaceChildren(...rows);
}
function videoPanel() {
  const start = async (kind) => { const r = await c04('start', { id, kind, revision: S.revision }); if (!r.ok) { JOB = { diagnostics: r.reasons, stages: [], none: false, jobId: '-', revision: S.revision, kind }; fillJob($('#jobbox')); return; } jobPoll(); };
  const box = el('div', { id: 'jobbox', class: 'small mut' }, 'Checking…');
  setTimeout(jobPoll, 0);
  return el('div', { class: 'card' }, el('h2', {}, 'Get video'), el('p', { class: 'small mut' }, 'Local authoring only. Runs the motion baker, composes and compiles the native lesson, then exports 1080p H.264. Supported today: one street world, two characters, a parcel delivery (arrive, knock, hand-over, joy). Anything else is refused with the reason; nothing is substituted. Sound: ambience beds and handling sounds are added where a scene has them, and the audio line below reports exactly which; there is no narration.'),
    el('div', { class: 'row' }, el('button', { onclick: () => start('preview') }, 'Build native preview'), el('button', { onclick: () => start('export') }, 'Export 1080p MP4'), el('button', { onclick: async () => { await c04('cancel', { id }); jobPoll(); } }, 'Cancel')), box);
}
async function poll() { const r = await api('export-state'); $('#estate') && ($('#estate').textContent = r.text); if (r.running) setTimeout(poll, 4000); else if (r.file && r.ok) $('#estate')?.replaceChildren(el('a', { href: withToken(r.file), target: '_blank' }, 'Download 1080p MP4')); }
refresh();
</script></html>`;
