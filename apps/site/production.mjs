// Production -> World -> Scene -> Shot (ADR 0128): a private authoring model that lowers to one ordinary schemaVersion 1
// lesson for the existing compiler and player. Pure and deterministic: no DOM, clock, random value or new opcode.
//
// A world is `{ id, mode: '2d' | '3d', events, motion }`: `events` build it (tick ignored), `motion` is what happens in it,
// in world ticks. Only motion changes state; shots only look. Every native scene boundary re-states the world as it is at
// that exact tick, which is why motion must be linear: a linear track can be cut anywhere without error.
/* global structuredClone */
import { buildLesson } from './recipes.mjs';
import { sanitizeProject } from './project.mjs';

export const PRODUCTION_LIMITS = Object.freeze({ ticks: 3000, scenes: 60, shots: 300, nativeScenes: 100, minShotTicks: 5, worlds: 12, events: 2000 });

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const SPATIAL_MOTION = new Set(['MOVE', 'ROTATE', 'SPIN', 'CRANK', 'CUT', 'CLIP', 'SHOW', 'HIDE']);
const FLAT_MOTION = new Set(['ANIMATE', 'SET_VISIBLE']);
const array = (v) => (Array.isArray(v) ? v : []);
const isTick = (v) => Number.isInteger(v) && v >= 0;
const interval = (v) => Array.isArray(v) && v.length === 2 && isTick(v[0]) && isTick(v[1]) && v[1] > v[0];
const lerp = (a, b, u) => a.map((x, i) => Math.round(x + (b[i] - x) * u));
const vec = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

/** The channel a motion event writes: two events on one channel may not overlap. */
const channel = (e) => `${e.id}/${e.op === 'SPATIAL_TRACK' ? (e.track === 'HIDE' ? 'SHOW' : e.track) : e.op}`;

