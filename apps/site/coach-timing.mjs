// Visual Coach V2: the author-only envelope, reading-aware timing, attention normalisation and the final lint. Pure functions: no DOM, no network.
// Authoring-time only (never in the player or the .ves): the envelope's `teaching` map is validated and then dropped, so nothing here reaches the wire.
// Order (see teacher.mjs prepareCoachLesson): parseEnvelope -> planTiming -> remapLesson -> attention -> coach layer -> lintCoach -> existing validate/compile.

export const TICKS_PER_SECOND = 10; // docs/external-authoring/authoring-reference.md: 1 tick = 100 ms
/** The most one lesson file holds: 25 minutes (LIMITS.maxMainTicks, ADR 0153; a test keeps them equal). */
export const MAX_MAIN_TICKS = 15_000, MAX_MINUTES = MAX_MAIN_TICKS / 600, MINUTE_CHOICES = Object.freeze([1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25]), MAX_BRANCH_TICKS = 1800;
export const POSES = Object.freeze(['explaining', 'pointing', 'thinking', 'questioning', 'celebrating']);
export const MODES = Object.freeze(['coach', 'board', 'observe', 'answer']);
// Product heuristics, NOT validated human reading-speed claims. Holds are in ticks (100 ms): text / new calculation or diagram.
export const PACES = Object.freeze({
  slow: { label: 'Slow', wpm: 90, text: 40, calc: 70 },
  normal: { label: 'Normal', wpm: 120, text: 30, calc: 50 },
  fast: { label: 'Fast', wpm: 150, text: 25, calc: 40 },
});
export const TRANSITION_TICKS = 6; // reveal time outside the stable read hold
const TEXT_KINDS = new Set(['diagramText', 'reflowText', 'formula', 'numericLabel']);
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ENVELOPE_KEYS = ['coachContractVersion', 'requestId', 'lesson', 'teaching'];
const BEAT_KEYS = ['id', 'fromTick', 'toTick', 'mode', 'cueIndex', 'newIds', 'readingIds', 'contextIds', 'focusIds', 'pose'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isTextKind = (k) => TEXT_KINDS.has(k);

// ---- reading time ----------------------------------------------------------------------------------------------------------
/** Visible words of a text: TeX commands are not words; operators and relations count half a word of workload. */
export function wordsOf(text) {
  const t = String(text ?? '').replace(/\\[a-zA-Z]+/g, ' ');
  const tokens = t.split(/\s+/).filter((x) => /[A-Za-z0-9]/.test(x)).length;
  const ops = (t.match(/[=+\-−×÷<>≤≥^/]/g) ?? []).length;
  return Math.ceil(tokens + 0.5 * ops);
}
export const isMathy = (text) => /[=+−×÷<>≤≥^]|\d/.test(String(text ?? ''));
/** Ticks (rounded up) to read `words` words: max(minimum hold, 60 x words / wordsPerMinute). */
export function readTicks(words, pace = 'normal', kind = 'text') {
  const p = PACES[pace] ?? PACES.normal;
  return Math.ceil(Math.max(kind === 'calc' ? p.calc : p.text, (600 * words) / p.wpm));
}

// ---- text fitting (estimate only; never exact glyph metrics) ----------------------------------------------------
export const textWidth = (text, size, bold = false) => Math.ceil(String(text).length * size * (bold ? 0.6 : 0.54));

export function wrapLines(text, size, width, maxLines) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = []; let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size) <= width || !cur) cur = next; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { const kept = lines.slice(0, maxLines); kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[ ,.;:]+$/, '')}…`; return { lines: kept, clipped: true }; }
  return { lines, clipped: false };
}

// ---- envelope --------------------------------------------------------------------------------------------------------------
const sceneAdds = (scene) => new Map((scene.events ?? []).filter((e) => isObj(e) && e.op === 'ADD' && typeof e.id === 'string').map((e) => [e.id, e]));
export const textOf = (add) => (Array.isArray(add?.geom) ? add.geom.find((g) => typeof g === 'string') ?? '' : '');
export const cuesOf = (lesson, sceneId) => (Array.isArray(lesson.narration) ? lesson.narration : []).filter((c) => isObj(c) && c.scene === sceneId);

/**
 * Validate the reply envelope against the request and the lesson. Returns { errors, lesson, teaching } where `lesson` is the plain native
 * lesson (a copy, with the envelope removed). Every error names the scene, beat and field, what was expected, what was found and a suggestion.
 */
/** `layouts`: this request let the AI name a layout for each scene (scene-looks.mjs); otherwise the key is refused, as it always was. */
export function parseEnvelope(reply, { requestId, fixed = null, layouts = false } = {}) {
  const errors = [];
  const E = (where, expected, found, fix) => errors.push(`${where}: expected ${expected}; found ${found}. ${fix}`);
  if (!isObj(reply) || reply.coachContractVersion !== 2) return { errors: ['The reply is not a Visual Coach V2 envelope: expected {"coachContractVersion": 2, "requestId", "lesson", "teaching"}. Ask the AI to reply with exactly that shape, as in the example in the instructions (an older Teacher reply cannot be used as it is).'] };
  for (const k of Object.keys(reply)) if (!ENVELOPE_KEYS.includes(k)) E('envelope', `only ${ENVELOPE_KEYS.join(', ')}`, `the key "${String(k).slice(0, 40)}"`, 'Remove it.');
  if (reply.requestId !== requestId) E('requestId', `"${requestId}"`, `"${String(reply.requestId).slice(0, 40)}"`, 'This reply belongs to a different request. Prepare the instructions again for the current settings and send them to the AI.');
  const lesson = reply.lesson;
  if (!isObj(lesson) || !Array.isArray(lesson.scenes) || !lesson.scenes.length) { E('lesson', 'a schemaVersion 1 lesson with scenes', 'none', 'Put the whole lesson under "lesson".'); return { errors }; }
  if (!Array.isArray(reply.teaching) || reply.teaching.length !== lesson.scenes.length) { E('teaching', `${lesson.scenes.length} entries, one per scene`, Array.isArray(reply.teaching) ? `${reply.teaching.length}` : 'none', 'Add one {sceneIndex, beats} entry for every scene, in order.'); return { errors }; }
  if (lesson.scenes.length > 40) E('lesson', 'at most 40 scenes', `${lesson.scenes.length}`, 'Reduce the scope.');
  lesson.scenes.forEach((scene, si) => {
    const sw = `scene ${si} (${String(scene?.id).slice(0, 40)})`, entry = reply.teaching[si];
    if (!isObj(scene) || !Array.isArray(scene.events) || !Number.isInteger(scene.durationTicks) || scene.durationTicks < 2) { E(sw, 'events and an integer durationTicks', 'something else', 'Fix the scene.'); return; }
    if (fixed && !(Array.isArray(scene.view) && scene.view[0] === fixed[0] && scene.view[1] === fixed[1])) E(sw, `"view": [${fixed[0]}, ${fixed[1]}]`, JSON.stringify(scene.view ?? null), 'Use the exact scene size given in the instructions.');
    if (scene.events.some((e) => isObj(e) && typeof e.id === 'string' && e.id.startsWith('vc-'))) E(sw, 'no id starting with vc-', 'one', 'Vession adds the teacher; rename your objects.');
    if (!isObj(entry) || entry.sceneIndex !== si || !Array.isArray(entry.beats) || !entry.beats.length || entry.beats.length > 40) { E(`teaching[${si}]`, `{sceneIndex: ${si}, beats: [1 to 40]}`, 'something else', 'Fix the entry.'); return; }
    for (const k of Object.keys(entry)) if (k !== 'sceneIndex' && k !== 'beats' && !(layouts && k === 'layout')) E(`teaching[${si}]`, 'only sceneIndex and beats', `the key "${String(k).slice(0, 40)}"`, 'Remove it.');
    const adds = sceneAdds(scene), cues = cuesOf(lesson, scene.id), used = new Set();
    let at = 0;
    entry.beats.forEach((b, bi) => {
      const bw = `${sw}, beat ${bi}${isObj(b) ? ` (${String(b.id).slice(0, 30)})` : ''}`;
      if (!isObj(b)) { E(bw, 'an object', 'something else', 'Fix it.'); return; }
      for (const k of Object.keys(b)) if (!BEAT_KEYS.includes(k)) E(bw, `only ${BEAT_KEYS.join(', ')}`, `the key "${String(k).slice(0, 40)}"`, 'Remove it.');
      if (typeof b.id !== 'string' || !SLUG.test(b.id)) E(bw, 'an id slug', JSON.stringify(b.id), 'Use letters, digits, - or _.');
      if (!Number.isInteger(b.fromTick) || !Number.isInteger(b.toTick) || b.fromTick !== at || b.toTick <= b.fromTick) E(bw, `fromTick ${at} and toTick greater than it (beats are contiguous, with no gap or overlap)`, `${b.fromTick}..${b.toTick}`, 'Fix the ticks.');
      at = Number.isInteger(b.toTick) ? b.toTick : at;
      if (!MODES.includes(b.mode)) E(bw, `mode ${MODES.join(' | ')}`, JSON.stringify(b.mode), 'Choose one.');
      if (b.mode === 'coach') {
        if (!Number.isInteger(b.cueIndex) || b.cueIndex < 0 || b.cueIndex >= cues.length) E(bw, `cueIndex 0..${cues.length - 1} (a narration cue of this scene)`, JSON.stringify(b.cueIndex), 'Map this coach beat to one of the scene\'s narration cues.');
        else if (used.has(b.cueIndex)) E(bw, 'each cue mapped once', `cueIndex ${b.cueIndex} again`, 'Give every cue its own beat.'); else used.add(b.cueIndex);
      } else if (b.cueIndex !== null) E(bw, 'cueIndex null for a non-coach beat', JSON.stringify(b.cueIndex), 'Only a coach beat reads a cue.');
      if (!POSES.includes(b.pose)) E(bw, `pose ${POSES.join(' | ')}`, JSON.stringify(b.pose), 'Choose one.');
      for (const key of ['newIds', 'readingIds', 'contextIds', 'focusIds']) {
        if (!Array.isArray(b[key]) || b[key].length > 64 || b[key].some((x) => typeof x !== 'string' || !SLUG.test(x))) { E(bw, `${key} as an array of up to 64 object ids (it has ${Array.isArray(b[key]) ? b[key].length : 'no array'})`, Array.isArray(b[key]) ? `${b[key].length} ids` : JSON.stringify(b[key])?.slice(0, 40), Array.isArray(b[key]) && b[key].length > 64 ? 'Split the beat, or group the drawing into fewer objects (draw axis ticks as one path).' : 'Use a plain array of id strings.'); continue; }
        for (const id of b[key]) if (!adds.has(id)) E(bw, `${key} to name an object ADDed in this scene`, `"${id}"`, 'Use an existing object id.');
      }
      if (b.mode === 'coach' && Array.isArray(b.readingIds) && b.readingIds.length) E(bw, 'no readingIds in a coach beat (the learner reads the speech bubble)', `${b.readingIds.length}`, 'Move the board text to its own board beat.');
      if (b.mode === 'board' && Array.isArray(b.readingIds) && !b.readingIds.length) E(bw, 'readingIds naming the text to read', 'none', 'List the text objects of this one coherent group.');
      if (b.mode === 'observe' && Array.isArray(b.readingIds) && b.readingIds.length) E(bw, 'no readingIds in an observe beat', `${b.readingIds.length}`, 'Use a board beat for new text.');
      if (Number.isInteger(b.fromTick) && Number.isInteger(b.toTick)) {
        const inside = scene.events.filter((e) => isObj(e) && Number.isInteger(e.tick) && e.tick >= b.fromTick && e.tick < b.toTick);
        const added = inside.filter((e) => e.op === 'ADD' && typeof e.id === 'string').map((e) => e.id);
        for (const id of added) if (Array.isArray(b.newIds) && !b.newIds.includes(id)) E(bw, `newIds to include "${id}" (ADDed inside the beat)`, 'missing', 'List every object the beat adds.');
        if (Array.isArray(b.newIds)) for (const id of b.newIds) if (adds.has(id) && !added.includes(id)) E(bw, `newIds "${id}" to be ADDed between ticks ${b.fromTick} and ${b.toTick}`, `ADDed at tick ${adds.get(id).tick}`, 'Move it to the right beat.');
        if (b.mode === 'coach') for (const e of inside) if (isTextKind(adds.get(e.id)?.kind) && ['ADD', 'SET_TEXT', 'REVEAL'].includes(e.op) && !(Array.isArray(b.contextIds) && b.contextIds.includes(e.id) && e.op !== 'ADD')) E(bw, 'no new board text while the coach is speaking', `${e.op} on "${e.id}"`, 'Introduce the text in its own board beat.');
      }
    });
    if (at !== scene.durationTicks) E(sw, `beats to end at durationTicks ${scene.durationTicks}`, `${at}`, 'Make the beats cover the whole scene.');
    cues.forEach((c, i) => { if (!used.has(i)) E(sw, `narration cue ${i} ("${String(c.text).slice(0, 30)}") to be mapped by a coach beat`, 'unmapped', 'Add a coach beat for it, or remove the cue.'); });
    for (const e of scene.events) {
      if (!isObj(e)) continue;
      for (const k of Object.keys(e)) if (/tick/i.test(k) && k !== 'tick') E(sw, 'events without extra tick fields', `${e.op}.${k}`, 'Vession cannot confidently retime this event; use plain tick and duration.');
      if (e.op === 'REVEAL' && adds.has(e.id) && e.tick - adds.get(e.id).tick > 2) E(sw, `REVEAL of "${e.id}" within 2 ticks of its ADD`, `${e.tick - adds.get(e.id).tick} ticks later`, 'ADD each object at the tick it should appear (never pre-add it hidden).');
    }
  });
  if (errors.length) return { errors };
  return { errors, lesson: globalThis.structuredClone(lesson), teaching: reply.teaching.map((t) => t.beats) };
}

// ---- motion inside a beat (ADR 0156) -----------------------------------------------------------------------------------------------
/** The properties an event moves. The format allows one movement at a time on each of them. */
const channelsOf = (e) => {
  if (e.op === 'ANIMATE' || e.op === 'ANIMATE_REPEAT') return [`${e.id}:p${e.property}`];
  if (e.op === 'PATH_FOLLOW') return [`${e.id}:p1`, ...(e.flags & 1 ? [`${e.id}:p2`] : [])];
  return e.op === 'MORPH' || e.op === 'REVEAL' ? [`${e.id}:${e.op}`] : [];
};
/** Does the video stop here until the learner has acted? */
const waits = (e) => ((e.op === 'QUESTION_SHOW' || e.op === 'SIM_START') && e.policy === 1) || (e.op === 'INTERACT' && Number.isInteger(e.flags) && (e.flags & 1) === 1);
const whole = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
/** Back and forth needs two passes to come home. */
const leastPasses = (e) => (e.op === 'ANIMATE_REPEAT' && e.mode === 1 && e.repeat > 1 ? 2 : 1);
/** Simulations 6 to 10 play for the time in their variable 5 (milliseconds). */
const simTicks = (lesson, id) => { const s = (Array.isArray(lesson.simulations) ? lesson.simulations : []).find((x) => x?.id === id); return s && s.templateId >= 6 && s.templateId <= 10 ? Math.ceil(whole(s.variables?.find((v) => v?.[0] === 5)?.[2]) / 100) : 0; };
/** Ticks an event must be given. A loop needs one round; remapLesson cuts the rest to the time there is. */
function spanOf(e, lesson) {
  if (e.op === 'ANIMATE_REPEAT') return whole(e.delay) + whole(e.duration) * leastPasses(e);
  if (e.op === 'SIM_START') return simTicks(lesson, e.sim);
  return ['ANIMATE', 'MORPH', 'REVEAL', 'PATH_FOLLOW', 'CAMERA', 'CAMERA_FOLLOW'].includes(e.op) ? whole(e.duration) : 0;
}
/**
 * Where each event of a beat starts, counted from the start of the beat. Starts are squeezed into the first TRANSITION_TICKS; a movement that would then
 * run into an earlier one on the same property waits for it, and everything written after it (or at the same tick) waits too, so the order the author
 * wrote and parts that move together are kept. `evs` is [{ e, i }]; returns { offsets: Map(i -> ticks), settled, end }.
 */
function scheduleBeat(evs, b, lesson) {
  const offsets = new Map(), busy = new Map(), ratio = Math.min(1, TRANSITION_TICKS / (b.toTick - b.fromTick)); let at = 0, settled = 0, end = 0;
  const free = (e, t) => Math.max(t, ...channelsOf(e).map((c) => busy.get(c) ?? 0)), order = [...evs].sort((x, y) => x.e.tick - y.e.tick);
  for (let k = 0; k < order.length;) {
    const tick = order[k].e.tick, group = []; while (k < order.length && order[k].e.tick === tick) group.push(order[k++]);
    at = Math.max(at, Math.round((tick - b.fromTick) * ratio));
    at = Math.max(at, ...group.map(({ e }) => free(e, at)));
    if (group.some(({ e }) => waits(e))) at = Math.max(at, end); // the video never stops for the learner with a drawing half made
    for (const { e, i } of group) {
      at = waits(e) ? Math.max(at, end) : free(e, at); offsets.set(i, at); // two movements of one property written at the same tick play one after the other
      const span = spanOf(e, lesson); for (const c of channelsOf(e)) busy.set(c, at + span);
      if (['ANIMATE', 'MORPH', 'REVEAL'].includes(e.op)) settled = Math.max(settled, at + Math.min(100, span));
      if (['ADD', 'SET_TEXT', 'REVEAL'].includes(e.op)) settled = Math.max(settled, at + 1); // new text appears before the reading hold
      end = Math.max(end, at + span);
    }
  }
  return { offsets, settled, end };
}
/** Cut loops to the rounds that fit before the next movement of the same property, or the end of the scene. */
function trimLoops(events, sceneEnd) {
  const next = new Map();
  for (const e of [...events].sort((a, b) => a.tick - b.tick).reverse()) {
    const chans = channelsOf(e);
    if ((e.op === 'ANIMATE_REPEAT' || e.op === 'PATH_FOLLOW') && whole(e.duration) && whole(e.repeat)) {
      const limit = Math.min(sceneEnd, ...chans.map((c) => next.get(c) ?? sceneEnd)), n = Math.floor((limit - e.tick - whole(e.delay)) / e.duration);
      if (n < e.repeat) e.repeat = Math.max(1, e.op === 'ANIMATE_REPEAT' && e.mode === 1 && (e.repeat - n) % 2 ? n - 1 : n);
    }
    for (const c of chans) next.set(c, e.tick);
  }
}

// ---- timing plan -----------------------------------------------------------------------------------------------------------
/**
 * Work out each beat's reading-aware length. `chunkCue(text)` (from teacher.mjs) splits a cue into complete bubble-sized chunks or throws.
 * settings: { pace, duration: {mode:'auto'} | {mode:'custom', seconds}, reserve (ticks of the cards around the lesson), tail (ticks of the change after
 * each main scene but the last) }. Returns { errors, scenes, mainTicks, requiredTicks, requestedTicks }.
 */
export function planTiming(lesson, teaching, { pace = 'normal', duration = { mode: 'auto' }, reserve = 0, tail = 0 }, chunkCue) {
  const errors = [], mains = new Set(Array.isArray(lesson.main) ? lesson.main : []);
  const questions = new Map((Array.isArray(lesson.questions) ? lesson.questions : []).filter(isObj).map((q) => [q.id, q]));
  const scenes = lesson.scenes.map((scene, si) => {
    const adds = sceneAdds(scene), cues = cuesOf(lesson, scene.id);
    const beats = teaching[si].map((b, bi) => {
      const where = `scene ${si}, beat ${bi} (${b.id})`;
      const inside = scene.events.map((e, i) => ({ e, i })).filter(({ e }) => isObj(e) && e.tick >= b.fromTick && e.tick < b.toTick), evs = inside.map((x) => x.e), motion = scheduleBeat(inside, b, lesson);
      const maxDur = Math.min(100, Math.max(0, ...evs.filter((e) => ['ANIMATE', 'MORPH', 'REVEAL'].includes(e.op) && Number.isInteger(e.duration)).map((e) => e.duration)));
      let hold = 0, cue = null;
      if (b.mode === 'coach') {
        const c = cues[b.cueIndex]; let chunks;
        try { chunks = chunkCue(String(c.text), si); } catch (e) { errors.push(`${where}: ${e.message}`); chunks = []; }
        cue = { id: c.id, text: String(c.text), chunks: chunks.map((t) => ({ text: t, ticks: readTicks(wordsOf(t), pace, 'text') })) };
        hold = cue.chunks.reduce((n, k) => n + k.ticks, 0);
      } else if (b.mode === 'board') {
        const texts = b.readingIds.map((id) => textOf(adds.get(id))), words = texts.reduce((n, t) => n + wordsOf(t), 0);
        hold = readTicks(words, pace, texts.some(isMathy) ? 'calc' : 'text');
      } else if (b.mode === 'observe') hold = readTicks(0, pace, 'calc');
      else {
        const qs = evs.find((e) => e.op === 'QUESTION_SHOW'), q = qs && questions.get(qs.question);
        if (!q && evs.some((e) => e.op === 'INTERACT')) hold = readTicks(0, pace, 'calc');
        else if (!q) { errors.push(`${where}: an answer beat needs a QUESTION_SHOW of a question listed in "questions" inside the beat. Add it, or use another mode.`); hold = readTicks(0, pace, 'calc'); }
        else hold = Math.max(readTicks(0, pace, 'calc'), readTicks(wordsOf(`${q.prompt} ${(q.options ?? []).join(' ')}`), pace, 'text'));
      }
      // Long enough for every movement of the beat to finish inside it, so the next beat never meets one that is still running.
      const trans = Math.max(TRANSITION_TICKS + maxDur, motion.settled, motion.end - hold);
      return { ...b, offsets: motion.offsets, trans, hold, extra: 0, cue, pose: b.pose };
    });
    return { id: scene.id, main: mains.has(scene.id), beats, oldDur: scene.durationTicks };
  });
  const lenOf = (s) => s.beats.reduce((n, b) => n + b.trans + b.hold + b.extra, 0);
  const mainScenes = scenes.filter((s) => s.main), around = reserve + tail * Math.max(0, mainScenes.length - 1);
  mainScenes.forEach((s) => { s.tail = s.id === lesson.main.at(-1) ? 0 : tail; });
  const required = mainScenes.reduce((n, s) => n + lenOf(s), around);
  let requested = null;
  if (duration.mode === 'custom') {
    requested = Math.round(Number(duration.seconds) * TICKS_PER_SECOND);
    if (!Number.isFinite(requested) || requested < 1) errors.push('The custom length is not a valid time.');
    else if (requested < required) errors.push(`Custom length ${fmt(requested)} is shorter than the ${fmt(required)} this content needs to be read at ${PACES[pace]?.label ?? 'this'} pace. Choose Automatic, a custom length of at least ${fmt(required)}, or reduce the scope.`);
    else if (requested > required * 2) errors.push(`Custom length ${fmt(requested)} is too long for this content (about ${fmt(required)} at this pace). Choose Automatic, a shorter length, or add scope; Vession will not pad with silence.`);
    else if (requested > required) {
      const slots = scenes.filter((s) => s.main).flatMap((s) => s.beats).filter((b) => b.mode !== 'coach');
      if (!slots.length) errors.push('There is no observation or thinking time to extend in this lesson. Choose Automatic, or add scope.');
      else { const extra = requested - required; slots.forEach((b, i) => { b.extra = Math.floor(extra / slots.length) + (i < extra % slots.length ? 1 : 0); }); }
    }
  }
  const mainTicks = mainScenes.reduce((n, s) => n + lenOf(s), around);
  if (mainTicks > MAX_MAIN_TICKS) errors.push(`The lesson needs ${fmt(mainTicks)} but one file holds at most ${fmt(MAX_MAIN_TICKS)}. Reduce the scope, split it into two lessons, or choose a faster pace.`);
  for (const s of scenes) { s.newDur = lenOf(s); if (!s.main && s.newDur > MAX_BRANCH_TICKS) errors.push(`Branch scene "${s.id}" needs ${fmt(s.newDur)}; a branch holds at most ${fmt(MAX_BRANCH_TICKS)}.`); let at = 0; for (const b of s.beats) { b.newFrom = at; b.newLen = b.trans + b.hold + b.extra; at += b.newLen; } s.newDur += s.tail ?? 0; }
  return { errors, scenes, mainTicks, requiredTicks: required, requestedTicks: requested };
}
export function fmt(ticks) { const s = Math.round(ticks / TICKS_PER_SECOND); return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`; }

