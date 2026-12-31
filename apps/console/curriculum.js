/* global document, window, fetch, URL, setTimeout */
// Curriculum workspace client. Shows what the local data really holds; every status is read from files, nothing is self-rated.
// Text is always set with textContent. Create/Resume prefills the existing Teacher Studio draft and opens it; no model is called here.
import { downloadName } from '../site/file-name.mjs';
const token = document.body.dataset.token, app = document.getElementById('app'), statusEl = document.getElementById('status');
const DRAFT_KEY = 'vession.teacher.v4.draft';
const h = (tag, { class: cls, ...props } = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); if (cls) el.className = cls; el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return el; };
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'x-console-token': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const pct = (m) => (m.percent === null ? 'N/A' : `${m.percent}%`);
const frac = (m) => `${m.numerator}/${m.denominator}`;
const secs = (t) => (t ? `${(t / 10).toFixed(1)} s` : '—');

async function createOrResume(c, item) {
  statusEl.textContent = 'Preparing the Studio…';
  try {
    const d = await api('/api/curriculum/draft', { manifestId: c.manifestId, itemId: item.id });
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, flowVersion: 1, updatedAt: Date.now() }));
    window.location.href = '/create/explanation?teacher=4';
  } catch (e) { statusEl.textContent = `Could not prepare: ${e.message}`; statusEl.className = 'err'; }
}
const dl = (c, item, name, label) => h('a', { href: '#', onclick: async (ev) => {
  ev.preventDefault();
  const r = await fetch(`/api/curriculum/file?manifestId=${encodeURIComponent(c.manifestId)}&itemId=${encodeURIComponent(item?.id ?? '')}&name=${name}`, { headers: { 'x-console-token': token } });
  if (!r.ok) { statusEl.textContent = 'That file is not saved yet.'; return; }
  const a = h('a', { href: URL.createObjectURL(await r.blob()), download: downloadName({ title: item ? item.title ?? item.id : c.title, level: `Class ${c.class}`, subject: c.subject, seconds: (item?.durationTicks ?? 0) / 10, part: { 'lesson.ves': 'LESSON', 'manifest.json': 'MANIFEST' }[name] ?? 'CHAPTER-LIST', id: `${c.manifestId}/${item?.id ?? ''}`, ext: name.split('.').pop() }) }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
} }, label);

function metrics(c) {
  const m = c.metrics, card = (title, big, small) => h('div', { class: 'card' }, h('span', { class: 'muted' }, title), h('b', {}, big), h('span', { class: 'muted' }, small));
  return [
    h('h2', {}, 'Intelligence measures (counted from saved files)'),
    h('p', { class: 'muted' }, `Based on ${m.compiledItems} current compiled item(s) of ${m.plannedItems} planned. “Internal” means Vession decided it (a resolved record or deterministic code); AI-written content that was only validated is counted as external. Nothing here is a quality score.`),
    h('div', { class: 'grid' },
      card('Content intelligence (internal)', pct(m.content), `${frac(m.content)} applicable categories; external AI ${m.content.byOrigin.externalAI}, mixed ${m.content.byOrigin.mixed}, unknown ${m.content.byOrigin.unknown}`),
      card('Presentation intelligence (internal)', pct(m.presentation), `${frac(m.presentation)} applicable categories; external AI ${m.presentation.byOrigin.externalAI}, mixed ${m.presentation.byOrigin.mixed}`),
      card('Visual coverage', `${m.visualCoverage.computedVisual}/${m.visualCoverage.denominator}`, `compiled items with a locally computed visual; adjustable (slider) visuals: ${m.visualCoverage.adjustable}; checked in a browser by this tool: ${m.visualCoverage.rendered} (never counted automatically); human reviewed: ${m.visualCoverage.humanReviewed}`),
      card('Interaction coverage', `${m.interactionCoverage.functional}/${m.interactionCoverage.applicable}`, `compiled items (interactions On) with a question or slider; adjustable: ${m.interactionCoverage.adjustable}; with practice: ${m.interactionCoverage.practiceItems}; optional examples: ${m.interactionCoverage.optionalExamples}; player verification ${m.interactionCoverage.playerVerification}`),
      card('Curriculum completion', `${m.curriculumCompletion.current}/${m.curriculumCompletion.denominator}`, `${m.curriculumCompletion.label}; reviewed by a person: ${m.curriculumCompletion.reviewed}`),
      card('Optional-example yield', `${m.enrichmentYield.accepted}`, `accepted; rejected ${m.enrichmentYield.rejected}; unsupported ${m.enrichmentYield.unsupported}`)),
  ];
}

const open = new Set(), find = document.getElementById('find');
/** Show only the chapters that contain the words typed in the search box. */
function filter() { const q = find.value.trim().toLowerCase(); for (const d of app.querySelectorAll('details[data-find]')) d.hidden = !!q && !q.split(/\s+/).every((w) => d.dataset.find.includes(w)); }
find.addEventListener('input', filter);
function render(data) {
  app.replaceChildren();
  if (data.editionDependent.length) app.append(h('div', { class: 'warn' }, `Edition-dependent topics to check against a real textbook: ${data.editionDependent.join('; ')}.`));
  for (const c of data.chapters) {
    const unverified = c.sourceStatus !== 'verified';
    const made = c.items.filter((i) => i.location).length, stale = c.items.filter((i) => i.state === 'stale').length;
    const box = h('details', { open: data.chapters.length === 1 || open.has(c.manifestId), ontoggle: () => (box.open ? open.add(c.manifestId) : open.delete(c.manifestId)) },
      h('summary', {}, `Class ${c.class} ${c.subject}: ${c.title}`, h('span', { class: 'muted' }, `${c.board} · ${made} of ${c.items.length} made${stale ? ` · ${stale} stale` : ''}${unverified ? ' · unverified source' : ''}`)),
      h('div', { class: 'warn' }, unverified ? `UNVERIFIED reference (${c.sourceStatus}, manifest ${c.status}). ${c.note} This is not official NCERT alignment.` : c.note),
      ...(c.errors.length ? [h('div', { class: 'warn err' }, `Manifest problems: ${c.errors.join('; ')}`)] : []),
      h('p', { class: 'muted' }, `Output folder: ${c.location}/ (git-ignored; hand the files over yourself). `, dl(c, null, 'chapter.json', 'Download chapter.json')),
      h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['#', 'Item', 'Kind', 'Status', 'Length', 'Saved', 'Action'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, c.items.map((item, i) => h('tr', {},
          h('td', {}, String(i + 1)), h('td', {}, item.title ?? item.id, h('br'), h('span', { class: 'id' }, item.id)),
          h('td', {}, item.kind), h('td', {}, h('span', { class: `tag ${item.state}` }, item.state), item.draftKnowledge ? h('span', { class: 'muted' }, ' draft knowledge') : null),
          h('td', {}, secs(item.durationTicks)), h('td', { title: item.location ?? '' }, item.location ? [dl(c, item, 'lesson.ves', 'lesson.ves'), ' ', dl(c, item, 'manifest.json', 'manifest')] : '—'),
          h('td', {}, h('div', { class: 'act' }, h('button', { onclick: () => createOrResume(c, item) }, item.state === 'planned' ? 'Create' : 'Resume / redo'),
            item.state === 'compiled' || item.state === 'reviewed' ? [' ', h('button', { onclick: async () => { await api('/api/curriculum/mark', { manifestId: c.manifestId, itemId: item.id, review: item.state === 'reviewed' ? 'unreviewed' : 'reviewed' }); load(); } }, item.state === 'reviewed' ? 'Unmark review' : 'I reviewed this')] : null))))))),
      h('details', {}, h('summary', {}, 'Counts for this chapter'), ...metrics(c).slice(1)));
    box.dataset.find = `${c.board} class ${c.class} ${c.subject} ${c.title} ${c.items.map((i) => `${i.id} ${i.title ?? ''}`).join(' ')}`.toLowerCase();
    app.append(box);
  }
  app.append(h('h2', {}, 'Sources'), h('ul', {}, data.sources.map((s) => h('li', {}, `${s.sourceId}: ${s.publisher} ${s.title}${s.edition ? ` (${s.edition})` : ' (edition unverified)'} — review status: ${s.reviewStatus}`))),
    h('p', { class: 'muted' }, `Reusable knowledge records held: ${data.knowledgeCount} (all draft until a person approves them in the Intelligence workspace).`));
  statusEl.textContent = `${data.chapters.length} chapter(s).`; statusEl.className = 'muted'; filter();
}
async function load() { try { render(await api('/api/curriculum')); } catch (e) { statusEl.textContent = `Could not load: ${e.message}`; statusEl.className = 'err'; } }
load();
