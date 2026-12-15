// P01 — typed scene plans for native 2D. ONE additive adapter: an accepted plan (typed objects + keyframe tracks on a 30 fps frame clock) is
// lowered to an ordinary schemaVersion 1 lesson using the SAME native events the recipes use (ADD, ANIMATE, SET_VISIBLE). No new opcode,
// store, renderer or editor. Pure and deterministic: the lesson's own tick clock (1 tick = 100 ms) makes seeking identical on every run.
//
// Units (verified in packages/runtime/src/render/plan.ts and reducer.ts): translation in logical px offset from the placed position,
// rotation in tenths of a degree, scale and opacity in thousandths. The plan uses normalized 0..1 canvas coordinates (top-left origin),
// degrees clockwise and opacity 0..1; they are converted exactly once here. Frames -> ticks: tick = frame * 10 / fps, relative to the scene.
// Not supported (reported by sceneCapabilities, never silently dropped): group, actor, equation, chart/diagram recipes (P03/P04),
// audio cues other than "none" (P07), transitions (P06), layered depth planes (P05).
import { FORMATS } from './registry.mjs';
import { valueAt } from './motion.mjs';
import { expandPlan, EXPANDER_CAPABILITIES } from './expand.mjs';

export const SCENE_PLAN_VERSION = 1;
export const SCENE_LIMITS = Object.freeze({ scenes: 60, objects: 120, tracks: 600, keys: 120, points: 32, text: 300, fpsMin: 24, fpsMax: 60, sceneMinMs: 2000, sceneMaxMs: 30_000, totalMaxMs: 300_000, coordMin: -0.5, coordMax: 1.5, sizeMax: 2 });
const SLUG = /^[a-z][a-z0-9-]{0,38}$/, HEX = /^#[0-9a-fA-F]{6}$/;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const clean = (v, n) => String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const EASE = Object.freeze({ linear: 0, 'ease-in-out': 3 }); // protocol Easing: LINEAR 0, EASE_IN_OUT 3
const INTERPOLATIONS = Object.freeze(['hold', 'linear', 'ease-in-out']);

/** Per type: the plan fields it accepts. A field outside this table is refused, not ignored. */
const OBJECT_TYPES = Object.freeze({
  rect: { required: ['x', 'y', 'w', 'h'], optional: ['anchor', 'fill', 'color', 'radius', 'opacity', 'depth', 'strokeWidth'] },
  ellipse: { required: ['x', 'y', 'w', 'h'], optional: ['anchor', 'fill', 'color', 'opacity', 'depth', 'strokeWidth'] },
  line: { required: ['points'], optional: ['x', 'y', 'color', 'opacity', 'depth', 'strokeWidth', 'dash'] },
  circle: { required: ['x', 'y', 'r'], optional: ['fill', 'color', 'opacity', 'depth', 'strokeWidth', 'dash'] },
  polygon: { required: ['points'], optional: ['x', 'y', 'fill', 'color', 'opacity', 'depth', 'strokeWidth', 'dash'] },
  arc: { required: ['x', 'y', 'r', 'start', 'sweep'], optional: ['sector', 'fill', 'color', 'opacity', 'depth', 'strokeWidth', 'dash'] },
  arrow: { required: ['points'], optional: ['x', 'y', 'color', 'opacity', 'depth', 'strokeWidth'] },
  text: { required: ['text', 'x', 'y', 'w', 'h'], optional: ['anchor', 'color', 'opacity', 'depth'] },
  image: { required: ['assetId', 'x', 'y', 'w', 'h'], optional: ['anchor', 'opacity', 'depth'] },
});
const COMMON = ['id', 'type'];
/** Animatable properties and the native property each lowers to. */
const TRACK_PROPS = Object.freeze({ x: 'translation', y: 'translation', opacity: 'opacity', rotation: 'rotation', scale: 'scale', visible: 'visibility' });
const RANGE = Object.freeze({ x: [SCENE_LIMITS.coordMin, SCENE_LIMITS.coordMax], y: [SCENE_LIMITS.coordMin, SCENE_LIMITS.coordMax], opacity: [0, 1], rotation: [-3600, 3600], scale: [0.05, 10] });
const UNSUPPORTED = Object.freeze([
  { id: 'group', reason: 'No grouped transform path in this adapter; give each object its own track.' },
  { id: 'actor', reason: 'Approved rigs, poses and actions arrive with P04; the layered "walker" recipe is a simple original figure only.' },
  { id: 'general-equation', reason: 'No LaTeX. The equation recipe accepts a small typed grammar (plain text, one fraction, short superscripts and subscripts).' },
  { id: 'per-cue-gain-speed', reason: 'A lesson stores no cue gain or speed; loudness is normalised per recording on import, and a recording longer than its slot is reported, never sped up or trimmed.' },
  { id: 'cross-dissolve', reason: 'Fade and wipe through a colour exist (scene.transition); a two-frame cross-dissolve is not connected.' },
  { id: 'camera-rotation-or-perspective', reason: '2.5D is pan and bounded zoom of flat planes; no rotation around objects, depth blur or view synthesis.' },
]);