/** Structural checks. The existing compiler still validates everything that is lowered. */
export function validateProduction(p) {
  const diagnostics = [];
  const bad = (code, path, message) => diagnostics.push({ code, path, severity: 'error', message });
  const done = () => ({ ok: diagnostics.length === 0, diagnostics });
  if (!p || p.production !== 1 || !ID.test(p.id ?? '')) { bad('INVALID', '/', 'A production needs production: 1 and a plain id.'); return done(); }
  if (!['16:9', '9:16'].includes(p.output?.aspect)) bad('INVALID', '/output/aspect', 'aspect must be 16:9 or 9:16.');
  if (!array(p.facts).every((f) => typeof f?.text === 'string' && typeof f.source === 'string' && f.source.trim())) bad('MISSING_SOURCE', '/facts', 'Every fact needs its source.');
  const worlds = new Map();
  const ids = new Set([p.id]);
  const unique = (id, path) => {
    if (!ID.test(id ?? '') || ids.has(id)) bad('DUPLICATE_ID', path, `id ${String(id).slice(0, 40)} is missing, repeated or not plain.`);
    ids.add(id);
  };
  // External 3D pins (Pack 01): exact assetId + revision + digest. Never "latest", never a 2D fallback, never unresolved.
  const pins = array(p.externalPins);
  if (pins.length) {
    if (!array(p.worlds).some((w) => w?.mode === '3d')) bad('EXTERNAL_IN_2D', '/externalPins', 'External 3D assets need a 3D world; a 2D production never uses them and does not fall back.');
    pins.forEach((x, i) => {
      const at = `/externalPins/${i}`;
      if (!ID.test(x?.id ?? '') || !/^[a-z][a-z0-9-]{2,63}$/.test(x?.assetId ?? '') || !Number.isInteger(x?.revision) || x.revision < 1 || !/^[0-9a-f]{64}$/.test(x?.sha256 ?? '')) return bad('INVALID_PIN', at, 'A pin needs a plain id, assetId, whole revision and the artifact sha256.');
      if (!array(p.assets).some((a) => a?.id === x.id && a.sha256 === x.sha256)) bad('UNRESOLVED_EXTERNAL', at, `${x.assetId}@r${x.revision} has not been resolved into this production's assets; resolve it before compiling (a required missing asset blocks final-ready status).`);
    });
  }
  if (!array(p.worlds).length || p.worlds.length > PRODUCTION_LIMITS.worlds) bad('LIMIT', '/worlds', `1 to ${PRODUCTION_LIMITS.worlds} worlds.`);
  array(p.worlds).forEach((w, i) => {
    const path = `/worlds/${i}`;
    unique(w?.id, path);
    if (!['2d', '3d'].includes(w?.mode)) return bad('UNSUPPORTED_MODE', path, 'A world is 2d or 3d; both in one world is not supported.');
    if (array(w.events).length + array(w.motion).length > PRODUCTION_LIMITS.events) bad('LIMIT', path, 'Too many events in one world.');
    const objects = new Set(array(w.events).map((e) => e.id).filter(Boolean));
    const busy = new Map();
    const spins = new Set();
    const turns = new Set();
    array(w.motion).forEach((e, j) => {
      const at = `${path}/motion/${j}`;
      if (!objects.has(e?.id)) return bad('MISSING_REF', at, `no object ${String(e?.id).slice(0, 40)} in this world.`);
      if (!isTick(e.tick) || !isTick(e.duration ?? 0)) return bad('INVALID_TIME', at, 'tick and duration are whole ticks.');
      if (w.mode === '3d') {
        if (e.op !== 'SPATIAL_TRACK' || !SPATIAL_MOTION.has(e.track)) return bad('UNSUPPORTED_ACTION', at, `${e.op} ${e.track ?? ''} cannot be carried across shots.`);
        if (e.track === 'SPIN') spins.add(e.id);
        if (e.track === 'ROTATE') turns.add(e.id);
      } else {
        if (!FLAT_MOTION.has(e.op)) return bad('UNSUPPORTED_ACTION', at, `${e.op} cannot be carried across shots.`);
        if (e.op === 'ANIMATE' && (e.property !== 1 || e.easing !== 0 || !vec(e.to, 2))) return bad('UNSUPPORTED_ACTION', at, 'Only linear movement (property 1, easing 0) can be carried across shots.');
      }
      const key = channel(e);
      const end = e.tick + (e.duration ?? 0);
      if (array(busy.get(key)).some(([a, b]) => e.tick < b && end > a)) bad('WRITE_CONFLICT', at, `two actions write ${key} at the same time.`);
      busy.set(key, [...array(busy.get(key)), [e.tick, end]]);
    });
    for (const id of spins) if (turns.has(id)) bad('UNSUPPORTED_ACTION', path, `${id} both spins and rotates; that pose cannot be restated.`);
    worlds.set(w.id, w);
  });
  if (!array(p.scenes).length || p.scenes.length > PRODUCTION_LIMITS.scenes) bad('LIMIT', '/scenes', `1 to ${PRODUCTION_LIMITS.scenes} scenes.`);
  let total = 0; let shots = 0; let native = 0;
  const clock = new Map();
  array(p.scenes).forEach((s, i) => {
    const path = `/scenes/${i}`;
    unique(s?.id, path);
    const world = worlds.get(s?.worldId);
    if (!world) bad('MISSING_REF', path, `no world ${String(s?.worldId).slice(0, 40)}.`);
    if (!array(s?.shots).length) return bad('INVALID', path, 'A scene needs a shot.');
    native += world?.mode === '3d' ? s.shots.length : 1;
    s.shots.forEach((shot, j) => {
      const at = `${path}/shots/${j}`;
      unique(shot?.id, at);
      shots += 1;
      if (!interval(shot?.source)) return bad('INVALID_TIME', at, 'source is [start, end) in whole world ticks.');
      const [a, b] = shot.source;
      if (b - a < PRODUCTION_LIMITS.minShotTicks) bad('INVALID_TIME', at, `a shot lasts at least ${PRODUCTION_LIMITS.minShotTicks} ticks.`);
      if (j > 0 && s.shots[j - 1].source?.[1] !== a) bad('GAP_OR_OVERLAP', at, 'shots in a scene follow each other with no gap or overlap.');
      if (a < (clock.get(s.worldId) ?? 0)) bad('TIME_REWIND', at, 'a world’s time only moves forward.');
      clock.set(s.worldId, b);
      total += b - a;
      if (shot.cut && shot.cut !== 'hard') bad('UNSUPPORTED_CUT', at, 'Only hard cuts are supported.');
      if (world?.mode === '3d') {
        for (const f of [shot.camera, shot.camera?.to]) if (f && !(vec(f.eye, 3) && vec(f.target, 3) && f.fov >= 15 && f.fov <= 90)) bad('INVALID_CAMERA', at, 'a 3D camera needs eye, target (metres) and fov 15 to 90.');
        if (!shot.camera) bad('INVALID_CAMERA', at, 'a 3D shot needs a camera.');
        const c = shot.camera;
        if (c && [c.to, c.orbit, c.follow].filter(Boolean).length > 1) bad('INVALID_CAMERA', at, 'a shot has one camera movement: move, orbit or tracking.');
        if (c?.orbit && !(Number.isFinite(c.orbit) && Math.abs(c.orbit) <= 360)) bad('INVALID_CAMERA', at, 'an orbit is within 360 degrees.');
        if (c?.follow && !array(world.events).some((e) => e.id === c.follow && e.op === 'SPATIAL_OBJECT')) bad('MISSING_REF', at, `no object ${String(c.follow).slice(0, 40)} to track.`);
      } else if (world) {
        for (const f of [shot.camera, shot.camera?.to]) if (f && !(Number.isInteger(f.cx) && Number.isInteger(f.cy) && f.zoom >= 1000 && f.zoom <= 8000)) bad('INVALID_CAMERA', at, 'a 2D camera needs cx, cy and zoom 1000 to 8000.');
      }
    });
  });
  if (total > PRODUCTION_LIMITS.ticks) bad('BUDGET', '/scenes', `${total / 10} s is over the ${PRODUCTION_LIMITS.ticks / 10} s limit.`);
  if (shots > PRODUCTION_LIMITS.shots) bad('BUDGET', '/scenes', `${shots} shots is over ${PRODUCTION_LIMITS.shots}.`);
  if (native > PRODUCTION_LIMITS.nativeScenes) bad('BUDGET', '/scenes', `${native} native scenes (one per 3D shot) is over ${PRODUCTION_LIMITS.nativeScenes}.`);
  return done();
}

