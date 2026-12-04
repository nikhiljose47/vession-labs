/* global document, window, Event */
// Quality check panel. Plain words first (Good / Okay / Needs work / Can't tell yet); every number,
// weight and piece of evidence is one click away under "All checks and numbers".
// It does nothing until a lesson is chosen. All text is written with textContent only.
// Scores are recomputed on lesson load, brief edits (debounced), compile and Recheck, never in the
// player's frame loop; a revision token drops obsolete responses.

const WORDS = { 0: 'Missing or failing', 1: 'Major gaps', 2: 'Partly good', 3: 'Meets the goal', 4: 'Excellent' };
const FAMILY_BY_CRITERION = { 'cus.visual': 'visual', 'cus.motion': 'motion', 'cus.connected': 'connected', 'cus.interaction': 'interaction', 'cus.focus': 'focus', 'cus.reuse': 'reuse' };
const BRIEF_FIELDS = { grade: 'canon-grade', locale: 'canon-locale', minutes: 'canon-minutes', objectives: 'canon-objectives', plan: 'canon-plan', chapter: 'canon-chapter', feedback: 'canon-feedback' };
const TITLES = {
  VQS: { name: 'Lesson', ask: 'Is it good to learn from?', button: 'See lesson details' },
  PQS: { name: 'Prompt', ask: 'Is your brief clear for the AI?', button: 'See prompt details' },
  CUS: { name: 'Tools', ask: 'Does it use the right features?', button: 'See tool details' },
};
const FIRST_FIX = 3;
const FEEDBACK_HEADER = 'Fix these in the lesson (from the quality check):';
const FEEDBACK_MAX = 3800;

/**
 * The computer-found problems as plain feedback lines for the next AI draft. Only lesson-side problems
 * and engine limits (as "do not use"); problems with the brief itself are fixed in the brief, and
 * "needs a person" items are not instructions. Pure; returns [] when there is nothing to say.
 */
export function fixesAsFeedback(report) {
  if (!report) return [];
  const out = [];
  for (const d of report.diagnostics) {
    if (d.kind === 'PQS' || d.severity === 'review' || d.verification === 'unassessed') continue;
    if (d.severity === 'engine-gap') out.push(`- Do not rely on "${d.simpleMessage.replace(/^This tool is not ready in the engine: /, '').replace(/\.$/, '')}" (engine limit); use a simpler passive alternative.`);
    else out.push(`- ${d.simpleMessage} ${d.hint}`);
  }
  return [...new Set(out)];
}
/** Append only the lines that are not already there; never rewrite the teacher's own text. */
export function appendFeedback(current, lines) {
  const have = String(current ?? '');
  const fresh = lines.filter((l) => !have.includes(l));
  if (fresh.length === 0) return { text: have, added: 0 };
  const base = have.includes(FEEDBACK_HEADER) || have.trim() === '' ? have.trimEnd() : `${have.trimEnd()}\n\n`;
  const text = `${base ? `${base}\n` : ''}${have.includes(FEEDBACK_HEADER) ? '' : `${FEEDBACK_HEADER}\n`}${fresh.join('\n')}`.trimStart();
  return { text: text.slice(0, FEEDBACK_MAX), added: fresh.length };
}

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

/** One plain word for a score. Blocking problems override a good word. */
export function plainVerdict(score, blocked) {
  const n = score.value ?? score.provisionalValue ?? score.advisoryValue;
  if (blocked) return { word: 'Has a problem', icon: '!', n };
  if (n === null || n === undefined) return { word: "Can't tell yet", icon: '•', n: null };
  if (n >= 70) return { word: 'Good', icon: '✔', n };
  if (n >= 50) return { word: 'Okay', icon: '▲', n };
  return { word: 'Needs work', icon: '▲', n };
}
const basisOf = (s) => (s.status === 'complete' ? 'Fully checked.' : s.status === 'provisional' ? 'Partly checked by a person.' : s.advisoryValue !== null ? 'Computer check only. No person has reviewed it.' : '');

