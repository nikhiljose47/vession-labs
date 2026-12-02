/**
 * Quality scoring for the local console: three independent scores, never combined.
 *   VQS  lesson quality           (what the learner would actually see and do)
 *   PQS  prompt quality           (how well the authoring instructions enable an accurate lesson)
 *   CUS  use of Vession tools     (relevant, supported capabilities used well; not a count of opcodes)
 *
 * Pure, deterministic, offline. No network, no model call, no clock except the `now` the caller passes.
 * Nothing here is read by the player or written into a .ves file.
 *
 * Honesty rules (docs: quality-upgrade 01-SCORING-CONTRACT):
 *  - A criterion only counts toward a score when its rating is VERIFIED: a deterministic check the rubric
 *    permits, or a person's dated rating bound to the current source/prompt hash.
 *  - A source-only or heuristic rating is an ESTIMATE. It is shown separately as advisory and never
 *    silently becomes a verified score.
 *  - Unknown is never zero and never perfect. Missing input = not assessed.
 *  - Different rubric version or target profile = not comparable.
 */
import { createHash } from 'node:crypto';

export const SCHEMA_VERSION = 1;
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const norm = (text) => String(text ?? '').toLowerCase();

// --- 1. Aggregation (the contract maths) -----------------------------------------------------------------

/**
 * criteria: [{ weight, rating (0..4|null), applicability, verification: 'verified'|'estimate'|'unassessed', estimate? }]
 * A = weights of applicable + undetermined; K = weights of applicable criteria with a verified rating.
 * coverage = K/A; provisional = round(100*sum(w*r/4)/K), rounded only here, after aggregation.
 * A full `value` exists only at 100 % coverage. `advisoryValue` also uses estimates and is never a score.
 */
export function aggregate(criteria) {
  let A = 0; let K = 0; let sumK = 0; let advW = 0; let advSum = 0; let pending = 0;
  for (const c of criteria) {
    if (c.applicability === 'not-applicable') continue;
    A += c.weight;
    const verified = c.applicability === 'applicable' && c.verification === 'verified' && Number.isInteger(c.rating);
    if (verified) { K += c.weight; sumK += c.weight * c.rating / 4; }
    else pending += 1;
    if (c.applicability === 'applicable') {
      const r = verified ? c.rating : Number.isInteger(c.estimate) ? c.estimate : null;
      if (r !== null) { advW += c.weight; advSum += c.weight * r / 4; }
    }
  }
  const advisoryValue = advW > 0 ? Math.round(100 * advSum / advW) : null;
  if (A === 0) return { value: null, provisionalValue: null, advisoryValue: null, coverage: 0, status: 'not-applicable', pending: 0 };
  if (K === 0) return { value: null, provisionalValue: null, advisoryValue, coverage: 0, status: 'not-checked', pending };
  const provisionalValue = Math.round(100 * sumK / K);
  const coverage = Math.round(100 * K / A);
  const complete = K === A && pending === 0;
  return { value: complete ? provisionalValue : null, provisionalValue, advisoryValue, coverage, status: complete ? 'complete' : 'provisional', pending };
}

/** Label for a numeric score from the rubric bands (configurable boundaries). */
export function bandLabel(rubric, value) {
  if (value === null || value === undefined) return null;
  let label = rubric.bands[0].label;
  for (const b of rubric.bands) if (value >= b.min) label = b.label;
  return label;
}

/**
 * Same rubric and equivalent profile only. Delta uses whichever number each side displays
 * (full value, else provisional); coverage delta is always returned beside it.
 */
export function compareReports(before, after, kind) {
  const a = before?.scores?.find((s) => s.kind === kind);
  const b = after?.scores?.find((s) => s.kind === kind);
  if (!a || !b) return { comparable: false, reason: 'One of the two checks has no result for this score.' };
  if (before.rubricVersion !== after.rubricVersion) return { comparable: false, reason: 'The scoring rules changed between these two checks, so the numbers are not comparable.' };
  if ((before.targetProfile?.hash ?? '') !== (after.targetProfile?.hash ?? '')) return { comparable: false, reason: 'The lesson profile changed between these two checks, so the numbers are not comparable.' };
  const va = a.value ?? a.provisionalValue; const vb = b.value ?? b.provisionalValue;
  return { comparable: true, scoreDelta: va === null || vb === null ? null : vb - va, coverageDelta: b.coverage - a.coverage, from: va, to: vb };
}

/** Whether a stored report still describes the current inputs. Stale reports are never shown as current. */
export function reportIsCurrent(report, { sourceHash = null, promptHash = null, rubricVersion, registryHash }) {
  if (!report) return false;
  return report.sourceHash === sourceHash && (report.promptHash ?? null) === promptHash
    && report.rubricVersion === rubricVersion && report.registryHash === registryHash;
}

// --- 2. Source analysis (static inspection, in memory) --------------------------------------------------

function textBox(geom, style) {
  if (!Array.isArray(geom) || typeof geom[0] !== 'number' || typeof geom[1] !== 'number' || typeof geom[2] !== 'string') return null;
  const px = Array.isArray(style?.fontSize) && typeof style.fontSize[1] === 'number' ? style.fontSize[1] : 24;
  const w = geom[2].length * px * 0.55; const h = px * 1.2;
  return { x0: geom[0] - w / 2, x1: geom[0] + w / 2, y0: geom[1] - h / 2, y1: geom[1] + h / 2 };
}
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function ringCrossed(box, c) {
  const nx = clamp(c.cx, box.x0, box.x1); const ny = clamp(c.cy, box.y0, box.y1);
  const min = Math.hypot(nx - c.cx, ny - c.cy);
  const max = Math.max(...[[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]].map(([x, y]) => Math.hypot(x - c.cx, y - c.cy)));
  return min <= c.r - 2 && c.r + 2 <= max;
}
const fmtTime = (tick) => `${String(Math.floor(tick / 600)).padStart(2, '0')}:${String(Math.floor((tick % 600) / 10)).padStart(2, '0')}`;
export { fmtTime };

