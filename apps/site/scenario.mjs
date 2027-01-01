/* global structuredClone */
// Teacher V3: optional visual scenarios. Pure functions: no DOM, no network.
// Step 2 of the enhanced flow. The accepted main lesson is immutable. A second reply (coachScenarioVersion 1) supplies short one-scene lessons, each
// anchored to a beat of the main lesson. Each is retimed by the same Visual Coach pipeline as the main lesson, its ids are namespaced, its scene is
// appended off-playlist, and one OFFER event (protocol opcode 0x2a, capability branchoffer1, ADR 0130) is added to the main scene at the anchor's
// normalized window. The result is ONE schemaVersion 1 source for the unchanged validator and compiler; nothing is stitched at the byte level.
import { MAX_BRANCH_TICKS, fmt } from './coach-timing.mjs';
import { ASPECTS, coachLayout, prepareCoachLesson, visualCoachRules } from './teacher.mjs';
import { MAX_SCENARIOS, SCENARIO_KINDS, findScenarioKind, hash64 } from './teacher-config.mjs';
import { scenarioExample } from './teacher-examples.mjs';
import { STYLE_TOKENS } from './teaching-policy.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const SLUG = /^[a-z0-9][a-z0-9-]{0,19}$/;
const MIN_WINDOW = 30; // ticks (3 s): enough time to notice and click the button
const FORBIDDEN_OPS = new Set(['QUESTION_SHOW', 'INTERACT', 'BRANCH', 'OFFER', 'SIM_START', 'SIM_END', 'SET_VAR']);
const REPLY_KEYS = ['coachScenarioVersion', 'requestId', 'baseRequestId', 'baseDigest', 'scenarios', 'unavailable'];
const SCENARIO_KEYS = ['id', 'anchor', 'kind', 'reason', 'lesson', 'teaching'];

/** A digest of the accepted main lesson and the settings it was built for. A scenario reply must echo it, so any later change makes the reply stale. */
export const baseDigestOf = (requestId, lesson) => `md-${hash64(JSON.stringify([requestId, lesson]))}`;
export const scenarioRequestIdOf = (baseDigest, kind, extra = '') => `rs-${hash64(JSON.stringify([baseDigest, kind, extra]))}`;
/** The request id a scenario reply must echo: bound to the exact main digest, the requested kind and the presentation settings. */
export const scenarioRequestFor = (baseDigest, kind, s) => scenarioRequestIdOf(baseDigest, kind, JSON.stringify([s.aspect, s.character, s.pace]));

const blocksAt = (e) => (e.op === 'QUESTION_SHOW' && e.policy === 1) || (e.op === 'INTERACT' && Number.isInteger(e.flags) && (e.flags & 1) === 1);

/**
 * Where an offer may open: for every main beat that is not a question, the window [start, end) in the scene's final ticks. `made` is the result of
 * prepareCoachLesson. A window never contains a blocking question or interaction and is at least MIN_WINDOW long.
 */
export function eligibleAnchors(made) {
  const out = [];
  if (!made?.ok) return out;
  made.timeline.forEach((sc, sceneIndex) => {
    if (!sc.main) return;
    const scene = made.lesson.scenes[sceneIndex], blockers = scene.events.filter(blocksAt).map((e) => e.tick);
    const beats = [];
    for (const b of sc.beats) {
      if (b.mode === 'answer') continue;
      const start = b.from + Math.min(b.transition, 10), hardEnd = Math.min(b.from + b.length, scene.durationTicks);
      const next = blockers.filter((t) => t >= start).sort((a, c) => a - c)[0];
      const end = next !== undefined ? Math.min(hardEnd, next) : hardEnd;
      if (end - start >= MIN_WINDOW) beats.push({ beatId: b.id, mode: b.mode, text: b.text, start, end });
    }
    if (beats.length) out.push({ sceneIndex, sceneId: scene.id, title: String(scene.title ?? ''), beats });
  });
  return out;
}