/* Quaternions [x, y, z, w], in the order the runtime applies Euler tenths: x first, then y, then z. */
const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];
const turn = (axis, radians) => {
  const n = Math.hypot(...axis) || 1; const s = Math.sin(radians / 2);
  return [(axis[0] / n) * s, (axis[1] / n) * s, (axis[2] / n) * s, Math.cos(radians / 2)];
};
const TENTH = Math.PI / 1800;
const fromEuler = ([x, y, z]) => mul(turn([0, 0, 1], z * TENTH), mul(turn([0, 1, 0], y * TENTH), turn([1, 0, 0], x * TENTH)));
const toEuler = ([x, y, z, w]) => {
  const m20 = 2 * (x * z - w * y);
  const out = Math.abs(m20) > 0.999999
    ? [0, Math.asin(-Math.sign(m20)), Math.atan2(-2 * (x * y - w * z), 1 - 2 * (x * x + z * z))]
    : [Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + y * y)), Math.asin(-m20), Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z))];
  return out.map((r) => Math.round(r / TENTH));
};

/**
 * The events of world ticks [a, b): the world as it stands at `a`, then what is left of each action inside the range.
 * Exported so continuity can be checked directly.
 */
export function sliceWorld(world, a, b) {
  const setup = structuredClone(array(world.events)).map((e) => ({ ...e, tick: 0 }));
  const objects = new Map(setup.filter((e) => e.op === 'SPATIAL_OBJECT' || e.op === 'ADD').map((e) => [e.id, e]));
  const motion = [...array(world.motion)].sort((x, y) => x.tick - y.tick);
  const out = [];
  const position = new Map(); const rotation = new Map(); const offset = new Map(); const visible = new Map();
  const spun = new Map(); const held = new Map(); const covered = new Set();
  for (const e of motion) {
    const d = e.duration ?? 0; const end = e.tick + d;
    const from = Math.max(e.tick, a); const to = Math.min(end, b);
    const live = d > 0 && to > from;
    const u = (t) => (d ? Math.max(0, Math.min(1, (t - e.tick) / d)) : t >= e.tick ? 1 : 0);
    const emit = (extra) => out.push({ ...e, tick: from - a, ...extra });
    const instant = e.op === 'SET_VISIBLE' || e.track === 'SHOW' || e.track === 'HIDE';
    if (instant) {
      if (e.tick <= a) visible.set(e.id, e.op === 'SET_VISIBLE' ? e.visible : e.track === 'SHOW');
      else if (e.tick < b) out.push({ ...e, tick: e.tick - a });
    } else if (e.op === 'ANIMATE') {
      const start = offset.get(e.id)?.final ?? [0, 0];
      const state = { final: start, at: offset.get(e.id)?.at ?? [0, 0] };
      if (e.tick <= a) state.at = lerp(start, e.to, u(a));
      if (live) emit({ to: lerp(start, e.to, u(to)), duration: to - from });
      else if (d === 0 && e.tick > a && e.tick < b) emit({});
      state.final = e.to;
      offset.set(e.id, state);
    } else if (e.track === 'MOVE' || e.track === 'ROTATE') {
      const store = e.track === 'MOVE' ? position : rotation;
      const base = objects.get(e.id).transform.slice(...(e.track === 'MOVE' ? [0, 3] : [3, 6]));
      const state = store.get(e.id) ?? { final: base, at: base };
      const start = state.final;
      if (e.tick <= a) state.at = lerp(start, e.params, u(a));
      if (live) emit({ params: lerp(start, e.params, u(to)), duration: to - from });
      state.final = e.params;
      store.set(e.id, state);
    } else if (e.track === 'SPIN') {
      const seconds = Math.max(0, Math.min(a, end) - e.tick) / 10;
      if (seconds) spun.set(e.id, mul(spun.get(e.id) ?? [0, 0, 0, 1], turn(e.params.slice(0, 3), (e.params[3] / 1000) * ((2 * Math.PI) / 60) * seconds)));
      if (live) emit({ duration: to - from });
    } else {
      // CRANK, CUT and CLIP hold their last value, so a finished or earlier one is restated until the next begins.
      const key = `${e.id}/${e.track}`;
      const at = (t) => {
        const p = [...e.params];
        if (e.track === 'CRANK') { const x = e.params[6] + (e.params[7] - e.params[6]) * u(t); p[6] = Math.round(x); }
        if (e.track === 'CUT') p[3] = Math.round(e.params[3] + (e.params[4] - e.params[3]) * u(t));
        if (e.track === 'CLIP') p[3] = e.params[3] + Math.round(Math.max(0, Math.min(t, end) - e.tick) * 0.1 * e.params[1]);
        return p;
      };
      const still = (p) => {
        if (e.track === 'CRANK') return [...p.slice(0, 7), p[6]];
        if (e.track === 'CUT') return [...p.slice(0, 4), p[3]];
        return [p[0], 0, p[2], p[3]];
      };
      if (end <= a) held.set(key, { ...e, tick: 0, duration: 1, params: still(at(end)) });
      if (live) {
        const p = at(from);
        if (e.track === 'CRANK') p[7] = at(to)[6];
        if (e.track === 'CUT') p[4] = at(to)[3];
        emit({ params: p, duration: to - from });
        if (from === a) covered.add(key);
      }
    }
  }
  for (const [key, e] of held) if (!covered.has(key)) out.unshift(e);
  for (const [id, state] of position) objects.get(id).transform.splice(0, 3, ...state.at);
  for (const [id, state] of rotation) {
    // A baseline is limited to one turn: whole turns come off it and off the targets alike, so the sweep is unchanged.
    const shift = state.at.map((v) => Math.trunc(v / 3600) * 3600);
    objects.get(id).transform.splice(3, 3, ...state.at.map((v, i) => v - shift[i]));
    for (const e of out) if (e.id === id && e.track === 'ROTATE') e.params = e.params.map((v, i) => v - shift[i]);
  }
  for (const [id, q] of spun) { const t = objects.get(id).transform; t.splice(3, 3, ...toEuler(mul(fromEuler(t.slice(3, 6)), q))); }
  for (const [id, state] of offset) if (state.at.some(Boolean)) setup.push({ tick: 0, op: 'ANIMATE', id, property: 1, to: state.at, duration: 0, easing: 0 });
  for (const [id, on] of visible) setup.push(world.mode === '3d' ? { tick: 0, op: 'SPATIAL_TRACK', id, track: on ? 'SHOW' : 'HIDE', duration: 0, params: [] } : { tick: 0, op: 'SET_VISIBLE', id, visible: on });
  return [...setup, ...out].sort((x, y) => x.tick - y.tick);
}