/** Facts read from the lesson source. Unreadable shapes yield empty facts, never a throw. */
export function analyzeSource(source) {
  const facts = {
    sceneCount: 0, totalTicks: 0, ops: {}, kinds: {}, questions: 0, questionsMissingFeedback: 0,
    interactions: [], narrationCues: 0, assets: 0, assetBytes: 0, imagesMissingAlt: 0, scenesMissingTitle: [],
    findings: [], objectives: [], assetReuse: 0,
  };
  if (source === null || typeof source !== 'object' || !Array.isArray(source.scenes)) return facts;
  const byId = new Map(source.scenes.filter((s) => s && typeof s.id === 'string').map((s) => [s.id, s]));
  const order = Array.isArray(source.main) ? source.main.filter((id) => byId.has(id)) : [...byId.keys()];
  facts.objectives = Array.isArray(source.metadata?.objectives) ? source.metadata.objectives.filter((o) => typeof o === 'string') : [];
  facts.questions = Array.isArray(source.questions) ? source.questions.length : 0;
  for (const q of Array.isArray(source.questions) ? source.questions : []) if (!q || typeof q.explanation !== 'string' || q.explanation.trim() === '') facts.questionsMissingFeedback += 1;
  facts.narrationCues = Array.isArray(source.narration) ? source.narration.length : 0;
  if (Array.isArray(source.assets)) {
    facts.assets = source.assets.length;
    for (const a of source.assets) {
      if (typeof a?.sizeBytes === 'number') facts.assetBytes += a.sizeBytes;
      if (a?.kind === 1 && (typeof a.alt !== 'string' || a.alt.trim() === '')) facts.imagesMissingAlt += 1;
    }
  }
  let offset = 0; const assetUse = new Map();
  for (const id of order) {
    const scene = byId.get(id);
    const [w, h] = Array.isArray(scene.view) && scene.view.length === 2 ? scene.view : [600, 360];
    const dur = Number.isInteger(scene.durationTicks) ? scene.durationTicks : 0;
    facts.sceneCount += 1;
    if (typeof scene.title !== 'string' || scene.title.trim() === '') facts.scenesMissingTitle.push(id);
    const events = Array.isArray(scene.events) ? scene.events : [];
    const texts = new Map(); const rings = new Map(); let lastTick = 0;
    for (const e of events) {
      if (e === null || typeof e !== 'object') continue;
      const tick = Number.isInteger(e.tick) ? e.tick : 0;
      const where = { sceneId: id, tick, globalTick: offset + tick };
      if (typeof e.op === 'string') {
        facts.ops[e.op] = (facts.ops[e.op] ?? 0) + 1;
        if (e.op === 'ADD' || e.op === 'SET_VISIBLE' || e.op === 'ANIMATE' || e.op === 'INTERACT') lastTick = Math.max(lastTick, tick);
      }
      if (e.op === 'ADD' && typeof e.kind === 'string') {
        facts.kinds[e.kind] = (facts.kinds[e.kind] ?? 0) + 1;
        if (typeof e.asset === 'string') assetUse.set(e.asset, (assetUse.get(e.asset) ?? 0) + 1);
        if (e.kind === 'circle' && Array.isArray(e.geom) && e.geom.length >= 3 && e.geom.slice(0, 3).every((n) => typeof n === 'number') && !(e.style && e.style.fill)) {
          rings.set(e.id, { cx: e.geom[0], cy: e.geom[1], r: e.geom[2] });
        }
        if (e.kind === 'diagramText') {
          const box = textBox(e.geom, e.style);
          if (box) {
            if (box.x0 < 0 || box.y0 < 0 || box.x1 > w || box.y1 > h) {
              facts.findings.push({ type: 'out-of-view', ...where, objectIds: [e.id], text: e.geom[2] });
            }
            for (const [otherId, other] of texts) {
              if (overlaps(box, other)) facts.findings.push({ type: 'text-overlap', ...where, objectIds: [e.id, otherId], text: e.geom[2] });
            }
            for (const [ringId, ring] of rings) {
              if (ringCrossed(box, ring)) facts.findings.push({ type: 'label-on-outline', ...where, objectIds: [e.id, ringId], text: e.geom[2] });
            }
            texts.set(e.id, box);
          }
        }
      }
      if ((e.op === 'DELETE' || (e.op === 'SET_VISIBLE' && e.visible === false)) && typeof e.id === 'string') { texts.delete(e.id); rings.delete(e.id); }
      if (e.op === 'CLEAR') { texts.clear(); rings.clear(); }
      if (e.op === 'INTERACT') {
        facts.interactions.push({ ...where, mode: e.mode, objectIds: typeof e.object === 'string' ? [e.object] : [],
          hasFeedback: typeof e.success === 'string' && e.success !== '' && typeof e.retry === 'string' && e.retry !== '' });
      }
    }
    if (dur - lastTick >= 300 && events.length > 0 && dur >= 300) facts.findings.push({ type: 'idle-tail', sceneId: id, tick: lastTick, globalTick: offset + lastTick, objectIds: [], idleTicks: dur - lastTick });
    offset += dur;
  }
  facts.totalTicks = offset;
  for (const n of assetUse.values()) if (n > 1) facts.assetReuse += 1;
  return facts;
}