// ---- the second prompt -------------------------------------------------------------------------------------------------------------
const INSTRUCTIONS = [
  'The accepted main teaching lesson is immutable data. Create short optional visual scenarios that deepen a specific existing teaching step. The student chooses whether to open a scenario; the main explanation must still make sense without it.',
  'Anchor each example to an exact supplied scene index and beat ID. Use class-appropriate representations: familiar objects for young students, accurate graphs and mathematical reasoning for advanced mathematics, scientific demonstrations for science, technical applications for engineering when they can be drawn.',
  'Preserve the exact facts, values, formulas and units of the main lesson. Do not solve the question of the main lesson again; a related or real-world problem is a different question, answered completely, with every number checked. Demonstrate why the step works with animated native objects, progressive reveals and one readable group at a time.',
  'Give complete explanations, not duplicate captions or generic illustrations. Use only the capabilities listed as IMPLEMENTED. Do not request a nested branch, a blocking question, an external URL, SVG source, a title or teacher drawing, or a NARRATE event: Vession supplies those.',
  `Return a small number of genuinely helpful scenarios (usually 2 to 4, at most ${MAX_SCENARIOS}; not one for every step), spread over the lesson, at most one per beat. Each scenario is ONE scene that lasts at most ${fmt(MAX_BRANCH_TICKS)}; if an idea needs more, offer it at separate steps or report the limitation. If no useful scenario can be drawn, return an empty "scenarios" list and say why in "unavailable".`,
  'Reply exactly in the supplied JSON shape, with no prose and no code fence.',
];

/** The brief for the existing /api/authoring-prompt (flag `scenario` selects the scenario output contract). */
export function scenarioBrief({ made, settings, kind = 'auto', baseRequestId, baseDigest, audience = '', topic = '' }) {
  const anchors = eligibleAnchors(made), requestId = scenarioRequestFor(baseDigest, kind, settings);
  const fixed = ASPECTS[settings.aspect] ?? ASPECTS.wide, layout = coachLayout(fixed[0], fixed[1], settings.character === 'none' ? 'none' : 'teacher');
  const k = findScenarioKind(kind);
  const lessonSummary = made.lesson.scenes.map((s, i) => `Scene ${i} (id "${s.id}"): ${s.title ?? ''}`).join('\n');
  const anchorText = anchors.length
    ? anchors.map((a) => `Scene ${a.sceneIndex} "${a.title}" (id ${a.sceneId}):\n${a.beats.map((b) => `  - beatId "${b.beatId}" (${b.mode}): ${b.text || '(diagram only)'}`).join('\n')}`).join('\n')
    : '(none)';
  const kindText = k ? `REQUESTED KIND: ${k.name} ("kind": "${k.id}"): ${k.note}.` : `REQUESTED KIND: automatic. Give at least one "related-problem" and one "real-world" problem where the lesson allows it, each beside the step it practises, so that the learner can switch to another level and come back. Otherwise choose the best of ${SCENARIO_KINDS.map((x) => `"${x.id}"`).join(', ')} for this audience and step.`;
  const plan = [
    ...INSTRUCTIONS,
    kindText,
    `ELIGIBLE ANCHORS (use these exact values; no others are valid):\n${anchorText}`,
    `LIMITS: each scenario scene lasts at most ${fmt(MAX_BRANCH_TICKS)}; at most ${MAX_SCENARIOS} scenarios; the main lesson has ${made.lesson.scenes.length} scene(s) and lasts ${fmt(made.mainTicks)}.`,
    visualCoachRules({ aspect: settings.aspect, character: settings.character === 'photo' ? 'teacher' : settings.character, pace: settings.pace, duration: { mode: 'auto' }, requestId, subtitles: !!settings.subtitles, scenario: { baseRequestId, baseDigest }, styleRule: STYLE_TOKENS[settings.style]?.rule ?? null, style: settings.style ?? null, look: settings.look ?? null, theme: settings.theme ?? null }),
  ].join('\n\n');
  const example = scenarioExample({ content: layout.content, view: [...fixed], portrait: layout.portrait, requestId });
  return {
    title: String(topic).split('\n')[0].slice(0, 120), grade: audience.trim() || 'General learners', locale: 'en-IN', minutes: 3,
    objectives: `Optional scenarios for the accepted lesson: ${String(topic).slice(0, 300)}`,
    chapter: `ACCEPTED MAIN LESSON (immutable):\n${lessonSummary}`, plan, coach: true, scenario: true, example: JSON.stringify(example), requestId,
    feedback: 'Reply in the chat as plain JSON text. Do NOT create a PDF, file, document, canvas, artifact or attachment. Reply with ONE complete JSON object only: no prose, no code fence, no HTML, no scripts, no SVG and no external URLs.',
    requestIdForReply: requestId,
  };
}

