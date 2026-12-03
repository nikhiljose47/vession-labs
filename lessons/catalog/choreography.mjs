// A05 v0.1 (experimental): authoring-time choreography. A tree of named steps is lowered to existing,
// bounded scene operations. No new opcode, schema, clock or runtime code; nothing here ships.
//
// Units: time in ticks (10 = 1 s); translation in board units, +x right, +y DOWN; rotation in tenths of
// a degree, CLOCKWISE positive; scale and opacity in permille. 3D moves are in metres.
// Playback policy is the runtime's own: a finished motion holds its end value; seek and restart replay
// the events deterministically; reduced motion shows every started motion at its resting value at once
// (an even ping-pong rests at its start). The compiler stays the authority on bounds and references.
import { rollingWheelEvents, particleFlow, crankSliderBindings } from './motion.mjs';
import { preparePathMorph } from './path-morph.mjs';
import { teachingCue } from './cue.mjs';
import { moveTrack, spinTrack } from '../../packages/authoring/dist/recipes3d.js';

export const EASINGS = { linear: 0, in: 1, out: 2, smooth: 3 };
export const PRESETS = {
  technical: { duration: 10, easing: 'linear', hold: 10, stroke: 3 },
  whiteboard: { duration: 14, easing: 'smooth', hold: 15, stroke: 3 },
  cinematic: { duration: 22, easing: 'smooth', hold: 20, stroke: 2 },
};
const PROPERTY = { translate: 1, rotate: 2, scale: 3, opacity: 4 };
const LIMIT = { events: 2000, repeat: 32, depth: 16, tick: 9000, parts: 64, particles: 32 };

/** Recipe metadata for authors and prompt builders. Only what this module really lowers. */
export const RECIPES = Object.freeze({
  seq: '[steps] one after another',
  par: '[steps] together; ends when the longest ends',
  repeat: '{times 1..32, step}',
  delay: 'ticks',
  marker: 'name; records the current tick',
  at: '{time: tick | {marker, offset} | {narration, edge: "start"|"end", offset}, step}',
  track: '{name, target, property, start, end, from?, to, easing?}; named track, start/end are ticks after the current tick',
  tween: '{target, property: translate|rotate|scale|opacity, to, duration?, easing?}',
  oscillate: '{target, property, to, duration (one leg), times, mode: restart|pingpong}',
  keyframes: '{target, property, keys: [[offsetTick, value, easing?]]}; also for supplied trajectories',
  draw: '{target, duration?} stroke reveal',
  fadeIn: '{target, duration?}',
  fadeOut: '{target, duration?}',
  slideIn: '{target, from: [dx,dy], duration?}',
  show: '{target}',
  hide: '{target}',
  highlight: '{target, duration?, color?, width?}',
  callout: '{id, target, from: [x,y], hold?} anchored arrow (see cue.mjs for limits)',
  say: '{target: text object, text}',
  narrate: 'cue id; starts the cue and lasts its authored durationTicks',
  followPath: '{target, path, from?, to?, duration?, orient?, easing?}',
  morph: '{target, geom, duration?, easing?} same topology only',
  roll: '{parts, wheels, distance, radius, duration} no-slip, linear',
  gears: '{gears: [{target, teeth}], turns, duration} meshed chain, alternating direction',
  explode: '{parts: [{target, offset: [dx,dy]}], duration?}',
  assemble: '{parts: [target], duration?} back to authored positions',
  explode3d: '{target, geom: authored shape-8 assembly geom, permille 0..1000, duration?}',
  move3d: '{target, to: [x,y,z] metres, duration?} Pure 3D object',
  spin3d: '{target, axis: [x,y,z], rpm, duration} Pure 3D object',
  flow: '{id, path, start: [x,y] of path start, count, period, duration, radius?, marker?: "dot"|"arrow"} flow or direction markers (illustrative)',
  puffs: '{id, at: [x,y], count, rise, drift?, seed?, duration?} smoke/dust/exhaust (illustrative)',
  sparks: '{id, at: [x,y], count, length, seed?, duration?} short radial strokes (illustrative)',
  buildUp: '{parts: [targets], from?: [dx,dy], stagger?, duration?} progressive assembly, one part after another',
  pathMorph: '{id, from: path commands, to: path commands, points, duration?} adds a resampled polygon and morphs it',
  crankSlider: '{id, pin, slider, cx, cy, radius, rodLength, periodTicks, sliderHalfWidth?, duration} runs to scene end',
  frame: '{cx, cy, zoom, duration?} a framing REQUEST in the report only; no camera event is written',
  demonstrate: '{intro: [targets], highlight?, move?, stages?: [{caption?: {target,text}, highlight?, move?, hold?}], restore?, hold?}',
  handover: 'not a step: set scene.transition {in, out} for a fade between scenes; do not combine with fadeIn or opacity steps on the same root objects',
});