// --- 3. Criteria builders ----------------------------------------------------------------------------------

const unassessed = (def, extra = {}) => ({
  id: def.id, label: def.label, weight: def.weight, rating: null, estimate: null, applicability: 'applicable', applicabilityReason: '',
  evidenceIds: [], reason: 'Not checked yet.', verification: 'unassessed', origin: 'none', passCondition: def.passCondition ?? '', ...extra,
});

/** Apply a person's rating or N/A decision bound to the current hash; collect ones that no longer match. */
function applyHuman(criterion, ratings, hash, stale) {
  const mine = ratings.filter((r) => r.criterionId === criterion.id);
  const current = mine.filter((r) => r.boundHash === hash).at(-1);
  for (const r of mine) if (r.boundHash !== hash) stale.push({ criterionId: criterion.id, reviewer: r.reviewer, at: r.at, rating: r.rating ?? null, note: r.note, reason: 'The lesson or prompt changed after this was recorded, so it was not counted.' });
  if (!current) return criterion;
  const ev = `human:${current.id ?? current.at}`;
  if (current.notApplicable === true) {
    return { ...criterion, applicability: 'not-applicable', applicabilityReason: `${current.reviewer || 'A reviewer'}: ${current.note}`, rating: null, evidenceIds: [...criterion.evidenceIds, ev], origin: 'human-review', verification: 'verified' };
  }
  return { ...criterion, rating: current.rating, applicability: 'applicable', verification: 'verified', origin: 'human-review', evidenceIds: [...criterion.evidenceIds, ev],
    reason: `Reviewed by ${current.reviewer || 'a person'} on ${String(current.at).slice(0, 10)}: ${current.note}`, blocking: current.blocking === true, humanRating: current };
}

function evidence(list, id, kind, observation, extra = {}) {
  list.push({ id, kind, observation, ...extra });
  return id;
}