/** What this adapter can really do, derived from the consumer tables above (the integrator mounts this in the capability endpoint). */
export function sceneCapabilities({ assets = {} } = {}) {
  return { version: SCENE_PLAN_VERSION, mode: '2d', modes: ['2d', '2.5d'], audio: { modes: ['none', 'narration'], cueFields: [...CUE_FIELDS], rule: 'a cue is a frame window (the slot); recordings are imported with the existing audio import and must fit the slot; captions come from the cue text; music is a local file chosen at export with stated rights' }, ...EXPANDER_CAPABILITIES(), clock: { fps: [SCENE_LIMITS.fpsMin, SCENE_LIMITS.fpsMax], nativeTickMs: 100, rule: 'scene lengths must be a whole number of 100 ms ticks; keyframes snap to the nearest tick' },
    objects: Object.fromEntries(Object.entries(OBJECT_TYPES).map(([k, v]) => [k, [...COMMON, ...v.required, ...v.optional]])), properties: Object.keys(TRACK_PROPS), interpolation: [...INTERPOLATIONS],
    limits: { ...SCENE_LIMITS }, imageAssets: Object.keys(assets).length, unsupported: UNSUPPORTED.map((u) => ({ ...u })), status: 'partial' };
}

const viewOf = (aspect) => FORMATS.find((f) => f.id === aspect)?.view ?? null;
const ticksOf = (frames, fps) => (frames * 10) / fps;

/**
 * Check a plan. Returns { ok, errors } where each error names scene, object, field, expected, actual and remedy. Nothing is repaired or defaulted
 * for a required field; an unknown field is an error, never ignored.
 */
