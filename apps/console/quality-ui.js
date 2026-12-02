/* global document, window, Event */
// Live quality panel: three independent scores (lesson, prompt, tools) with evidence drill-down.
// Everything shown comes from /api/quality-report and is written with textContent only.
// Scores are recomputed on load, prompt edits, compile and the Recheck button, never inside the player's
// frame loop. Obsolete requests are ignored by a revision token.

const WORDS = { 0: 'Missing or failing', 1: 'Major gaps', 2: 'Partly good', 3: 'Meets the goal', 4: 'Excellent' };
const FAMILY_BY_CRITERION = { 'cus.visual': 'visual', 'cus.motion': 'motion', 'cus.connected': 'connected', 'cus.interaction': 'interaction', 'cus.focus': 'focus', 'cus.reuse': 'reuse' };
const BRIEF_FIELDS = { grade: 'canon-grade', locale: 'canon-locale', minutes: 'canon-minutes', objectives: 'canon-objectives', chapter: 'canon-chapter', feedback: 'canon-feedback' };

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}
const mmss = (t) => `${String(Math.floor(t / 600)).padStart(2, '0')}:${String(Math.floor((t % 600) / 10)).padStart(2, '0')}`;
const short = (h) => (h ? h.slice(0, 8) : 'none');

export function initQualityPanel({ $, api, getRef, getPlayer, openPlayer }) {
  const ui = { report: null, pending: false, token: 0, kind: 'VQS', diag: 0, scene: '', history: [], compared: null, timer: 0, form: null, timing: null, lastAt: null };
  const root = $('qscore');
  if (!root) return { refresh() {} };

  const busy = (text) => { const b = $('q-busy'); if (b) b.textContent = text; };
  const say = (text) => { const s = $('q-status'); if (s && s.textContent !== text) s.textContent = text; };
  const readBrief = () => Object.fromEntries(Object.entries(BRIEF_FIELDS).map(([k, id]) => [k, $(id)?.value ?? '']));

  async function refresh(why = 'edit', { recheck = false, immediate = false } = {}) {
    window.clearTimeout(ui.timer);
    const run = async () => {
      const token = ++ui.token;
      ui.pending = true; render();
      busy('Checking your changes');
      try {
        const ref = getRef();
        const r = await api('/api/quality-report', { ref: ref ?? undefined, brief: readBrief(), recheck });
        if (token !== ui.token) return; // a newer request replaced this one
        ui.report = r.report; ui.history = r.history; ui.compared = r.compared; ui.timing = r.timingMs; ui.lastAt = new Date();
        ui.pending = false;
        busy('');
        say(`${r.report.blocking.length ? 'Quality check finished: a serious problem was found.' : 'Quality check updated.'}${why === 'recheck' || why === 'rating' ? ` ${ui.lastAt.toLocaleTimeString()}` : ''}`);
        if (ui.diag >= visibleDiags().length) ui.diag = 0;
        render();
      } catch (error) {
        if (token !== ui.token) return;
        ui.pending = false; busy(''); say(`Could not check: ${error.message}`); render();
      }
    };
    if (immediate) await run(); else ui.timer = window.setTimeout(run, 400);
  }

  const diagsFor = (kind) => (ui.report?.diagnostics ?? []).filter((d) => d.kind === kind);
  const visibleDiags = () => diagsFor(ui.kind).filter((d) => !ui.scene || d.sceneId === ui.scene);
  const scoreOf = (k) => ui.report?.scores.find((s) => s.kind === k);

  // --- jump to a moment ---------------------------------------------------------------------------------
  function show(d) {
    const a = d.action ?? {};
    if (a.type === 'focus-field') { const f = $(a.field); if (f) { f.scrollIntoView?.({ block: 'center' }); f.focus(); say('Moved to the part of the brief to change.'); } return; }
    if (a.type === 'seek') {
      const bar = document.querySelector('#player .vp-seek');
      if (!getPlayer() || !bar) { say('Run the lesson first (the Run selected lesson button), then press Show me again.'); return; }
      openPlayer();
      bar.value = String(a.tick ?? 0);
      bar.dispatchEvent(new Event('input', { bubbles: true }));
      say(`Moved the player to ${mmss(a.tick ?? 0)}${a.objectIds?.length ? `. Look at: ${a.objectIds.join(', ')}` : ''}.`);
      return;
    }
    if (a.type === 'rate') { openForm({ kind: d.kind, criterionId: a.criterionId }); return; }
    say('Open the lesson file to make this change.');
  }

  async function copy(text) {
    try { await window.navigator.clipboard.writeText(text); say('Copied.'); } catch { say('Copy was blocked by the browser. Select the text and copy it by hand.'); }
  }

  // --- review form (a person's decision; never an automatic score rise) -------------------------------
  function openForm(target) { ui.form = target; render(); window.setTimeout(() => $('q-form-note')?.focus(), 0); }
  async function submitForm(event) {
    event.preventDefault();
    const f = event.target; const t = ui.form;
    const na = f.elements.na?.checked === true;
    try {
      if (t.family) {
        await api('/api/quality-profile', { ref: getRef(), family: t.family, relevance: f.elements.relevance.value === 'unset' ? null : f.elements.relevance.value, reason: f.elements.note.value });
      } else {
        await api('/api/quality-rating', { ref: getRef(), brief: readBrief(), kind: t.kind, criterionId: t.criterionId, rating: na ? undefined : Number(f.elements.rating.value), notApplicable: na, note: f.elements.note.value, reviewer: f.elements.reviewer.value, blocking: f.elements.blocking?.checked === true });
      }
      ui.form = null; say('Saved. Checking again.'); await refresh('rating', { immediate: true });
    } catch (error) { say(error.message); }
  }
  function formNode() {
    const t = ui.form; if (!t) return null;
    const crit = ui.report?.scores.flatMap((s) => s.criteria).find((c) => c.id === t.criterionId);
    const form = el('form', { class: 'q-form', 'aria-labelledby': 'q-form-title', onsubmit: submitForm });
    form.append(el('h4', { id: 'q-form-title', text: t.family ? 'Decide if this kind of tool helps this lesson' : `Record your review: ${crit?.label ?? ''}` }));
    if (crit?.passCondition) form.append(el('p', { class: 'q-small', text: `What good looks like: ${crit.passCondition}` }));
    if (t.family) {
      form.append(el('label', { for: 'q-form-rel', text: 'Does it help?' }), el('select', { id: 'q-form-rel', name: 'relevance' },
        el('option', { value: 'relevant', text: 'Yes, it helps this lesson' }), el('option', { value: 'irrelevant', text: 'No, it does not apply' }), el('option', { value: 'unset', text: 'Clear my decision' })));
    } else {
      form.append(el('label', { for: 'q-form-rating', text: 'Your rating' }), el('select', { id: 'q-form-rating', name: 'rating' },
        ...[4, 3, 2, 1, 0].map((n) => el('option', { value: n, text: `${n} of 4 — ${WORDS[n]}`, selected: n === 3 }))));
      form.append(el('label', { for: 'q-form-reviewer', text: 'Your name' }), el('input', { id: 'q-form-reviewer', name: 'reviewer', type: 'text', maxlength: 60, autocomplete: 'name', value: window.localStorage?.getItem('vession-reviewer') ?? '' }));
      form.append(el('label', { class: 'q-check' }, el('input', { type: 'checkbox', name: 'na' }), el('span', { text: 'This does not apply to this lesson (explain below)' })));
      if (t.kind === 'VQS') form.append(el('label', { class: 'q-check' }, el('input', { type: 'checkbox', name: 'blocking' }), el('span', { text: 'This is a serious problem that must be fixed before the lesson is used' })));
    }
    form.append(el('label', { for: 'q-form-note', text: t.family ? 'Why? (required)' : 'What did you check? (required)' }), el('textarea', { id: 'q-form-note', name: 'note', rows: 3, maxlength: t.family ? 300 : 600, required: true }));
    form.append(el('div', { class: 'q-row' }, el('button', { type: 'submit', class: 'primary', text: 'Save' }), el('button', { type: 'button', text: 'Cancel', onclick: () => { ui.form = null; render(); } })));
    form.addEventListener('submit', () => { const n = form.elements.reviewer?.value; if (n) window.localStorage?.setItem('vession-reviewer', n); }, true);
    return form;
  }

  // --- rendering ----------------------------------------------------------------------------------------
  function cardNode(s, blocked) {
    const shown = s.value ?? s.provisionalValue;
    const band = blocked && shown !== null && shown >= 70 ? 'Has a serious problem' : s.band;
    const icon = blocked ? '!' : shown === null ? '•' : shown >= 70 ? '✔' : '▲';
    const selected = ui.kind === s.kind;
    const card = el('article', { class: `q-card${selected ? ' selected' : ''}${ui.pending ? ' pending' : ''}`, 'aria-labelledby': `qc-${s.kind}` });
    card.append(el('h3', { id: `qc-${s.kind}`, text: s.name }));
    card.append(el('p', { class: 'q-num', text: shown === null ? 'Not checked yet' : `${shown}/100${s.status === 'provisional' ? ' (provisional)' : ''}` }));
    if (shown !== null) card.append(el('p', { class: 'q-band', text: `${icon} ${band}` }));
    const status = s.status === 'complete' ? 'Verified: every check done'
      : s.status === 'provisional' ? `Provisional estimate · ${s.coverage}% checked`
        : s.status === 'not-applicable' ? 'Does not apply' : `${s.pending} check(s) still need evidence`;
    card.append(el('p', { class: 'q-small', text: status }));
    if (s.advisoryValue !== null && s.status !== 'complete') card.append(el('p', { class: 'q-small q-adv', text: `Source-only estimate: ${s.advisoryValue}/100 (not verified)` }));
    const cmp = ui.compared?.[s.kind];
    if (cmp?.comparable && cmp.scoreDelta !== null) card.append(el('p', { class: 'q-small', text: `Since the last check: ${cmp.scoreDelta > 0 ? '+' : ''}${cmp.scoreDelta} points, ${cmp.coverageDelta > 0 ? '+' : ''}${cmp.coverageDelta}% checked` }));
    else if (cmp && !cmp.comparable) card.append(el('p', { class: 'q-small', text: cmp.reason }));
    if (ui.pending) card.append(el('p', { class: 'q-small', text: 'Updating…' }));
    card.append(el('button', { type: 'button', class: selected ? 'primary' : '', 'aria-expanded': selected, 'aria-controls': 'q-detail', text: s.improveLabel, onclick: () => { ui.kind = s.kind; ui.diag = 0; ui.scene = ''; render(); window.setTimeout(() => $('q-detail')?.scrollIntoView?.({ block: 'nearest' }), 0); } }));
    return card;
  }

  function nextActionNode(list) {
    const d = list[Math.min(ui.diag, list.length - 1)];
    const box = el('div', { class: 'q-next', role: 'group', 'aria-label': 'Next best improvement' });
    if (!d) { box.append(el('p', { text: 'Nothing to fix was found in this check. That does not prove the lesson is good: items marked as needing a person are still open.' })); return box; }
    box.append(el('h4', { text: d.severity === 'engine-gap' ? 'This tool is not ready in the engine' : 'Make this easier to understand' }));
    box.append(el('p', { class: 'q-msg', text: d.simpleMessage }));
    box.append(el('p', { text: d.hint }));
    const row = el('div', { class: 'q-row' });
    if (d.action && d.action.type !== 'none') row.append(el('button', { type: 'button', class: 'primary', text: d.action.type === 'focus-field' ? 'Show me where' : d.action.type === 'rate' ? 'Record my review' : 'Show me', onclick: () => show(d) }));
    const fix = el('div', { class: 'q-fix', id: 'q-fix', hidden: true });
    fix.append(el('p', { text: `Why it matters: ${d.why}` }));
    fix.append(el('p', { class: 'q-small', text: `How sure is this? ${d.verification === 'verified' ? 'Checked by a rule.' : d.verification === 'unassessed' ? 'Not checked yet.' : 'An estimate from the lesson file, not measured on screen.'}` }));
    fix.append(el('dl', { class: 'q-tech' },
      el('dt', { text: 'Rule' }), el('dd', { text: d.criterionId }),
      el('dt', { text: 'Where' }), el('dd', { text: `${d.sceneId ? `scene ${d.sceneId}` : 'whole lesson'}${d.tick !== undefined ? ` at ${mmss(d.tick)}` : ''}${d.objectIds?.length ? `, objects ${d.objectIds.join(', ')}` : ''}` }),
      el('dt', { text: 'Evidence' }), el('dd', { text: d.evidenceIds?.length ? d.evidenceIds.join(', ') : 'none yet' })));
    row.append(el('button', { type: 'button', 'aria-controls': 'q-fix', 'aria-expanded': false, text: 'How to fix', onclick: (e) => { fix.hidden = !fix.hidden; e.currentTarget.setAttribute('aria-expanded', String(!fix.hidden)); } }));
    row.append(el('button', { type: 'button', text: 'Copy the hint', onclick: () => copy(`${d.simpleMessage} ${d.hint}`) }));
    if (d.severity !== 'engine-gap') row.append(el('button', { type: 'button', text: 'Mark reviewed', onclick: () => openForm({ kind: d.kind, criterionId: d.criterionId === 'cus.gap' ? 'cus.visual' : d.criterionId }) }));
    if (list.length > 1) row.append(el('button', { type: 'button', text: `Next issue (${Math.min(ui.diag, list.length - 1) + 1} of ${list.length})`, onclick: () => { ui.diag = (ui.diag + 1) % list.length; render(); $('q-detail')?.querySelector('.q-next h4')?.focus?.(); } }));
    box.append(row, fix);
    return box;
  }

  function criteriaNode(s) {
    const t = el('table', { class: 'q-table' });
    t.append(el('caption', { class: 'q-small', text: 'Every check, how much it counts, and how sure we are' }));
    t.append(el('thead', {}, el('tr', {}, ...['Check', 'Counts for', 'Result', 'How sure', 'Action'].map((h) => el('th', { scope: 'col', text: h })))));
    const body = el('tbody');
    for (const c of s.criteria) {
      const result = c.applicability === 'not-applicable' ? 'Does not apply'
        : c.rating !== null && c.verification === 'verified' ? `${c.rating} of 4 — ${WORDS[c.rating]}`
          : c.estimate !== null && c.estimate !== undefined ? `Estimate: ${c.estimate} of 4` : 'Not checked yet';
      const sure = c.verification === 'verified' ? (c.origin === 'human-review' ? 'Checked by a person' : 'Checked by a rule')
        : c.verification === 'estimate' ? 'Estimate only' : 'Not checked';
      const family = FAMILY_BY_CRITERION[c.id];
      const act = el('td');
      if (s.kind === 'CUS') act.append(el('button', { type: 'button', text: c.relevance === 'undetermined' ? 'Decide if it helps' : 'Change decision', 'aria-label': `${c.label}: decide whether it helps this lesson`, onclick: () => openForm({ family, criterionId: c.id }) }));
      act.append(el('button', { type: 'button', text: 'Record review', 'aria-label': `${c.label}: record my review`, onclick: () => openForm({ kind: s.kind, criterionId: c.id }) }));
      const reason = el('td', { text: `${result}. ${c.reason}${c.applicabilityReason && c.applicability !== 'applicable' ? ` (${c.applicabilityReason})` : ''}` });
      body.append(el('tr', {}, el('th', { scope: 'row', text: c.label }), el('td', { text: String(c.weight) }), reason, el('td', { text: sure }), act));
    }
    t.append(body);
    return t;
  }

  function historyNode() {
    const wrap = el('div', { class: 'q-hist' });
    wrap.append(el('h4', { text: 'Before and after' }));
    const rows = ui.history.slice(-6).reverse();
    if (rows.length === 0) { wrap.append(el('p', { class: 'q-small', text: 'Nothing saved yet. Press Recheck after a change to keep a snapshot.' })); return wrap; }
    const ul = el('ul', { class: 'q-small' });
    for (const h of rows) {
      const s = h.scores.find((x) => x.kind === ui.kind); if (!s) continue;
      const n = s.value ?? s.provisionalValue;
      ul.append(el('li', { text: `${String(h.at).slice(0, 16).replace('T', ' ')} — ${n === null ? 'not checked yet' : `${n}/100`}, ${s.coverage}% checked (rules ${h.rubricVersion}, profile ${short(h.profileHash)})` }));
    }
    wrap.append(ul, el('p', { class: 'q-small', text: 'Numbers are only compared when the scoring rules and the lesson profile are the same.' }));
    return wrap;
  }

  function extraNode(r) {
    const i = r.indicators; const size = i.instructionSize;
    const box = el('details', { class: 'q-extra' }, el('summary', { text: 'Details about this check' }));
    const dl = el('dl', { class: 'q-tech' });
    const row = (k, v) => { dl.append(el('dt', { text: k }), el('dd', { text: v })); };
    row('Lesson size', size ? `${size.vesBytes} bytes, ${size.gzipBytes ?? '?'} bytes compressed (guide: under ${Math.round(size.targetBytes / 1024)} KB for 15 minutes)${size.overTarget ? ' — over the guide' : ''}` : 'Not compiled in this check');
    row('Images and files', `${i.assets.count} (${i.assets.bytes} bytes), counted apart from the lesson`);
    row('Narration', `${i.narrationCues} cue(s); audio is reported separately`);
    row('Preview', i.previewStatus);
    row('What was checked', `Lesson file ${i.evidenceCoverage.staticInspection ? 'read' : 'not read'}; real-player pictures: not checked; things the learner can try: not tried; a person: ${i.evidenceCoverage.humanReview ? 'has reviewed some items' : 'has not reviewed yet'}`);
    row('Lesson version', `file ${short(r.sourceHash)}, prompt ${short(r.promptHash)}, rules ${r.rubricVersion}, engine tools ${short(r.registryHash)}`);
    row('Last checked', `${ui.lastAt ? ui.lastAt.toLocaleTimeString() : 'not yet'}${ui.timing !== null ? `, took ${ui.timing} ms on this computer` : ''}`);
    row('Tool counts', r.cusCounts && r.cusCounts.relevant !== undefined ? `${r.cusCounts.usedInSource} of ${r.cusCounts.relevant} helpful kinds of tool are used in the file (effect not yet proven); ${r.cusCounts.missing} could help; ${r.cusCounts.unknown} not decided; ${r.cusCounts.irrelevant} do not apply; ${r.engineGaps.length} engine limit(s)` : 'Not available');
    box.append(dl);
    if (r.engineGaps.length) {
      box.append(el('h4', { text: 'Engine limits (not your mistake)' }));
      const ul = el('ul'); for (const g of r.engineGaps) ul.append(el('li', { text: `${g.capability} — ${g.status}. ${g.why}` })); box.append(ul);
    }
    if (r.staleRatings.length) {
      box.append(el('h4', { text: 'Reviews that no longer apply' }));
      const ul = el('ul'); for (const s of r.staleRatings) ul.append(el('li', { text: `${s.criterionId} by ${s.reviewer || 'a person'}: ${s.reason}` })); box.append(ul);
    }
    return box;
  }

  function detailNode() {
    const s = scoreOf(ui.kind);
    const wrap = el('div', { id: 'q-detail', class: 'q-detail', role: 'region', 'aria-label': `Details: ${s.name}` });
    wrap.append(el('h3', { text: `${s.name}: what to do next` }));
    const scenes = [...new Set(diagsFor(ui.kind).map((d) => d.sceneId).filter(Boolean))];
    if (scenes.length > 1) {
      wrap.append(el('label', { for: 'q-scene', text: 'Show issues for' }), el('select', { id: 'q-scene', onchange: (e) => { ui.scene = e.target.value; ui.diag = 0; render(); } },
        el('option', { value: '', text: 'Every scene', selected: !ui.scene }), ...scenes.map((id) => el('option', { value: id, text: `Scene ${id}`, selected: ui.scene === id }))));
    }
    const list = visibleDiags().filter((d) => d.severity !== 'engine-gap' || ui.kind === 'CUS');
    wrap.append(nextActionNode(list));
    if (ui.kind === 'PQS') {
      wrap.append(el('div', { class: 'q-hints' }, el('h4', { text: 'Questions that make a good brief' }), el('ul', {}, ...['Who is learning?', 'What should they understand?', 'What should move?', 'What can they try?', 'How should we know it worked?'].map((q) => el('li', { text: q })))));
    }
    const f = formNode(); if (f) wrap.append(f);
    wrap.append(el('details', { class: 'q-extra', open: false }, el('summary', { text: 'See every check' }), criteriaNode(s)));
    wrap.append(historyNode());
    return wrap;
  }

  function render() {
    const r = ui.report;
    $('q-recheck').disabled = ui.pending;
    $('q-next').disabled = !r;
    const empty = $('q-empty'); const cards = $('q-cards'); const detail = $('q-detail-host'); const blocking = $('q-blocking');
    cards.replaceChildren(); detail.replaceChildren(); blocking.hidden = true; blocking.replaceChildren();
    if (!r) { empty.hidden = false; empty.textContent = ui.pending ? 'Checking your changes…' : 'Choose a lesson to check its quality.'; return; }
    const hasLesson = r.sourceHash !== null;
    empty.hidden = hasLesson; empty.textContent = 'Choose a lesson to check its quality. The prompt check below works without one.';
    if (r.blocking.length) {
      blocking.hidden = false;
      blocking.append(el('strong', { text: '! Serious problem: ' }), el('span', { text: r.blocking.map((b) => `${b.simpleMessage} ${b.detail ?? ''}`).join(' ') }));
    }
    for (const s of r.scores) cards.append(cardNode(s, r.blocking.length > 0));
    detail.append(detailNode(), extraNode(r));
    root.setAttribute('aria-busy', String(ui.pending));
    root.classList.toggle('q-stale', ui.pending);
  }

  $('q-recheck').addEventListener('click', () => refresh('recheck', { recheck: true, immediate: true }));
  $('q-next').addEventListener('click', () => {
    const all = (ui.report?.diagnostics ?? []).filter((d) => d.severity !== 'engine-gap');
    if (all.length === 0) { say('No more issues were found. Items marked as needing a person are still open.'); return; }
    const cur = diagsFor(ui.kind)[ui.diag]; const at = cur ? all.findIndex((d) => d.id === cur.id) : -1;
    const next = all[(at + 1) % all.length];
    ui.kind = next.kind; ui.scene = ''; ui.diag = Math.max(0, diagsFor(next.kind).findIndex((d) => d.id === next.id)); render();
    say(`Showing: ${next.simpleMessage}`);
  });
  $('q-fill')?.addEventListener('click', async () => {
    try {
      const { text } = await api(`/api/lesson?ref=${encodeURIComponent(getRef() ?? '')}`);
      const m = JSON.parse(text).metadata ?? {};
      const set = (id, v) => { const f = $(id); if (f && v && f.value.trim() === '') { f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); } };
      set('canon-grade', m.classLevel ? `Class ${m.classLevel}` : ''); set('canon-objectives', Array.isArray(m.objectives) ? m.objectives.join('\n') : '');
      say('Filled only the empty brief fields from the loaded lesson. Your own text was not changed.');
    } catch { say('Could not read the loaded lesson.'); }
  });
  for (const id of Object.values(BRIEF_FIELDS)) $(id)?.addEventListener('input', () => refresh('prompt'));
  render();
  return { refresh };
}