// ---- remap -----------------------------------------------------------------------------------------------------------------
/**
 * Re-time the lesson to the plan. Event starts come from scheduleBeat (reveals first, then a stable hold); durations are kept, because the plan made
 * room for them; HIGHLIGHT and FOCUS are clamped to the beat and loops are cut to the rounds that fit. Cue windows are rewritten from the plan.
 */
export function remapLesson(lesson, plan) {
  const errors = [], out = globalThis.structuredClone(lesson);
  out.scenes.forEach((scene, si) => {
    const ps = plan.scenes[si], beatAt = (t) => ps.beats.find((b) => t >= b.fromTick && t < b.toTick) ?? ps.beats[ps.beats.length - 1];
    scene.events = scene.events.map((e, i) => {
      const b = beatAt(e.tick), ev = { ...e, tick: b.newFrom + (b.offsets.get(i) ?? 0) };
      if ((e.op === 'HIGHLIGHT' || e.op === 'FOCUS') && whole(e.duration)) ev.duration = Math.max(1, Math.min(e.duration, b.newFrom + b.newLen - ev.tick - 1));
      return ev;
    });
    trimLoops(scene.events, ps.newDur);
    for (const q of Array.isArray(out.questions) ? out.questions : []) if (isObj(q?.reviewAt) && q.reviewAt.scene === scene.id && Number.isInteger(q.reviewAt.tick)) q.reviewAt.tick = beatAt(q.reviewAt.tick).newFrom;
    scene.durationTicks = ps.newDur;
    for (const e of scene.events) if (e.tick >= ps.newDur) errors.push(`scene ${si}: an event moved past the end of the scene.`);
  });
  for (const ps of plan.scenes) for (const b of ps.beats) if (b.cue) { const c = out.narration.find((n) => n.id === b.cue.id); c.startTick = b.newFrom; c.durationTicks = b.trans + b.hold; c.offsetTicks = 0; }
  return { errors, lesson: out };
}

