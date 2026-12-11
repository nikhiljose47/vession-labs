// Browse -> preview -> identify issue -> generate prompt -> submit. Records go through the existing intelligence API;
// a submission is a "correction" draft moved to submitted. Review and approval happen only in Advanced tools.
const token = document.body.dataset.token, header = document.body.dataset.header;
const $ = (id) => document.getElementById(id);
const APPROVED = ['approved', 'published'], WAITING = ['submitted', 'in_review', 'changes_requested'];
const ASPECTS = { appearance: 'Improve appearance', behaviour: 'Improve behaviour', new: 'Add a new capability or asset' };
let cats = [], records = [], improvements = [];
const filters = { q: '', maturity: '', priority: '' };

const actor = () => `${$('actor').value.trim() || 'contributor'}:contributor`;
async function api(path, body) {
  const r = await fetch('/api/intel' + path, { method: body ? 'POST' : 'GET', headers: { [header]: token, 'x-dev-actor': actor(), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const list = (items, empty) => (items.length ? h('ul', {}, items.map((x) => h('li', {}, x))) : h('p', { className: 'muted' }, empty));
const section = (title, ...children) => h('section', {}, h('h2', {}, title), ...children);

/* ----- data ----- */
async function load() {
  const [hub, search] = await Promise.all([api('/hub'), api('/search')]);
  records = search.rows;
  const mine = records.filter((r) => r.tags.includes('improvement'));
  improvements = await Promise.all(mine.map(async (r) => {
    const d = await api('/record?key=' + encodeURIComponent(r.key));
    return { ...r, body: d.record.body, at: d.audit.at(-1)?.at ?? d.record.createdAt };
  }));
  cats = hub.categories;
  for (const tag of new Set(records.flatMap((r) => r.tags.filter((t) => t.startsWith('cap-'))))) {
    const id = tag.slice(4);
    if (!cats.some((c) => c.id === id)) cats.push({ id, name: id.replaceAll('-', ' ').replace(/^./, (x) => x.toUpperCase()), maturity: 'Not started', can: [], cannot: ['Proposed by a contributor; nothing is implemented yet'], media: [], files: [], history: [], entries: [] });
  }
  for (const c of cats) {
    const words = c.keywords ?? [];
    const matches = (r) => r.tags.includes('cap-' + c.id) || (!r.tags.some((t) => t.startsWith('cap-')) && [r.name, r.domain, ...r.tags].some((v) => words.some((w) => v.toLowerCase().split(/[^a-z]+/).includes(w))));
    c.approved = records.filter((r) => APPROVED.includes(r.state) && matches(r));
    c.improvements = improvements.filter((r) => r.tags.includes('cap-' + c.id));
    if (c.approved.length && c.maturity !== 'Not started') c.maturity = 'Human-reviewed';
    c.last = [c.history[0]?.date, ...c.improvements.map((r) => r.at.slice(0, 10))].filter(Boolean).sort().at(-1) ?? '';
    c.priority = Math.max(0, ...(c.defects ?? []).map((d) => d.impact)) >= 3 ? 'High' : (c.defects ?? []).length ? 'Medium' : 'Low';
  }
}

/* ----- home ----- */
const link = (c, text = c.name) => h('a', { href: '#' + c.id }, text);
function thumb(c) {
  const m = c.media.find((x) => x.available);
  if (!m) return h('div', { className: 'norender' }, 'No render yet');
  const v = h('video', { src: `/intelligence/render/${c.id}/${m.i}#t=2`, muted: true, loop: true, playsInline: true, preload: 'metadata' });
  v.setAttribute('aria-label', `${c.name}: ${m.label}`);
  v.onmouseenter = () => v.play().catch(() => {});
  v.onmouseleave = () => v.pause();
  return v;
}
function card(c) {
  const limit = [...(c.defects ?? [])].sort((a, b) => b.impact - a.impact)[0]?.text ?? (c.cannot ?? [])[0] ?? 'None recorded';
  return h('article', { className: 'card' }, thumb(c), h('div', {},
    h('h3', {}, c.name),
    h('div', {}, h('span', { className: 'tag' }, c.maturity), h('span', { className: 'tag' }, c.priority + ' priority')),
    h('div', { className: 'muted' }, 'Limitation: ' + limit),
    h('div', { className: 'muted' }, `${c.approved.length} approved record(s) · last change ${c.last || 'not recorded'}`),
    h('button', { type: 'button', className: 'main', onclick: () => { window.location.hash = c.id; } }, 'View and improve')));
}
function tracking() {
  const by = new Map();
  for (const r of improvements) by.set(r.author, [...(by.get(r.author) ?? []), r]);
  const months = new Map();
  for (const r of records.filter((x) => APPROVED.includes(x.state))) { const k = cats.find((c) => c.approved.includes(r))?.name ?? r.domain; months.set(k, (months.get(k) ?? 0) + 1); }
  const catOf = (r) => cats.find((c) => r.tags.includes('cap-' + c.id));
  const row = (r) => [catOf(r) ? link(catOf(r), r.name) : r.name, ` — ${r.author}, ${r.at.slice(0, 10)}`];
  const recent = cats.filter((c) => c.last).sort((a, b) => b.last.localeCompare(a.last)).slice(0, 5);
  return h('div', { className: 'cols' },
    section('Recently improved', list(recent.map((c) => [link(c), ` — ${c.last}${c.history[0] ? ': ' + c.history[0].subject : ''}`]), 'Nothing recorded.')),
    section('Awaiting review', list(improvements.filter((r) => WAITING.includes(r.state)).map(row), 'Nothing is waiting.')),
    section('Needs attention', list(cats.filter((c) => c.priority === 'High' || !c.media.some((m) => m.available)).slice(0, 8).map((c) => [link(c), c.priority === 'High' ? ' — high-impact defect' : ' — no render to look at']), 'Nothing flagged.')),
    section('Contributors', list([...by].map(([who, rs]) => `${who}: ${rs.length} submission(s), ${rs.filter((r) => APPROVED.includes(r.state)).length} approved`), 'No contributions yet.')),
    section('Approved reusable intelligence', list([...months].map(([k, n]) => `${k}: ${n}`), 'No approved record yet. Approval is a human step in Advanced tools.')));
}
function home() {
  const grid = h('div', { className: 'grid' });
  const draw = () => {
    const q = filters.q.toLowerCase();
    const shown = cats.filter((c) => (!q || [c.name, ...(c.keywords ?? []), ...(c.can ?? [])].some((v) => v.toLowerCase().includes(q))) && (!filters.maturity || c.maturity === filters.maturity) && (!filters.priority || c.priority === filters.priority));
    grid.replaceChildren(...(shown.length ? shown.map(card) : [h('p', {}, 'No capability matches.')]));
  };
  const select = (key, label, values) => {
    const s = h('select', { ariaLabel: label }, h('option', { value: '' }, label), values.map((v) => h('option', { value: v }, v)));
    s.value = filters[key]; s.onchange = () => { filters[key] = s.value; draw(); };
    return s;
  };
  const search = h('input', { type: 'search', placeholder: 'Search capabilities', ariaLabel: 'Search capabilities', value: filters.q, oninput: (e) => { filters.q = e.target.value; draw(); } });
  draw();
  $('view').replaceChildren(h('div', { className: 'bar' }, search, select('maturity', 'Any maturity', ['Not started', 'Experimental', 'Implemented', 'Human-reviewed']), select('priority', 'Any priority', ['High', 'Medium', 'Low'])), grid, tracking());
}

/* ----- detail ----- */
function demo(c) {
  const stage = h('div', { className: 'pair' }), shown = c.media.filter((m) => m.available);
  let current = null;
  const show = (m) => {
    const src = `/intelligence/render/${c.id}/${m.i}`;
    const after = h('video', { src, controls: true, muted: true, preload: 'metadata' });
    current = { m, video: after };
    stage.replaceChildren(...(m.hasBefore ? [h('figure', { style: 'margin:0' }, h('video', { src: src + '/before', controls: true, muted: true, preload: 'metadata' }), h('figcaption', { className: 'muted' }, 'Before'))] : []),
      h('figure', { style: 'margin:0' }, after, h('figcaption', { className: 'muted' }, `${m.hasBefore ? 'After: ' : ''}${m.label} (actual Vession render)`)));
  };
  const buttons = shown.map((m) => h('button', { type: 'button', onclick: (e) => { show(m); for (const b of e.target.parentNode.children) b.ariaPressed = String(b === e.target); }, ariaPressed: String(m === shown[0]) }, m.label));
  if (shown[0]) show(shown[0]); else stage.append(h('p', { className: 'muted' }, 'No render yet. Ask the owner for real media; synthetic stand-ins are not used.'));
  return { el: h('div', {}, h('div', { className: 'bar' }, buttons), stage), current: () => current };
}

const b64 = async (file) => { const buf = new Uint8Array(await file.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode(...buf.subarray(i, i + 32768)); return btoa(s); };

function improve(c, player) {
  const state = { aspect: 'appearance', prompt: '' };
  const field = (label, el) => { el.ariaLabel = label; return h('div', {}, h('label', {}, label), el); };
  const issue = h('textarea', { rows: 3, maxLength: 900 }), expected = h('textarea', { rows: 3, maxLength: 900 });
  const where = h('input', { maxLength: 150, placeholder: 'scene, object or action', style: 'width:100%' });
  const time = h('input', { maxLength: 40, placeholder: 'e.g. 00:04.2' });
  const stamp = h('button', { type: 'button', onclick: () => { const p = player.current(); if (!p) return; const t = p.video.currentTime; time.value = `${t.toFixed(1)} s`; if (!where.value) where.value = p.m.label; } }, 'Use current video time');
  const newName = h('input', { maxLength: 40, placeholder: 'leave empty to keep this category' });
  const newRow = field('New category name (optional)', newName);
  const ref = h('input', { type: 'file', accept: '.png,.jpg,.jpeg,.mp4,.webm' }), creator = h('input', { maxLength: 200 }), licence = h('input', { maxLength: 200, placeholder: 'e.g. I made it, CC0, written permission' });
  const external = h('input', { type: 'checkbox' });
  const choice = Object.entries(ASPECTS).map(([k, label]) => h('button', { type: 'button', ariaPressed: String(k === state.aspect), onclick: (e) => { state.aspect = k; newRow.hidden = k !== 'new'; for (const b of e.target.parentNode.children) b.ariaPressed = String(b === e.target); } }, label));
  newRow.hidden = true;
  const out = h('pre', {}, 'No prompt yet.'), note = h('p', { role: 'status' });
  const say = (text, ok = true) => { note.className = ok ? 'ok' : 'err'; note.textContent = text; };
  const result = h('input', { type: 'file', accept: '.mp4,.webm,.png,.jpg' }), measures = h('textarea', { rows: 2, maxLength: 900 }), commit = h('input', { maxLength: 64, placeholder: 'commit hash' });
  const uploaded = new Map();
  const upload = async (input, who, permit, allowAi) => {
    const f = input.files[0];
    if (!f) return '';
    if (!uploaded.has(f)) uploaded.set(f, (await api('/hub/media', { base64: await b64(f), creator: who, licence: permit, externalAiAllowed: allowAi })).id);
    return uploaded.get(f);
  };
  const need = () => { if (!issue.value.trim() || !expected.value.trim()) throw new Error('Describe what looks unrealistic and what you expect.'); };

  async function generate() {
    need();
    const refId = await upload(ref, creator.value, licence.value, external.checked);
    // Only records the existing rights-checked export clears for an external AI may enter a prompt.
    const cleared = (await api('/export')).records;
    const keys = new Set(c.approved.map((r) => r.key));
    const used = cleared.filter((r) => keys.has(`${r.recordId}@${r.revision}`));
    const p = player.current();
    const bullet = (items, none) => (items.length ? items.map((x) => '- ' + x).join('\n') : '- ' + none);
    state.prompt = [
      `# Vession task: ${ASPECTS[state.aspect].toLowerCase()} — ${newName.value.trim() || c.name}`,
      'One focused change. Do not touch other capabilities. Read AGENTS.md first.',
      '', '## Current behaviour and limitation',
      `Observed: ${issue.value.trim()}`,
      `Where: ${[where.value, time.value, p?.m.label].filter(Boolean).join(' | ') || 'not specified'}`,
      'Known limits:', bullet(c.cannot ?? [], 'none recorded'), 'Recorded defects:', bullet((c.defects ?? []).map((d) => d.text), 'none recorded'),
      '', '## Existing implementation to reuse', bullet(c.files, 'none found; search the repository before adding code'),
      'What works today:', bullet(c.can ?? [], 'nothing yet'),
      ...(c.entries.length ? ['Registry (knowledge/interaction-capabilities.json):', ...c.entries.map((e) => `- ${e.name}: ${e.status}. ${e.limits}`)] : []),
      '', '## Desired improvement', expected.value.trim(),
      '', '## Approved intelligence',
      bullet(used.map((r) => `${r.recordId}@${r.revision} ${r.name}: ${r.body?.summary ?? r.body?.after ?? r.body?.reason ?? ''}`), c.approved.length ? 'approved records exist but none is cleared for external AI use' : 'none'),
      '', '## Reference assets and permitted use',
      refId ? (external.checked ? `- ${ref.files[0].name} (stored privately as local/intelligence/media/${refId}); creator ${creator.value}; permission: ${licence.value}. Use as a visual reference only; do not copy it into the repository or a lesson without checking that permission.` : '- The contributor attached a private reference that is NOT cleared for AI use. Do not open it; follow the written description.') : '- None. Do not create synthetic stand-ins for real media; ask the owner.',
      '', '## Suggested approach', `Reproduce the problem with the files above, make the smallest ${state.aspect === 'new' ? 'addition built on those patterns' : 'change that fixes it'}, rebuild the affected demonstration and compare at the same time and camera.`,
      '', '## Acceptance', `- The expected result is visible: ${expected.value.trim()}`, '- No new visible defect in the same shot', '- npm run typecheck and npm run audit pass; report anything not run',
      '', '## Demonstration', '- A before video and an after video with the same duration and camera', '- Measured numbers where possible; no invented scores', '- The commit hash',
      '', '## Architectural constraints', '- Preserve wire compatibility (no opcode or format change without an ADR)', '- One controller and clock; respect package boundaries', '- Keep the capability registry equal to the code', '- Do not approve, publish, push or send private data',
    ].join('\n');
    out.textContent = state.prompt;
    say('Prompt ready.');
  }

  async function submit() {
    need();
    const refId = await upload(ref, creator.value, licence.value, external.checked);
    const resId = await upload(result, actor().split(':')[0], 'result produced for this improvement', false);
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    const target = (state.aspect === 'new' && slug(newName.value)) || c.id;
    const recordId = `imp-${target.slice(0, 40)}-${Date.now().toString(36)}`;
    const record = {
      recordId, revision: 1, schemaVersion: 1, kind: 'correction', name: `${ASPECTS[state.aspect]}: ${newName.value.trim() || c.name}`.slice(0, 200), aliases: [], tags: ['improvement', 'cap-' + target, 'aspect-' + state.aspect], domain: 'capability', language: 'en',
      provenanceRefs: ['intelligence-workspace'], reviewState: 'draft', authorId: 'x', reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: ['core2d'], relations: [], parts: [], params: [],
      body: Object.fromEntries(Object.entries({
        reason: expected.value.trim(), failure: issue.value.trim(), before: issue.value.trim(), after: expected.value.trim(), errorClass: 'unsupported', correctionKind: 'preference',
        location: where.value, timestamp: time.value, referenceMedia: refId, resultMedia: resId, measurements: measures.value.trim(), commit: commit.value.trim(),
      }).filter(([, v]) => v)),
    };
    const draft = await api('/draft', { record, submissionId: recordId });
    const version = (await api('/update', { key: draft.key, patch: {}, expectedVersion: draft.version, rights: { creator: actor().split(':')[0], license: 'contributor submission', evidence: 'submitted in the intelligence workspace', permittedUses: ['reference'], providers: [] } })).version;
    await api('/transition', { key: draft.key, to: 'submitted', reason: 'submitted from the capability workspace', expectedVersion: version });
    await load();
    say(`Submitted ${draft.key} for review. It is not approved; a second person reviews it in Advanced tools.`);
  }
  const run = (fn) => async (e) => { e.target.disabled = true; try { await fn(); } catch (x) { say(x.message, false); } e.target.disabled = false; };

  const box = h('div', { className: 'box', id: 'improve' },
    h('div', { className: 'bar', style: 'margin-top:0' }, choice), newRow,
    field('What looks unrealistic or is missing?', issue),
    field('Scene, object or action', where), field('Video time', time), stamp,
    field('What should it do instead?', expected),
    h('details', {}, h('summary', {}, 'Add a reference image or video'), field('File (PNG, JPG, MP4 or WebM, up to 8 MB)', ref), field('Who made it', creator), field('What permits its use', licence), h('label', { style: 'font-weight:400' }, external, ' An external AI may be told about this file')),
    h('p', {}, h('button', { type: 'button', className: 'main', onclick: run(generate) }, 'Generate prompt'), ' ',
      h('button', { type: 'button', onclick: run(async () => { if (!state.prompt) throw new Error('Generate the prompt first.'); await navigator.clipboard.writeText(state.prompt); say('Copied.'); }) }, 'Copy prompt')),
    out,
    h('details', {}, h('summary', {}, 'Attach the result'), field('Resulting video or image', result), field('Measurements', measures), field('Commit reference', commit)),
    h('p', {}, h('button', { type: 'button', className: 'main', onclick: run(submit) }, 'Submit as draft for review')),
    note);
  return { el: box, preset: (n) => { expected.value = n.text; choice[Object.keys(ASPECTS).indexOf(n.aspect)]?.click(); box.scrollIntoView({ behavior: 'smooth' }); issue.focus({ preventScroll: true }); } };
}

const mediaButton = (id, label) => h('button', { type: 'button', onclick: async (e) => {
  const r = await fetch('/api/intel/hub/media?id=' + encodeURIComponent(id), { headers: { [header]: token, 'x-dev-actor': actor() } });
  if (!r.ok) return;
  const blob = await r.blob(), src = URL.createObjectURL(blob);
  e.target.replaceWith(blob.type.startsWith('video') ? h('video', { src, controls: true, muted: true, style: 'max-width:320px;display:block' }) : h('img', { src, alt: label, style: 'max-width:320px;display:block' }));
} }, label);

function detail(c) {
  const player = demo(c), work = improve(c, player);
  const next = [...(c.next ?? [])].sort((a, b) => b.impact - a.impact);
  const mine = c.improvements.map((r) => [h('strong', {}, `${r.name} [${r.state}]`), ` ${r.author}, ${r.at.slice(0, 10)}. ${r.body.failure ?? ''} → ${r.body.after ?? ''}`,
    r.body.measurements ? ` Measured: ${r.body.measurements}.` : '', r.body.commit ? ` Commit ${r.body.commit}.` : '', ' ',
    r.body.referenceMedia ? mediaButton(r.body.referenceMedia, 'Show reference') : null, r.body.resultMedia ? mediaButton(r.body.resultMedia, 'Show result') : null]);
  $('view').replaceChildren(
    h('p', {}, h('a', { href: '#' }, '← All capabilities')),
    h('h2', { style: 'margin-top:0' }, c.name), h('p', {}, h('span', { className: 'tag' }, c.maturity), h('span', { className: 'muted' }, `${c.approved.length} approved record(s) · last change ${c.last || 'not recorded'}`)),
    player.el,
    h('div', { className: 'cols' }, section('What it can do', list(c.can ?? [], 'Nothing yet.')), section('What it cannot yet do', list(c.cannot ?? [], 'No limitation recorded.'))),
    section('Known defects', list((c.defects ?? []).map((d) => d.text), 'No defect recorded. That is not the same as reviewed.')),
    section('Recommended next improvements', list(next.map((n) => [`${['', 'Low', 'Medium', 'High'][n.impact]} impact: ${n.text} `, h('button', { type: 'button', onclick: () => work.preset(n) }, 'Improve this')]), 'None recorded.')),
    section('Improve it', work.el),
    section('Previous improvements', list(mine, 'No contributor submission yet.'),
      h('details', {}, h('summary', {}, 'Code history'), list(c.history.map((x) => `${x.date} ${x.commit} ${x.subject}`), 'No commit recorded.'))),
    section('Measurements and ratings', list(c.measurements ?? [], 'No verified measurement.'), h('p', { className: 'muted' }, 'No human quality rating is recorded.')),
    h('details', {}, h('summary', {}, 'Technical details: files, assets and registry'),
      list(c.files, 'No source file.'),
      list(c.entries.map((e) => `${e.name}: ${e.status}. ${e.tested}`), 'No registry entry.'),
      list(c.approved.map((r) => `${r.key} ${r.name} (${r.kind})`), 'No approved asset, behaviour or recipe record.')));
}

function render() {
  const c = cats.find((x) => x.id === window.location.hash.slice(1));
  if (c) detail(c); else home();
}
async function start() {
  try { $('msg').textContent = ''; await load(); render(); } catch (e) { $('msg').textContent = e.message; }
}
$('actor').value = window.localStorage.getItem('intel-actor') || '';
$('actor').onchange = () => { window.localStorage.setItem('intel-actor', $('actor').value); start(); };
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
start();
