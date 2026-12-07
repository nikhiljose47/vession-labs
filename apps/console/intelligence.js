const $ = (id) => document.getElementById(id);
const token = document.body.dataset.token, header = document.body.dataset.header;
const USES = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
let current = null;
let editing = null; // { key, version, revision } when the form holds an existing editable draft
const actor = () => `${$('actor').value.trim() || 'anonymous'}:${$('roles').value.replace(/\s/g, '')}`;
async function api(path, body) {
  const r = await fetch('/api/intel' + path, { method: body ? 'POST' : 'GET', headers: { [header]: token, 'x-dev-actor': actor(), ...($('idtoken') && $('idtoken').value.trim() ? { authorization: 'Bearer ' + $('idtoken').value.trim() } : {}), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const text = (el, s) => { el.textContent = s; };
const csv = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const props = () => $('props').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [name, value, unit = 'unitless'] = l.split(/\s+/); return { name, value: Number(value), unit }; });
const body = () => { const b = {}; if ($('summary').value.trim()) b.summary = $('summary').value.slice(0, 1000); if ($('expl').value.trim()) b.explanation = $('expl').value.slice(0, 1000); return b; };
function readRecord() {
  return {
    recordId: $('rid').value.trim(), revision: editing ? editing.revision : 1, schemaVersion: 1, kind: $('kind').value, name: $('name').value.trim(), aliases: csv($('aliases').value), tags: csv($('tags').value),
    domain: $('domain').value.trim(), language: 'en', provenanceRefs: [$('source').value.trim() || 'unknown'], reviewState: 'draft', authorId: 'x', reviewerIds: [], createdAt: new Date().toISOString(),
    factStatus: $('fact').value, capabilities: csv($('caps').value), relations: $('rels').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [type, ref = ''] = l.split(/\s+/); const [targetId, rev] = ref.split('@'); return { type, targetId: targetId || '', targetRevision: Number(rev) || 0 }; }), params: props(),
    parts: csv($('parts').value).map((p) => { const [partId, role] = p.split(':'); return { partId: (partId || '').trim(), role: (role || 'part').trim() }; }),
    body: body(),
    ...($('kind').value === 'action' && $('actor-role').value.trim() ? { action: { actorRole: $('actor-role').value.trim(), ...($('target-role').value.trim() ? { targetRole: $('target-role').value.trim() } : {}) } } : {}),
  };
}
const rights = () => ({ creator: $('source').value.trim(), license: $('license').value.trim(), evidence: $('license').value.trim(), ...($('privonly').checked ? { permittedUses: ['reference'], providers: [] } : { permittedUses: USES.filter((u) => $('use-' + u).checked), providers: csv($('providers').value) }) });
async function dash() {
  try {
    const d = await api('/dashboard'); const l = await api('/records');
    const box = $('dash'); box.replaceChildren();
    const pre = document.createElement('pre');
    pre.textContent = `States: ${JSON.stringify(d.counts)}\nReview queue: ${d.reviewQueue.length}\nMine: ${d.mine.length}\nApproved per kind: ${JSON.stringify(d.throughputByKind)}\nPossible duplicates: ${d.duplicates.map((x) => x.join(' ~ ')).join('; ') || 'none'}`;
    box.append(pre);
    const tb = $('recs'); tb.replaceChildren();
    for (const r of l.records) {
      const tr = document.createElement('tr');
      for (const v of [r.key, r.state]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
      const td = document.createElement('td'); const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Open'; b.setAttribute('aria-label', 'Open ' + r.key); b.onclick = () => open(r.key); td.append(b); tr.append(td); tb.append(tr);
    }
  } catch (e) { text($('rvmsg'), e.message); }
}
const NEXT = { draft: [['submitted', 'Submit']], submitted: [['in_review', 'Start review']], in_review: [['approved', 'Approve'], ['changes_requested', 'Request changes'], ['rejected', 'Reject']], changes_requested: [['submitted', 'Resubmit']], approved: [['published', 'Publish']], published: [['revoked', 'Revoke']] };
let rubricItems = [];
async function post(path, body) { try { const r = await api(path, body); text($('rvmsg'), ''); return r; } catch (e) { text($('rvmsg'), e.message); throw e; } }
function addBtn(box, label, fn) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = () => Promise.resolve(fn()).catch(() => { /* the handler has already shown the message */ }); box.append(b); }
function fillForm(r, d) {
  $('eapp').value = ''; $('econs').value = ''; // a declaration made for one record must never carry over to another
  $('rid').value = r.recordId; $('rid').disabled = true; $('kind').value = r.kind; $('name').value = r.name; $('aliases').value = r.aliases.join(', '); $('tags').value = r.tags.join(', ');
  $('domain').value = r.domain; $('caps').value = r.capabilities.join(', '); $('fact').value = r.factStatus; $('parts').value = r.parts.map((p) => p.partId + ':' + p.role).join(', ');
  $('rels').value = r.relations.map((x) => `${x.type} ${x.targetId}@${x.targetRevision}`).join('\n'); $('summary').value = String(r.body.summary || ''); $('expl').value = String(r.body.explanation || ''); $('props').value = (r.params || []).map((x) => `${x.name} ${x.value} ${x.unit}`).join('\n'); $('actor-role').value = r.action ? r.action.actorRole : ''; $('target-role').value = r.action && r.action.targetRole ? r.action.targetRole : '';
  $('source').value = r.provenanceRefs[0] || ''; $('license').value = d.rights ? d.rights.evidence : '';
  for (const u of USES) $('use-' + u).checked = d.rights ? d.rights.permittedUses.includes(u) : u === 'reference';
  $('providers').value = d.rights && d.rights.providers ? d.rights.providers.join(', ') : ''; $('privonly').checked = !!d.rights && d.rights.permittedUses.length === 1 && d.rights.permittedUses[0] === 'reference' && !(d.rights.providers || []).length;
  editing = { key: `${r.recordId}@${r.revision}`, version: d.version, revision: r.revision }; text($('editing'), `Editing ${editing.key} (${r.reviewState})`);
}
function resetForm() {
  for (const id of ['rid', 'name', 'aliases', 'tags', 'rels', 'summary', 'license', 'parts', 'props', 'expl', 'actor-role', 'target-role']) $(id).value = '';
  $('rid').disabled = false; $('eapp').value = ''; $('econs').value = ''; $('caps').value = 'core2d'; $('source').value = 'original work'; editing = null; text($('editing'), 'New record'); text($('dups'), '');
}
async function open(key) {
  try {
    const d = await api('/record?key=' + encodeURIComponent(key)); current = { key, version: d.version };
    const r = d.record;
    text($('detail'), `${key} — ${r.kind} — ${r.reviewState} (v${d.version})
Name: ${r.name}
Author: ${r.authorId}   Reviewers: ${r.reviewerIds.join(', ') || 'none'}
Facts: ${r.factStatus}
Capabilities: ${r.capabilities.join(', ')}
Relations: ${r.relations.map((x) => `${x.type} ${x.targetId}@${x.targetRevision}`).join('; ') || 'none'}
Body: ${JSON.stringify(r.body)}
Rights: ${d.rights ? d.rights.permittedUses.join(', ') + ' — ' + d.rights.evidence : 'NONE — blocks approval and publication'}
Audit:
` + d.audit.map((a) => `  ${a.at} ${a.actor}: ${a.from} -> ${a.to} (${a.reason})`).join('\n'));
    $('detail').style.whiteSpace = 'pre-wrap';
    const act = $('actions'); act.replaceChildren();
    for (const [to, label] of NEXT[r.reviewState] || []) addBtn(act, label, () => decide(to));
    if (['draft', 'changes_requested'].includes(r.reviewState)) addBtn(act, 'Edit in form', () => fillForm(r, d));
    if (['approved', 'published', 'superseded', 'rejected'].includes(r.reviewState)) addBtn(act, 'Start new revision', async () => {
      try { const n = await api('/revise', { key, reason: $('reason').value.trim() }); await dash(); await open(n.key); } catch (e) { text($('rvmsg'), e.message); }
    });
    const rv = await api('/revisions?id=' + encodeURIComponent(r.recordId)); const rb = $('revs'); rb.replaceChildren();
    for (const x of rv.revisions) addBtn(rb, `r${x.revision}: ${x.state} (${x.author})`, () => open(x.key));
    const gb = $('gatebtns'); gb.replaceChildren();
    const sel = () => ({ key, application: $('rapp').value, consequence: $('rcons').value });
    const reasonOr = (x) => $('reason').value.trim() || x;
    if (['draft', 'changes_requested'].includes(r.reviewState)) addBtn(gb, 'Declare risk (author)', async () => { await post('/risk', sel()).then(() => open(key)); });
    if (r.reviewState === 'in_review') {
      addBtn(gb, 'Assess risk', async () => { await post('/risk', { key, level: $('rlevel').value, note: reasonOr('') }).then(() => open(key)); });
      const rec = (verdict) => async () => { const rubric = {}; for (const k of rubricItems) rubric[k] = $('rb-' + k).checked; await post('/review', { key, verdict, rubric, evidenceKind: $('revid').value, note: reasonOr(''), specialist: $('rspec').checked }).then(() => open(key)); };
      addBtn(gb, 'Record review: approve', rec('approve')); addBtn(gb, 'Record review: reject', rec('reject'));
    }
    let extra = `\nRisk: ${d.risk}   Reviews: ${d.reviews.map((x) => `${x.reviewer}: ${x.verdict} (${x.evidenceKind})`).join('; ') || 'none'}`;
    for (const rep of r.representations || []) if (rep.assetDigest) {
      try {
        const m = await api('/asset?digest=' + rep.assetDigest); extra += `\nAsset ${m.digest.slice(0, 10)}…: ${m.state}`;
        const to = m.state === 'quarantined' ? 'approved' : m.state === 'approved' ? 'published' : '';
        if (to) addBtn(gb, `${to === 'approved' ? 'Approve' : 'Publish'} asset ${m.digest.slice(0, 6)}`, async () => { await post('/asset/review', { digest: m.digest, to, reason: reasonOr('asset ' + to) }).then(() => open(key)); });
      } catch { /* asset not visible to this role */ }
    }
    $('detail').textContent += extra;
    await history(r.recordId, rv.revisions);
    text($('rvmsg'), '');
  } catch (e) { text($('rvmsg'), e.message); }
}
async function decide(to) {
  try { await api('/transition', { key: current.key, to, reason: $('reason').value.trim(), expectedVersion: current.version }); await dash(); await open(current.key); text($('rvmsg'), ''); }
  catch (e) { text($('rvmsg'), e.message); }
}
async function save(submit) {
  const rec = readRecord(); const msg = $('edmsg'); text(msg, ''); msg.className = 'err';
  const risk = { application: $('eapp').value, consequence: $('econs').value };
  if (submit && !(risk.application && risk.consequence)) { text(msg, 'Before submitting, say what the record will be used for and what happens if it is wrong.'); return; }
  try {
    const v = await api('/validate', { record: rec });
    if (v.errors.length) { text(msg, v.errors.join('\n')); return; }
    const key = `${rec.recordId}@${rec.revision}`;
    let existing = null; try { existing = await api('/record?key=' + encodeURIComponent(key)); } catch { /* new record */ }
    if (existing) await api('/update', { key, patch: { action: null, ...rec }, expectedVersion: existing.version, rights: rights() });
    else { await api('/draft', { record: rec, submissionId: 'ui-' + key }); await api('/update', { key, patch: {}, expectedVersion: 1, rights: rights() }); }
    const f = $('img').files[0];
    if (f) {
      const buf = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const b of buf) s += String.fromCharCode(b);
      const a = await api('/asset', { base64: btoa(s), source: $('source').value, rights: rights(), semanticRef: key });
      const cur2 = await api('/record?key=' + encodeURIComponent(key)); const digest = a.digest || (a.manifest && a.manifest.digest);
      if (digest) { const reps = (cur2.record.representations || []).filter((r) => r.assetDigest !== digest); reps.push({ variantId: 'ref-' + digest.slice(0, 8), mediaClass: 'raster-image', assetDigest: digest, partMap: {} }); await api('/update', { key, patch: { representations: reps.slice(-8) }, expectedVersion: cur2.version }); }
    }
    if (risk.application && risk.consequence) await api('/risk', { key, ...risk });
    if (submit) { const cur = await api('/record?key=' + encodeURIComponent(key)); await api('/transition', { key, to: 'submitted', reason: 'submitted from studio', expectedVersion: cur.version }); }
    assets(); msg.className = 'ok'; text(msg, submit ? 'Saved and submitted.' : 'Saved.'); editing = null; await dash(); await browse(); await open(key);
  } catch (e) { msg.className = 'err'; text(msg, e.message); }
}
const ASSET_NEXT = { quarantined: [['approved', 'Approve']], approved: [['published', 'Publish'], ['quarantined', 'Return to quarantine']], published: [['revoked', 'Revoke (final)'], ['quarantined', 'Return to quarantine']] };
let imgUrl = null;
async function assets() {
  const tb = $('assets'); tb.replaceChildren();
  try {
    const l = await api('/assets');
    for (const a of l.assets) {
      const tr = document.createElement('tr');
      for (const v of [a.digest.slice(0, 12), a.state, a.mediaType]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
      const td = document.createElement('td'); const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Open'; b.setAttribute('aria-label', 'Open asset ' + a.digest.slice(0, 12)); b.onclick = () => openAsset(a.digest); td.append(b); tr.append(td); tb.append(tr);
    }
    text($('asmsg'), '');
  } catch (e) { text($('asmsg'), e.message); }
}
async function openAsset(d) {
  try {
    const a = await api('/asset?digest=' + encodeURIComponent(d));
    text($('asset-detail'), `${a.digest}
${a.mediaType}, ${a.size} bytes, ${a.state}, by ${a.submittedBy || 'unknown'}
Permitted uses: ${a.permittedUses.join(', ') || 'none (blocks publication)'}
Representation: ${a.representation}${a.originDigest ? ' of ' + a.originDigest.slice(0, 12) : ''}; est. memory ${a.estimatedMemoryBytes} bytes${a.width ? '; ' + a.width + 'x' + a.height : ''}
Anchors/parts: ${(a.semanticParts || []).join(', ') || 'none'}${a.mediaType === 'model/gltf-binary' ? '\nModel counts: ' + JSON.stringify(a.bounds) + ' (not loaded in 3D; image preview only)' : ''}`);
    $('asset-detail').style.whiteSpace = 'pre-wrap';
    const img = $('asset-img'); if (imgUrl) { URL.revokeObjectURL(imgUrl); imgUrl = null; } img.hidden = true;
    if (a.mediaType === 'image/png') { const c = await api('/asset/content?digest=' + encodeURIComponent(d)); imgUrl = URL.createObjectURL(new Blob([Uint8Array.from(atob(c.base64), (ch) => ch.charCodeAt(0))], { type: 'image/png' })); img.src = imgUrl; img.hidden = false; }
    const act = $('asset-actions'); act.replaceChildren();
    for (const [to, label] of ASSET_NEXT[a.state] || []) addBtn(act, label, async () => { try { await api('/asset/review', { digest: d, to, reason: $('areason').value.trim() }); await assets(); await openAsset(d); } catch (e) { text($('asmsg'), e.message); } });
    try { const au = await api('/asset/audit'); text($('asset-audit'), au.events.filter((e) => e.digest === d).map((e) => `${e.at} ${e.actor} ${e.action} ${e.ok ? 'ok' : 'DENIED'} ${e.detail}`).join('\n')); } catch { text($('asset-audit'), ''); }
    text($('asmsg'), '');
  } catch (e) { text($('asmsg'), e.message); }
}
const dl = (name, obj) => { const u = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
async function browse() {
  try {
    const qs = new window.URLSearchParams({ q: $('sq').value, kind: $('skind').value, state: $('sstate').value, mine: $('smine').checked ? '1' : '', template: $('stpl').checked ? '1' : '' });
    const { rows } = await api('/search?' + qs); const tb = $('srows'); tb.replaceChildren();
    const done = rows.filter((r) => ['approved', 'published'].includes(r.state)).length, pend = rows.filter((r) => ['submitted', 'in_review', 'changes_requested'].includes(r.state)).length, dr = rows.filter((r) => r.state === 'draft');
    text($('overview'), `Shown: ${rows.length}. Approved or published: ${done}. Pending review: ${pend}. Drafts: ${dr.length} (${dr.filter((r) => r.missing.length).length} with missing information).`);
    for (const r of rows) {
      const tr = document.createElement('tr');
      for (const v of [`${r.name} (${r.key})`, r.kind, r.state, (r.missing.join('; ') || 'complete') + (r.unsupported && r.unsupported.length ? ' | UNSUPPORTED by the runtime (private only): ' + r.unsupported.join(', ') : '')]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
      const td = document.createElement('td');
      addBtn(td, 'Open', () => open(r.key));
      addBtn(td, 'Duplicate', () => dup(r, false)); addBtn(td, 'Copy as template', () => dup(r, true));
      tr.append(td); tb.append(tr);
    }
  } catch (e) { text($('overview'), e.message); }
}
async function dup(r, asTemplate) {
  const id = window.prompt('Record id for the copy (lowercase a-z 0-9 . _ -)', r.key.split('@')[0] + '-copy'); if (!id) return;
  try { const n = await api('/duplicate', { key: r.key, newId: id.trim(), asTemplate }); await dash(); await browse(); await open(n.key); } catch (e) { text($('overview'), e.message); }
}
/* ----- I14 views: my work, revision history, corrections, statistics, dataset manifest ----- */
const row = (tb, cells, openKey) => {
  const tr = document.createElement('tr');
  for (const v of cells) { const td = document.createElement('td'); td.textContent = String(v); tr.append(td); }
  if (openKey) { const td = document.createElement('td'); addBtn(td, 'Open', () => open(openKey)); td.firstChild.setAttribute('aria-label', 'Open ' + openKey); tr.append(td); }
  tb.append(tr);
};
const line = (box, s, tag = 'p') => { const el = document.createElement(tag); el.textContent = s; box.append(el); return el; };
async function myWork() {
  const box = $('wk'), as = $('wkas'); box.replaceChildren(); as.replaceChildren(); text($('wkmsg'), '');
  try {
    const q = await api('/queue');
    for (const [label, items] of [['Changes requested from me', q.toFix], ['My drafts', q.drafts], ['Waiting for my review', q.toReview], ['Approved, waiting for me to publish', q.toPublish]]) {
      line(box, `${label} (${items.length})`, 'h3');
      for (const it of items) { const d = line(box, '', 'div'); addBtn(d, it.key, () => open(it.key)); d.append(` ${it.name} [${it.state}] ${it.detail}`); }
    }
    const { assignments } = await api('/assignments');
    if (!assignments.length) line(as, 'None.');
    for (const a of assignments) {
      const d = line(as, `${a.family} -> ${a.assignee} [${a.status}] ${a.note} ${Object.entries(a.progress).map(([k, n]) => `${k}: ${n}`).join(', ') || 'no records yet'} `, 'div');
      if (a.status === 'open' && $('roles').value.includes('owner')) addBtn(d, 'Mark done', async () => { try { await api('/assign', { close: a.id }); await myWork(); } catch (e) { text($('wkmsg'), e.message); } });
    }
  } catch (e) { text($('wkmsg'), e.message); }
}
async function history(recordId, revisions) {
  const box = $('hist'); box.replaceChildren(); line(box, recordId, 'h3');
  const a = $('cmpa'), b = $('cmpb'); a.replaceChildren(); b.replaceChildren();
  for (const x of revisions) {
    for (const sel of [a, b]) { const o = document.createElement('option'); o.textContent = x.key; sel.append(o); }
    const d = line(box, '', 'div'); addBtn(d, `Revision ${x.revision}`, () => open(x.key)); d.append(` ${x.state}, by ${x.author}`);
    try { const det = await api('/record?key=' + encodeURIComponent(x.key)); const ul = document.createElement('ul'); for (const e of det.audit) line(ul, `${e.at} ${e.actor}: ${e.from} -> ${e.to} (${e.reason})`, 'li'); box.append(ul); } catch { /* not visible to this role */ }
  }
  if (revisions.length > 1) { a.selectedIndex = revisions.length - 2; b.selectedIndex = revisions.length - 1; }
  text($('cmpout'), revisions.length > 1 ? 'Choose two revisions and press Compare.' : 'Only one revision so far.');
}
async function corrections() {
  const tb = $('cmrows'); tb.replaceChildren();
  try {
    const r = await api('/corrections'); const state = $('cmstate').value; const rows = r.rows.filter((x) => !state || x.state === state);
    for (const x of rows) row(tb, [x.key, x.state, x.target + (x.correctedKey ? ' (fixed in ' + x.correctedKey + ')' : ''), `${x.errorClass}, ${x.kind}${x.category ? ', ' + x.category : ''}`, `${x.failure} | ${x.reason}${x.reproduction ? ' | reproduce: ' + x.reproduction : ''}${x.metric ? ' | check: ' + x.metric : ''}`], x.key);
    text($('cmsum'), `${rows.length} shown of ${r.rows.length}. Repeated failures: ${r.recurrence.map((x) => `${x.recordId} ${x.errorClass} x${x.count}`).join('; ') || 'none'}.`);
  } catch (e) { text($('cmsum'), e.message); }
}
async function statistics() {
  const tb = $('strows'); tb.replaceChildren();
  try {
    const s = await api('/stats'); const d = s.decisions;
    text($('stsum'), `Decisions: ${d.approved} approved, ${d.changesRequested} changes requested, ${d.rejected} rejected. Approval rate: ${s.approvalRate === null ? 'n/a (no decisions)' : (100 * s.approvalRate).toFixed(1) + ' %'}. Submission to approval: ${s.reviewHours.samples ? `median ${s.reviewHours.median} h, longest ${s.reviewHours.max} h (${s.reviewHours.samples} samples)` : 'no samples'}. ${s.note}`);
    for (const [who, c] of Object.entries(s.contributors).sort(([x], [y]) => x.localeCompare(y))) row(tb, [who, c.submitted, c.approved, c.changesRequested, c.rejected, c.published, c.revoked]);
  } catch (e) { text($('stsum'), e.message); }
}
let manifest = null;
async function dataset() {
  const tb = $('dsrows'); tb.replaceChildren(); manifest = null; $('dsdl').disabled = true;
  try {
    const m = await api('/dataset'); manifest = m; $('dsdl').disabled = false;
    text($('dssum'), `${m.counts.total} eligible (${m.counts.train} train, ${m.counts.eval} eval) in ${m.families} families. Excluded: ${Object.entries(m.excluded).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}. Leakage across the split: ${m.leakage.crossSplitFamilies} families, ${m.leakage.crossSplitNearDuplicates} near duplicates. Held-out set: ${m.heldOutReserved ? 'yes' : 'NO'}. SHA-256 ${m.manifestSha256}`);
    for (const e of m.entries.slice(0, 200)) row(tb, [e.key, e.split, e.family, e.license]);
  } catch (e) { text($('dssum'), e.message); }
}
(async () => {
  const st = await api('/status').catch((e) => { text($('edmsg'), e.message); return null; });
  if (!st) return;
  for (const k of st.kinds) { const o = document.createElement('option'); o.textContent = k; $('kind').append(o); }
  for (const u of USES) { const l = document.createElement('label'); l.style.fontWeight = '400'; const c = document.createElement('input'); c.type = 'checkbox'; c.id = 'use-' + u; c.style.width = 'auto'; if (u === 'reference') c.checked = true; l.append(c, ' ' + u); $('uses').append(l); }
  rubricItems = st.rubric;
  for (const k of st.kinds) { for (const id of ['bkind', 'skind']) { const o = document.createElement('option'); o.textContent = k; $(id).append(o); } }
  $('sgo').onclick = browse;
  $('bupload').onclick = async () => {
    const files = [...$('bimgs').files]; if (!files.length) { text($('bmsg'), 'Choose at least one PNG.'); return; }
    let made = [], failed = [];
    for (const f of files) {
      try { const buf = new Uint8Array(await f.arrayBuffer()); let b = ''; for (const x of buf) b += String.fromCharCode(x);
        const r = await api('/from-image', { base64: btoa(b), name: f.name.replace(/\.[^.]*$/, ''), kind: $('bkind').value, domain: $('domain').value.trim(), source: $('source').value.trim() || 'unknown', rights: rights() }); made.push(r.key);
      } catch (e) { failed.push(`${f.name}: ${e.message}`); }
    }
    text($('bmsg'), `Created ${made.length} draft(s)${made.length ? ': ' + made.join(', ') : ''}.${failed.length ? ' Failed: ' + failed.join('; ') : ''}`);
    await dash(); await assets(); await browse();
  };
  $('exp').onclick = async () => { try { const r = await api('/export?cap=' + encodeURIComponent($('ecap').value)); dl('vession-intelligence-export.json', r); text($('emsg'), `Exported ${r.count} approved record(s) (public projection only).`); } catch (e) { text($('emsg'), e.message); } };
  const opt = (x) => { const o = document.createElement('option'); o.textContent = x; return o; };
  for (const x of st.applications) { $('rapp').append(opt(x)); $('eapp').append(opt(x)); } for (const x of st.consequences) { $('rcons').append(opt(x)); $('econs').append(opt(x)); }
  for (const k of st.rubric) { const l = document.createElement('label'); l.style.fontWeight = '400'; const c = document.createElement('input'); c.type = 'checkbox'; c.id = 'rb-' + k; c.style.width = 'auto'; l.append(c, ' ' + k); $('rubric').append(l); }
  $('newrec').onclick = resetForm;
  const dupCheck = async () => { try { const r = await api('/duplicates', { name: $('name').value, aliases: csv($('aliases').value), recordId: $('rid').value.trim() }); text($('dups'), r.candidates.length ? 'Possible duplicates: ' + r.candidates.map((c) => `${c.key}${c.name ? ' "' + c.name + '"' : ''} [${c.state}]`).join('; ') + ' — open one and start a revision instead if it is the same thing.' : ''); } catch { /* advisory only */ } };
  $('name').onblur = dupCheck; $('aliases').onblur = dupCheck;
  $('corr').onclick = async () => { try { if (!current) throw new Error('open a record first'); const v = (id) => $(id).value.trim(); const r = await api('/correction', { targetKey: current.key, failure: v('cfail'), errorClass: $('cclass').value, reason: v('reason'), correctionKind: $('ckind').value, category: v('ccat'), reproduction: v('crepro'), metric: v('cmetric'), compilerVersion: v('ccomp'), runtimeVersion: v('crun'), correctedKey: v('cfixed'), invalidArtifactSha256: v('csha'), requestText: v('creq') }); for (const id of ['cfail', 'ccat', 'crepro', 'cmetric', 'ccomp', 'crun', 'cfixed', 'csha', 'creq']) $(id).value = ''; await dash(); await open(r.key); await corrections(); } catch (e) { text($('rvmsg'), e.message); } };
  $('saveroster').onclick = async () => { try { const r = await api('/users', { roster: JSON.parse($('roster').value || '{}') }); text($('usmsg'), 'Saved roster for ' + Object.keys(r.roster).join(', ')); } catch (e) { text($('usmsg'), e.message); } };
  $('refresh').onclick = dash; $('save').onclick = () => save(false); $('submit').onclick = () => save(true);
  $('gen').onclick = async () => { try { const g = await api('/generate', { text: $('gtext').value, mode: $('gmode').value, use: 'external-provider' }); text($('gout'), (g.gaps && g.gaps.length ? 'GAPS:' + String.fromCharCode(10) + '- ' + g.gaps.join(String.fromCharCode(10) + '- ') + String.fromCharCode(10, 10) : '') + `Profile: ${g.profile} (${g.reason})${g.fallback ? '\nNote: ' + g.fallback : ''}\nIncluded snippets: ${g.included.map((i) => i.recordId + '@' + i.revision).join(', ') || 'none'}\n${g.providerCall}\n\n${g.prompt}`); window.lastPrompt = g.prompt; } catch (e) { text($('gout'), e.message); } };
  const NL = String.fromCharCode(10);
  $('gimport').onclick = async () => { try { const r = await api('/generate/import', { text: $('gtext').value, mode: $('gmode').value, response: $('gresp').value }); text($('gimp'), (r.ok ? 'ACCEPTED' : r.unsupported ? 'MODEL SAID UNSUPPORTED: ' + r.unsupported : 'REJECTED') + ' (profile ' + r.profile + ')' + NL + r.status + NL + (r.capabilities.length ? 'Capabilities: ' + r.capabilities.join(', ') + NL : '') + (r.outsideProfile.length ? 'Outside profile: ' + r.outsideProfile.join(', ') + NL : '') + r.diagnostics.map((d) => '- ' + d).join(NL)); } catch (e) { text($('gimp'), e.message); } };
  $('grun').onclick = async () => { try { const r = await api('/generate/run', { text: $('gtext').value, mode: $('gmode').value, tier: $('gtier').value, useMock: $('gmock').checked, mockReply: $('gmockreply').value, confirmProvider: $('gconfirm').checked }); text($('grunout'), r.label + ' — ' + (r.ok ? 'valid, unreviewed' : 'failed') + NL + 'Model: ' + (r.model || 'n/a') + '  attempts: ' + r.attempts + '  cost INR: ' + (r.costInr ?? 'not measured') + '  latency ms: ' + (r.latencyMs ?? 'not measured') + NL + (r.error ? 'Error: ' + r.error + NL : '') + r.diagnostics.map((d) => '- ' + d).join(NL)); } catch (e) { text($('grunout'), e.message); } };
  const NL2 = String.fromCharCode(10);
  const fmt = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  $('kind').addEventListener('change', async () => { try { const g = await api('/starter?kind=' + encodeURIComponent($('kind').value)); text($('kguide'), 'This kind needs: ' + (g.required.join(', ') || 'nothing beyond a name') + '. Simple fields: ' + g.simple.join('; ') + '. Technical: ' + g.technical.join('; ') + '. ' + g.note); } catch (e) { text($('kguide'), e.message); } });
  $('kind').dispatchEvent(new window.Event('change'));
  $('assign').onclick = async () => { try { const r = await api('/assign', { family: $('afam').value, assignee: $('aperson').value, note: $('anote').value }); text($('aout'), 'Assigned ' + r.assignment.family + ' to ' + r.assignment.assignee); await myWork(); } catch (e) { text($('aout'), e.message); } };
  $('alist').onclick = async () => { try { const r = await api('/assignments'); text($('aout'), r.assignments.map((a) => a.family + ' -> ' + a.assignee + ' [' + a.status + '] ' + JSON.stringify(a.progress)).join(NL2) || 'None.'); } catch (e) { text($('aout'), e.message); } };
  $('wkgo').onclick = myWork; $('cmgo').onclick = corrections; $('stgo').onclick = statistics; $('dsgo').onclick = dataset;
  $('dsdl').onclick = () => { if (manifest) dl('vession-dataset-manifest.json', manifest); };
  $('cmp').onclick = async () => { try { if (!$('cmpa').value || $('cmpa').value === $('cmpb').value) throw new Error('choose two different revisions of an open record'); const r = await api('/compare?a=' + encodeURIComponent($('cmpa').value) + '&b=' + encodeURIComponent($('cmpb').value)); text($('cmpout'), r.a + ' -> ' + r.b + NL2 + (r.changes.map((c) => c.field + ': ' + fmt(c.before) + ' -> ' + fmt(c.after)).join(NL2) || 'No differences in visible fields.')); } catch (e) { text($('cmpout'), e.message); } };
  const doImport = async (dry) => { try { const rows = JSON.parse($('imp').value || '[]'); const r = await api('/import', { rows, dryRun: dry }); text($('impout'), (dry ? 'DRY RUN' : 'CREATED ' + r.created.join(', ')) + NL2 + r.rows.map((x) => '#' + x.index + ' ' + x.recordId + ': ' + (x.ok ? 'ok' : 'REJECTED') + (x.errors.length ? ' - ' + x.errors.join('; ') : '') + (x.warnings.length ? ' (warnings: ' + x.warnings.join('; ') + ')' : '')).join(NL2) + NL2 + r.note); if (!dry) await dash(); } catch (e) { text($('impout'), e.message); } };
  $('impdry').onclick = () => doImport(true); $('imprun').onclick = () => doImport(false);
  $('met').onclick = async () => { try { const m = await api('/metrics'); text($('metout'), 'Approved unique records: ' + m.approvedUniqueRecords + NL2 + 'Correction rate: ' + (m.correctionRate ?? 'n/a') + NL2 + 'Backlog: ' + JSON.stringify(m.backlog) + NL2 + 'Reuse (selections logged): ' + m.reuse.total + ' ' + JSON.stringify(m.reuse.top) + NL2 + m.note); } catch (e) { text($('metout'), e.message); } };
  $('copy').onclick = () => navigator.clipboard?.writeText(window.lastPrompt || '');
  $('refresh').addEventListener('click', assets); $('refresh').addEventListener('click', myWork);
  await dash(); await assets(); await browse(); await myWork();
})();