export function initQualityPanel({ $, api, getRef, getPlayer, openPlayer, getComposerBrief, editComposer, onStatus = () => {} }) {
  const ui = { report: null, pending: false, token: 0, kind: 'VQS', stage: '', showAll: false, history: [], compared: null, timer: 0, form: null, timing: null, lastAt: null };
  const root = $('qscore');
  if (!root) return { refresh() {} };

  const busy = (text) => { const b = $('q-busy'); if (b) b.textContent = text; };
  const say = (text) => { const s = $('q-status'); if (s && s.textContent !== text) s.textContent = text; };
  const usesComposer = () => getComposerBrief && $('q-input')?.value === 'composer';
  const readBrief = () => usesComposer() ? getComposerBrief() : Object.fromEntries(Object.entries(BRIEF_FIELDS).map(([k, id]) => [k, $(id)?.value ?? '']));
  const scoreOf = (k) => ui.report?.scores.find((s) => s.kind === k);
  const diagsFor = (kind) => (ui.report?.diagnostics ?? []).filter((d) => d.kind === kind);

  async function refresh(why = 'edit', { recheck = false, immediate = false } = {}) {
    window.clearTimeout(ui.timer);
    const token = ++ui.token;
    const run = async () => {
      const ref = getRef();
      if (!ref) { ui.report = null; ui.pending = false; busy(''); say(''); render(); onStatus('idle', null); return; }
      ui.report = null; ui.form = null; ui.pending = true; render(); busy('Checking your changes'); onStatus('processing', null);
      try {
        const r = await api('/api/quality-report', { ref, brief: readBrief(), recheck });
        if (token !== ui.token) return; // a newer request replaced this one
        Object.assign(ui, { report: r.report, history: r.history, compared: r.compared, timing: r.timingMs, lastAt: new Date(), pending: false });
        busy('');
        say(`${r.report.blocking.length ? 'Check finished: a serious problem was found.' : 'Check updated.'}${why === 'recheck' || why === 'rating' ? ` ${ui.lastAt.toLocaleTimeString()}` : ''}`);
        render();
        onStatus(r.report.sourceHash === null || r.report.blocking.length ? 'failed' : 'completed', r.report);
      } catch (error) {
        if (token !== ui.token) return;
        ui.pending = false; busy(''); say(`Could not check: ${error.message}`); render(); onStatus('failed', null);
      }
    };
    if (immediate) await run(); else ui.timer = window.setTimeout(run, 400);
  }

  // --- actions --------------------------------------------------------------------------------------------
  function show(d) {
    const a = d.action ?? {};
    if (a.type === 'focus-field' && usesComposer()) { editComposer(); return; }
    if (a.type === 'focus-field') { if ($('canon')) $('canon').open = true; const f = $(a.field); if (f) { f.scrollIntoView?.({ block: 'center' }); f.focus(); say('Moved to the part of the brief to change.'); } return; }
    if (a.type === 'seek') {
      const bar = document.querySelector('#win-foot .vp-seek, #player .vp-seek');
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

  // --- pieces ---------------------------------------------------------------------------------------------
  function formNode() {
    const t = ui.form; if (!t) return null;
    const crit = ui.report?.scores.flatMap((s) => s.criteria).find((c) => c.id === t.criterionId);
    const form = el('form', { class: 'q-form', 'aria-labelledby': 'q-form-title', onsubmit: submitForm });
    form.append(el('h4', { id: 'q-form-title', text: t.family ? 'Does this kind of tool help this lesson?' : `Your review: ${crit?.label ?? ''}` }));
    if (crit?.passCondition) form.append(el('p', { class: 'q-small', text: `Good looks like: ${crit.passCondition}` }));
    if (t.family) {
      form.append(el('label', { for: 'q-form-rel', text: 'Does it help?' }), el('select', { id: 'q-form-rel', name: 'relevance' },
        el('option', { value: 'relevant', text: 'Yes, it helps' }), el('option', { value: 'irrelevant', text: 'No, it does not apply' }), el('option', { value: 'unset', text: 'Clear my answer' })));
    } else {
      form.append(el('label', { for: 'q-form-rating', text: 'Your rating' }), el('select', { id: 'q-form-rating', name: 'rating' },
        ...[4, 3, 2, 1, 0].map((n) => el('option', { value: n, text: `${n} of 4: ${WORDS[n]}`, selected: n === 3 }))));
      form.append(el('label', { for: 'q-form-reviewer', text: 'Your name' }), el('input', { id: 'q-form-reviewer', name: 'reviewer', type: 'text', maxlength: 60, autocomplete: 'name', value: window.localStorage?.getItem('vession-reviewer') ?? '' }));
      form.append(el('label', { class: 'q-check' }, el('input', { type: 'checkbox', name: 'na' }), el('span', { text: 'Does not apply to this lesson (say why below)' })));
      if (t.kind === 'VQS') form.append(el('label', { class: 'q-check' }, el('input', { type: 'checkbox', name: 'blocking' }), el('span', { text: 'Serious problem: fix before using this lesson' })));
    }
    form.append(el('label', { for: 'q-form-note', text: t.family ? 'Why? (required)' : 'What did you check? (required)' }), el('textarea', { id: 'q-form-note', name: 'note', rows: 3, maxlength: t.family ? 300 : 600, required: true }));
    form.append(el('div', { class: 'q-row' }, el('button', { type: 'submit', class: 'primary', text: 'Save' }), el('button', { type: 'button', text: 'Cancel', onclick: () => { ui.form = null; render(); } })));
    form.addEventListener('submit', () => { const n = form.elements.reviewer?.value; if (n) window.localStorage?.setItem('vession-reviewer', n); }, true);
    return form;
  }

  /** A circular gauge out of 100: earned (dark), room to improve (orange), not checked (light). Words repeat the numbers. */
  function gaugeNode(s, v) {
    const NS = 'http://www.w3.org/2000/svg'; const R = 42; const C = 2 * Math.PI * R;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('class', 'q-gauge'); svg.setAttribute('role', 'img');
    const p = s.parts ?? { earned: 0, lost: 0, unchecked: 100 };
    svg.setAttribute('aria-label', `${TITLES[s.kind].name}: ${v.n === null ? 'cannot tell yet' : `about ${v.n} out of 100`}. ${p.earned} earned, ${p.lost} room to improve, ${p.unchecked} not checked.`);
    const arc = (from, len, cls) => {
      if (len <= 0) return;
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', '50'); c.setAttribute('cy', '50'); c.setAttribute('r', String(R)); c.setAttribute('class', `q-arc ${cls}`);
      c.setAttribute('stroke-dasharray', `${C * len / 100} ${C}`); c.setAttribute('stroke-dashoffset', String(-C * from / 100));
      c.setAttribute('transform', 'rotate(-90 50 50)');
      svg.append(c);
    };
    arc(0, 100, 'q-arc-track');
    arc(0, p.earned, 'q-arc-earned'); arc(p.earned, p.lost, 'q-arc-lost'); arc(p.earned + p.lost, p.unchecked, 'q-arc-unchecked');
    const t1 = document.createElementNS(NS, 'text'); t1.setAttribute('x', '50'); t1.setAttribute('y', '52'); t1.setAttribute('class', 'q-gauge-n'); t1.textContent = v.n === null ? '?' : String(v.n);
    const t2 = document.createElementNS(NS, 'text'); t2.setAttribute('x', '50'); t2.setAttribute('y', '66'); t2.setAttribute('class', 'q-gauge-of'); t2.textContent = '/ 100';
    svg.append(t1, t2);
    return svg;
  }

  function cardNode(s, blocked) {
    const v = plainVerdict(s, blocked);
    const t = TITLES[s.kind];
    const selected = ui.kind === s.kind && !ui.stage;
    const card = el('article', { class: `q-card${selected ? ' selected' : ''}${ui.pending ? ' pending' : ''}`, 'aria-labelledby': `qc-${s.kind}` });
    card.append(el('h3', { id: `qc-${s.kind}`, text: t.name }), el('p', { class: 'q-ask', text: t.ask }), gaugeNode(s, v));
    card.append(el('p', { class: 'q-word', text: `${v.icon} ${v.word}` }));
    const p = s.parts;
    if (p) card.append(el('p', { class: 'q-legend' }, el('span', { class: 'q-sw q-sw-earned', text: `${p.earned} earned` }), el('span', { class: 'q-sw q-sw-lost', text: `${p.lost} to improve` }), el('span', { class: 'q-sw q-sw-unchecked', text: `${p.unchecked} not checked` })));
    if (v.n !== null && !blocked) card.append(el('p', { class: 'q-small', text: basisOf(s) }));
    else if (v.n === null) card.append(el('p', { class: 'q-small', text: s.kind === 'PQS' ? 'Choose a supported brief and enter its learning goals to check prompt quality.' : 'Not enough to judge yet.' }));
    const cmp = ui.compared?.[s.kind];
    if (cmp?.comparable && cmp.scoreDelta !== null) card.append(el('p', { class: 'q-small', text: `Since last check: ${cmp.scoreDelta > 0 ? '+' : ''}${cmp.scoreDelta} points.` }));
    else if (cmp && !cmp.comparable) card.append(el('p', { class: 'q-small', text: 'Cannot compare with the last check (the scoring rules or profile changed).' }));
    card.append(el('button', { type: 'button', class: selected ? 'primary' : '', 'aria-expanded': selected, 'aria-controls': 'q-detail', text: t.button, onclick: () => { ui.kind = s.kind; ui.stage = ''; ui.showAll = false; render(); } }));
    return card;
  }

  /** The workflow in order, with where problems come from. Choosing a stage lists its problems across all three scores. */
  function flowNode(r) {
    const worst = r.stages.reduce((m, x) => (x.pointsLost > (m?.pointsLost ?? 0) ? x : m), null);
    const box = el('div', { class: 'q-flow-box' }, el('h3', { text: 'Where does the problem come from?' }));
    const ol = el('ol', { class: 'q-flow' });
    r.stages.forEach((st, i) => {
      const note = st.id === 'review' ? `${st.checksUnchecked} not checked` : st.id === 'engine' ? `${st.issues} limit(s)` : `${st.issues} problem(s), ${st.pointsLost} points`;
      ol.append(el('li', {}, el('button', { type: 'button', class: ui.stage === st.id ? 'primary' : '', 'aria-pressed': ui.stage === st.id, onclick: () => { ui.stage = ui.stage === st.id ? '' : st.id; ui.showAll = false; render(); } },
        el('span', { class: 'q-flow-n', text: `${i + 1}. ${st.label}` }), el('span', { class: 'q-small', text: note }), worst && worst.id === st.id ? el('span', { class: 'q-flag', text: 'most points lost here' }) : null)));
    });
    box.append(ol);
    return box;
  }

  function weakestNode(r) {
    const box = el('div', { class: 'q-weak' }, el('h3', { text: 'Weakest parts: fix these first' }));
    if (r.weakest.length === 0) { box.append(el('p', { class: 'q-small', text: 'No part is clearly losing points. Anything "not checked" still needs a person.' })); return box; }
    const stageLabel = Object.fromEntries(r.stages.map((x) => [x.id, x.label]));
    const ul = el('ul', { class: 'q-list' });
    for (const w of r.weakest) {
      const d = r.diagnostics.find((x) => x.id === w.diagnosticId);
      ul.append(el('li', { class: 'q-issue q-weak-row' },
        el('p', { class: 'q-msg', text: w.label }),
        el('p', { class: 'q-small', text: `${TITLES[w.kind].name} score: about ${w.lost} points to gain${w.estimate ? ' (estimate)' : ''}. Comes from: ${stageLabel[w.stage]}.` }),
        el('div', { class: 'q-row' }, el('button', { type: 'button', class: 'primary', text: d ? 'Go fix it' : 'Review it', onclick: () => { ui.kind = w.kind; if (d) show(d); else openForm({ kind: w.kind, criterionId: w.criterionId }); } }),
          el('button', { type: 'button', text: 'See the score', onclick: () => { ui.kind = w.kind; ui.stage = ''; render(); } }))));
    }
    box.append(ul);
    return box;
  }

  function issueNode(d) {
    const li = el('li', { class: 'q-issue' });
    li.append(el('p', { class: 'q-msg', text: d.simpleMessage }), el('p', { class: 'q-small', text: d.hint }));
    const row = el('div', { class: 'q-row' });
    if (d.action && d.action.type !== 'none') row.append(el('button', { type: 'button', class: 'primary', text: d.action.type === 'focus-field' ? 'Show me where' : 'Show me', onclick: () => show(d) }));
    row.append(el('button', { type: 'button', text: 'Mark reviewed', onclick: () => openForm({ kind: d.kind, criterionId: d.criterionId === 'cus.gap' ? 'cus.visual' : d.criterionId }) }));
    li.append(row);
    return li;
  }

  function criteriaNode(s) {
    const t = el('table', { class: 'q-table' });
    t.append(el('caption', { class: 'q-small', text: 'Every check, how much it counts, and how sure we are' }));
    t.append(el('thead', {}, el('tr', {}, ...['Check', 'Counts for', 'Result', 'How sure', 'Action'].map((h) => el('th', { scope: 'col', text: h })))));
    const body = el('tbody');
    for (const c of s.criteria) {
      const result = c.applicability === 'not-applicable' ? 'Does not apply'
        : c.rating !== null && c.verification === 'verified' ? `${c.rating} of 4: ${WORDS[c.rating]}`
          : c.estimate !== null && c.estimate !== undefined ? `Estimate: ${c.estimate} of 4` : 'Not checked yet';
      const sure = c.verification === 'verified' ? (c.origin === 'human-review' ? 'Checked by a person' : 'Checked by a rule') : c.verification === 'estimate' ? 'Estimate only' : 'Not checked';
      const act = el('td');
      if (s.kind === 'CUS') act.append(el('button', { type: 'button', text: 'Does it help?', 'aria-label': `${c.label}: does it help this lesson?`, onclick: () => openForm({ family: FAMILY_BY_CRITERION[c.id], criterionId: c.id }) }));
      act.append(el('button', { type: 'button', text: 'Review', 'aria-label': `${c.label}: record my review`, onclick: () => openForm({ kind: s.kind, criterionId: c.id }) }));
      body.append(el('tr', {}, el('th', { scope: 'row', text: c.label }), el('td', { text: String(c.weight) }),
        el('td', { text: `${result}. ${c.reason}${c.applicabilityReason && c.applicability !== 'applicable' ? ` (${c.applicabilityReason})` : ''}` }), el('td', { text: sure }), act));
    }
    t.append(body);
    return t;
  }

  function numbersNode(r, s) {
    const box = el('details', { class: 'q-extra' }, el('summary', { text: 'All checks and numbers' }));
    const headline = s.status === 'complete' ? `${s.value}/100, fully checked` : s.status === 'provisional' ? `${s.provisionalValue}/100 (provisional), ${s.coverage}% of the checks have evidence` : s.status === 'not-applicable' ? 'Does not apply' : `no verified score yet${s.advisoryValue !== null ? `; computer estimate ${s.advisoryValue}/100 (not verified)` : ''}`;
    box.append(el('p', { text: `${TITLES[s.kind].name}: ${headline}.` }), criteriaNode(s));
    const i = r.indicators; const size = i.instructionSize;
    const dl = el('dl', { class: 'q-tech' });
    const row = (k, v) => dl.append(el('dt', { text: k }), el('dd', { text: v }));
    row('Lesson size', size ? `${size.vesBytes} bytes, ${size.gzipBytes ?? '?'} compressed (guide: under ${Math.round(size.targetBytes / 1024)} KB)${size.overTarget ? ', over the guide' : ''}` : 'Not compiled in this check');
    row('Images and files', `${i.assets.count} (${i.assets.bytes} bytes), counted apart from the lesson`);
    row('Narration', `${i.narrationCues} cue(s); audio is reported separately`);
    row('Preview', i.previewStatus);
    row('Version', `file ${short(r.sourceHash)}, prompt ${short(r.promptHash)}, rules ${r.rubricVersion}, engine ${short(r.registryHash)}`);
    row('Last checked', `${ui.lastAt ? ui.lastAt.toLocaleTimeString() : 'not yet'}${ui.timing !== null ? `, took ${ui.timing} ms` : ''}`);
    if (r.cusCounts?.relevant !== undefined) row('Tools', `${r.cusCounts.usedInSource} of ${r.cusCounts.relevant} helpful kinds used in the file (effect not yet proven); ${r.cusCounts.missing} could help; ${r.cusCounts.unknown} not decided`);
    box.append(dl);
    const hist = ui.history.slice(-5).reverse().map((h) => ({ h, s: h.scores.find((x) => x.kind === ui.kind) })).filter((x) => x.s);
    box.append(el('h4', { text: 'Before and after' }));
    if (hist.length === 0) box.append(el('p', { class: 'q-small', text: 'Nothing saved yet. Analyze the lesson after a change to keep a snapshot.' }));
    else {
      const ul = el('ul', { class: 'q-small' });
      for (const { h, s: hs } of hist) { const n = hs.value ?? hs.provisionalValue; ul.append(el('li', { text: `${String(h.at).slice(0, 16).replace('T', ' ')}: ${n === null ? 'not checked yet' : `${n}/100`}, ${hs.coverage}% checked (rules ${h.rubricVersion})` })); }
      box.append(ul, el('p', { class: 'q-small', text: 'Only compared when the scoring rules and lesson profile are the same.' }));
    }
    if (r.staleRatings.length) {
      box.append(el('h4', { text: 'Reviews that no longer apply' }));
      const ul = el('ul', { class: 'q-small' }); for (const x of r.staleRatings) ul.append(el('li', { text: `${x.criterionId} by ${x.reviewer || 'a person'}: ${x.reason}` })); box.append(ul);
    }
    return box;
  }

  async function fillBrief() {
    try {
      const { text } = await api(`/api/lesson?ref=${encodeURIComponent(getRef() ?? '')}`);
      const m = JSON.parse(text).metadata ?? {};
      const set = (id, v) => { const f = $(id); if (f && v && f.value.trim() === '') { f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); } };
      set('canon-grade', m.classLevel ? `Class ${m.classLevel}` : ''); set('canon-objectives', Array.isArray(m.objectives) ? m.objectives.join('\n') : '');
      say('Filled only the empty brief fields. Your own text was not changed.');
    } catch { say('Could not read the loaded lesson.'); }
  }

  function sendFixesToFeedback() {
    const field = $('canon-feedback');
    const lines = fixesAsFeedback(ui.report);
    if (!field || lines.length === 0) { say('Nothing to send: the computer found no lesson problems.'); return; }
    const { text, added } = appendFeedback(field.value, lines);
    if (added === 0) { say('Those fixes are already in Teacher feedback.'); return; }
    field.value = text; field.dispatchEvent(new Event('input', { bubbles: true }));
    if ($('canon')) $('canon').open = true;
    field.scrollIntoView?.({ block: 'center' }); field.focus();
    say(`Added ${added} fix${added === 1 ? '' : 'es'} to Teacher feedback. Press Copy complete prompt, then ask the AI for a new draft.`);
  }

  function detailNode(r) {
    const s = scoreOf(ui.kind);
    const wrap = el('div', { id: 'q-detail', class: 'q-detail', role: 'region', 'aria-label': `Details: ${TITLES[ui.kind].name}` });
    wrap.append(el('h3', { text: ui.stage ? 'Problems at this stage' : `${TITLES[ui.kind].name}: what to do` }));
    const st = ui.stage ? r.stages.find((x) => x.id === ui.stage) : null;
    const pool = st ? r.diagnostics.filter((d) => d.stage === st.id) : diagsFor(ui.kind);
    const fixes = st && (st.id === 'engine' || st.id === 'review') ? pool : pool.filter((d) => d.severity !== 'engine-gap' && d.severity !== 'review');
    if (st) wrap.append(el('p', { class: 'q-small' }, el('strong', { text: `How to fix problems from "${st.label}": ` }), document.createTextNode(st.fix)), el('button', { type: 'button', text: 'Show by score instead', onclick: () => { ui.stage = ''; render(); } }));
    wrap.append(el('h4', { text: st ? `Problems from: ${st.label}` : 'Fix first' }));
    if (fixes.length === 0) wrap.append(el('p', { text: 'The computer found nothing to fix. That does not prove it is good; open "Needs a person to check" below.' }));
    else {
      const ul = el('ul', { class: 'q-list' });
      for (const d of (ui.showAll ? fixes : fixes.slice(0, FIRST_FIX))) ul.append(issueNode(d));
      wrap.append(ul);
      if (fixesAsFeedback(r).length > 0) wrap.append(el('button', { type: 'button', id: 'q-to-feedback', text: 'Add these fixes to the prompt feedback', onclick: sendFixesToFeedback }));
      if (fixes.length > FIRST_FIX) wrap.append(el('button', { type: 'button', text: ui.showAll ? 'Show fewer' : `Show all ${fixes.length}`, onclick: () => { ui.showAll = !ui.showAll; render(); } }));
    }
    const open = s.criteria.filter((c) => c.applicability !== 'not-applicable' && c.verification !== 'verified');
    const people = el('details', { class: 'q-extra' }, el('summary', { text: `Needs a person to check (${open.length})` }));
    if (open.length === 0) people.append(el('p', { text: 'Every check has evidence.' }));
    else {
      const ul = el('ul', { class: 'q-list' });
      for (const c of open) {
        ul.append(el('li', { class: 'q-issue' }, el('p', { class: 'q-msg', text: c.label }), el('p', { class: 'q-small', text: c.passCondition || 'A person decides this.' }),
          el('div', { class: 'q-row' }, el('button', { type: 'button', text: 'Review', onclick: () => openForm({ kind: s.kind, criterionId: c.id }) }),
            s.kind === 'CUS' ? el('button', { type: 'button', text: 'Does it help?', onclick: () => openForm({ family: FAMILY_BY_CRITERION[c.id], criterionId: c.id }) }) : null)));
      }
      people.append(ul);
    }
    wrap.append(people);
    if (ui.kind === 'CUS' && r.engineGaps.length) {
      wrap.append(el('h4', { text: 'Engine limits (not your mistake)' }));
      const ul = el('ul', { class: 'q-small' }); for (const g of r.engineGaps) ul.append(el('li', { text: `${g.capability}: ${g.status}. ${g.why}` })); wrap.append(ul);
    }
    if (ui.kind === 'PQS') {
      wrap.append(el('h4', { text: 'A good brief answers' }), el('ul', { class: 'q-small' }, ...['Who is learning?', 'What should they understand?', 'What should move?', 'What can they try?', 'How should we know it worked?'].map((q) => el('li', { text: q }))),
        usesComposer() ? el('button', { type: 'button', text: 'Edit lesson brief', onclick: editComposer }) : el('button', { type: 'button', id: 'q-fill', text: 'Fill empty brief fields from this lesson', onclick: fillBrief }));
    }
    const f = formNode(); if (f) wrap.append(f);
    wrap.append(numbersNode(r, s));
    return wrap;
  }

  function render() {
    const r = ui.report;
    const empty = $('q-empty'); const cards = $('q-cards'); const detail = $('q-detail-host'); const blocking = $('q-blocking');
    root.setAttribute('aria-busy', String(ui.pending));
    root.classList.toggle('q-stale', ui.pending);
    cards.replaceChildren(); detail.replaceChildren(); blocking.hidden = true; blocking.replaceChildren();
    if (!r || r.sourceHash === null) { empty.hidden = false; empty.textContent = ui.pending ? 'Checking your changes…' : getRef() ? 'Quality results are unavailable.' : 'Open a lesson or sample in Create to see its quality checks.'; return; }
    empty.hidden = true;
    if (r.blocking.length) {
      blocking.hidden = false;
      blocking.append(el('strong', { text: '! Serious problem: ' }), el('span', { text: r.blocking.map((b) => `${b.simpleMessage} ${b.detail ?? ''}`).join(' ') }));
    }
    for (const s of r.scores) cards.append(cardNode(s, r.blocking.length > 0));
    detail.append(flowNode(r), weakestNode(r), detailNode(r));

  }

  for (const id of Object.values(BRIEF_FIELDS)) $(id)?.addEventListener('input', () => refresh('prompt'));
  render();
  return { refresh };
}