// ---- VQS ----
function buildVqs(def, ctx) {
  const { facts, ratings, sourceHash, evidenceList, diagnostics, stale } = ctx;
  const out = [];
  for (const d of def.criteria) {
    let c = unassessed(d);
    const diag = (id, p) => diagnostics.push({ id: `${d.id}.${id}`, criterionId: d.id, kind: 'VQS', verification: 'estimate', objectIds: [], ...p });
    if (d.id === 'vqs.correctness') {
      c.reason = 'A person must check the facts, numbers and geometry. Passing validation does not prove the lesson is correct.';
      diag('review', { severity: 'review', simpleMessage: 'Nobody has checked that the teaching is correct yet.', why: 'A lesson can compile perfectly and still teach something wrong.',
        hint: 'Watch the lesson and check each number, label and shape. Then record what you found.', action: { type: 'rate', criterionId: d.id }, evidenceIds: [], verification: 'unassessed', impact: d.weight });
    } else if (d.id === 'vqs.clarity') {
      const reasons = []; let est = 3;
      if (facts.scenesMissingTitle.length) { est -= 1; reasons.push(`${facts.scenesMissingTitle.length} scene(s) have no title`); }
      const idle = facts.findings.filter((f) => f.type === 'idle-tail');
      if (idle.length) { est -= 1; reasons.push(`${idle.length} scene(s) end with a long still pause`); }
      if (facts.objectives.length === 0) { est -= 1; reasons.push('the lesson lists no learning objectives'); }
      c.estimate = clamp(est, 0, 4);
      c.reason = reasons.length ? `Source-only estimate: ${reasons.join('; ')}. A person still needs to check the order of ideas.` : 'Source-only estimate: titles, objectives and pacing look reasonable. A person still needs to check the order of ideas.';
      c.evidenceIds.push(evidence(evidenceList, 'ev:vqs.clarity.source', 'static inspection', c.reason, { sourceHash }));
      for (const f of idle) diag(`idle.${f.sceneId}`, { severity: 'suggestion', sceneId: f.sceneId, tick: f.globalTick, simpleMessage: `At ${fmtTime(f.globalTick)} the picture stays still for about ${Math.round(f.idleTicks / 10)} seconds.`, why: 'Long still pauses can lose attention unless narration is speaking.', hint: 'Shorten the scene, or add a step (a highlight or a reveal) while the narration continues.', action: { type: 'seek', sceneId: f.sceneId, tick: f.globalTick }, evidenceIds: [c.evidenceIds[0]], impact: d.weight });
      for (const id of facts.scenesMissingTitle) diag(`title.${id}`, { severity: 'suggestion', sceneId: id, simpleMessage: `The scene "${id}" has no title.`, why: 'Titles help learners and reviewers find their place.', hint: `Add a "title" to the scene "${id}" in the lesson file.`, action: { type: 'open-source', sceneId: id }, evidenceIds: [c.evidenceIds[0]], impact: d.weight });
    } else if (d.id === 'vqs.readability') {
      const f = facts.findings.filter((x) => x.type !== 'idle-tail');
      c.estimate = f.length === 0 ? 3 : f.length <= 2 ? 2 : 1;
      c.reason = f.length ? `Source-only estimate: ${f.length} possible layout problem(s) found by estimating text size from the source. Real pictures have not been checked.` : 'Source-only estimate: no text collisions or off-screen text were found in the source. Real pictures have not been checked.';
      const ev = evidence(evidenceList, 'ev:vqs.readability.source', 'static inspection', c.reason, { sourceHash, metric: { findings: f.length } });
      c.evidenceIds.push(ev);
      for (const x of f) {
        const msg = x.type === 'text-overlap' ? `At ${fmtTime(x.globalTick)}, the word "${x.text}" may overlap another label.`
          : x.type === 'out-of-view' ? `At ${fmtTime(x.globalTick)}, the word "${x.text}" may be cut off at the edge of the picture.`
            : `At ${fmtTime(x.globalTick)}, the word "${x.text}" may sit on the circle's outline.`;
        const hint = x.type === 'out-of-view' ? `Move "${x.objectIds[0]}" inwards, or shorten its text.` : `Move "${x.objectIds[0]}" a little away from ${x.type === 'label-on-outline' ? 'the outline' : `"${x.objectIds[1]}"`}. If the overlap is intended, mark this reviewed.`;
        diag(`${x.type}.${x.sceneId}.${x.tick}.${x.objectIds[0]}`, { severity: 'suggestion', sceneId: x.sceneId, tick: x.globalTick, objectIds: x.objectIds, simpleMessage: msg, why: 'Estimated from text length and position in the source, not measured from a real picture, so it may be a false alarm.', hint, action: { type: 'seek', sceneId: x.sceneId, tick: x.globalTick, objectIds: x.objectIds }, evidenceIds: [ev], impact: d.weight });
      }
    } else if (d.id === 'vqs.motion') {
      const moving = ['ANIMATE', 'ANIMATE_REPEAT', 'MORPH', 'PATH_FOLLOW', 'EMIT', 'SIM_START'].filter((o) => facts.ops[o]);
      if (moving.length) { c.estimate = 2; c.applicability = 'applicable'; c.reason = `Source-only estimate: the lesson uses ${moving.join(', ')}. Whether the movement helps learning has to be watched in the player.`; c.evidenceIds.push(evidence(evidenceList, 'ev:vqs.motion.source', 'static inspection', c.reason, { sourceHash })); }
      else { c.applicability = 'undetermined'; c.reason = 'No moving content was found. A person must decide whether the objective needs movement.'; }
    } else if (d.id === 'vqs.interaction') {
      const n = facts.interactions.length;
      if (n + facts.questions > 0) {
        const bad = facts.interactions.filter((i) => !i.hasFeedback);
        c.estimate = bad.length === 0 ? 2 : 1; c.applicability = 'applicable';
        c.reason = `Source-only estimate: ${n} interaction(s) and ${facts.questions} question(s) found${bad.length ? `; ${bad.length} interaction(s) lack a success or retry message` : ''}. They have not been tried with a pointer or keyboard.`;
        c.evidenceIds.push(evidence(evidenceList, 'ev:vqs.interaction.source', 'static inspection', c.reason, { sourceHash }));
        for (const i of bad) diag(`feedback.${i.sceneId}.${i.tick}`, { severity: 'suggestion', sceneId: i.sceneId, tick: i.globalTick, objectIds: i.objectIds, simpleMessage: `The activity at ${fmtTime(i.globalTick)} does not say what happened after the learner tries.`, why: 'Learners need an immediate answer in words, not only a colour.', hint: 'Add a short "success" and "retry" message to this INTERACT step.', action: { type: 'seek', sceneId: i.sceneId, tick: i.globalTick, objectIds: i.objectIds }, evidenceIds: [c.evidenceIds[0]], impact: d.weight });
      } else { c.applicability = 'undetermined'; c.reason = 'No learner activity or question was found. A person must decide whether the objective needs one; a missing required interaction counts as 0, not N/A.'; }
    } else if (d.id === 'vqs.access') {
      const probs = facts.imagesMissingAlt;
      c.estimate = probs ? 1 : 2;
      c.reason = probs ? `Source-only estimate: ${probs} image(s) have no description (alt text). Text size, contrast and small screens have not been checked.` : 'Source-only estimate: no missing image descriptions. Text size, contrast and small screens have not been checked.';
      const ev = evidence(evidenceList, 'ev:vqs.access.source', 'static inspection', c.reason, { sourceHash });
      c.evidenceIds.push(ev);
      if (probs) diag('alt', { severity: 'suggestion', simpleMessage: `${probs} image(s) have no description for screen readers.`, why: 'Learners who cannot see an image need words that stand in for it.', hint: 'Add an "alt" description to each image in "assets".', action: { type: 'open-source' }, evidenceIds: [ev], impact: d.weight });
    }
    out.push(applyHuman(c, ratings, sourceHash, stale));
  }
  return out;
}

// ---- PQS ----
const field = (b, k) => String(b?.[k] ?? '').trim();
const lineCount = (t) => String(t ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).length;