export function checkScenePlan(plan0, { assets = {} } = {}) {
  const ex = expandPlan(plan0, { assets }); if (!ex.ok) return { ok: false, errors: ex.errors };
  const plan = ex.plan; // recipes (P03) and the layered camera (P05) are expanded to plain P01 objects and tracks first
  const errors = [], bad = (scene, object, field, expected, actual, remedy) => { if (errors.length < 40) errors.push({ scene, object, field, expected, actual: typeof actual === 'string' ? clean(actual, 60) : actual, remedy }); };
  if (!plan || typeof plan !== 'object') return { ok: false, errors: [{ scene: null, object: null, field: 'plan', expected: 'an object', actual: typeof plan, remedy: 'Send one JSON object.' }] };
  if (plan.mode !== '2d') bad(null, null, 'mode', '"2d"', plan.mode, 'Only illustrated 2D is connected to this adapter; 2.5D needs P05.');
  if (!viewOf(plan.aspect)) bad(null, null, 'aspect', FORMATS.map((f) => f.id).join(' | '), plan.aspect, 'Choose one listed aspect.');
  if (!Number.isInteger(plan.fps) || plan.fps < SCENE_LIMITS.fpsMin || plan.fps > SCENE_LIMITS.fpsMax) bad(null, null, 'fps', `integer ${SCENE_LIMITS.fpsMin}-${SCENE_LIMITS.fpsMax}`, plan.fps, 'Use 24, 30 or 60.');
  if (!Number.isInteger(plan.durationFrames) || plan.durationFrames < 1) bad(null, null, 'durationFrames', 'positive integer', plan.durationFrames, 'Give the exact total frames.');
  if (plan.audio?.mode !== 'none' && plan.audio?.mode !== 'narration') bad(null, null, 'audio.mode', '"none" | "narration"', plan.audio?.mode, 'Use { "mode": "none" } for a silent video or { "mode": "narration", "cues": [...] } for narration cues.');
  if (plan.id !== undefined && !SLUG.test(plan.id ?? '')) bad(null, null, 'id', 'lowercase slug', plan.id, 'Use letters, digits and hyphens.');
  const fps = plan.fps, scenes = Array.isArray(plan.scenes) ? plan.scenes : [];
  if (!scenes.length || scenes.length > SCENE_LIMITS.scenes) bad(null, null, 'scenes', `1-${SCENE_LIMITS.scenes} scenes`, scenes.length, 'Add or remove scenes.');
  if (errors.length && (!Number.isInteger(fps) || !viewOf(plan.aspect))) return { ok: false, errors };
  let expectStart = 0; const sceneIds = new Set(), seen = (s) => (sceneIds.has(s) ? true : (sceneIds.add(s), false));
  scenes.forEach((sc, si) => {
    const sid = sc?.id ?? `#${si + 1}`;
    if (!SLUG.test(sc?.id ?? '') || seen(sc.id)) bad(sid, null, 'id', 'unique lowercase slug', sc?.id, 'Give every scene its own id.');
    if (!Number.isInteger(sc?.start) || !Number.isInteger(sc?.end) || sc.end <= sc.start) { bad(sid, null, 'start/end', 'integers, end > start (half-open [start,end))', `${sc?.start}..${sc?.end}`, 'Set whole frame numbers.'); return; }
    if (sc.start !== expectStart) bad(sid, null, 'start', String(expectStart), sc.start, 'Scenes must be ordered and contiguous: each starts where the previous ends.');
    expectStart = sc.end;
    const ticks = ticksOf(sc.end - sc.start, fps);
    if (!Number.isInteger(ticks)) bad(sid, null, 'end', `a length that is a whole 100 ms tick (a multiple of ${fps / gcd(fps, 10)} frames at ${fps} fps)`, sc.end - sc.start, 'Adjust the scene end; durations are never rounded or padded.');
    const ms = ticks * 100;
    if (ms < SCENE_LIMITS.sceneMinMs || ms > SCENE_LIMITS.sceneMaxMs) bad(sid, null, 'duration', `${SCENE_LIMITS.sceneMinMs / 1000}-${SCENE_LIMITS.sceneMaxMs / 1000} s`, `${ms / 1000} s`, 'Split or lengthen the scene.');
    if (sc.background !== undefined && !HEX.test(sc.background)) bad(sid, null, 'background', '#RRGGBB', sc.background, 'Use a hex colour.');
    const objects = Array.isArray(sc.objects) ? sc.objects : [], byId = new Map();
    if (!objects.length || objects.length > SCENE_LIMITS.objects) bad(sid, null, 'objects', `1-${SCENE_LIMITS.objects}`, objects.length, 'Add or remove objects.');
    objects.forEach((o, oi) => {
      const oid = o?.id ?? `#${oi + 1}`, spec = OBJECT_TYPES[o?.type];
      if (!SLUG.test(o?.id ?? '') || o.id === 'bg' || byId.has(o.id)) { bad(sid, oid, 'id', 'unique slug other than "bg"', o?.id, 'Rename the object.'); return; }
      byId.set(o.id, o);
      if (!spec) { bad(sid, oid, 'type', Object.keys(OBJECT_TYPES).join(' | '), o?.type, UNSUPPORTED.some((u) => u.id === o?.type) ? UNSUPPORTED.find((u) => u.id === o.type).reason : 'Use a supported type.'); return; }
      const allowed = new Set([...COMMON, ...spec.required, ...spec.optional]);
      for (const k of Object.keys(o)) if (!allowed.has(k)) bad(sid, oid, k, `one of ${[...allowed].join(', ')}`, 'unknown field', 'Remove the field; unsupported fields are never ignored.');
      for (const k of spec.required) if (o[k] === undefined) bad(sid, oid, k, 'required', 'missing', `Give "${k}".`);
      for (const k of ['x', 'y']) if (o[k] !== undefined && !(finite(o[k]) && o[k] >= SCENE_LIMITS.coordMin && o[k] <= SCENE_LIMITS.coordMax)) bad(sid, oid, k, `number ${SCENE_LIMITS.coordMin}..${SCENE_LIMITS.coordMax}`, o[k], 'Keep it near the canvas.');
      for (const k of ['w', 'h']) if (o[k] !== undefined && !(finite(o[k]) && o[k] > 0 && o[k] <= SCENE_LIMITS.sizeMax)) bad(sid, oid, k, `number >0..${SCENE_LIMITS.sizeMax}`, o[k], 'Use a normalized size.');
      if (o.anchor !== undefined && !(Array.isArray(o.anchor) && o.anchor.length === 2 && o.anchor.every((v) => finite(v) && v >= 0 && v <= 1))) bad(sid, oid, 'anchor', '[ax, ay] each 0..1', JSON.stringify(o.anchor), 'Use [0.5,0.5] for the centre.');
      for (const k of ['fill', 'color']) if (o[k] !== undefined && !HEX.test(o[k])) bad(sid, oid, k, '#RRGGBB', o[k], 'Use a hex colour.');
      if (o.opacity !== undefined && !(finite(o.opacity) && o.opacity >= 0 && o.opacity <= 1)) bad(sid, oid, 'opacity', '0..1', o.opacity, 'Use 0 to 1.');
      if (o.depth !== undefined && !(finite(o.depth) && o.depth >= 0 && o.depth <= 1)) bad(sid, oid, 'depth', '0 (far)..1 (near)', o.depth, 'Use 0 to 1.');
      if (o.radius !== undefined && !(finite(o.radius) && o.radius >= 0 && o.radius <= 0.5)) bad(sid, oid, 'radius', '0..0.5', o.radius, 'Use a fraction of the shorter side.');
      if (o.strokeWidth !== undefined && !(finite(o.strokeWidth) && o.strokeWidth >= 0.5 && o.strokeWidth <= 40)) bad(sid, oid, 'strokeWidth', '0.5..40 px', o.strokeWidth, 'Use a width in pixels.');
      if (o.type === 'line') {
        const p = o.points;
        if (!Array.isArray(p) || p.length < 2 || p.length > SCENE_LIMITS.points || !p.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => finite(v) && v >= SCENE_LIMITS.coordMin && v <= SCENE_LIMITS.coordMax))) bad(sid, oid, 'points', `2-${SCENE_LIMITS.points} [x,y] pairs`, Array.isArray(p) ? p.length : typeof p, 'Give bounded point pairs.');
      }
      if (o.dash !== undefined && typeof o.dash !== 'boolean') bad(sid, oid, 'dash', 'true | false', o.dash, 'Use a boolean; true draws a dashed stroke.');
      if (o.type === 'circle' || o.type === 'arc') { if (!(finite(o.r) && o.r > 0 && o.r <= 1)) bad(sid, oid, 'r', 'number >0..1 (a fraction of the shorter side)', o.r, 'Use a fraction of the shorter side of the canvas.'); }
      if (o.type === 'arc') {
        if (!(finite(o.start) && o.start >= -360 && o.start <= 360)) bad(sid, oid, 'start', 'degrees -360..360 (0 = right, clockwise is positive)', o.start, 'Use degrees.');
        if (!(finite(o.sweep) && o.sweep !== 0 && Math.abs(o.sweep) <= 360)) bad(sid, oid, 'sweep', 'degrees, not 0, at most 360 either way', o.sweep, 'Use degrees; positive sweeps clockwise.');
        if (o.sector !== undefined && typeof o.sector !== 'boolean') bad(sid, oid, 'sector', 'true | false', o.sector, 'Use a boolean.');
      }
      if (o.type === 'polygon' || o.type === 'arrow') {
        const p = o.points, lo = o.type === 'arrow' ? 2 : 3, hi = o.type === 'arrow' ? 2 : SCENE_LIMITS.points;
        if (!Array.isArray(p) || p.length < lo || p.length > hi || !p.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => finite(v) && v >= SCENE_LIMITS.coordMin && v <= SCENE_LIMITS.coordMax))) bad(sid, oid, 'points', o.type === 'arrow' ? 'exactly 2 [x, y] points (tail, head)' : `${lo}-${hi} [x, y] points`, Array.isArray(p) ? p.length : typeof p, 'Give normalized points near the canvas.');
      }
      if (o.type === 'text') {
        if (typeof o.text !== 'string' || !o.text.trim() || o.text.length > SCENE_LIMITS.text || /[<>]/.test(o.text)) bad(sid, oid, 'text', `1-${SCENE_LIMITS.text} characters, no < or >`, o.text?.length, 'Shorten the text.');
        else if (finite(o.w) && finite(o.h) && textPx(o, viewOf(plan.aspect)) < 12) bad(sid, oid, 'text', 'text that fits its box at 12 px or larger', `${o.text.length} characters`, 'Shorten the text or make the box wider or taller.');
      }
      if (o.type === 'image' && !assets[o.assetId]?.sha) bad(sid, oid, 'assetId', 'an approved library picture id', o.assetId, 'Choose an id from the capability list; ids are never invented.');
    });
    const tracks = Array.isArray(sc.tracks) ? sc.tracks : [];
    if (tracks.length > SCENE_LIMITS.tracks) bad(sid, null, 'tracks', `at most ${SCENE_LIMITS.tracks}`, tracks.length, 'Remove tracks.');
    const pairs = new Set();
    tracks.forEach((t, ti) => {
      const tid = `${t?.target}.${t?.property}`, o = byId.get(t?.target);
      if (!o) { bad(sid, t?.target ?? `#${ti + 1}`, 'target', 'an object id of this scene', t?.target, 'Use an existing object id.'); return; }
      if (!Object.hasOwn(TRACK_PROPS, t.property)) { bad(sid, o.id, 'property', Object.keys(TRACK_PROPS).join(' | '), t.property, 'Only these properties can animate.'); return; }
      if (pairs.has(tid)) bad(sid, o.id, 'property', 'one track per property', t.property, 'Merge the keyframes.'); pairs.add(tid);
      const interp = t.interpolation ?? 'linear', keys = Array.isArray(t.keys) ? t.keys : [];
      if (!INTERPOLATIONS.includes(interp)) bad(sid, o.id, 'interpolation', INTERPOLATIONS.join(' | '), interp, 'Use a listed value.');
      if (t.property === 'visible' && interp !== 'hold') bad(sid, o.id, 'interpolation', '"hold"', interp, 'Visibility switches; it cannot blend.');
      if (keys.length < 2 || keys.length > SCENE_LIMITS.keys) { bad(sid, o.id, 'keys', `2-${SCENE_LIMITS.keys} keyframes`, keys.length, 'Add or remove keyframes.'); return; }
      let last = -1;
      keys.forEach((k, ki) => {
        if (!Number.isInteger(k?.frame) || k.frame < sc.start || k.frame >= sc.end) bad(sid, o.id, `${t.property}.keys[${ki}].frame`, `integer in [${sc.start},${sc.end})`, k?.frame, 'Keep every keyframe inside its scene.');
        else if (k.frame <= last) bad(sid, o.id, `${t.property}.keys[${ki}].frame`, 'strictly increasing', k.frame, 'Order the keyframes.');
        else last = k.frame;
        if (t.property === 'visible') { if (typeof k?.value !== 'boolean') bad(sid, o.id, `visible.keys[${ki}].value`, 'true | false', k?.value, 'Use a boolean.'); }
        else if (!(finite(k?.value) && k.value >= RANGE[t.property][0] && k.value <= RANGE[t.property][1])) bad(sid, o.id, `${t.property}.keys[${ki}].value`, `number ${RANGE[t.property][0]}..${RANGE[t.property][1]}`, k?.value, 'Keep the value in range.');
      });
      if ((o.type === 'line' || o.type === 'polygon' || o.type === 'arrow') && (t.property === 'rotation' || t.property === 'scale')) bad(sid, o.id, 'property', `x | y | opacity | visible for a ${o.type}`, t.property, 'Change its points instead of rotating or scaling it.');
    });
    for (const o of byId.values()) {
      const tx = tracks.find((t) => t.target === o.id && t.property === 'x'), ty = tracks.find((t) => t.target === o.id && t.property === 'y');
      if (tx && ty && (tx.interpolation ?? 'linear') !== (ty.interpolation ?? 'linear')) bad(sid, o.id, 'interpolation', 'the same for x and y of one object', `${tx.interpolation ?? 'linear'} / ${ty.interpolation ?? 'linear'}`, 'Use one interpolation for both.');
      if (tx && ty && (tx.interpolation ?? 'linear') === 'ease-in-out' && JSON.stringify(tx.keys?.map((k) => k.frame)) !== JSON.stringify(ty.keys?.map((k) => k.frame))) bad(sid, o.id, 'keys', 'identical key frames for x and y when easing', 'different', 'Use the same frames for x and y, or use linear.');
    }
  });
  if (plan.audio?.mode === 'narration') checkNarrationCues(plan, scenes, bad);
  if (Number.isInteger(plan.durationFrames) && scenes.length && expectStart !== plan.durationFrames) bad(null, null, 'durationFrames', `the last scene's end (${expectStart})`, plan.durationFrames, 'The scenes must cover the whole duration exactly; nothing is padded or dropped.');
  if (Number.isInteger(plan.durationFrames) && Number.isInteger(fps) && (plan.durationFrames * 1000) / fps > SCENE_LIMITS.totalMaxMs) bad(null, null, 'durationFrames', `at most ${SCENE_LIMITS.totalMaxMs / 1000} s`, `${(plan.durationFrames / fps).toFixed(1)} s`, 'Plan a part of up to 300 s; long films are assembled from parts.');
  return { ok: errors.length === 0, errors };
}
const CUE_FIELDS = ['id', 'scene', 'start', 'end', 'text', 'source'];
/** Narration cues: each names its scene and a frame window inside it; the window is the slot a recording must fit. Nothing is padded or trimmed. */
function checkNarrationCues(plan, scenes, bad) {
  const cues = plan.audio.cues, fps = plan.fps;
  for (const k of Object.keys(plan.audio)) if (!['mode', 'cues', 'music'].includes(k)) bad(null, null, `audio.${k}`, 'mode | cues | music', 'unknown field', 'Remove the field.');
  if (plan.audio.music !== undefined) {
    const m = plan.audio.music;
    if (!m || typeof m !== 'object' || Object.keys(m).some((k) => !['name', 'gainDb', 'duckDb', 'rights'].includes(k)) || typeof m.rights !== 'string' || m.rights.trim().length < 8 || !(m.gainDb >= -40 && m.gainDb <= 0) || !(m.duckDb >= 0 && m.duckDb <= 24)) bad(null, null, 'audio.music', '{ name, gainDb -40..0, duckDb 0..24, rights: who owns it and the licence }', JSON.stringify(m)?.slice(0, 60), 'Music is a local file chosen at export; state its rights.');
  }
  if (!Array.isArray(cues) || !cues.length || cues.length > 60) { bad(null, null, 'audio.cues', '1-60 cues', Array.isArray(cues) ? cues.length : typeof cues, 'Add or remove cues.'); return; }
  const ids = new Set(), byScene = new Map();
  cues.forEach((c, i) => {
    const cid = c?.id ?? `#${i + 1}`;
    for (const k of Object.keys(c ?? {})) if (!CUE_FIELDS.includes(k)) bad(null, cid, k, CUE_FIELDS.join(' | '), 'unknown field', 'Remove the field; per-cue gain and speed are not stored in a lesson.');
    if (!SLUG.test(c?.id ?? '') || ids.has(c.id)) { bad(null, cid, 'id', 'unique lowercase slug', c?.id, 'Give every cue its own id.'); return; } ids.add(c.id);
    const sc = scenes.find((x) => x?.id === c.scene);
    if (!sc) { bad(null, cid, 'scene', 'an existing scene id', c.scene, 'Name the scene the cue belongs to.'); return; }
    if (typeof c.text !== 'string' || !c.text.trim() || c.text.length > 400 || /[<>]/.test(c.text)) bad(sc.id, cid, 'text', '1-400 characters, no < or >', typeof c.text === 'string' ? c.text.length : typeof c.text, 'Shorten or fix the text.');
    if (c.source !== undefined && c.source !== 'recording' && c.source !== 'text-only') bad(sc.id, cid, 'source', 'recording | text-only', c.source, 'A cue is either a recording to import or caption text only.');
    if (!Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < sc.start || c.end > sc.end || c.end <= c.start) { bad(sc.id, cid, 'start/end', `integers inside [${sc.start},${sc.end}), end > start`, `${c.start}..${c.end}`, 'Keep the cue inside its scene.'); return; }
    if (!Number.isInteger(ticksOf(c.start - sc.start, fps)) || !Number.isInteger(ticksOf(c.end - c.start, fps))) bad(sc.id, cid, 'start/end', 'whole 100 ms ticks', `${c.start}..${c.end}`, 'Move the cue to a whole tick; it is never rounded.');
    const list = byScene.get(sc.id) ?? []; for (const o of list) if (c.start < o.end && o.start < c.end) bad(sc.id, cid, 'start/end', `no overlap with cue ${o.id}`, `${c.start}..${c.end}`, 'Narration cues in one scene must not overlap.'); list.push(c); byScene.set(sc.id, list);
  });
}
function gcd(a, b) { return b ? gcd(b, a % b) : a; }
const textPx = (o, view) => (view ? Math.floor(Math.min(o.h * view[1] * 0.72, (o.w * view[0] * 1.92) / Math.max(1, o.text.length))) : 0);