// ---- attention -------------------------------------------------------------------------------------------------------------
/**
 * One reading group at a time: at each beat start, text objects that are visible and not listed for the beat are hidden (SET_VISIBLE false), and
 * listed ones that were hidden earlier come back. Only text objects are touched; diagrams are never hidden. Works on the already retimed events.
 */
export function applyAttention(scene, ps) {
  const adds = sceneAdds(scene), visible = new Set(), mine = new Set(), out = [];
  const apply = (e) => {
    if (!isTextKind(adds.get(e.id)?.kind)) return;
    if (e.op === 'ADD' || (e.op === 'SET_VISIBLE' && e.visible === true)) visible.add(e.id);
    else if (e.op === 'DELETE' || (e.op === 'SET_VISIBLE' && e.visible === false)) { visible.delete(e.id); if (e.op === 'DELETE') mine.delete(e.id); }
  };
  for (const b of ps.beats) {
    const keep = new Set([...b.newIds, ...b.readingIds, ...b.contextIds, ...b.focusIds]);
    for (const id of [...visible]) if (!keep.has(id)) { out.push({ tick: b.newFrom, op: 'SET_VISIBLE', id, visible: false }); visible.delete(id); mine.add(id); }
    for (const id of [...mine]) if (keep.has(id) && !visible.has(id) && !b.newIds.includes(id)) { out.push({ tick: b.newFrom, op: 'SET_VISIBLE', id, visible: true }); visible.add(id); mine.delete(id); }
    const hi = b.newFrom + b.newLen;
    for (const e of scene.events.filter((x) => x.tick >= b.newFrom && (x.tick < hi || b === ps.beats[ps.beats.length - 1]))) { out.push(e); apply(e); }
  }
  return out;
}