function buildPqs(def, ctx) {
  const { brief, promptText, registry, rubric, ratings, promptHash, evidenceList, diagnostics, stale } = ctx;
  const provided = promptText && promptText.length > 0 && brief && ['chapter', 'grade', 'objectives', 'title', 'feedback', 'plan'].some((k) => field(brief, k) !== '');
  const max = def.staticMaxRating ?? 3;
  const out = [];
  const has = (needle) => typeof promptText === 'string' && promptText.includes(needle);
  const userText = norm(`${field(brief, 'objectives')} ${field(brief, 'plan')} ${field(brief, 'feedback')} ${field(brief, 'title')}`);
  for (const d of def.criteria) {
    let c = unassessed(d, { applicabilityReason: '' });
    const diag = (id, p) => diagnostics.push({ id: `${d.id}.${id}`, criterionId: d.id, kind: 'PQS', verification: 'verified', objectIds: [], ...p });
    if (!provided) { c.reason = 'Write a short brief (class, objectives or chapter text) to check the prompt. A missing prompt is not scored as zero.'; out.push(applyHuman(c, ratings, promptHash, stale)); continue; }
    const checks = [];
    const add = (label, ok, origin) => checks.push({ label, ok, origin: ok ? origin : 'missing' });
    let handled = true;
    if (d.id === 'pqs.goals') {
      add('class or level', field(brief, 'grade') !== '', 'user');
      add('learning objectives', lineCount(brief.objectives) >= 1, 'user');
      add('source text or reference', field(brief, 'chapter').length >= 100, 'user');
      add('title or scope', field(brief, 'title') !== '' || /prerequisite|already know|before this|assume/.test(userText), 'user');
    } else if (d.id === 'pqs.sequence') {
      add('length given', Number.isFinite(Number(brief.minutes)) && Number(brief.minutes) >= 1, field(brief, 'minutes') !== '' ? 'user' : 'inherited');
      add('default teaching order supplied by the template', has('Default sequence'), 'inherited');
      add('more than one objective to stage', lineCount(brief.objectives) >= 2, 'user');
      add('questions and feedback expected by the template', has('Include questions'), 'inherited');
    } else if (d.id === 'pqs.visual') {
      add('white and black drawing defaults from the template', has('## Visual requirements'), 'inherited');
      add('readable labels and layout rules from the template', has('Visual requirements') && /label/i.test(promptText ?? ''), 'inherited');
      add('your own visual direction', /diagram|label|colou?r|layout|picture|draw|side view|graph/.test(userText), 'user');
    } else if (d.id === 'pqs.compat') {
      add('list of supported tools included', has('IMPLEMENTED'), 'inherited');
      add('authoring format included', has('## Authoring contract'), 'inherited');
      const asks = [];
      for (const u of rubric.unsupportedRequests) if (new RegExp(u.pattern, 'i').test(userText)) asks.push(u);
      add('no request for a tool Vession lacks', asks.length === 0, 'user');
      const m = Number(brief.minutes); const nObj = lineCount(brief.objectives);
      const conflict = (Number.isFinite(m) && m > 15) || (Number.isFinite(m) && m >= 1 && nObj > m * 3);
      add('length and number of objectives agree', !conflict, 'user');
      for (const u of asks) {
        const gap = registry.gaps?.find((g) => g.capability === u.capability);
        diag(`unsupported.${u.capability}`, { severity: 'warning', simpleMessage: `The brief seems to ask for "${u.capability}", which this engine cannot do yet.`, why: gap ? `${gap.status}: ${gap.why}` : 'Not listed as implemented.', hint: 'Ask for a simpler alternative that Vession can show, for example a question with choices.', action: { type: 'focus-field', field: 'canon-objectives' }, evidenceIds: [], impact: d.weight, engineGap: true });
      }
      if (conflict) diag('conflict', { severity: 'warning', simpleMessage: 'The length and the number of objectives do not fit together.', why: Number(brief.minutes) > 15 ? 'A lesson can be at most 15 minutes.' : 'Too many objectives for the time given leaves no room to explain each one.', hint: 'Shorten the list of objectives or make the lesson longer (up to 15 minutes).', action: { type: 'focus-field', field: 'canon-minutes' }, evidenceIds: [], impact: d.weight });
    } else if (d.id === 'pqs.output') {
      add('output format described', has('## Authoring contract') || has('native source'), 'inherited');
      add('worked example included', has('## Example native source'), 'inherited');
      add('self-check and gap reporting asked for', has('capabilityGaps') || has('Verify every'), 'inherited');
      add('feedback to apply is stated or none needed', true, 'user');
    } else if (d.id === 'pqs.motion') {
      handled = false;
      const concrete = /drag|slider|move|rotate|animate|grow|change|compare|try|explore|vary|slide|flow|orbit/.test(userText);
      c.estimate = concrete ? 3 : has('Prefer motion that explains') ? 2 : 1;
      c.verification = 'estimate';
      c.reason = concrete ? 'Estimate: the brief names something to move or try. Whether it is concrete enough needs a person.' : 'Estimate: only the template’s general guidance about motion applies. Say what should move and what the learner can try.';
      c.evidenceIds.push(evidence(evidenceList, 'ev:pqs.motion.text', 'static inspection', c.reason, { promptHash }));
      if (!concrete) diag('concrete', { severity: 'suggestion', verification: 'estimate', simpleMessage: 'The brief does not say what should move or what the learner can try.', why: '“Make it interactive” is vague. A concrete behaviour is easier to author correctly.', hint: 'Try: “What should move? What can the learner drag or change? What should happen when they do?”', action: { type: 'focus-field', field: 'canon-objectives' }, evidenceIds: [c.evidenceIds[0]], impact: d.weight });
    }
    if (handled) {
      const okCount = checks.filter((x) => x.ok).length;
      c.rating = Math.min(max, Math.round(okCount / checks.length * 4));
      if (checks.length > 0 && okCount === checks.length) c.rating = max;
      c.verification = d.verifiableBy.includes('static') ? 'verified' : 'estimate';
      if (c.verification === 'estimate') { c.estimate = c.rating; c.rating = null; }
      c.origin = 'static-check';
      c.checks = checks;
      c.reason = checks.map((x) => `${x.ok ? 'Yes' : 'Missing'}: ${x.label}${x.ok ? ` (${x.origin === 'inherited' ? 'comes from the template' : 'from your brief'})` : ''}`).join('. ') + '.';
      const ev = evidence(evidenceList, `ev:${d.id}.text`, 'static inspection', c.reason, { promptHash });
      c.evidenceIds.push(ev);
      for (const x of checks.filter((k) => !k.ok && k.origin === 'missing')) {
        if (d.id === 'pqs.compat') continue;
        const target = d.id === 'pqs.goals' ? (x.label.startsWith('class') ? 'canon-grade' : x.label.startsWith('source') ? 'canon-chapter' : 'canon-objectives') : 'canon-objectives';
        diag(`missing.${x.label.replace(/\W+/g, '-').slice(0, 40)}`, { severity: 'suggestion', simpleMessage: `The brief is missing: ${x.label}.`, why: 'The AI fills gaps with guesses; supplying this removes the guess.', hint: PQS_HINTS[d.id] ?? 'Add it to the brief.', action: { type: 'focus-field', field: target }, evidenceIds: [ev], impact: d.weight });
      }
    }
    out.push(applyHuman(c, ratings, promptHash, stale));
  }
  return out;
}
const PQS_HINTS = {
  'pqs.goals': 'Answer: “Who is learning?” and “What should they understand?” in a line or two.',
  'pqs.sequence': 'Say how long the lesson is and what practice or questions should come at the end.',
  'pqs.visual': 'Describe what the picture should show, for example “a side view with labelled parts”.',
  'pqs.output': 'Keep the template’s output section so the reply can be checked automatically.',
};