/** A checked plan -> an ordinary schemaVersion 1 lesson. Throws with every error if the plan is not valid. */
export function planToLesson(plan0, { assets = {} } = {}) {
  const checked = checkScenePlan(plan0, { assets });
  if (!checked.ok) throw new Error(`The scene plan is not valid: ${checked.errors.slice(0, 6).map((e) => `${e.scene ?? 'plan'}${e.object ? `/${e.object}` : ''} ${e.field}: expected ${e.expected}, got ${e.actual}. ${e.remedy}`).join(' | ')}`);
  const plan = expandPlan(plan0, { assets }).plan, [W, H] = viewOf(plan.aspect), fps = plan.fps, used = new Set(), credits = new Set();
  const px = (nx, nw, ax) => nx * W - ax * nw * W, py = (ny, nh, ay) => ny * H - ay * nh * H;
  const lessonScenes = plan.scenes.map((sc) => {
    const ticks = ticksOf(sc.end - sc.start, fps), T = (frame) => Math.min(Math.max(0, ticks - 1), Math.round(ticksOf(frame - sc.start, fps))), events = []; // a key on the last frame lands on the last whole tick, never past the scene
    const ADD = (id, kind, geom, style) => events.push({ tick: 0, op: 'ADD', id, kind, geom, style });
    ADD('bg', 'rect', [0, 0, W, H, 0], { fill: sc.background ?? '#FFFFFF', color: sc.background ?? '#FFFFFF', width: 1 });
    const ordered = sc.objects.map((o, i) => ({ o, i })).sort((a, b) => (a.o.depth ?? 0.5) - (b.o.depth ?? 0.5) || a.i - b.i || (a.o.id < b.o.id ? -1 : 1)).map((x) => x.o);
    const base = new Map(); // object id -> placed x, y (normalized) that translation tracks are measured from
    for (const o of ordered) {
      const [ax, ay] = o.anchor ?? [0.5, 0.5], style = { ...(o.opacity !== undefined && o.opacity < 1 ? { opacity: Math.round(o.opacity * 1000) } : {}) };
      base.set(o.id, [o.x ?? 0, o.y ?? 0]);
      if (o.type === 'rect') ADD(o.id, 'rect', [Math.round(px(o.x, o.w, ax)), Math.round(py(o.y, o.h, ay)), Math.round(o.w * W), Math.round(o.h * H), Math.round((o.radius ?? 0) * Math.min(o.w * W, o.h * H))], { ...style, fill: o.fill ?? '#CCCCCC', color: o.color ?? o.fill ?? '#CCCCCC', width: o.strokeWidth ?? 1 });
      else if (o.type === 'ellipse') ADD(o.id, 'ellipse', [Math.round(px(o.x, o.w, ax) + (o.w * W) / 2), Math.round(py(o.y, o.h, ay) + (o.h * H) / 2), Math.round((o.w * W) / 2), Math.round((o.h * H) / 2)], { ...style, fill: o.fill ?? '#CCCCCC', color: o.color ?? o.fill ?? '#CCCCCC', width: o.strokeWidth ?? 1 });
      else if (o.type === 'line') {
        const pts = o.points.map(([x, y]) => [Math.round((x + (o.x ?? 0)) * W), Math.round((y + (o.y ?? 0)) * H)]);
        if (pts.length === 2) ADD(o.id, 'line', [pts[0][0], pts[0][1], pts[1][0], pts[1][1]], { ...style, color: o.color ?? '#555555', width: o.strokeWidth ?? 3, ...(o.dash ? { dash: [10, 8] } : {}) });
        else ADD(o.id, 'path', [[[0, ...pts[0]], ...pts.slice(1).map((p) => [1, ...p])]], { ...style, color: o.color ?? '#555555', width: o.strokeWidth ?? 3, ...(o.dash ? { dash: [10, 8] } : {}) });
        base.set(o.id, [o.x ?? 0, o.y ?? 0]);
      } else if (o.type === 'circle') {
        ADD(o.id, 'circle', [Math.round(o.x * W), Math.round(o.y * H), Math.max(1, Math.round(o.r * Math.min(W, H)))], { ...style, ...(o.fill ? { fill: o.fill } : {}), color: o.color ?? o.fill ?? '#555555', width: o.strokeWidth ?? 3, ...(o.dash ? { dash: [10, 8] } : {}) });
      } else if (o.type === 'polygon') {
        ADD(o.id, 'polygon', [o.points.map(([x, y]) => [Math.round((x + (o.x ?? 0)) * W), Math.round((y + (o.y ?? 0)) * H)]), true], { ...style, ...(o.fill ? { fill: o.fill } : {}), color: o.color ?? o.fill ?? '#555555', width: o.strokeWidth ?? 3, ...(o.dash ? { dash: [10, 8] } : {}) });
        base.set(o.id, [o.x ?? 0, o.y ?? 0]);
      } else if (o.type === 'arc') {
        ADD(o.id, 'arc', [Math.round(o.x * W), Math.round(o.y * H), Math.max(1, Math.round(o.r * Math.min(W, H))), Math.round(o.start * 10), Math.round(o.sweep * 10), o.sector === true], { ...style, ...(o.fill ? { fill: o.fill } : {}), color: o.color ?? o.fill ?? '#555555', width: o.strokeWidth ?? 3, ...(o.dash ? { dash: [10, 8] } : {}) });
      } else if (o.type === 'arrow') {
        const [a, b] = o.points.map(([x, y]) => [Math.round((x + (o.x ?? 0)) * W), Math.round((y + (o.y ?? 0)) * H)]);
        ADD(o.id, 'arrow', [a[0], a[1], b[0], b[1], 14], { ...style, color: o.color ?? '#555555', width: o.strokeWidth ?? 3 });
        base.set(o.id, [o.x ?? 0, o.y ?? 0]);
      } else if (o.type === 'text') {
        const size = textPx(o, [W, H]);
        ADD(o.id, 'diagramText', [Math.round(px(o.x, o.w, ax) + (o.w * W) / 2), Math.round(py(o.y, o.h, ay) + (o.h * H) / 2 + size * 0.35), o.text.trim(), 1], { ...style, color: o.color ?? '#121212', fontSize: [1, Math.min(200, size)] });
      } else if (o.type === 'image') {
        const a = assets[o.assetId], k = Math.min((o.w * W) / a.w, (o.h * H) / a.h), iw = a.w * k, ih = a.h * k;
        used.add(o.assetId); if (a.credit) credits.add(a.credit);
        ADD(o.id, 'image', [o.assetId, Math.round(px(o.x, o.w, ax) + (o.w * W - iw) / 2), Math.round(py(o.y, o.h, ay) + (o.h * H - ih) / 2), Math.max(1, Math.round(iw)), Math.max(1, Math.round(ih)), 0], style);
      }
    }
    // tracks: translation (x and y together), then opacity, rotation, scale and visibility, each from the same tick-snapped frames
    for (const o of ordered) {
      const mine = (p) => (sc.tracks ?? []).find((t) => t.target === o.id && t.property === p), [bx, by] = base.get(o.id);
      const tx = mine('x'), ty = mine('y');
      if (tx || ty) {
        const frames = [...new Set([...(tx?.keys ?? []), ...(ty?.keys ?? [])].map((k) => k.frame))].sort((a, b) => a - b), interp = (tx ?? ty).interpolation ?? 'linear';
        const off = (f) => [Math.round(((tx ? valueAt(tx, f) : bx) - bx) * W), Math.round(((ty ? valueAt(ty, f) : by) - by) * H)];
        const first = off(frames[0]); if (first[0] || first[1]) events.push({ tick: 0, op: 'ANIMATE', id: o.id, property: 1, to: first, duration: 0, easing: 0 });
        for (let i = 1; i < frames.length; i++) {
          const a = T(frames[i - 1]), b = T(frames[i]);
          if (interp === 'hold') events.push({ tick: b, op: 'ANIMATE', id: o.id, property: 1, to: off(frames[i]), duration: 0, easing: 0 });
          else events.push({ tick: a, op: 'ANIMATE', id: o.id, property: 1, to: off(frames[i]), duration: Math.max(0, b - a), easing: EASE[interp] });
        }
      }
      for (const [prop, code, conv] of [['opacity', 4, (v) => Math.round(v * 1000)], ['rotation', 2, (v) => Math.round(v * 10)], ['scale', 3, (v) => Math.round(v * 1000)]]) {
        const t = mine(prop); if (!t) continue; const interp = t.interpolation ?? 'linear';
        events.push({ tick: 0, op: 'ANIMATE', id: o.id, property: code, to: conv(valueAt(t, t.keys[0].frame)), duration: 0, easing: 0 });
        for (let i = 1; i < t.keys.length; i++) {
          const a = T(t.keys[i - 1].frame), b = T(t.keys[i].frame);
          events.push(interp === 'hold' ? { tick: b, op: 'ANIMATE', id: o.id, property: code, to: conv(t.keys[i].value), duration: 0, easing: 0 } : { tick: a, op: 'ANIMATE', id: o.id, property: code, to: conv(t.keys[i].value), duration: Math.max(0, b - a), easing: EASE[interp] });
        }
      }
      const tv = mine('visible'); if (tv) for (const k of tv.keys) events.push({ tick: T(k.frame), op: 'SET_VISIBLE', id: o.id, visible: k.value });
    }
    return { id: sc.id, title: clean(sc.title ?? sc.id, 80), durationTicks: ticks, view: [W, H], events, creditsHere: false };
  });
  if (credits.size) { // attribution travels inside the video, as the recipes do
    const last = lessonScenes[lessonScenes.length - 1], lines = [...credits], top = H - 12 - lines.length * 24;
    last.events.push({ tick: 0, op: 'ADD', id: 'credit-bg', kind: 'rect', geom: [0, top - 22, W, H - top + 22, 0], style: { fill: '#000000', color: '#000000', opacity: 700 } });
    lines.forEach((line, i) => last.events.push({ tick: 0, op: 'ADD', id: `credit-${i + 1}`, kind: 'diagramText', geom: [Math.round(W / 2), top + i * 24, line, 1], style: { color: '#FFFFFF', fontSize: [1, 16] } }));
  }
  for (const s of lessonScenes) { delete s.creditsHere; s.events = s.events.map((e, i) => ({ e, i })).sort((a, b) => a.e.tick - b.e.tick || a.i - b.i).map((x) => x.e); }
  return {
    schemaVersion: 1,
    metadata: { lessonId: `video-${plan.id ?? 'scene-plan'}`.slice(0, 60), revision: plan.revision ?? 1, title: clean(plan.title ?? 'Scene plan', 80), locale: plan.language ?? 'en-IN', classLevel: 1, subject: 'Video', chapter: 'Scene plan', division: 'A',
      objectives: [clean(plan.title ?? 'Scene plan', 80)], sourceRefs: [`Scene plan ${plan.id ?? 'unnamed'} revision ${plan.revision ?? 1}`], layout: 0 },
    ...(used.size ? { assets: [...used].map((id) => ({ id, kind: 1, sha256: assets[id].sha, sizeBytes: assets[id].bytes, mime: assets[id].mime, width: assets[id].w, height: assets[id].h, durationTicks: 0, alt: clean(assets[id].label ?? id, 120) })) } : {}),
    main: lessonScenes.map((s) => s.id), scenes: lessonScenes,
    ...(plan.audio?.mode === 'narration' ? { narration: plan.audio.cues.map((c) => { const sc = plan.scenes.find((x) => x.id === c.scene); return { id: c.id, scene: c.scene, startTick: Math.round(ticksOf(c.start - sc.start, fps)), durationTicks: Math.round(ticksOf(c.end - c.start, fps)), text: clean(c.text, 400), audio: null, offsetTicks: 0 }; }) } : {}),
  };
}