function int(n, min, max, what) {
  if (!Number.isInteger(n) || n < min || n > max) throw new RangeError(`${what} must be an integer ${min}..${max}`);
  return n;
}

/** Small deterministic generator, so an effect with the same seed always lowers to the same events. */
function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * @param {{ steps: object, preset?: string, startTick?: number, groups?: Record<string,string[]>,
 *   narration?: {id:string,startTick:number,durationTicks:number}[] }} input
 * @returns {{ events: object[], markers: Record<string,number>, tracks: object, simulations: object[], framing: object[], approximations: object[], endTick: number }} events sorted by tick
 *   (authoring order within a tick); `endTick` is the least scene duration that holds every motion.
 */
export function choreograph({ steps, preset = 'technical', startTick = 0, groups = {}, narration = [] }) {
  const style = PRESETS[preset];
  if (!style) throw new RangeError(`unknown preset ${preset}`);
  const events = [];
  const markers = {};
  const tracks = {};
  const simulations = [];
  const framing = [];
  const approximations = [];
  const busy = new Map(); // "target/channel" -> [start, end][]
  let latest = startTick;
  let visits = 0;

  const emit = (...list) => {
    for (const e of list) {
      int(e.tick, 0, LIMIT.tick, 'event tick');
      events.push(e);
      latest = Math.max(latest, e.tick + (e.duration ?? 0));
    }
    if (events.length > LIMIT.events) throw new RangeError(`more than ${LIMIT.events} events; reduce repeats`);
  };
  /** One writer per property at a time; zero-length writes do not occupy the channel. */
  const claim = (target, channel, start, length) => {
    const key = `${target}/${channel}`;
    const spans = busy.get(key) ?? [];
    const end = start + length;
    const clash = spans.find(([a, b]) => (length > 0 ? start < b && end > a : start > a && start < b));
    if (clash) throw new RangeError(`conflicting writes to ${channel} of "${target}": ticks ${start}..${end} overlap ${clash[0]}..${clash[1]}`);
    if (length > 0) busy.set(key, [...spans, [start, end]]);
    latest = Math.max(latest, end);
  };
  const targets = (value) => {
    const list = (Array.isArray(value) ? value : [value]).flatMap((v) => {
      if (typeof v !== 'string' || !v) throw new RangeError('target must be an object id or @group');
      if (!v.startsWith('@')) return [v];
      if (!Object.hasOwn(groups, v.slice(1))) throw new RangeError(`unknown group ${v}`);
      return groups[v.slice(1)];
    });
    if (list.length < 1 || list.length > LIMIT.parts) throw new RangeError(`1..${LIMIT.parts} targets`);
    return list;
  };
  const easing = (name = style.easing) => {
    if (!Object.hasOwn(EASINGS, name)) throw new RangeError(`unknown easing ${name}`);
    return EASINGS[name];
  };
  const length = (d = style.duration) => int(d, 0, LIMIT.tick, 'duration');
  const resolve = (time) => {
    if (typeof time === 'number') return int(time, 0, LIMIT.tick, 'time');
    const offset = int(time.offset ?? 0, -600, 600, 'offset');
    if (time.marker !== undefined) {
      if (!Object.hasOwn(markers, time.marker)) throw new RangeError(`marker ${time.marker} is not set before it is used`);
      return int(markers[time.marker] + offset, 0, LIMIT.tick, 'time');
    }
    const cue = narration.find((n) => n.id === time.narration);
    if (!cue) throw new RangeError(`unknown narration cue ${time.narration}`);
    return int(cue.startTick + (time.edge === 'end' ? cue.durationTicks : 0) + offset, 0, LIMIT.tick, 'time');
  };

  const animate = (tick, id, property, to, duration, ease) => {
    if (!Object.hasOwn(PROPERTY, property)) throw new RangeError(`unknown property ${property}`);
    claim(id, property, tick, duration);
    emit({ tick, op: 'ANIMATE', id, property: PROPERTY[property], to, duration, easing: easing(ease) });
  };
  /** Lower a list of steps as if they were authored, starting at `tick`. */
  const sequence = (list, tick, depth) => list.reduce((t, s) => run(s, t, depth + 1), tick);
  const together = (list, tick, depth) => list.reduce((end, s) => Math.max(end, run(s, tick, depth + 1)), tick);

  const handlers = {
    seq: (a, t, depth) => sequence(a, t, depth),
    par: (a, t, depth) => together(a, t, depth),
    repeat: (a, t, depth) => {
      int(a.times, 1, LIMIT.repeat, 'repeat times');
      let end = t;
      for (let i = 0; i < a.times; i++) end = run(a.step, end, depth + 1);
      return end;
    },
    delay: (a, t) => t + int(a, 0, LIMIT.tick, 'delay'),
    marker: (a, t) => {
      if (typeof a !== 'string' || Object.hasOwn(markers, a)) throw new RangeError(`marker names must be unique strings: ${a}`);
      markers[a] = t;
      return t;
    },
    at: (a, _t, depth) => run(a.step, resolve(a.time), depth + 1),
    tween: (a, t) => {
      const d = length(a.duration);
      for (const id of targets(a.target)) animate(t, id, a.property, a.to, d, a.easing);
      return t + d;
    },
    oscillate: (a, t) => {
      const d = int(a.duration, 1, LIMIT.tick, 'duration'), times = int(a.times, 1, 1024, 'times');
      if (!Object.hasOwn(PROPERTY, a.property)) throw new RangeError(`unknown property ${a.property}`);
      for (const id of targets(a.target)) {
        claim(id, a.property, t, d * times);
        emit({ tick: t, op: 'ANIMATE_REPEAT', id, property: PROPERTY[a.property], to: a.to, duration: d,
          easing: easing(a.easing), repeat: times, mode: a.mode === 'restart' ? 0 : 1, delay: 0 });
      }
      latest = Math.max(latest, t + d * times);
      return t + d * times;
    },
    keyframes: (a, t) => {
      if (!Array.isArray(a.keys) || a.keys.length < 1 || a.keys.length > 256) throw new RangeError('1..256 keys');
      let previous = 0;
      a.keys.forEach(([offset, value, ease], i) => {
        int(offset, i === 0 ? 0 : previous + 1, LIMIT.tick, 'key offsets (increasing)');
        // A first key later than 0 is reached from the current value.
        for (const id of targets(a.target)) animate(t + previous, id, a.property, value, offset - previous, ease ?? a.easing);
        previous = offset;
      });
      return t + previous;
    },
    draw: (a, t) => reveal(a, t, 0),
    fadeIn: (a, t) => reveal(a, t, 2),
    fadeOut: (a, t) => handlers.tween({ ...a, property: 'opacity', to: 0 }, t),
    slideIn: (a, t) => {
      const d = length(a.duration);
      for (const id of targets(a.target)) {
        animate(t, id, 'translate', a.from, 0);
        animate(t, id, 'translate', [0, 0], d, a.easing);
      }
      return t + d;
    },
    show: (a, t) => visible(a, t, true),
    hide: (a, t) => visible(a, t, false),
    highlight: (a, t) => {
      const d = int(a.duration ?? style.hold, 1, LIMIT.tick, 'duration');
      for (const id of targets(a.target)) emit({ tick: t, op: 'HIGHLIGHT', id, color: a.color ?? 'black', width: a.width ?? 6, duration: d });
      return t + d;
    },
    callout: (a, t) => {
      const hold = a.hold ?? style.hold * 2;
      const list = teachingCue({ id: a.id, target: a.target, from: a.from, tick: t, holdTicks: hold });
      emit(...list);
      return t + 5 + hold;
    },
    say: (a, t) => {
      emit({ tick: t, op: 'SET_TEXT', id: a.target, text: a.text });
      return t;
    },
    narrate: (a, t) => {
      const cue = narration.find((n) => n.id === a);
      if (!cue) throw new RangeError(`unknown narration cue ${a}`);
      emit({ tick: t, op: 'NARRATE', cue: a });
      latest = Math.max(latest, t + cue.durationTicks);
      return t + cue.durationTicks;
    },
    followPath: (a, t) => {
      const d = length(a.duration);
      for (const id of targets(a.target)) {
        claim(id, 'translate', t, d);
        if (a.orient) claim(id, 'rotate', t, d);
        emit({ tick: t, op: 'PATH_FOLLOW', id, path: a.path, start: a.from ?? 0, end: a.to ?? 1000, duration: d,
          easing: easing(a.easing), flags: a.orient ? 1 : 0, repeat: 1 });
      }
      return t + d;
    },
    morph: (a, t) => {
      const d = length(a.duration);
      claim(a.target, 'morph', t, d);
      emit({ tick: t, op: 'MORPH', id: a.target, geom: a.geom, duration: d, easing: easing(a.easing) });
      return t + d;
    },
    roll: (a, t) => {
      const d = int(a.duration, 1, LIMIT.tick, 'duration');
      const parts = targets(a.parts), wheels = targets(a.wheels);
      for (const id of parts) claim(id, 'translate', t, d);
      for (const id of wheels) claim(id, 'rotate', t, d);
      emit(...rollingWheelEvents({ parts, wheels, distance: a.distance, radius: a.radius, startTick: t, duration: d }));
      return t + d;
    },
    gears: (a, t) => {
      const d = int(a.duration, 1, LIMIT.tick, 'duration');
      if (!Array.isArray(a.gears) || a.gears.length < 2 || a.gears.length > 16) throw new RangeError('2..16 gears');
      if (!Number.isFinite(a.turns) || Math.abs(a.turns) > 100) throw new RangeError('turns within +/-100');
      const first = int(a.gears[0].teeth, 3, 1000, 'teeth');
      a.gears.forEach((g, i) => {
        const to = Math.round((i % 2 ? -1 : 1) * a.turns * 3600 * first / int(g.teeth, 3, 1000, 'teeth'));
        animate(t, g.target, 'rotate', to, d, 'linear');
      });
      return t + d;
    },
    explode: (a, t) => {
      const d = length(a.duration);
      for (const part of a.parts) for (const id of targets(part.target)) animate(t, id, 'translate', part.offset, d, a.easing);
      return t + d;
    },
    assemble: (a, t) => handlers.tween({ target: a.parts, property: 'translate', to: [0, 0], duration: a.duration, easing: a.easing }, t),
    explode3d: (a, t) => {
      const geom = structuredClone(a.geom);
      if (geom?.[4] !== 8 || !Array.isArray(geom[5])) throw new RangeError('explode3d needs an assembly (shape 8) geom');
      geom[5][1] = int(a.permille, 0, 1000, 'permille');
      return handlers.morph({ ...a, geom }, t);
    },
    move3d: (a, t) => {
      const d = length(a.duration);
      claim(a.target, 'move3d', t, d);
      emit(moveTrack(a.target, t, d, a.to));
      return t + d;
    },
    spin3d: (a, t) => {
      const d = int(a.duration, 1, LIMIT.tick, 'duration');
      claim(a.target, 'spin3d', t, d);
      emit(spinTrack(a.target, t, d, a.axis, a.rpm));
      return t + d;
    },
    flow: (a, t) => {
      const count = int(a.count, 1, LIMIT.particles, 'count'), d = int(a.duration, 1, LIMIT.tick, 'duration');
      const ids = Array.from({ length: count }, (_, i) => `${a.id}-${i}`);
      const arrow = a.marker === 'arrow', [x, y] = a.start;
      for (const id of ids) emit({ tick: t, op: 'ADD', id, layer: 5, ...(arrow
        ? { kind: 'arrow', geom: [x - 8, y, x + 8, y, 8], style: { width: 2 } }
        : { kind: 'circle', geom: [x, y, a.radius ?? 4], style: { fill: 'black' } }) });
      emit(...particleFlow({ ids, path: a.path, startTick: t, endTick: t + d, periodTicks: a.period, tangent: arrow }));
      latest = Math.max(latest, t + d);
      for (const id of ids) emit({ tick: t + d, op: 'SET_VISIBLE', id, visible: false });
      return t + d;
    },
    puffs: (a, t) => {
      const count = int(a.count, 1, LIMIT.particles, 'count'), d = int(a.duration ?? style.duration * 2, 4, LIMIT.tick, 'duration');
      const random = seeded(a.seed ?? 1), life = Math.max(2, Math.floor(d / 2));
      for (let i = 0; i < count; i++) {
        const id = `${a.id}-${i}`, born = t + Math.floor(i * (d - life) / count);
        const x = Math.round(a.at[0] + (random() - 0.5) * 16), y = Math.round(a.at[1] + (random() - 0.5) * 8);
        emit({ tick: born, op: 'ADD', id, kind: 'circle', geom: [x, y, 6], layer: 5, style: { width: 2 } });
        animate(born, id, 'translate', [Math.round((a.drift ?? 0) + (random() - 0.5) * 24), -Math.round(a.rise)], life, 'out');
        animate(born, id, 'scale', 2000, life, 'out');
        animate(born, id, 'opacity', 0, life, 'in');
      }
      return t + d;
    },
    sparks: (a, t) => {
      const count = int(a.count, 1, LIMIT.particles, 'count'), d = int(a.duration ?? 6, 2, 100, 'duration');
      const random = seeded(a.seed ?? 1), reach = int(Math.round(a.length), 4, 400, 'length');
      for (let i = 0; i < count; i++) {
        const id = `${a.id}-${i}`, angle = (i + random() * 0.6) * 2 * Math.PI / count;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        emit({ tick: t, op: 'ADD', id, kind: 'line', layer: 5, style: { width: 2 },
          geom: [Math.round(a.at[0] + dx * 6), Math.round(a.at[1] + dy * 6), Math.round(a.at[0] + dx * 14), Math.round(a.at[1] + dy * 14)] });
        animate(t, id, 'translate', [Math.round(dx * reach), Math.round(dy * reach)], d, 'out');
        animate(t, id, 'opacity', 0, d, 'in');
      }
      return t + d;
    },
    demonstrate: (a, t, depth) => {
      const hold = a.hold ?? style.hold;
      const glow = (target, d) => (target ? [{ highlight: { target, duration: d } }] : []);
      const stages = (a.stages ?? []).flatMap((stage) => [
        ...(stage.caption ? [{ say: stage.caption }] : []),
        ...glow(stage.highlight, stage.hold ?? hold),
        ...(stage.move ? [stage.move] : []),
        { delay: stage.hold ?? hold },
      ]);
      return sequence([
        { par: targets(a.intro).map((target) => ({ fadeIn: { target } })) },
        { delay: hold },
        ...glow(a.highlight, hold),
        ...(a.move ? [a.move, { delay: hold }] : []),
        ...stages,
        ...(a.restore ? [a.restore] : []),
      ], t, depth);
    },
    track: (a, t) => {
      if (typeof a.name !== 'string' || !a.name || Object.hasOwn(tracks, a.name)) throw new RangeError(`track names must be unique strings: ${a.name}`);
      const from = t + int(a.start, 0, LIMIT.tick, 'track start'), to = t + int(a.end, a.start, LIMIT.tick, 'track end');
      const ids = targets(a.target);
      for (const id of ids) {
        if (a.from !== undefined) animate(from, id, a.property, a.from, 0);
        animate(from, id, a.property, a.to, to - from, a.easing);
      }
      tracks[a.name] = { targets: ids, property: a.property, startTick: from, endTick: to };
      return to;
    },
    buildUp: (a, t, depth) => {
      const d = length(a.duration), stagger = int(a.stagger ?? d, 0, LIMIT.tick, 'stagger');
      return targets(a.parts).reduce((end, target, i) => Math.max(end, run({ par: [
        { fadeIn: { target, duration: d } },
        ...(a.from ? [{ slideIn: { target, from: a.from, duration: d } }] : []),
      ] }, t + i * stagger, depth + 1)), t);
    },
    pathMorph: (a, t) => {
      const d = length(a.duration);
      const prepared = preparePathMorph({ from: a.from, to: a.to, points: a.points });
      claim(a.id, 'morph', t, d);
      emit({ tick: t, op: 'ADD', id: a.id, kind: 'polygon', geom: prepared.from.geom, style: { width: style.stroke } },
        { tick: t, op: 'MORPH', id: a.id, geom: prepared.to.geom, duration: d, easing: easing(a.easing) });
      approximations.push({ id: a.id, maxDeviation: prepared.report.maxDeviation });
      return t + d;
    },
    crankSlider: (a, t) => {
      const d = int(a.duration, 1, LIMIT.tick, 'duration');
      const bindings = crankSliderBindings({ pin: a.pin, slider: a.slider, cx: a.cx, cy: a.cy, radius: a.radius,
        rodLength: a.rodLength, periodTicks: a.periodTicks, startTick: t, sliderHalfWidth: a.sliderHalfWidth ?? 0 });
      for (const id of [a.pin, a.slider]) claim(id, 'translate', t, d);
      simulations.push({ id: a.id, templateId: 1, variables: [], bindings,
        description: `Ideal in-line crank-slider, radius ${a.radius}, rod ${a.rodLength}; friction and inertia omitted.` });
      emit({ tick: t, op: 'SIM_START', sim: a.id, policy: 0 });
      latest = Math.max(latest, t + d);
      return t + d;
    },
    frame: (a, t) => {
      const d = length(a.duration);
      framing.push({ tick: t, cx: a.cx, cy: a.cy, zoom: a.zoom, duration: d });
      return t;
    },
  };

  function reveal(a, t, mode) {
    const d = length(a.duration);
    for (const id of targets(a.target)) {
      claim(id, 'reveal', t, d);
      emit({ tick: t, op: 'REVEAL', id, duration: d, mode });
    }
    return t + d;
  }
  function visible(a, t, value) {
    for (const id of targets(a.target)) emit({ tick: t, op: 'SET_VISIBLE', id, visible: value });
    return t;
  }
  function run(step, tick, depth) {
    if (depth > LIMIT.depth) throw new RangeError('choreography nests too deeply');
    if (++visits > LIMIT.events * 2) throw new RangeError('too many steps');
    const keys = step && typeof step === 'object' ? Object.keys(step) : [];
    if (keys.length !== 1 || !Object.hasOwn(handlers, keys[0])) throw new RangeError(`each step needs exactly one known recipe: ${keys.join(',')}`);
    return int(handlers[keys[0]](step[keys[0]], tick, depth), 0, LIMIT.tick, 'end tick');
  }

  const end = run(steps, int(startTick, 0, LIMIT.tick, 'startTick'), 0);
  // Array sort is stable, so events at one tick keep their authored order (ADD before use).
  events.sort((x, y) => x.tick - y.tick);
  return { events, markers, tracks, simulations, framing, approximations, endTick: Math.max(end, latest) };
}

/**
 * Lower every `scene.choreography` of a lesson source into that scene's events. The input is not
 * modified. The result is an ordinary schemaVersion 1 source (the `choreography` key is removed).
 */
export function lowerLesson(source) {
  const lesson = structuredClone(source);
  const report = [];
  for (const scene of lesson.scenes) {
    if (!scene.choreography) continue;
    const narration = (lesson.narration ?? []).filter((n) => n.scene === scene.id);
    const result = choreograph({ ...scene.choreography, narration });
    delete scene.choreography;
    // Scene events come first at a shared tick: they create the objects the choreography moves.
    scene.events = [...(scene.events ?? []), ...result.events].sort((a, b) => a.tick - b.tick);
    scene.durationTicks = Math.max(scene.durationTicks ?? 0, result.endTick + 1);
    if (result.simulations.length) lesson.simulations = [...(lesson.simulations ?? []), ...result.simulations];
    const { events, simulations, ...rest } = result;
    report.push({ scene: scene.id, ...rest, events: events.length });
  }
  return { lesson, report };
}