// ---- CUS ----
function buildCus(def, ctx) {
  const { facts, source, brief, registry, profile, ratings, sourceHash, evidenceList, diagnostics, stale, rubric } = ctx;
  const supported = new Set(registry.authoringOps ?? []);
  const signalText = norm([...(facts.objectives ?? []), field(brief, 'objectives'), source?.metadata?.title ?? ''].join(' '));
  const out = []; const gaps = []; const counts = { relevant: 0, usedInSource: 0, verified: 0, missing: 0, irrelevant: 0, unsupported: 0, unknown: 0 };
  const hasUnsupported = [];
  for (const op of Object.keys(facts.ops)) if (!supported.has(op) && supported.size > 0) hasUnsupported.push(op);
  for (const d of def.criteria) {
    let c = unassessed(d, { family: d.family });
    const diag = (id, p) => diagnostics.push({ id: `${d.id}.${id}`, criterionId: d.id, kind: 'CUS', verification: 'estimate', objectIds: [], ...p });
    const decided = profile.families?.[d.family];
    let relevance; let why;
    if (decided && (decided.relevance === 'relevant' || decided.relevance === 'irrelevant') && decided.reason) { relevance = decided.relevance; why = `Profile (revision ${profile.revision}): ${decided.reason}`; }
    else if (d.family === 'visual') { relevance = 'relevant'; why = 'Every lesson draws something.'; }
    else if (def.relevanceSignals?.[d.family] && new RegExp(def.relevanceSignals[d.family], 'i').test(signalText)) { relevance = 'relevant'; why = 'The objectives mention something this family helps with.'; }
    else { relevance = 'undetermined'; why = 'Nothing in the objectives settles whether this helps. A person can decide.'; }
    const opsUsed = (d.ops ?? []).filter((o) => facts.ops[o]);
    const kindsUsed = (d.kinds ?? []).filter((k) => facts.kinds[k]);
    const used = opsUsed.length > 0 || kindsUsed.length > 0 || (d.family === 'reuse' && facts.assetReuse > 0);
    c.relevance = relevance; c.used = used; c.opsUsed = opsUsed;
    if (relevance === 'irrelevant') { c.applicability = 'not-applicable'; c.applicabilityReason = why; counts.irrelevant += 1; }
    else {
      c.applicability = relevance === 'relevant' ? 'applicable' : 'undetermined'; c.applicabilityReason = why;
      if (relevance === 'undetermined') counts.unknown += 1;
      if (relevance === 'relevant') counts.relevant += 1;
      const ev = evidence(evidenceList, `ev:${d.id}.source`, 'static inspection', used ? `Source uses ${[...opsUsed, ...kindsUsed].join(', ')}.` : 'Source does not use any tool in this family.', { sourceHash });
      c.evidenceIds.push(ev);
      if (used) {
        c.estimate = relevance === 'relevant' ? 2 : null;
        c.reason = `Used in the lesson source (${[...opsUsed, ...kindsUsed].join(', ')}). Source-only: nobody has shown it works as intended in the player.`;
        if (relevance === 'relevant') counts.usedInSource += 1;
      } else {
        c.estimate = relevance === 'relevant' ? 0 : null;
        c.reason = relevance === 'relevant' ? 'Relevant here, but the lesson does not use any tool in this family.' : 'Not used. Whether it would help is not decided yet.';
        if (relevance === 'relevant') {
          counts.missing += 1;
          diag(`unused`, { severity: 'suggestion', simpleMessage: `${d.label} could help this lesson, but is not used.`, why: why, hint: CUS_HINTS[d.family] ?? 'Consider whether it advances an objective; skip it otherwise.', action: { type: 'open-source' }, evidenceIds: [ev], impact: d.weight });
        }
      }
    }
    const rated = applyHuman(c, ratings, sourceHash, stale);
    if (rated.humanRating && rated.applicability === 'applicable') counts.verified += 1;
    out.push(rated);
  }
  for (const op of hasUnsupported) gaps.push({ capability: op, status: 'UNSUPPORTED', why: `The lesson uses ${op}, which is not in the engine's list of authoring operations.`, source: 'lesson' });
  for (const i of facts.interactions) {
    const status = registry.interactionModes?.[String(i.mode)];
    if (status && status !== 'IMPLEMENTED') gaps.push({ capability: `INTERACT mode ${i.mode}`, status, why: 'This interaction mode is not marked as implemented in the engine.', source: 'lesson', sceneId: i.sceneId, tick: i.globalTick });
  }
  if (facts.ops.ANCHOR && (facts.ops.ANIMATE || facts.ops.PATH_FOLLOW)) {
    gaps.push({ capability: 'Anchored lines following a moving object', status: 'KNOWN LIMIT', why: 'The authoring reference (section 8b) says an anchored line does not follow an object that is animated or path-followed. Documented, not re-checked in a browser.', source: 'lesson' });
  }
  const signal = norm(`${signalText} ${norm(field(brief, 'feedback'))}`);
  for (const u of rubric.unsupportedRequests) {
    if (!new RegExp(u.pattern, 'i').test(signal)) continue;
    const g = registry.gaps?.find((x) => x.capability === u.capability);
    if (g && g.status !== 'IMPLEMENTED') gaps.push({ capability: g.capability, status: g.status, why: g.why, source: 'objectives' });
  }
  for (const g of gaps) diagnostics.push({ id: `cus.gap.${g.capability}`, criterionId: 'cus.gap', kind: 'CUS', severity: 'engine-gap', simpleMessage: `This tool is not ready in the engine: ${g.capability}.`, why: g.why, hint: 'This is an engine limit, not a mistake in your lesson. Use the simpler alternative and the gap is recorded.', action: g.sceneId ? { type: 'seek', sceneId: g.sceneId, tick: g.tick } : { type: 'none' }, evidenceIds: [], verification: 'verified', objectIds: [], impact: 0, engineGap: true });
  return { criteria: out, gaps, counts };
}
const CUS_HINTS = {
  visual: 'Add a labelled diagram of the main idea.',
  motion: 'Show the change instead of describing it: reveal the drawing step by step, or animate the value that changes.',
  connected: 'Attach labels to the object they name (ANCHOR) so they move together, or bind a number to a simulation if values change.',
  interaction: 'Let the learner try one thing that matters to the objective (drag a point, choose an answer) and tell them what happened.',
  focus: 'Highlight or zoom to the part being explained, then return.',
  reuse: 'Reuse shared objects instead of copying them, if the lesson repeats a shape.',
};

