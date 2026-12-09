const $ = (id) => document.getElementById(id);
const token = document.body.dataset.token, header = document.body.dataset.header;
const USES = ['reference', 'commercial-playback', 'redistribution', 'modification', 'training', 'external-provider'];
let current = null;
let editing = null; // { key, version, revision } when the form holds an existing editable draft
const actor = () => `${$('actor').value.trim() || 'anonymous'}:${$('roles').value.replace(/\s/g, '')}`;
async function api(path, body) {
  const r = await fetch('/api/intel' + path, { method: body ? 'POST' : 'GET', headers: { [header]: token, 'x-dev-actor': actor(), ...($('idtoken') && $('idtoken').value.trim() ? { authorization: 'Bearer ' + $('idtoken').value.trim() } : {}), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error || r.statusText) + (j.fixes && j.fixes.length ? ' | How to fix: ' + j.fixes.join('; ') : ''));
  return j;
}
const text = (el, s) => { el.textContent = s; };
const csv = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const props = () => $('props').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [name, value, unit = 'unitless'] = l.split(/\s+/); return { name, value: Number(value), unit }; });
/* ----- kind-specific fields, rig compatibility and contribution mode ----- */
const EXTRA = { action: ['precondition', 'postcondition'], interaction: ['causalEffect'], teaching: ['objective'], physics: ['solverId', 'assumptions', 'validity'], correction: ['reason'], material: [], object: [], environment: [] };
const EXTRA_LABEL = { precondition: 'What must be true before', postcondition: 'What is true after', causalEffect: 'What causes what', objective: 'Learning objective', solverId: 'Rule or solver name', assumptions: 'Assumptions', validity: 'When it is valid', reason: 'Reason' };
let keptBody = {}, keptAction = {}; // fields the form does not show survive an edit
function extraFields(values = {}) {
  const box = $('extra'), old = {}; for (const el of box.querySelectorAll('textarea')) old[el.dataset.f] = el.value;
  box.replaceChildren();
  for (const f of EXTRA[$('kind').value] || []) {
    const l = document.createElement('label'); l.htmlFor = 'x-' + f; l.textContent = EXTRA_LABEL[f];
    const t = document.createElement('textarea'); t.id = 'x-' + f; t.dataset.f = f; t.rows = 2; t.value = String(values[f] ?? old[f] ?? ''); box.append(l, t);
  }
}
const lines = (id) => $(id).value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/\s+/));
const readRig = () => ({
  version: 1, rigFamily: $('rg-family').value.trim(), rigRevision: Number($('rg-rev').value), jointRoles: csv($('rg-roles').value), contactAnchors: csv($('rg-anchors').value),
  hierarchy: $('rg-hier').value.trim(), restPose: $('rg-rest').value.trim(), coordinates: $('rg-coord').value, unit: $('rg-unit').value,
  referenceDimensions: Object.fromEntries(lines('rg-dims').map(([n, v]) => [n, Number(v)])), minScale: Number($('rg-min').value), maxScale: Number($('rg-max').value),
  ...(lines('rg-profiles').length ? { retargetProfiles: lines('rg-profiles').map(([profileId, targetFamily, rev, targetHierarchy, targetRestPose, min, max]) => ({ profileId, targetFamily, targetRevision: Number(rev), targetHierarchy, targetRestPose, minScale: Number(min), maxScale: Number(max) })) } : {}),
});
function fillRig(c) {
  $('rg-on').checked = !!c; $('rg').open = !!c; c = c || {};
  $('rg-family').value = c.rigFamily || ''; $('rg-rev').value = c.rigRevision || 1; $('rg-roles').value = (c.jointRoles || []).join(', '); $('rg-anchors').value = (c.contactAnchors || []).join(', ');
  $('rg-hier').value = c.hierarchy || ''; $('rg-rest').value = c.restPose || ''; $('rg-coord').value = c.coordinates || 'y-up-right'; $('rg-unit').value = c.unit || 'm';
  $('rg-dims').value = Object.entries(c.referenceDimensions || {}).map(([n, v]) => n + ' ' + v).join('\n'); $('rg-min').value = c.minScale ?? 1; $('rg-max').value = c.maxScale ?? 1;
  $('rg-profiles').value = (c.retargetProfiles || []).map((p) => [p.profileId, p.targetFamily, p.targetRevision, p.targetHierarchy, p.targetRestPose, p.minScale, p.maxScale].join(' ')).join('\n');
}
const EXPERT = ['aliases', 'domain', 'caps', 'fact', 'props', 'expl', 'privonly', 'providers'];
function applyMode() {
  const guided = $('edmode').value === 'guided';
  for (const id of EXPERT) { const el = $(id); const label = el.closest('label') || document.querySelector(`label[for="${id}"]`); el.hidden = guided; if (label) label.hidden = guided; }
  const motion = ['action', 'interaction'].includes($('kind').value);
  for (const id of ['actor-role', 'target-role', 'anchor-roles', 'contact-roles']) { const hide = $('kind').value !== 'action'; $(id).hidden = guided && hide; document.querySelector(`label[for="${id}"]`).hidden = guided && hide; }
  $('rg').hidden = guided && !motion;
}
const body = () => { const b = { ...keptBody }; delete b.summary; delete b.explanation; for (const el of $('extra').querySelectorAll('textarea')) { delete b[el.dataset.f]; if (el.value.trim()) b[el.dataset.f] = el.value.slice(0, 1000); } if ($('summary').value.trim()) b.summary = $('summary').value.slice(0, 1000); if ($('expl').value.trim()) b.explanation = $('expl').value.slice(0, 1000); return b; };
function readRecord() {
  return {
    recordId: $('rid').value.trim(), revision: editing ? editing.revision : 1, schemaVersion: 1, kind: $('kind').value, name: $('name').value.trim(), aliases: csv($('aliases').value), tags: csv($('tags').value),
    domain: $('domain').value.trim(), language: 'en', provenanceRefs: [$('source').value.trim() || 'unknown'], reviewState: 'draft', authorId: 'x', reviewerIds: [], createdAt: new Date().toISOString(),
    factStatus: $('fact').value, capabilities: csv($('caps').value), relations: $('rels').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [type, ref = ''] = l.split(/\s+/); const [targetId, rev] = ref.split('@'); return { type, targetId: targetId || '', targetRevision: Number(rev) || 0 }; }), params: props(),
    parts: csv($('parts').value).map((p) => { const [partId, role] = p.split(':'); return { partId: (partId || '').trim(), role: (role || 'part').trim() }; }),
    body: body(),
    ...($('kind').value === 'action' && $('actor-role').value.trim() ? { action: { ...keptAction, actorRole: $('actor-role').value.trim(), targetRole: $('target-role').value.trim() || undefined, anchorRoles: csv($('anchor-roles').value), contactRoles: csv($('contact-roles').value) } } : {}),
    ...($('rg-on').checked ? { compatibility: readRig() } : {}),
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
  $('anchor-roles').value = (r.action?.anchorRoles || []).join(', '); $('contact-roles').value = (r.action?.contactRoles || []).join(', ');
  keptBody = { ...r.body }; keptAction = { ...(r.action || {}) }; extraFields(r.body); fillRig(r.compatibility); applyMode();
  editing = { key: `${r.recordId}@${r.revision}`, version: d.version, revision: r.revision }; text($('editing'), `Editing ${editing.key} (${r.reviewState})`);
}
function resetForm() {
  for (const id of ['rid', 'name', 'aliases', 'tags', 'rels', 'summary', 'license', 'parts', 'props', 'expl', 'actor-role', 'target-role', 'anchor-roles', 'contact-roles', 'views']) $(id).value = '';
  keptBody = {}; keptAction = {}; $('extra').replaceChildren(); extraFields(); fillRig();
  $('rid').disabled = false; $('eapp').value = ''; $('econs').value = ''; $('caps').value = 'core2d'; $('source').value = 'original work'; editing = null; text($('editing'), 'New record'); text($('dups'), '');
}
const simple = () => document.body.dataset.view === 'simple';
function applyView() {
  const chosen = $('view').value, roles = csv($('roles').value);
  const view = chosen === 'auto' ? (roles.some((r) => ['owner', 'reviewer', 'publisher', 'evaluator'].includes(r)) ? 'all' : 'simple') : chosen;
  document.body.dataset.view = view;
  for (const s of document.querySelectorAll('section[data-adv]')) s.hidden = view === 'simple' || (s.hasAttribute('data-owner') && !roles.includes('owner'));
}
async function open(key) {
  try {
    const d = await api('/record?key=' + encodeURIComponent(key)); current = { key, version: d.version };
    const r = d.record;
    // The simple view has no review panel: opening your own unfinished work puts it straight into the form.
    if (simple() && ['draft', 'changes_requested'].includes(r.reviewState) && r.authorId === ($('actor').value.trim() || 'anonymous')) {
      fillForm(r, d);
      const asked = [...d.audit].reverse().find((a) => a.to === 'changes_requested' && a.from !== a.to);
      text($('edmsg'), r.reviewState === 'changes_requested' && asked ? `${asked.actor} asked for changes: ${asked.reason}` : '');
      $('h-ed').scrollIntoView();
    }
    text($('provout'), 'Not loaded for ' + key + '.');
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
      const rec = (verdict) => async () => { const rubric = {}; for (const k of rubricItems) rubric[k] = $('rb-' + k).checked; await post('/review', { key, verdict, rubric, evidenceKind: $('revid').value, note: reasonOr(''), specialist: $('rspec').checked, minutes: $('rmin').value }).then(() => { $('rmin').value = ''; return open(key); }); };
      addBtn(gb, 'Record review: approve', rec('approve')); addBtn(gb, 'Record review: reject', rec('reject'));
    }
    let extra = `\nRisk: ${d.risk}   Reviews: ${d.reviews.map((x) => `${x.reviewer}: ${x.verdict} (${x.evidenceKind})`).join('; ') || 'none'}`;
    if (r.compatibility) extra += `\nRig: ${r.compatibility.rigFamily} r${r.compatibility.rigRevision}, scale ${r.compatibility.minScale}-${r.compatibility.maxScale}, ${r.compatibility.jointRoles.length} joint role(s), ${(r.compatibility.retargetProfiles || []).length} retarget profile(s)`;
    if (r.representations?.length) extra += `\nViews: ${r.representations.map((x) => x.variantId).join(', ')}`;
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
  try {
    if (to === 'revoked') {
      const x = await api('/impact?key=' + encodeURIComponent(current.key));
      if (!window.confirm(`Revoke ${current.key}?\nDataset versions holding it: ${x.datasetVersions.join(', ') || 'none'}\nTimes selected by retrieval or generation: ${x.timesSelected}\nRecords that reference it: ${x.referencedBy.join(', ') || 'none'}`)) return;
    }
    const decision = ['changes_requested', 'rejected'].includes(to);
    await api('/transition', { key: current.key, to, reason: $('reason').value.trim(), expectedVersion: current.version, ...(decision ? { minutes: $('rmin').value } : {}) });
    if (decision) $('rmin').value = '';
    await dash(); await open(current.key); text($('rvmsg'), ''); }
  catch (e) { text($('rvmsg'), e.message); }
}
async function save(submit) {
  const rec = readRecord(); const msg = $('edmsg'); text(msg, ''); msg.className = 'err';
  const risk = { application: $('eapp').value, consequence: $('econs').value };
  if (submit && !(risk.application && risk.consequence)) { text(msg, 'Before submitting, say what the record will be used for and what happens if it is wrong.'); return; }
  try {
    const v = await api('/validate', { record: rec });
    if (v.errors.length) { text(msg, [...v.errors, ...(v.fixes || []).map((f) => 'How to fix: ' + f)].join('\n')); return; }
    const key = `${rec.recordId}@${rec.revision}`;
    let existing = null; try { existing = await api('/record?key=' + encodeURIComponent(key)); } catch { /* new record */ }
    if (existing) await api('/update', { key, patch: { action: null, compatibility: null, ...rec }, expectedVersion: existing.version, rights: rights() });
    else { await api('/draft', { record: rec, submissionId: 'ui-' + key }); await api('/update', { key, patch: {}, expectedVersion: 1, rights: rights() }); }
    const views = csv($('views').value);
    for (const [i, f] of [...$('img').files].slice(0, 8).entries()) {
      const buf = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const b of buf) s += String.fromCharCode(b);
      const a = await api('/asset', { base64: btoa(s), source: $('source').value, rights: rights(), semanticRef: key });
      const cur2 = await api('/record?key=' + encodeURIComponent(key)); const digest = a.digest || (a.manifest && a.manifest.digest);
      if (digest) { const reps = (cur2.record.representations || []).filter((r) => r.assetDigest !== digest); const view = (views[i] || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30); reps.push({ variantId: (view ? 'view-' + view + '-' : 'ref-') + digest.slice(0, 8), mediaClass: /\.glb$/i.test(f.name) ? 'glb' : 'raster-image', assetDigest: digest, partMap: {} }); await api('/update', { key, patch: { representations: reps.slice(-8) }, expectedVersion: cur2.version }); }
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
  openedAsset = d;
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
    const wanted = $('wkfilter').value.trim().toLowerCase();
    for (const k of Object.keys(q)) if (wanted) q[k] = q[k].filter((it) => it.domain.toLowerCase() === wanted || it.tags.some((t) => t.toLowerCase() === wanted));
    for (const [label, items] of [['Changes requested from me', q.toFix], ['My drafts', q.drafts], ['Waiting for my review', q.toReview], ['Approved, waiting for me to publish', q.toPublish]]) {
      line(box, `${label} (${items.length})`, 'h3');
      for (const it of items) { const d = line(box, '', 'div'); addBtn(d, it.key, () => open(it.key)); d.append(` ${it.name} [${it.state}] ${it.detail}`); }
    }
    const { assignments } = await api('/assignments');
    if (!assignments.length) line(as, 'None.');
    for (const a of assignments) {
      const d = line(as, `${a.priority && a.priority !== 'normal' ? a.priority.toUpperCase() + ' ' : ''}${a.family} -> ${a.assignee} [${a.status}] ${a.note} ${Object.entries(a.progress).map(([k, n]) => `${k}: ${n}`).join(', ') || 'no records yet'} `, 'div');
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
    for (const x of rows) row(tb, [x.key, x.state, x.target + (x.correctedKey ? ' (fixed in ' + x.correctedKey + ')' : ''), `${x.errorClass}, ${x.kind}${x.category ? ', ' + x.category : ''}`, `${x.failure} | ${x.reason}${x.reproduction ? ' | reproduce: ' + x.reproduction : ''}${x.metric ? ' | check: ' + x.metric : ''}`, `used ${x.timesApplied}, fixed ${x.fixed}, again ${x.recurred}`], x.key);
    text($('cmsum'), `${rows.length} shown of ${r.rows.length}. Repeated failures: ${r.recurrence.map((x) => `${x.recordId} ${x.errorClass} x${x.count}`).join('; ') || 'none'}.`);
  } catch (e) { text($('cmsum'), e.message); }
}
async function statistics() {
  const tb = $('strows'); tb.replaceChildren();
  try {
    const s = await api('/stats'); const d = s.decisions;
    text($('stsum'), `Decisions: ${d.approved} approved, ${d.changesRequested} changes requested, ${d.rejected} rejected. Approval rate: ${s.approvalRate === null ? 'n/a (no decisions)' : (100 * s.approvalRate).toFixed(1) + ' %'}. Submission to approval: ${s.reviewHours.samples ? `median ${s.reviewHours.median} h, longest ${s.reviewHours.max} h (${s.reviewHours.samples} samples)` : 'no samples'}. Submissions per approved revision: ${s.effort.rounds.average ?? 'n/a'}. Reported review minutes: ${s.effort.minutes.total} (${s.effort.minutes.reports} report(s)). ${s.note}`);
    for (const [who, c] of Object.entries(s.contributors).sort(([x], [y]) => x.localeCompare(y))) row(tb, [who, c.submitted, c.approved, c.changesRequested, c.rejected, c.published, c.revoked]);
  } catch (e) { text($('stsum'), e.message); }
}
const b64 = async (f) => { const buf = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const x of buf) s += String.fromCharCode(x); return btoa(s); };
const say = async (out, fn) => { try { text($(out), await fn()); } catch (e) { text($(out), e.message); } };
const money = (c) => (c.inr === null ? 'Not configured' : 'INR ' + c.inr.toFixed(2)) + ` (${c.minutes} min${c.unpricedMinutes && c.inr !== null ? ', ' + c.unpricedMinutes + ' min not configured' : ''})`;
const daily = () => say('dayout', async () => {
  const d = await api('/daily');
  return [
    `${d.day}: ${d.review.length} waiting for review, ${d.toPublish.length} to publish, ${d.openCorrections} open corrections, ${d.blocked.length} rights problem(s).`,
    'People:', ...d.contributors.map((c) => `  ${c.id}: submitted ${c.submittedToday}, approved ${c.approvedToday}, to fix ${c.toFix}, drafts ${c.drafts}; assigned: ${c.assignments.join(', ') || 'nothing'}`),
    'Review next (oldest first):', ...d.review.slice(0, 20).map((r) => `  ${r.key} "${r.name}" by ${r.author}, ${r.waitingHours} h; suggest ${r.suggestedReviewer || 'no other reviewer in the roster'}`),
    ...(d.toPublish.length ? ['To publish: ' + d.toPublish.join(', ')] : []), ...d.blocked.map((b) => `Rights: ${b.key} ${b.why}`),
    ...(d.unassigned.length ? ['Without an assignment: ' + d.unassigned.join(', ')] : []), ...(d.ratesConfigured ? [] : ['Review rates are not configured.']), d.note,
  ].join('\n');
});
const showRates = (r) => { $('rdef').value = r.defaultInr ?? ''; $('rper').value = Object.entries(r.byPerson).map(([k, v]) => k + ' ' + v).join('\n'); };
const costs = () => say('costout', async () => {
  const c = await api('/costs');
  const table = (title, map) => [title, ...Object.entries(map).map(([k, v]) => `  ${k}: ${money(v)}`)];
  return [`Total: ${money(c.total)}`, `Rejected or sent back: ${money(c.rejectedOrChanges)}`, `Repeat reviews: ${money(c.repeated)}`,
    `Average per approved record: ${c.costPerApprovedRecord === null ? 'Not configured' : 'INR ' + c.costPerApprovedRecord.toFixed(2)} (${c.approvedRecords} approved)`,
    ...table('By approved record:', c.byRecord), ...table('By family:', c.byFamily), ...table('By contributor:', c.byContributor), ...table('By reviewer:', c.byReviewer), ...table('By knowledge bank:', c.byBank), c.note].join('\n');
});
const versions = () => say('dsout', async () => {
  const { versions: all } = await api('/dataset/versions');
  return all.map((v) => `v${v.version} (after ${v.parent ?? 'none'}) ${v.at} ${v.by}: ${v.note}\n  ${v.counts.train} train, ${v.counts.eval} eval, +${v.added.length} -${v.removed.length}, SHA-256 ${v.sha256}${v.noLongerEligible.length ? '\n  NO LONGER ELIGIBLE, do not use: ' + v.noLongerEligible.join(', ') : ''}`).join('\n') || 'No version released yet.';
});
let openedAsset = null;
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
  for (const id of ['actor', 'roles']) { const v = window.localStorage.getItem('intel-' + id); if (v) $(id).value = v; }
  const st = await api('/status').catch((e) => { text($('edmsg'), e.message); return null; });
  if (!st) return;
  for (const k of st.kinds) { const o = document.createElement('option'); o.textContent = k; $('kind').append(o); }
  for (const u of USES) { const l = document.createElement('label'); l.style.fontWeight = '400'; const c = document.createElement('input'); c.type = 'checkbox'; c.id = 'use-' + u; c.style.width = 'auto'; if (u === 'reference') c.checked = true; l.append(c, ' ' + u); $('uses').append(l); }
  rubricItems = st.rubric;
  for (const k of st.kinds) { for (const id of ['bkind', 'skind']) { const o = document.createElement('option'); o.textContent = k; $(id).append(o); } }
  $('sgo').onclick = browse;
  $('view').value = new window.URLSearchParams(window.location.search).get('view') || 'auto';
  $('view').onchange = () => { if ($('view').value === 'simple') { $('edmode').value = 'guided'; applyMode(); } applyView(); };
  $('roles').addEventListener('change', applyView); applyView();
  $('wkfilter').onchange = myWork;
  $('prov').onclick = () => say('provout', async () => {
    if (!current) throw new Error('open a record first');
    const p = await api('/provenance?key=' + encodeURIComponent(current.key));
    return [...p.assets.map((a) => `${a.digest.slice(0, 12)} ${a.mediaType} ${a.state}\n  source: ${a.source}; creator: ${a.creator}${a.evidence ? '; evidence: ' + a.evidence : ''}\n  uses: ${a.permittedUses.join(', ') || 'none'}; submitted by ${a.submittedBy || 'unknown'}${a.originDigest ? '; derived from ' + a.originDigest.slice(0, 12) + ' with ' + a.tool : ''}\n  derivatives: ${a.derivatives.map((x) => x.representation + ' ' + x.digest.slice(0, 12)).join(', ') || 'none'}; also used by: ${a.usedBy.join(', ') || 'nothing'}`),
      ...(p.assets.length ? [] : ['No files attached.']), 'Similar (check, never automatic): ' + (p.similar.map((x) => `${x.why} ${x.key}`).join(', ') || 'none')].join('\n');
  });
  $('impact').onclick = () => say('provout', async () => {
    if (!current) throw new Error('open a record first');
    const x = await api('/impact?key=' + encodeURIComponent(current.key));
    return `Dataset versions: ${x.datasetVersions.join(', ') || 'none'}\nTimes selected: ${x.timesSelected}\nReferenced by: ${x.referencedBy.join(', ') || 'nothing'}\nFiles: ${x.assets.map((d) => d.slice(0, 12)).join(', ') || 'none'}`;
  });
  const outcome = (result) => say('comsg', async () => { await api('/correction/outcome', { key: $('cokey').value.trim(), result, note: $('conote').value }); $('conote').value = ''; await corrections(); return 'Recorded.'; });
  $('cofixed').onclick = () => outcome('fixed'); $('corec').onclick = () => outcome('recurred');
  $('daygo').onclick = daily; $('costgo').onclick = costs;
  const dists = async () => {
    const { distributions } = await api('/distributions');
    const short = (d) => d.slice(0, 12);
    return distributions.map((d) => [
      `${d.flag === 'needs-remediation' ? 'NEEDS REMEDIATION' : d.flag === 'remediated' ? 'Remediated' : 'Clean'}  ${d.packageId}`,
      `  distributed ${d.at || 'unknown time'} by ${d.by || 'unknown'}`,
      ...(d.lessons || []).map((l) => `  ${l.lessonId} r${l.revision} ${l.locale}: ${l.noIntelligenceUsed ? 'no intelligence used' : l.keys.join(', ') || 'files only'} (${l.provenance})`),
      `  records: ${d.keys.join(', ') || 'none'}`, `  files: ${d.assets.map(short).join(', ') || 'none'}${d.originals && d.originals.length ? '; originals: ' + d.originals.map(short).join(', ') : ''}`,
      ...(d.corrected && d.corrected.length ? [`  corrected revisions (audit): ${d.corrected.join(', ')}`] : []),
      ...Object.entries(d.rights || {}).map(([k, r]) => `  rights ${k.includes('@') ? k : short(k)}: ${r.license}; ${r.permittedUses.join(', ')}${r.expiresAt ? '; expires ' + r.expiresAt : ''}`),
      ...d.issues.map((i) => `  ! ${i}`),
      ...d.remediations.map((r) => `  ${r.status} by ${r.by} at ${r.at}${r.replacement ? ' with ' + short(r.replacement) : ''}: ${r.note}`),
    ].join('\n')).join('\n\n') || 'No distributions recorded.';
  };
  $('dist-go').onclick = () => say('dist-out', dists);
  const remedy = (status) => say('dist-msg', async () => { await api('/distributions/remediate', { packageId: $('dist-id').value.trim(), status, replacement: $('dist-new').value.trim(), note: $('dist-note').value }); text($('dist-out'), await dists()); return 'Recorded.'; });
  $('dist-rep').onclick = () => remedy('replaced'); $('dist-wd').onclick = () => remedy('withdrawn');
  $('rload').onclick = () => say('costout', async () => { showRates(await api('/rates')); return 'Rates loaded.'; });
  $('rsave').onclick = () => say('costout', async () => {
    const byPerson = Object.fromEntries(lines('rper').map(([id, v]) => [id, Number(v)]));
    showRates(await api('/rates', { defaultInr: $('rdef').value, byPerson }));
    return 'Saved. Reviews already recorded keep their earlier rate.';
  });
  $('dsver').onclick = versions;
  $('dsrel').onclick = () => say('dsout', async () => { const r = await api('/dataset/release', { note: $('dsnote').value }); $('dsnote').value = ''; return `Released v${r.version}: ${r.counts.train} train, ${r.counts.eval} eval.`; });
  $('dgo').onclick = async () => {
    try {
      const f = $('dfile').files[0];
      if (!openedAsset || !f) throw new Error('open an asset and choose a file');
      const r = await api('/asset/derive', { digest: openedAsset, base64: await b64(f), representation: $('drep').value, tool: $('dtool').value, toolVersion: $('dtoolv').value });
      await assets(); await openAsset(r.digest);
    } catch (e) { text($('asmsg'), e.message); }
  };
  $('bupload').onclick = async () => {
    const files = [...$('bimgs').files]; if (!files.length) { text($('bmsg'), 'Choose at least one PNG.'); return; }
    let made = [], failed = [];
    for (const f of files) {
      try { const buf = new Uint8Array(await f.arrayBuffer()); let b = ''; for (const x of buf) b += String.fromCharCode(x);
        const r = await api('/from-image', { base64: btoa(b), name: f.name.replace(/\.[^.]*$/, ''), kind: $('bkind').value, domain: $('domain').value.trim(), source: $('source').value.trim() || 'unknown', rights: rights() }); made.push(r.similar.length ? `${r.key} (check: ${r.similar.map((x) => `${x.why} ${x.key}`).join(', ')})` : r.key);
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
  const dupCheck = async () => { try { const r = await api('/duplicates', { name: $('name').value, aliases: csv($('aliases').value), recordId: $('rid').value.trim() }); const found = [...r.candidates.map((c) => `${c.key}${c.name ? ' "' + c.name + '"' : ''} [${c.state}]`), ...r.similar.filter((x) => !r.candidates.some((c) => c.key === x.key)).map((x) => `${x.key} "${x.name}" (${x.why})`)]; text($('dups'), found.length ? 'Possible duplicates: ' + found.join('; ') + ' — open one and start a revision instead if it is the same thing.' : ''); } catch { /* advisory only */ } };
  $('name').onblur = dupCheck; $('aliases').onblur = dupCheck;
  $('corr').onclick = async () => { try { if (!current) throw new Error('open a record first'); const v = (id) => $(id).value.trim(); const r = await api('/correction', { targetKey: current.key, failure: v('cfail'), errorClass: $('cclass').value, reason: v('reason'), before: v('cbefore'), after: v('cafter'), correctionKind: $('ckind').value, category: v('ccat'), reproduction: v('crepro'), metric: v('cmetric'), compilerVersion: v('ccomp'), runtimeVersion: v('crun'), correctedKey: v('cfixed'), invalidArtifactSha256: v('csha'), requestText: v('creq') }); for (const id of ['cbefore', 'cafter', 'cfail', 'ccat', 'crepro', 'cmetric', 'ccomp', 'crun', 'cfixed', 'csha', 'creq']) $(id).value = ''; await dash(); await open(r.key); await corrections(); } catch (e) { text($('rvmsg'), e.message); } };
  $('saveroster').onclick = async () => { try { const r = await api('/users', { roster: JSON.parse($('roster').value || '{}') }); text($('usmsg'), 'Saved roster for ' + Object.keys(r.roster).join(', ')); } catch (e) { text($('usmsg'), e.message); } };
  $('refresh').onclick = dash; $('save').onclick = () => save(false); $('submit').onclick = () => save(true);
  $('gen').onclick = async () => { try { const g = await api('/generate', { text: $('gtext').value, mode: $('gmode').value, use: 'external-provider' }); text($('gout'), (g.gaps && g.gaps.length ? 'GAPS:' + String.fromCharCode(10) + '- ' + g.gaps.join(String.fromCharCode(10) + '- ') + String.fromCharCode(10, 10) : '') + `Profile: ${g.profile} (${g.reason})${g.fallback ? '\nNote: ' + g.fallback : ''}\nIncluded snippets: ${g.included.map((i) => i.recordId + '@' + i.revision).join(', ') || 'none'}\n${g.providerCall}\n\n${g.prompt}`); window.lastPrompt = g.prompt; window.lastPromptSha = g.promptSha256; } catch (e) { text($('gout'), e.message); } };
  const NL = String.fromCharCode(10);
  $('gimport').onclick = async () => { try { const r = await api('/generate/import', { text: $('gtext').value, mode: $('gmode').value, response: $('gresp').value, promptSha256: window.lastPromptSha }); text($('gimp'), (r.ok ? 'ACCEPTED' : r.unsupported ? 'MODEL SAID UNSUPPORTED: ' + r.unsupported : 'REJECTED') + ' (profile ' + r.profile + ')' + NL + r.status + NL + (r.capabilities.length ? 'Capabilities: ' + r.capabilities.join(', ') + NL : '') + (r.outsideProfile.length ? 'Outside profile: ' + r.outsideProfile.join(', ') + NL : '') + r.diagnostics.map((d) => '- ' + d).join(NL)); } catch (e) { text($('gimp'), e.message); } };
  $('grun').onclick = async () => { try { const r = await api('/generate/run', { text: $('gtext').value, mode: $('gmode').value, tier: $('gtier').value, useMock: $('gmock').checked, mockReply: $('gmockreply').value, confirmProvider: $('gconfirm').checked }); text($('grunout'), r.label + ' — ' + (r.ok ? 'valid, unreviewed' : 'failed') + NL + 'Model: ' + (r.model || 'n/a') + '  attempts: ' + r.attempts + '  cost INR: ' + (r.costInr ?? 'not measured') + '  latency ms: ' + (r.latencyMs ?? 'not measured') + NL + (r.error ? 'Error: ' + r.error + NL : '') + r.diagnostics.map((d) => '- ' + d).join(NL)); } catch (e) { text($('grunout'), e.message); } };
  const NL2 = String.fromCharCode(10);
  const fmt = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  $('kind').addEventListener('change', async () => { try { const g = await api('/starter?kind=' + encodeURIComponent($('kind').value)); text($('kguide'), 'This kind needs: ' + (g.required.join(', ') || 'nothing beyond a name') + '. Simple fields: ' + g.simple.join('; ') + '. Technical: ' + g.technical.join('; ') + '. ' + g.note); } catch (e) { text($('kguide'), e.message); } });
  $('kind').addEventListener('change', () => { extraFields(); applyMode(); });
  $('edmode').onchange = applyMode;
  $('name').addEventListener('input', () => { if ($('edmode').value === 'guided' && !editing) $('rid').value = $('name').value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56); });
  const preset = async () => (await api('/rig-preset?id=' + $('rg-preset').value)).compatibility;
  $('rg-fill').onclick = async () => { try { const c = await preset(); fillRig({ ...c, rigFamily: $('rg-family').value || c.rigFamily }); text($('rg-msg'), 'Filled roles and signatures from the built-in rig. Add the sizes you measured.'); } catch (e) { text($('rg-msg'), e.message); } };
  $('rg-target').onclick = async () => { try { const c = await preset(); $('rg-profiles').value += ($('rg-profiles').value ? '\n' : '') + ['to-' + c.rigFamily, c.rigFamily, c.rigRevision, c.hierarchy, c.restPose, 1, 1].join(' '); text($('rg-msg'), 'Edit the family name and scale range of the added line.'); } catch (e) { text($('rg-msg'), e.message); } };
  $('rt-go').onclick = async () => {
    try {
      const r = await api('/ground', { text: $('rt-text').value, mode: $('rt-mode').value, purpose: $('rt-purpose').value, ...($('rt-profile').value ? { profile: $('rt-profile').value } : {}), ...($('rt-provider').value.trim() ? { provider: $('rt-provider').value.trim() } : {}), ...($('rt-rig').checked ? { rig: readRig() } : {}), ...($('rt-sem').checked ? { semantic: true } : {}) });
      text($('rt-out'), [`${r.decision}: ${r.reason}`, ...($('rt-sem').checked ? ['by meaning: ' + r.trace.embedding.reason] : []), ...r.items.map((i) => `record ${i.key} (${i.role})`), ...r.affordances.map((a) => `action ${a.action} on ${a.target}: ${a.compatible ? 'compatible' : 'not compatible'}${a.rigClass ? ' [' + a.rigClass + ']' : ''} ${a.reasons.join('; ')}`), ...r.compatibility.map((c) => `rig ${c.key}: ${c.class} ${c.reasons.join('; ')}`), ...r.corrections.map((c) => `correction ${c.key} for ${c.targets}: ${c.reason}`)].join('\n'));
    } catch (e) { text($('rt-out'), e.message); }
  };
  let extraction = null;
  $('ct-add').onclick = () => say('ct-out', async () => {
    const files = [...$('ct-files').files], views = csv($('ct-views').value), shared = { source: $('source').value.trim(), rights: rights() };
    if (!files.length) throw new Error('choose at least one file');
    const data = await Promise.all(files.map(b64));
    const r = views.length
      ? { accepted: [await api('/from-views', { ...shared, name: $('ct-name').value.trim(), views: data.map((base64, i) => ({ view: views[i] || '', base64 })) })], quarantined: [] }
      : await api('/batch-assets', { ...shared, items: data.map((base64, i) => ({ name: files[i].name, base64 })) });
    if (r.accepted[0]) $('ct-key').value = r.accepted[0].key;
    await dash();
    return [...r.accepted.map((a) => `draft ${a.key}${a.similar.length ? ' (possible duplicates: ' + a.similar.map((s) => s.key).join(', ') + ')' : ''}`), ...r.quarantined.map((q) => `rejected ${q.name}: ${q.reason}`)].join('\n');
  });
  $('ct-run').onclick = () => say('ct-out', async () => {
    extraction = null; $('ct-list').replaceChildren(); $('ct-apply').disabled = true;
    const method = $('ct-method').value, land = $('ct-land').files[0], reply = $('ct-reply').value.trim();
    const r = await api('/extract', { key: $('ct-key').value.trim(), method, notes: $('ct-notes').value, ...(method === 'pose' && land ? { landmarks: JSON.parse(await land.text()) } : {}), ...(method === 'external' ? { provider: $('ct-provider').value.trim(), ...(reply ? { reply } : {}) } : {}) });
    if (r.prompt) return r.sent + '\n\n' + r.prompt;
    extraction = r;
    for (const s of r.suggestions) {
      const label = document.createElement('label'); label.style.fontWeight = '400';
      const box = document.createElement('input'); box.type = 'checkbox'; box.value = s.id; box.style.width = 'auto';
      label.append(box, ` ${s.field}: ${s.value}${s.role ? ' [' + s.role + ']' : ''}${s.confidence === undefined ? '' : ' (' + s.confidence + ')'} - ${s.evidence}`);
      $('ct-list').append(label);
    }
    $('ct-apply').disabled = !r.suggestions.length;
    return `${r.suggestions.length} suggestion(s) from ${r.extractor}. Nothing has changed yet.`;
  });
  $('ct-apply').onclick = () => say('ct-out', async () => {
    const r = await api('/extract/apply', { key: extraction.key, extractionId: extraction.id, accept: [...$('ct-list').querySelectorAll('input:checked')].map((x) => x.value) });
    $('ct-list').replaceChildren(); $('ct-apply').disabled = true; await dash();
    return `Applied ${r.applied} to the draft.${r.actionDrafts.length ? ' New draft actions: ' + r.actionDrafts.join(', ') : ''}`;
  });
  $('rv-go').onclick = () => say('ct-out', async () => { const r = await api('/assign-review', { key: $('rv-key').value.trim(), reviewer: $('rv-who').value.trim(), priority: $('rv-prio').value }); return `Review of ${r.assignment.key} assigned to ${r.assignment.reviewer} (${r.assignment.priority}).`; });
  $('kind').dispatchEvent(new window.Event('change'));
  api('/templates').then((r) => {
    for (const t of r.templates) { const o = document.createElement('option'); o.value = t.id; o.textContent = t.label; $('tpl').append(o); }
    $('tpl').onchange = () => {
      const t = r.templates.find((x) => x.id === $('tpl').value);
      for (const [id, key] of [['summary', 'summary'], ['parts', 'parts'], ['props', 'props']]) $(id).placeholder = t ? t.hints[key] : '';
      text($('tplguide'), t ? 'Checklist: ' + t.checklist.join('; ') + '. Source hint: ' + t.hints.source : '');
      if (!t) return;
      resetForm(); $('tpl').value = t.id; $('kind').value = t.kind; $('tags').value = t.tags.join(', '); $('caps').value = t.capabilities.join(', '); $('fact').value = 'unknown';
      $('kind').dispatchEvent(new window.Event('change'));
    };
  }).catch((e) => text($('tplguide'), e.message));
  $('assign').onclick = async () => { try { const r = await api('/assign', { family: $('afam').value, assignee: $('aperson').value, note: $('anote').value, priority: $('aprio').value }); text($('aout'), 'Assigned ' + r.assignment.family + ' to ' + r.assignment.assignee); await myWork(); } catch (e) { text($('aout'), e.message); } };
  $('alist').onclick = async () => { try { const r = await api('/assignments'); text($('aout'), r.assignments.map((a) => a.family + ' -> ' + a.assignee + ' [' + a.status + '] ' + JSON.stringify(a.progress)).join(NL2) || 'None.'); } catch (e) { text($('aout'), e.message); } };
  $('wkgo').onclick = myWork; $('cmgo').onclick = corrections; $('stgo').onclick = statistics; $('dsgo').onclick = dataset;
  $('dsdl').onclick = () => { if (manifest) dl('vession-dataset-manifest.json', manifest); };
  $('cmp').onclick = async () => { try { if (!$('cmpa').value || $('cmpa').value === $('cmpb').value) throw new Error('choose two different revisions of an open record'); const r = await api('/compare?a=' + encodeURIComponent($('cmpa').value) + '&b=' + encodeURIComponent($('cmpb').value)); text($('cmpout'), r.a + ' -> ' + r.b + NL2 + (r.changes.map((c) => c.field + ': ' + fmt(c.before) + ' -> ' + fmt(c.after)).join(NL2) || 'No differences in visible fields.')); } catch (e) { text($('cmpout'), e.message); } };
  const doImport = async (dry) => { try { const rows = JSON.parse($('imp').value || '[]'); const r = await api('/import', { rows, dryRun: dry }); text($('impout'), (dry ? 'DRY RUN' : 'CREATED ' + r.created.join(', ')) + NL2 + r.rows.map((x) => '#' + x.index + ' ' + x.recordId + ': ' + (x.ok ? 'ok' : 'REJECTED') + (x.errors.length ? ' - ' + x.errors.join('; ') : '') + (x.warnings.length ? ' (warnings: ' + x.warnings.join('; ') + ')' : '')).join(NL2) + NL2 + r.note); if (!dry) await dash(); } catch (e) { text($('impout'), e.message); } };
  $('impdry').onclick = () => doImport(true); $('imprun').onclick = () => doImport(false);
  $('met').onclick = async () => { try { const m = await api('/metrics'); text($('metout'), 'Approved unique records: ' + m.approvedUniqueRecords + NL2 + 'Correction rate: ' + (m.correctionRate ?? 'n/a') + NL2 + 'Backlog: ' + JSON.stringify(m.backlog) + NL2 + 'Reuse (selections logged): ' + m.reuse.total + ' ' + JSON.stringify(m.reuse.top) + NL2 + m.note); } catch (e) { text($('metout'), e.message); } };
  $('copy').onclick = () => navigator.clipboard?.writeText(window.lastPrompt || '');
  $('refresh').addEventListener('click', assets); $('refresh').addEventListener('click', myWork);
  for (const id of ['actor', 'roles']) $(id).addEventListener('change', () => window.localStorage.setItem('intel-' + id, $(id).value));
  const append = (id, value, sep) => { $(id).value = $(id).value.trim() ? $(id).value.trim() + sep + value : value; };
  $('pt-add').onclick = () => { const p = $('pt-id').value.trim(); if (p) { append('parts', p + ':' + $('pt-role').value, ', '); $('pt-id').value = ''; } };
  $('rl-add').onclick = () => { const t = $('rl-target').value.trim(); if (t) { append('rels', $('rl-type').value + ' ' + t, '\n'); $('rl-target').value = ''; } };
  $('hm-measure').onclick = () => say('hm-out', async () => { const m = await api('/measure'); return [`Data: ${m.data}. Provider: ${m.provider}`, `Relevant first result: ${m.relevant} of ${m.of}. Provenance and rights on every result: ${m.provenanceCovered} of ${m.of}.`, ...m.results.map((r) => `  ${r.family}: ${r.relevant ? 'relevant' : 'MISS'} [${r.selected.join(', ') || 'nothing retrieved'}]`), `Corrections fixed ${m.corrections.fixed}, recurred ${m.corrections.recurred}. Median hours to submit ${m.medianHoursToSubmit ?? 'no samples'}, to decide ${m.medianHoursToDecide ?? 'no samples'}.`, 'Not measured here: ' + m.notMeasured.join(', ')].join('\n'); });
  $('hm-backup').onclick = () => say('hm-out', async () => { const r = await api('/backup', {}); return `Backed up ${r.files} file(s) to ${r.path}`; });
  $('hm-snap').onclick = () => say('hm-out', async () => { const r = await api('/dataset/snapshot'); dl('vession-dataset-snapshot.json', r); return `Downloaded ${r.records.length} record(s). ${r.training}`; });
  await dash(); await assets(); await browse(); await myWork(); await home();
  for (const id of ['refresh', 'save', 'submit']) $(id).addEventListener('click', () => setTimeout(home, 800));
  for (const id of ['actor', 'roles']) $(id).addEventListener('change', home);
})();
/* ----- PA05: the daily dashboard ----- */
let nextStep = null;
/** Opens a record and, when the author may still edit it, loads it into the editor. */
async function work(key) {
  const d = await api('/record?key=' + encodeURIComponent(key));
  await open(key);
  if (['draft', 'changes_requested'].includes(d.record.reviewState) && d.record.authorId === ($('actor').value.trim() || 'anonymous')) { fillForm(d.record, d); $('h-ed').scrollIntoView(); } else $('h-rv').scrollIntoView();
}
async function starter(family) {
  const r = await api('/starter-family', { family }); await dash(); await browse(); await home(); await work(r.keys[0]);
}
async function home() {
  try {
    const h = await api('/home'); nextStep = h.next;
    text($('hm-store'), `${h.store}. ${h.review}`);
    text($('hm-nexttext'), h.next.text);
    $('hm-next').disabled = h.next.do === 'none';
    $('hm-next').onclick = () => say('hm-out', async () => { await (nextStep.do === 'starter' ? starter(nextStep.family) : work(nextStep.key)); return nextStep.text; });
    const c = h.counts; text($('hm-counts'), `Drafts ${c.draft} · submitted ${c.submitted} · approved ${c.approved} · rejected ${c.rejected} · superseded or revoked ${c.superseded}`);
    const tb = $('hm-fam'); tb.replaceChildren();
    for (const f of h.families) {
      const tr = document.createElement('tr');
      for (const v of [f.label, Object.entries(f.counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'none', f.missing.join(', ') || 'complete']) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
      const td = document.createElement('td'); if (f.missing.includes('object') || f.missing.includes('action')) addBtn(td, 'Create drafts', () => say('hm-out', async () => { await starter(f.id); return 'Drafts created. Fill them in and submit.'; })); tr.append(td); tb.append(tr);
    }
    const q = $('hm-queue'); q.replaceChildren();
    for (const [label, list] of [['Fix', h.queue.toFix], ['Draft', h.queue.drafts], ['Review', h.queue.toReview], ['Publish', h.queue.toPublish]]) for (const it of list) { const d = line(q, '', 'div'); addBtn(d, `${label}: ${it.key}`, () => work(it.key)); d.append(` ${it.name} — ${it.detail}`); }
    if (!q.childNodes.length) line(q, 'Empty.');
    const cr = $('hm-corr'); cr.replaceChildren();
    for (const x of h.corrections) { const d = line(cr, '', 'div'); addBtn(d, x.key, () => work(x.key)); d.append(` [${x.state}] by ${x.author}: ${x.reason}`); }
    if (!h.corrections.length) line(cr, 'None.');
    text($('hm-hist'), h.history.map((e) => `${e.at} ${e.route} ${e.decision} ${e.selected.join(', ')}`).join('\n') || 'None yet.');
  } catch (e) { text($('hm-nexttext'), e.message); }
}