const um = (v) => v.map((c) => Math.round(c * 1_000_000));
// One line: a long one is set smaller so that it stays inside the frame.
const title = (view, id, words) => ({ tick: 0, op: 'ADD', id, kind: 'diagramText', layer: 5, geom: [Math.round(view[0] / 2), Math.round(view[1] * 0.09), String(words).slice(0, 90), 1], style: { color: '#1D2430', fontSize: [1, Math.round(Math.min(Math.min(...view) / 22, (view[0] * 0.8) / (Math.max(1, Math.min(90, String(words).length)) * 0.55)))], extended: { fontWeight: 700 } } });

/** The cameras of one 3D shot: a fixed pose from tick 0, plus an optional eased move over the whole shot. */
function camera3d(shot, ticks) {
  const c = shot.camera;
  const first = { tick: 0, op: 'SPATIAL_CAMERA', projection: 'PERSPECTIVE', eye: um(c.eye), lookAt: um(c.target), lens: Math.round(c.fov * 10) };
  const track = (id, name, duration, params) => ({ tick: 0, op: 'SPATIAL_TRACK', id, track: name, duration, params });
  if (c.orbit) return [first, track(null, 'ORBIT', ticks, [0, 1000, 0, Math.round(c.orbit * 10)])];
  if (c.follow) {
    // Keep the authored angle and distance; from the first tick the target is the object itself, wherever it moves.
    const away = c.eye.map((v, i) => v - c.target[i]);
    const distance = Math.hypot(...away);
    return [first, track(c.follow, 'CAMERA_FOCUS', 1, [0, 0, 0, ...away.map((v) => Math.round((v / distance) * 1000)), ...um([distance]), Math.round(c.fov * 10), 1])];
  }
  if (!c.to) return [first];
  return [first, { tick: 0, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration: ticks, params: [...um(c.to.eye), ...um(c.to.target), Math.round(c.to.fov * 10)] }];
}