// --- 4. The report -----------------------------------------------------------------------------------------

const SEV_ORDER = { blocking: 0, warning: 1, review: 2, suggestion: 3, 'engine-gap': 4 };

/**
 * Build the whole quality report for one lesson revision.
 * input: { source (parsed lesson or null), sourceText, compile ({ok,errors[],canonicalBytes,gzipBytes}|null),
 *   brief, promptText, registry ({authoringOps, interactionModes, gaps, hash, engineVersion}), rubric,
 *   ratings[], profile ({revision, families}), now }
 */
export function buildReport(input) {
  const { source = null, sourceText = '', compile: comp = null, brief = null, promptText = '', registry, rubric, ratings = [], profile = { revision: 0, families: {} }, now } = input;
  const sourceHash = sourceText ? sha256(sourceText) : null;
  const promptHash = promptText ? sha256(promptText) : null;
  const facts = analyzeSource(source);
  const evidenceList = []; const diagnostics = []; const stale = [];
  const base = { facts, source, brief, promptText, registry, rubric, profile, sourceHash, promptHash, evidenceList, diagnostics, stale };
  const rate = (kind) => ratings.filter((r) => r.kind === kind);
  const hasSource = source !== null && sourceHash !== null;

  const blocking = [];
  if (comp && comp.ok === false) {
    const first = (comp.errors ?? [])[0];
    blocking.push({ id: 'block.invalid', simpleMessage: 'This lesson file has an error, so it cannot play yet.', detail: first ? `${first.path || '(file)'}: ${first.message}` : 'The compiler rejected the file.', action: { type: 'open-source' } });
    evidence(evidenceList, 'ev:compile', 'validator', blocking[0].detail, { sourceHash });
  }

  const vqsCriteria = hasSource ? buildVqs(rubric.scores.VQS, { ...base, ratings: rate('VQS') }) : rubric.scores.VQS.criteria.map((d) => unassessed(d, { reason: 'Choose a lesson to check its quality.' }));
  const pqsCriteria = buildPqs(rubric.scores.PQS, { ...base, ratings: rate('PQS') });
  const cus = hasSource ? buildCus(rubric.scores.CUS, { ...base, ratings: rate('CUS') }) : { criteria: rubric.scores.CUS.criteria.map((d) => unassessed(d, { reason: 'Choose a lesson to check its tools.' })), gaps: [], counts: {} };
  // Ratings are bound to a hash; PQS ratings bind to the prompt, the others to the source (a prompt edit never invalidates render evidence).
  for (const c of vqsCriteria) if (c.blocking) blocking.push({ id: `block.${c.id}`, simpleMessage: `A reviewer found a serious problem: ${c.label}.`, detail: c.reason, action: { type: 'rate', criterionId: c.id } });

  const mk = (kind, criteria) => {
    const agg = aggregate(criteria);
    const def = rubric.scores[kind];
    return { kind, name: def.name, improveLabel: def.improve, ...agg, band: bandLabel(rubric, agg.value ?? agg.provisionalValue), criteria };
  };
  const scores = [mk('VQS', vqsCriteria), mk('PQS', pqsCriteria), mk('CUS', cus.criteria)];

  annotate(scores, diagnostics);
  const verifiedAny = (list) => list.some((c) => c.verification === 'verified');
  const sizes = comp?.canonicalBytes ? { vesBytes: comp.canonicalBytes, gzipBytes: comp.gzipBytes ?? null, targetBytes: rubric.thresholds.payloadTargetBytes, overTarget: (comp.gzipBytes ?? 0) > rubric.thresholds.payloadTargetBytes } : null;
  diagnostics.sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9) || (b.impact ?? 0) - (a.impact ?? 0) || (a.tick ?? 1e9) - (b.tick ?? 1e9) || (a.id < b.id ? -1 : 1));

  return {
    schemaVersion: SCHEMA_VERSION, rubricVersion: rubric.rubricVersion, lessonId: source?.metadata?.lessonId ?? null,
    sourceHash, promptHash, engineVersion: registry.engineVersion ?? 'unknown', registryHash: registry.hash, generatedAt: now,
    targetProfile: { id: 'default', revision: profile.revision, hash: sha256(JSON.stringify([rubric.rubricVersion, profile.families ?? {}])).slice(0, 16), families: profile.families ?? {} },
    scores, diagnostics, stages: stageSummary(scores, diagnostics), weakest: weakestParts(scores, diagnostics), evidence: evidenceList, blocking, ready: blocking.length === 0 && scores.every((s) => s.status === 'complete'),
    staleRatings: stale, engineGaps: cus.gaps, cusCounts: cus.counts,
    indicators: {
      instructionSize: sizes, assets: { count: facts.assets, bytes: facts.assetBytes, note: 'Counted separately from lesson instructions.' },
      narrationCues: facts.narrationCues,
      previewStatus: 'NOT RUN: no real-player preview evidence is attached to this check.',
      evidenceCoverage: { staticInspection: hasSource, realPlayerFrames: false, interactionProbes: false, humanReview: verifiedAny(vqsCriteria.concat(cus.criteria, pqsCriteria).filter((c) => c.origin === 'human-review')) },
      scenes: facts.sceneCount, totalSeconds: Math.round(facts.totalTicks / 10),
    },
  };
}