// ---- lint ------------------------------------------------------------------------------------------------------------------
/**
 * Check the FINAL lesson (after the coach layer) interval by interval from its real ADD / DELETE / SET_VISIBLE / SET_TEXT / REVEAL events.
 * Returns { errors, warnings, review }. Errors are confirmed violations (they block compilation); warnings use estimated bounds and are labelled as such;
 * review lists what only a person can judge.
 */
/** `captions`: subtitles are on, so the player shows the words and no speech bubble is drawn. */
export function lintCoach(lesson, plan, { chunkFits, boundsOf, regions, captions = false }) {
  const errors = [], warnings = [], review = new Set();
  lesson.scenes.forEach((scene, si) => {
    const ps = plan.scenes[si], adds = sceneAdds(scene), isVc = (id) => typeof id === 'string' && id.startsWith('vc-');
    for (const b of ps.beats) {
      const w = `scene ${si} (${scene.id}), beat "${b.id}"`, from = b.newFrom + b.trans, to = b.newFrom + b.newLen;
      const visible = new Set(), bubble = { on: false };
      for (const e of scene.events) {
        if (e.tick >= to) break;
        const inWindow = e.tick >= from;
        if (e.id === 'vc-bubble') { if (e.op === 'ADD' || (e.op === 'SET_VISIBLE' && e.visible)) bubble.on = true; if (e.op === 'SET_VISIBLE' && e.visible === false) bubble.on = false; }
        if (isVc(e.id)) continue;
        const add = adds.get(e.id); if (!add || !isTextKind(add.kind)) continue;
        if (e.op === 'ADD' || (e.op === 'SET_VISIBLE' && e.visible === true)) visible.add(e.id);
        else if (e.op === 'DELETE' || (e.op === 'SET_VISIBLE' && e.visible === false)) visible.delete(e.id);
        if (inWindow && ['ADD', 'SET_TEXT', 'REVEAL'].includes(e.op)) errors.push(`${w}: "${e.id}" changes at tick ${e.tick}, inside the reading hold (ticks ${from} to ${to}). Reveal it in its own beat.`);
      }
      const allowed = new Set(b.mode === 'coach' ? [...b.contextIds, ...b.focusIds] : [...b.readingIds, ...b.contextIds, ...b.focusIds, ...(b.mode === 'answer' ? b.newIds : [])]);
      for (const id of visible) if (!allowed.has(id) && !(b.mode === 'board' && b.newIds.includes(id))) errors.push(`${w}: "${id}" is visible during the hold but is not in this beat's reading, context or focus ids: two readable groups would compete. Add it to this beat’s contextIds (or readingIds in a board beat) to keep it, or ADD it in a later board beat.`);
      if (b.mode === 'coach' && !bubble.on && !captions) errors.push(`${w}: the speech bubble is not visible during a coach beat.`);
      if (b.mode !== 'coach' && bubble.on) errors.push(`${w}: the speech bubble is visible while the learner should read the board.`);
      const need = b.hold; if (to - from < need) errors.push(`${w}: hold ${to - from} ticks is shorter than the ${need} needed to read it.`);
      if (b.extra === 0 && b.mode !== 'answer' && to - from > Math.max(need * 3, 200)) warnings.push(`${w}: a long empty hold (${fmt(to - from)}).`);
    }
    // the bubble's complete text, chunk by chunk
    for (const b of ps.beats) for (const k of b.cue?.chunks ?? []) if (!chunkFits(k.text, si)) errors.push(`scene ${si}, beat "${b.id}": a speech chunk does not fit the bubble ("${k.text.slice(0, 40)}").`);
    // spatial: shapes of the AI's drawing against the coach regions (shapes are measured exactly; text bounds are estimates)
    for (const [id, add] of adds) {
      if (isVc(id)) continue;
      const bb = boundsOf(add); if (!bb) continue;
      if (bb[2] * bb[3] > 0.5 * scene.view[0] * scene.view[1]) continue;
      const hit = regions(si).find(([, r]) => bb[0] < r.x + r.w && bb[0] + bb[2] > r.x && bb[1] < r.y + r.h && bb[1] + bb[3] > r.y);
      const text = isTextKind(add.kind);
      if (hit) (text ? warnings : errors).push(`scene ${si} (${scene.id}): "${id}" ${text ? 'probably ' : ''}overlaps the ${hit[0]} area${text ? ' (estimated text width)' : ''}. Move it into the teaching canvas.`);
      else if (bb[0] < -2 || bb[1] < -2 || bb[0] + bb[2] > scene.view[0] + 2 || bb[1] + bb[3] > scene.view[1] + 2) (text ? warnings : errors).push(`scene ${si} (${scene.id}): "${id}" ${text ? 'probably ' : ''}leaves the picture${text ? ' (estimated)' : ''}.`);
    }
    // interactions: the question and the target must exist
    const questions = new Map((lesson.questions ?? []).map((q) => [q.id, q]));
    for (const e of scene.events) {
      if (e.op === 'QUESTION_SHOW') {
        const q = questions.get(e.question);
        if (!q) errors.push(`scene ${si}: QUESTION_SHOW names "${e.question}", which is not in "questions".`);
        else if ([1, 2].includes(q.kind)) {
          // Not an error: a given value may equal the answer (equal chords, given angle 75°, asked angle 75°), and "a or b?" names every option.
          const named = (i) => { const a = String(q.options?.[i] ?? '').trim(); return a.length > 2 && hasWords(q.prompt, a); }, right = [].concat(q.correct).find(named);
          if (right !== undefined && !(q.options ?? []).every((_, i) => named(i))) review.add(`Question "${q.id}": the answer "${String(q.options[right]).trim()}" also appears in the question. That is fine for a given value; check that it does not give the answer away.`);
        }
      }
      if (e.op === 'INTERACT' && typeof e.object === 'string' && !adds.has(e.object)) errors.push(`scene ${si}: INTERACT names "${e.object}", which is not an object of the scene.`);
    }
  });
  return { errors, warnings, review: [...review] };
}
/** Is `part` in `text` as whole words ("10 cm" is not in "110 cm")? */
function hasWords(text, part) {
  const t = String(text ?? '').toLowerCase(), p = part.toLowerCase(), word = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  for (let at = t.indexOf(p); at >= 0; at = t.indexOf(p, at + 1)) if (!(word(t[at - 1]) && word(p[0])) && !(word(t[at + p.length]) && word(p.at(-1)))) return true;
  return false;
}