const PATCHABLE = Object.freeze(['x', 'y', 'w', 'h', 'fill', 'color', 'text', 'opacity', 'depth', 'radius', 'strokeWidth']);
/**
 * A typed, revision-scoped edit: { baseRevision, scene, object, set?: {field: value}, track?: {property, keys, interpolation} }. Returns a NEW plan
 * (the original is never touched) with revision + 1, or the errors. Stale revisions, locked fields ("scene/object/field" in plan.locks), unknown
 * ids and out-of-range values are refused, and the whole result is checked again before it is returned.
 */
export function applyScenePatch(plan, patch, { assets = {} } = {}) {
  const fail = (field, expected, actual, remedy) => ({ ok: false, errors: [{ scene: patch?.scene ?? null, object: patch?.object ?? null, field, expected, actual, remedy }] });
  if (!patch || patch.baseRevision !== (plan.revision ?? 1)) return fail('baseRevision', String(plan.revision ?? 1), patch?.baseRevision, 'The plan changed after you copied it. Read the current revision and send the edit again.');
  const next = JSON.parse(JSON.stringify(plan)), sc = next.scenes?.find((s) => s.id === patch.scene);
  if (!sc) return fail('scene', 'an existing scene id', patch.scene, 'Use a scene id from the plan.');
  if (patch.recipe) { // change a typed recipe input (numbers, labels, colours); the recipe re-expands, nothing else is recomputed
    const rec = (sc.recipes ?? []).find((r) => r.id === patch.recipe);
    if (!rec) return fail('recipe', 'a recipe id of that scene', patch.recipe, 'Use a recipe id from the scene.');
    if ((plan.locks ?? []).includes(`${sc.id}/${rec.id}/params`)) return fail('params', 'an unlocked recipe', 'locked', 'Unlock the recipe first.');
    rec.params = { ...rec.params, ...(patch.params ?? {}) }; next.revision = (plan.revision ?? 1) + 1;
    const c = checkScenePlan(next, { assets });
    return c.ok ? { ok: true, plan: next, errors: [] } : { ok: false, errors: c.errors };
  }
  const o = sc.objects?.find((x) => x.id === patch.object);
  if (!o) return fail('object', 'an existing object id', patch.object, 'Use an object id from that scene.');
  for (const [k, v] of Object.entries(patch.set ?? {})) {
    if (!PATCHABLE.includes(k)) return fail(k, PATCHABLE.join(', '), k, 'Only these fields can be edited.');
    if ((plan.locks ?? []).includes(`${sc.id}/${o.id}/${k}`)) return fail(k, 'an unlocked field', 'locked', 'Unlock the field first.');
    o[k] = v;
  }
  if (patch.track) {
    const p = patch.track.property;
    if ((plan.locks ?? []).includes(`${sc.id}/${o.id}/${p}`)) return fail(p, 'an unlocked field', 'locked', 'Unlock the field first.');
    sc.tracks = (sc.tracks ?? []).filter((t) => !(t.target === o.id && t.property === p)); sc.tracks.push({ target: o.id, property: p, keys: patch.track.keys, interpolation: patch.track.interpolation ?? 'linear' });
  }
  next.revision = (plan.revision ?? 1) + 1;
  const c = checkScenePlan(next, { assets });
  return c.ok ? { ok: true, plan: next, errors: [] } : { ok: false, errors: c.errors };
}