// --- 5. Where the points are lost, and at which workflow stage -------------------------------------------

/** The workflow, in the order work flows. A problem is fixed at the stage it comes from. */
export const STAGES = Object.freeze([
  { id: 'brief', label: 'Your brief', fix: 'Edit the brief (grade, objectives, length) in the box above.' },
  { id: 'lesson', label: 'Lesson file', fix: 'Edit the lesson JSON (or ask the AI to), then press Recheck.' },
  { id: 'engine', label: 'Engine', fix: 'An engine limit. Use the simpler alternative; this needs an engine change, not a lesson change.' },
  { id: 'review', label: 'Needs a person', fix: 'Watch the lesson in the player and record your review.' },
]);
const STAGE_OF_KIND = { PQS: 'brief', VQS: 'lesson', CUS: 'lesson' };
const diagStage = (d) => (d.severity === 'engine-gap' ? 'engine' : d.severity === 'review' || d.verification === 'unassessed' ? 'review' : STAGE_OF_KIND[d.kind] ?? 'lesson');

/**
 * Split each score's weight pool into earned / lost / not checked (as points of 100) and tag every
 * criterion and problem with the stage it comes from. A rating or an estimate gives earned and lost;
 * a criterion with neither is "not checked", never lost. Mutates the freshly built score objects.
 */
function annotate(scores, diagnostics) {
  for (const s of scores) {
    const A = s.criteria.reduce((n, c) => n + (c.applicability === 'not-applicable' ? 0 : c.weight), 0);
    let earned = 0; let lost = 0;
    for (const c of s.criteria) {
      c.stage = STAGE_OF_KIND[s.kind];
      c.earned = 0; c.lost = 0; c.unchecked = 0;
      if (A === 0 || c.applicability === 'not-applicable') continue;
      const r = c.verification === 'verified' && Number.isInteger(c.rating) ? c.rating : Number.isInteger(c.estimate) ? c.estimate : null;
      if (r === null) { c.unchecked = c.weight / A * 100; continue; }
      c.earned = c.weight * r / 4 / A * 100; c.lost = c.weight * (4 - r) / 4 / A * 100;
      earned += c.earned; lost += c.lost;
    }
    const e = Math.round(earned); const l = Math.min(100 - e, Math.round(lost));
    s.parts = A === 0 ? { earned: 0, lost: 0, unchecked: 0 } : { earned: e, lost: l, unchecked: 100 - e - l };
  }
  for (const d of diagnostics) d.stage = diagStage(d);
}

function stageSummary(scores, diagnostics) {
  return STAGES.map((st) => ({
    id: st.id, label: st.label, fix: st.fix,
    issues: diagnostics.filter((d) => d.stage === st.id).length,
    pointsLost: Math.round(scores.flatMap((s) => s.criteria).filter((c) => c.stage === st.id).reduce((n, c) => n + c.lost, 0)),
    checksUnchecked: st.id === 'review' ? scores.flatMap((s) => s.criteria).filter((c) => c.unchecked > 0).length : 0,
  }));
}

/** The criteria losing the most points, each with the first problem that explains it. */
function weakestParts(scores, diagnostics) {
  return scores.flatMap((s) => s.criteria.map((c) => ({ c, s })))
    .filter(({ c }) => c.lost >= 0.5)
    .sort((a, b) => b.c.lost - a.c.lost || (a.c.id < b.c.id ? -1 : 1))
    .slice(0, 5)
    .map(({ c, s }) => ({ criterionId: c.id, kind: s.kind, label: c.label, lost: Math.round(c.lost), stage: c.stage,
      diagnosticId: diagnostics.find((d) => d.criterionId === c.id && d.stage !== 'review')?.id ?? null, estimate: c.verification !== 'verified' }));
}

/** Compact snapshot for local history (no criteria text). */
export function snapshotOf(report) {
  return { lessonId: report.lessonId, at: report.generatedAt, rubricVersion: report.rubricVersion, profileHash: report.targetProfile.hash, sourceHash: report.sourceHash, promptHash: report.promptHash,
    scores: report.scores.map((s) => ({ kind: s.kind, value: s.value, provisionalValue: s.provisionalValue, advisoryValue: s.advisoryValue, coverage: s.coverage, status: s.status })) };
}