// ---- validation and merge ----------------------------------------------------------------------------------------------------------
const walkOps = (scene) => (scene.events ?? []).filter((e) => FORBIDDEN_OPS.has(e.op));

/**
 * Validate a scenario reply against the accepted main lesson and merge it. Returns { ok, errors, lesson, offers, unavailable, notes }.
 * `main` is the successful prepareCoachLesson result; `settings` the same settings it was built with (+ baseRequestId, baseDigest, requestId of this step).
 * Any problem refuses the whole reply: the accepted main lesson is never touched (the merge works on a deep copy).
 */
export function mergeScenarios(reply, main, settings) {
  const errors = [], fail = () => ({ ok: false, errors, lesson: null, offers: [], unavailable: [], notes: [] });
  const E = (m) => errors.push(m);
  if (!isObj(reply)) { E('The reply is not a JSON object.'); return fail(); }
  for (const k of Object.keys(reply)) if (!REPLY_KEYS.includes(k)) E(`Unknown key "${k.slice(0, 40)}". Use only ${REPLY_KEYS.join(', ')}.`);
  if (reply.coachScenarioVersion !== 1) E('"coachScenarioVersion" must be 1.');
  if (reply.requestId !== settings.requestId) E(`"requestId" must be exactly ${settings.requestId}; this reply belongs to a different request.`);
  if (reply.baseRequestId !== settings.baseRequestId) E(`"baseRequestId" must be exactly ${settings.baseRequestId}. The main lesson changed or this reply is for another lesson.`);
  if (reply.baseDigest !== settings.baseDigest) E(`"baseDigest" must be exactly ${settings.baseDigest}. The main lesson or its settings changed, so this reply is stale.`);
  if (!Array.isArray(reply.scenarios)) E('"scenarios" must be a list (it may be empty).');
  const unavailable = Array.isArray(reply.unavailable) ? reply.unavailable : [];
  if (reply.unavailable !== undefined && !Array.isArray(reply.unavailable)) E('"unavailable" must be a list.');
  if (errors.length) return fail();

  const anchors = eligibleAnchors(main), scenarios = reply.scenarios;
  if (scenarios.length > MAX_SCENARIOS) E(`Send at most ${MAX_SCENARIOS} scenarios; ${scenarios.length} were sent.`);
  const lesson = structuredClone(main.lesson), usedBeats = new Set(), ids = new Set(lesson.scenes.map((s) => s.id)), offers = [], notes = [];
  const unavail = [];
  for (const [i, u] of unavailable.entries()) {
    const a = u?.anchor;
    if (!isObj(u) || !isObj(a) || !anchors.some((x) => x.sceneIndex === a.sceneIndex && x.beats.some((b) => b.beatId === a.beatId)) || typeof u.reason !== 'string' || !u.reason.trim()) { E(`unavailable[${i}] must name an eligible anchor and give a reason.`); continue; }
    unavail.push({ anchor: { sceneIndex: a.sceneIndex, beatId: a.beatId }, reason: u.reason.trim().slice(0, 300) });
  }
  const nextOffer = new Map();
  scenarios.forEach((sc, i) => {
    const w = `scenarios[${i}]`;
    if (!isObj(sc)) return E(`${w} must be an object.`);
    for (const k of Object.keys(sc)) if (!SCENARIO_KEYS.includes(k)) E(`${w}: unknown key "${k.slice(0, 40)}".`);
    if (typeof sc.id !== 'string' || !SLUG.test(sc.id)) return E(`${w}: "id" must be 1 to 20 lowercase letters, digits or hyphens.`);
    const wh = `scenario "${sc.id}"`;
    const slug = `app-${sc.id}`;
    if (ids.has(slug)) return E(`${wh}: the id is used twice.`);
    const kind = findScenarioKind(sc.kind);
    if (!kind) return E(`${wh}: "kind" must be one of ${SCENARIO_KINDS.map((k) => k.id).join(', ')}.`);
    if (settings.scenarioKind && settings.scenarioKind !== 'auto' && settings.scenarioKind !== kind.id) E(`${wh}: the request asked for "${settings.scenarioKind}", not "${kind.id}".`);
    const a = sc.anchor, sceneA = isObj(a) ? anchors.find((x) => x.sceneIndex === a.sceneIndex) : null, beat = sceneA?.beats.find((b) => b.beatId === a.beatId);
    if (!beat) return E(`${wh}: "anchor" ({sceneIndex, beatId}) is not an eligible step of the accepted lesson. Use one of the supplied anchors exactly.`);
    const beatKey = `${a.sceneIndex}:${a.beatId}`;
    if (usedBeats.has(beatKey)) return E(`${wh}: another scenario is already anchored to beat "${a.beatId}".`);
    usedBeats.add(beatKey);
    if (!isObj(sc.lesson) || !Array.isArray(sc.teaching)) return E(`${wh}: needs "lesson" and "teaching".`);
    if (!Array.isArray(sc.lesson.scenes) || sc.lesson.scenes.length !== 1) return E(`${wh}: "lesson" must contain exactly one scene.`);
    if (typeof sc.reason !== 'string' || !sc.reason.trim()) E(`${wh}: give a short "reason".`);
    // the scenario goes through the same Visual Coach pipeline as the main lesson (character, title banner, reading-aware timing); its length is its own
    const prepared = prepareCoachLesson({ coachContractVersion: 2, requestId: settings.requestId, lesson: sc.lesson, teaching: sc.teaching },
      { aspect: settings.aspect, character: settings.character, pace: settings.pace, duration: { mode: 'auto' }, requestId: settings.requestId, subtitles: settings.subtitles, photo: settings.photo, style: settings.style ?? null, look: settings.look ?? null, theme: settings.theme ?? null });
    if (!prepared.ok) return prepared.errors.forEach((m) => E(`${wh}: ${m}`));
    const sl = prepared.lesson, scene = sl.scenes[0];
    if (scene.durationTicks > MAX_BRANCH_TICKS) return E(`${wh}: lasts ${fmt(scene.durationTicks)}; an optional scenario holds at most ${fmt(MAX_BRANCH_TICKS)}. Shorten it or split it across two steps.`);
    const bad = walkOps(scene);
    if (bad.length) return E(`${wh}: not allowed in a scenario: ${[...new Set(bad.map((e) => e.op))].join(', ')}.`);
    if ((sl.questions ?? []).length || (sl.simulations ?? []).length) return E(`${wh}: scenarios cannot contain questions or simulations.`);
    // namespace every global reference by typed traversal: scene id, narration ids and the NARRATE cue references
    const cueMap = new Map((sl.narration ?? []).map((c) => [c.id, `${slug}-${c.id}`]));
    if (cueMap.size !== (sl.narration ?? []).length) return E(`${wh}: duplicate narration ids.`);
    for (const [, nid] of cueMap) if (nid.length > 64 || lesson.narration.some((c) => c.id === nid)) return E(`${wh}: a narration id is too long or already used.`);
    if (scene.events.some((e) => e.op === 'NARRATE' && !cueMap.has(e.cue))) return E(`${wh}: a NARRATE event names an unknown cue.`);
    const newScene = { ...scene, id: slug, events: scene.events.map((e) => (e.op === 'NARRATE' ? { ...e, cue: cueMap.get(e.cue) } : e)) };
    for (const a2 of sl.assets ?? []) {
      const have = (lesson.assets ?? []).find((x) => x.id === a2.id);
      if (have && JSON.stringify(have) !== JSON.stringify(a2)) return E(`${wh}: asset "${a2.id}" conflicts with the main lesson's asset of the same name.`);
      if (!have) lesson.assets = [...(lesson.assets ?? []), a2];
    }
    lesson.narration = [...(lesson.narration ?? []), ...sl.narration.map((c) => ({ ...c, id: cueMap.get(c.id), scene: slug }))];
    lesson.scenes.push(newScene); ids.add(slug);
    const host = lesson.scenes[a.sceneIndex], n = (nextOffer.get(host.id) ?? 0) + 1; nextOffer.set(host.id, n);
    const offer = { tick: beat.start, op: 'OFFER', offer: n, scene: slug, label: kind.label, window: beat.end - beat.start, maxVisits: 3 };
    const at = host.events.findIndex((e) => e.tick > beat.start);
    host.events.splice(at < 0 ? host.events.length : at, 0, offer);
    offers.push({ id: sc.id, kind: kind.id, reason: String(sc.reason ?? '').trim().slice(0, 300), sceneIndex: a.sceneIndex, beatId: a.beatId, start: beat.start, end: beat.end, ticks: scene.durationTicks });
  });
  if (errors.length) return fail();
  if (!offers.length) notes.push('No optional scenario was supplied. The main lesson stays as it was.');
  return { ok: true, errors: [], lesson, offers, unavailable: unavail, notes };
}