/** The camera of one 2D shot inside a continuing native scene: a cut (duration 0), then an optional move. */
function camera2d(shot, at, ticks, view) {
  const c = shot.camera ?? { cx: Math.round(view[0] / 2), cy: Math.round(view[1] / 2), zoom: 1000 };
  const event = (f, duration) => ({ tick: at, op: 'CAMERA', region: 0, cx: f.cx, cy: f.cy, zoom: f.zoom, duration, easing: duration ? 3 : 0 });
  return c.to ? [event(c, 0), event(c.to, ticks - 1)] : [event(c, 0)];
}

/**
 * Lower a production to a lesson source and a source map (production target -> native scene and ticks).
 * A 2D scene becomes one native scene with camera cuts. A 3D shot becomes one native scene, because a spatial scene
 * has one fixed camera and its camera track needs at least a tick, which would swoop instead of cutting.
 */
export function composeProduction(p) {
  const checked = validateProduction(p);
  if (!checked.ok) return { ok: false, diagnostics: checked.diagnostics };
  const view = p.output.aspect === '9:16' ? [720, 1280] : [1280, 720];
  const worlds = new Map(p.worlds.map((w) => [w.id, w]));
  const scenes = []; const sourceMap = []; let screen = 0;
  const add = (events, ticks, name, shots) => {
    const id = `n${scenes.length + 1}`;
    scenes.push({ id, title: String(name).slice(0, 80), durationTicks: ticks, view, events: events.sort((a, b) => a.tick - b.tick) });
    for (const [scene, shot, at] of shots) {
      const length = shot.source[1] - shot.source[0];
      sourceMap.push({ scene: scene.id, shot: shot.id, world: scene.worldId, source: [...shot.source], screen: [screen, screen + length], nativeScene: id, startTick: at });
      screen += length;
    }
  };
  for (const scene of p.scenes) {
    const world = worlds.get(scene.worldId);
    if (world.mode === '3d') {
      for (const shot of scene.shots) {
        const ticks = shot.source[1] - shot.source[0];
        const events = [...camera3d(shot, ticks), ...sliceWorld(world, ...shot.source)];
        if (shot.text) {
          // A quiet card keeps the words readable over whatever the camera sees behind them.
          const [w, h] = view;
          events.push({ tick: 0, op: 'ADD', id: `card-${shot.id}`, kind: 'rect', layer: 4, geom: [Math.round(w * 0.06), Math.round(h * 0.09 - Math.min(w, h) / 18), Math.round(w * 0.88), Math.round(Math.min(w, h) / 12), 12], style: { fill: '#FFFFFF', color: '#FFFFFF', opacity: 850 } });
          events.push(title(view, `title-${shot.id}`, shot.text));
        }
        add(events, ticks, scene.purpose ?? scene.id, [[scene, shot, 0]]);
      }
    } else {
      const [a] = scene.shots[0].source; const b = scene.shots.at(-1).source[1];
      const events = sliceWorld(world, a, b);
      for (const shot of scene.shots) {
        const at = shot.source[0] - a; const ticks = shot.source[1] - shot.source[0];
        events.push(...camera2d(shot, at, ticks, view));
        if (shot.text) {
          const text = { ...title(view, `title-${shot.id}`, shot.text), tick: at };
          events.push(text);
          if (at + ticks < b - a) events.push({ tick: at + ticks, op: 'SET_VISIBLE', id: text.id, visible: false });
        }
      }
      add(events, b - a, scene.purpose ?? scene.id, scene.shots.map((shot) => [scene, shot, shot.source[0] - a]));
    }
  }
  const name = String(p.title || p.id).slice(0, 120);
  return {
    ok: true, diagnostics: [], sourceMap,
    lesson: {
      schemaVersion: 1,
      metadata: {
        lessonId: p.id, revision: p.revision ?? 1, title: name, locale: p.language ?? 'en-IN', classLevel: 1, subject: 'Video', chapter: 'Production',
        division: 'A', objectives: [name], sourceRefs: array(p.facts).length ? p.facts.map((f) => f.source.slice(0, 500)) : ['Script supplied by the author'], layout: 0,
      },
      ...(array(p.assets).length ? { assets: p.assets } : {}),
      main: scenes.map((s) => s.id),
      scenes,
    },
  };
}

/** Which shot a compiler diagnostic path such as `/scenes/3/events/4` belongs to. */
export const targetOf = (sourceMap, path) => {
  const index = /^\/scenes\/(\d+)/.exec(path ?? '')?.[1];
  return index === undefined ? null : sourceMap.find((m) => m.nativeScene === `n${Number(index) + 1}`) ?? null;
};

/**
 * Copy a Create project into a production record: one story scene and one shot per old scene, with the camera left
 * unspecified. The project is not changed, and composing the copy gives the same lesson as before.
 */
export function productionFromProject(project) {
  const copy = sanitizeProject(structuredClone(project));
  let at = 0;
  return {
    production: 1, id: `prod-${copy.id}`.slice(0, 40), revision: copy.revision, title: copy.title, script: copy.script,
    output: { aspect: copy.aspect }, legacy: copy,
    scenes: copy.scenes.map((s) => {
      const source = [at, at += Math.round(s.durationMs / 100)];
      return { id: s.id, worldId: 'legacy', shots: [{ id: `${s.id}-shot1`, source, camera: 'unspecified' }] };
    }),
  };
}

export const composeLegacy = (production, options) => buildLesson(structuredClone(production.legacy), options);

/**
 * One edit of one shot as a new revision: `camera` replaces its camera, `ticks` its length (later shots move along so
 * nothing overlaps; the world's own actions keep their times), `lighting` the production's look. An edit that does not
 * validate changes nothing: the caller keeps the old revision, which is also its undo.
 */
export function editShot(production, shotId, { camera, ticks, lighting } = {}) {
  const next = structuredClone(production);
  const shots = array(next.scenes).flatMap((s) => array(s.shots));
  const shot = shots.find((s) => s.id === shotId);
  if (!shot) return { ok: false, diagnostics: [{ code: 'MISSING_REF', path: '/', severity: 'error', message: `no shot ${String(shotId).slice(0, 40)}.` }] };
  if (camera) shot.camera = camera;
  if (lighting) next.look = { ...next.look, lighting };
  if (ticks !== undefined) {
    const [a, end] = shot.source;
    const delta = ticks - (end - a);
    for (const other of shots) if (other !== shot && other.source[0] >= end) other.source = other.source.map((v) => v + delta);
    shot.source = [a, a + ticks];
  }
  next.revision = (production.revision ?? 1) + 1;
  const checked = validateProduction(next);
  return checked.ok ? { ok: true, production: next, diagnostics: [] } : { ok: false, diagnostics: checked.diagnostics };
}
