/**
 * AD06 — reusable locomotion (ADR 0112): finite blends between sampled clips, bounded foot planting with the runtime's two-bone IK,
 * a procedural turn-in-place and a route timeline. Everything is a pure function of time. The offline tool samples `pose()` and bakes
 * clips into a GLB; a later live runtime can call the same `pose()` without changing this pipeline.
 * Root motion policy: clips are IN PLACE. The only mover is the body track (`BodyKey` per lesson tick), lowered to MOVE and ROTATE.
 * Model frame: metres, +y up, the character faces +z; yaw is about +y and yaw 0 faces +z.
 */
import { LESSON_HZ, type Pose, type Q, type Rig, type V3, blendPoses, orientBone, qaxisAngle, qmul, smoothstep, tP, tQ, twoBoneIK, vlen, vsub } from '@vession/runtime/world';

export const LOCOMOTION_VERSION = 1;
export const LOCOMOTION_LIMITS = { seconds: 90, blend: 0.25, maxCorrection: 0.16, contactBand: 0.035, turnRate: 2.2, sharpCorner: Math.PI / 4 } as const;
/** Clips that are asked for but have no licensed source: refused, never faked. */
export const UNSUPPORTED_ACTIONS = { climb: 'no licensed climbing clip is available' } as const;

export interface MotionClip { id: string; seconds: number; loop: boolean; /** rotation deltas from rest; `root` carries the pelvis offset, never travel */ at(seconds: number): Pose }
export interface BodyKey { x: number; z: number; yaw: number; /** metres walked so far */ distance: number }
export type Segment =
  | { kind: 'clip'; clip: string; from: number; to: number; /** lock stance feet to the ground */ plant: boolean; /** advance the clip by distance walked instead of time */ stride?: number }
  | { kind: 'turn'; clip: string; from: number; to: number; yawFrom: number; yawTo: number };
export interface Timeline { seconds: number; segments: Segment[]; /** one key per lesson tick */ body: BodyKey[] }
export interface Leg { thigh: string; shin: string; foot: string; effector: string }

/** The body at any time: linear between tick keys, exactly as MOVE and ROTATE tracks play it. */
export function bodyAt(keys: readonly BodyKey[], seconds: number): BodyKey {
  const u = Math.min(keys.length - 1, Math.max(0, seconds * LESSON_HZ)), i = Math.min(keys.length - 2, Math.floor(u)), s = u - i;
  const a = keys[Math.max(0, i)]!, b = keys[Math.max(0, i) + 1] ?? a;
  const mix = (x: number, y: number): number => x + (y - x) * s;
  return { x: mix(a.x, b.x), z: mix(a.z, b.z), yaw: mix(a.yaw, b.yaw), distance: mix(a.distance, b.distance) };
}
const toWorld = (b: BodyKey, m: V3): V3 => [b.x + Math.cos(b.yaw) * m[0] + Math.sin(b.yaw) * m[2], m[1], b.z - Math.sin(b.yaw) * m[0] + Math.cos(b.yaw) * m[2]];
const toModel = (b: BodyKey, w: V3): V3 => { const dx = w[0] - b.x, dz = w[2] - b.z; return [Math.cos(b.yaw) * dx - Math.sin(b.yaw) * dz, w[1], Math.sin(b.yaw) * dx + Math.cos(b.yaw) * dz]; };

/** Ankle height below which a clip's foot counts as in stance: its own lowest point plus a band (a jog lands on the toes, above rest). */
const stanceCeiling = (rig: Rig, leg: Leg, clip: MotionClip): number => Math.min(...Array.from({ length: 61 }, (_, i) => tP(rig.world(clip.at((i / 60) * clip.seconds)).get(leg.foot)!)[1])) + LOCOMOTION_LIMITS.contactBand;

/** Metres per second at which a clip's stance foot moves backwards: walking at this speed gives the least slip. */
export function strideSpeed(rig: Rig, legs: readonly Leg[], clip: MotionClip): number {
  const dt = clip.seconds / 120, speeds: number[] = [];
  for (const leg of legs) {
    const ceiling = stanceCeiling(rig, leg, clip);
    for (let i = 0; i < 120; i++) {
      const a = tP(rig.world(clip.at(i * dt)).get(leg.foot)!), b = tP(rig.world(clip.at((i + 1) * dt)).get(leg.foot)!);
      if (a[1] < ceiling && b[2] < a[2]) speeds.push((a[2] - b[2]) / dt);
    }
  }
  if (!speeds.length) throw new Error(`clip ${clip.id} has no measurable stance phase`);
  speeds.sort((a, b) => a - b);
  return speeds[Math.floor(speeds.length / 2)]!;
}

/** The unplanted pose: the segment's clip, cross-faded from the previous one over a finite window. */
export function sequencePose(timeline: Timeline, clips: ReadonlyMap<string, MotionClip>, seconds: number, blend: number = LOCOMOTION_LIMITS.blend): { pose: Pose; segment: Segment } {
  let i = timeline.segments.findIndex((s) => seconds < s.to);
  if (i < 0) i = timeline.segments.length - 1;
  const sample = (s: Segment): Pose => {
    const clip = clips.get(s.clip);
    if (!clip) throw new Error(`no clip "${s.clip}"`);
    const t = s.kind === 'clip' && s.stride ? bodyAt(timeline.body, seconds).distance / s.stride : Math.max(0, seconds - s.from);
    return clip.at(clip.loop ? t % clip.seconds : Math.min(t, clip.seconds));
  };
  const segment = timeline.segments[i]!, previous = timeline.segments[i - 1];
  const into = seconds - segment.from, window = Math.min(previous && previous.clip !== segment.clip ? blend : LOCOMOTION_LIMITS.blend, (segment.to - segment.from) / 2);
  if (!previous || into >= window) return { pose: sample(segment), segment };
  return { pose: blendPoses(sample(previous), sample(segment), smoothstep(into / window)), segment };
}

export interface ContactStats { samples: number; /** worst ground slip of a locked foot, metres */ maxSlip: number; /** worst correction the lock asked for */ maxCorrection: number; /** locks dropped because the correction left the bound */ released: number; /** worst distance between the solved ankle and its target (leg out of reach) */ maxReachError: number }

/** Where each foot is during a turn: the feet step alternately to the new heading while the body rotates. */
function turnFoot(segment: Segment & { kind: 'turn' }, side: number, seconds: number): { yaw: number; lift: number; /** own steps completed, plus progress through the current one */ own: number } {
  const delta = segment.yawTo - segment.yawFrom, steps = Math.max(2, 2 * Math.ceil(Math.abs(delta) / (Math.PI / 3)));
  const u = Math.min(steps - 1e-9, Math.max(0, ((seconds - segment.from) / (segment.to - segment.from)) * steps)), j = Math.floor(u), s = u - j;
  const first = delta >= 0 ? 0 : 1; // the foot on the side of the turn leads
  const after = (k: number): number => (k < 0 ? 0 : Math.min(1, (k + 1) / (steps - 1)));
  const lead = side === first ? 0 : 1;
  const mine = j % 2 === lead, last = mine ? j - 2 : j - 1;
  const from = after(last), to = mine ? after(j) : from;
  const own = Math.max(0, Math.ceil((j - lead) / 2)) + (mine ? s : 0);
  return { yaw: segment.yawFrom + delta * (from + (to - from) * smoothstep(s)), lift: mine && to !== from ? 0.06 * Math.sin(Math.PI * s) : 0, own };
}

/**
 * Sample a timeline at `hz` with stance feet locked to the ground. The lock is dropped (never stretched) when it would need more than
 * `maxCorrection`. Planting is stateful along time, so it is computed from 0 once; a seek reads the baked clip, never this state.
 */
export interface PlantOptions { /** PA03: a foot whose lock must move takes a lifted corrective step instead of sliding on the ground (default true; false = pre-PA03) */ restep?: boolean; /** PA03: cross-fade seconds between different clips (start, stop); default RESTEP.blend, pre-PA03 0.25 */ blend?: number }
/** Corrective step: duration in seconds and the lift for a given ground offset. */
export const RESTEP = { blend: 0.5, seconds: 0.3, lift: (offset: number): number => Math.min(0.07, 0.02 + 0.3 * offset), minOffset: 0.004 } as const;
export function plantedPoses(rig: Rig, legs: readonly Leg[], timeline: Timeline, clips: ReadonlyMap<string, MotionClip>, hz = 30, options: PlantOptions = {}): { times: number[]; poses: Pose[]; contact: ContactStats } {
  const restep = options.restep ?? true;
  if (!(timeline.seconds > 0 && timeline.seconds <= LOCOMOTION_LIMITS.seconds)) throw new RangeError(`a sequence must last 0..${LOCOMOTION_LIMITS.seconds} s`);
  const rest = rig.world(), ankles = legs.map((l) => tP(rest.get(l.foot)!));
  const count = Math.ceil(timeline.seconds * hz - 1e-3), times: number[] = [], poses: Pose[] = [];
  // per foot: the ground offset from where the clip wants the foot to where it is (continuous across segments), and the lock
  const feet = legs.map(() => ({ off: [0, 0] as [number, number], lock: undefined as [number, number] | undefined, blocked: false, entry: undefined as [number, number] | undefined, step: undefined as { from: [number, number]; u: number } | undefined }));
  const stats: ContactStats = { samples: 0, maxSlip: 0, maxCorrection: 0, released: 0, maxReachError: 0 };
  const previous: (V3 | undefined)[] = legs.map(() => undefined);
  const ceilings = new Map<string, number>();
  const ceiling = (k: number, id: string): number => { const key = `${id}/${k}`; if (!ceilings.has(key)) ceilings.set(key, stanceCeiling(rig, legs[k]!, clips.get(id)!)); return ceilings.get(key)!; };
  for (let n = 0; n <= count; n++) {
    const seconds = Math.min(timeline.seconds, n / hz), body = bodyAt(timeline.body, seconds);
    const { pose: free, segment } = sequencePose(timeline, clips, seconds, options.blend ?? (restep ? RESTEP.blend : LOCOMOTION_LIMITS.blend));
    const worlds = rig.world(free);
    let pose = free;
    legs.forEach((leg, k) => {
      const clipFoot = tP(worlds.get(leg.foot)!), restY = ankles[k]![1];
      let target: V3 | undefined, spin = 0, locked = false;
      const foot = feet[k]!, world = toWorld(body, clipFoot);
      if (segment.kind === 'turn') {
        const f = turnFoot(segment, k, seconds);
        const w = toWorld({ ...body, yaw: f.yaw }, [ankles[k]![0], restY + f.lift, ankles[k]![2]]);
        foot.entry ??= [world[0] + foot.off[0] - w[0], world[2] + foot.off[1] - w[2]];
        // PA03: the foot moves onto its turn position during its own first lifted step, never by sliding (pre-PA03: a 0.2 s slide on the ground)
        const rest = restep ? 1 - smoothstep(Math.min(1, f.own)) : 1 - smoothstep((seconds - segment.from) / 0.2);
        const at: V3 = [w[0] + foot.entry[0] * rest, w[1], w[2] + foot.entry[1] * rest];
        foot.off = [at[0] - world[0], at[2] - world[2]]; foot.lock = undefined; foot.blocked = false; foot.step = undefined;
        target = toModel(body, at); spin = f.yaw - body.yaw; locked = f.lift === 0 && rest === 0;
      } else {
        foot.entry = undefined;
        // PA03: a foot the clip has already brought down to standing height is in contact too (otherwise it skates at floor level until the clip's own band)
        const contact = segment.plant && (clipFoot[1] < ceiling(k, segment.clip) || (restep && clipFoot[1] <= restY + 0.005));
        if (!contact) { foot.lock = undefined; foot.blocked = false; }
        else if (!foot.lock && !foot.blocked) foot.lock = [world[0] + foot.off[0], world[2] + foot.off[1]];
        if (foot.lock) {
          const need = Math.hypot(foot.lock[0] - world[0], foot.lock[1] - world[2]);
          if (need > LOCOMOTION_LIMITS.maxCorrection) { foot.lock = undefined; foot.blocked = true; stats.released++; }
          else { stats.maxCorrection = Math.max(stats.maxCorrection, need); foot.off = [foot.lock[0] - world[0], foot.lock[1] - world[2]]; locked = true; }
        }
        let lift = 0;
        if (!foot.lock && restep && (contact || foot.step)) {
          // the foot has to move while the clip keeps it down: lift it through a short step, never drag it along the ground
          if (!foot.step && Math.hypot(...foot.off) > RESTEP.minOffset) foot.step = { from: [...foot.off], u: 0 };
          if (foot.step) {
            foot.step.u = Math.min(1, foot.step.u + 1 / (RESTEP.seconds * hz));
            const keep = 1 - smoothstep(Math.min(1, Math.max(0, (foot.step.u - 0.2) / 0.6))); // lift first, travel in the middle, set down last
            foot.off = [foot.step.from[0] * keep, foot.step.from[1] * keep];
            lift = RESTEP.lift(Math.hypot(...foot.step.from)) * Math.sin(Math.PI * foot.step.u);
            // set down: once the travel is done and the clip has the foot down, plant it where it landed (it never follows a moving clip foot on the floor)
            if (foot.step.u >= 0.8 && contact) { foot.step = undefined; foot.blocked = false; foot.lock = [world[0] + foot.off[0], world[2] + foot.off[1]]; lift = 0; locked = true; }
            else if (foot.step.u >= 1) { foot.step = undefined; foot.off = [0, 0]; foot.blocked = false; }
          }
        } else if (!foot.lock) {
          const size = Math.hypot(...foot.off), keep = size > 0 ? Math.max(0, size - LOCOMOTION_LIMITS.maxCorrection / (0.15 * hz)) / size : 0;
          foot.off = [foot.off[0] * keep, foot.off[1] * keep];
        }
        if (foot.lock || lift > 0 || Math.hypot(...foot.off) > 1e-6) target = toModel(body, [world[0] + foot.off[0], Math.max(restY, world[1]) + lift, world[2] + foot.off[1]]);
      }
      if (!target) { previous[k] = undefined; return; }
      const footQ: Q = qmul(qaxisAngle([0, 1, 0], spin), tQ(worlds.get(leg.foot)!));
      pose = twoBoneIK(rig, pose, { upper: leg.thigh, lower: leg.shin, effector: leg.effector, endBone: leg.foot }, target, { pole: [Math.sin(spin), 0, Math.cos(spin)], flex: [0, 2.4] }).pose;
      pose = orientBone(rig, pose, leg.foot, footQ).pose;
      const solved = tP(rig.world(pose).get(leg.foot)!);
      stats.maxReachError = Math.max(stats.maxReachError, vlen(vsub(solved, target)));
      const ground = toWorld(body, solved);
      if (locked && previous[k]) { stats.samples++; stats.maxSlip = Math.max(stats.maxSlip, Math.hypot(ground[0] - previous[k]![0], ground[2] - previous[k]![2])); }
      previous[k] = locked ? ground : undefined;
    });
    times.push(seconds); poses.push(pose);
  }
  return { times, poses, contact: stats };
}

/* ----- timelines ----- */
export type Step =
  | { do: 'wait'; seconds: number }
  | { do: 'play'; clip: string; seconds: number; /** PA03: keep stance feet planted while the clip plays (sitting down, standing up); default false */ plant?: boolean }
  | { do: 'turn'; /** radians, positive turns left */ angle: number }
  | { do: 'walk'; points: [number, number][]; speed: number; /** gait clip and its stride speed */ clip: string; stride: number; /** seconds to reach speed and to stop (default 0.4); PA03 uses 0.8 so start and stop do not kink the body velocity */ ramp?: number;
      /** PA03: speed (m/s) carried in from the previous walk step and out to the next one, so gaits chain without stopping (default 0, 0) */ enter?: number; exit?: number };

const shortest = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const turnSeconds = (angle: number): number => Math.max(0.6, Math.abs(angle) / LOCOMOTION_LIMITS.turnRate);

/** Turn an ordered step list into segments and one body key per lesson tick. Every step starts on a tick, so tracks never overlap. */
/** `ease` (PA03): turns in place start and stop smoothly instead of at full angular speed, which kinked the hips path (pre-PA03: linear). */
export function buildTimeline(start: { at: [number, number]; yaw: number }, steps: readonly Step[], idle = 'idle', options: { ease?: boolean } = {}): Timeline {
  const turned = (e: number, seconds: number): number => (options.ease ? smoothstep(Math.min(1, e / seconds)) : Math.min(1, e / seconds));
  const segments: Segment[] = [], pieces: { from: number; to: number; at(u: number): BodyKey }[] = [];
  let t = 0, x = start.at[0], z = start.at[1], yaw = start.yaw, distance = 0;
  const add = (seconds: number, segment: (from: number, to: number) => Segment, at: (elapsed: number) => BodyKey): void => {
    const length = Math.ceil(seconds * LESSON_HZ - 1e-9) / LESSON_HZ;
    if (!(length > 0)) return;
    const from = t, to = t + length;
    segments.push(segment(from, to));
    pieces.push({ from, to, at });
    const end = at(length);
    t = to; x = end.x; z = end.z; yaw = end.yaw; distance = end.distance;
  };
  const stay = (): BodyKey => ({ x, z, yaw, distance });
  for (const step of steps) {
    if (step.do === 'wait' || step.do === 'play') {
      const here = stay();
      add(step.seconds, (from, to) => ({ kind: 'clip', clip: step.do === 'play' ? step.clip : idle, from, to, plant: step.do === 'wait' || (step.do === 'play' && step.plant === true) }), () => here);
    } else if (step.do === 'turn') {
      const here = stay(), seconds = Math.ceil(turnSeconds(step.angle) * LESSON_HZ) / LESSON_HZ;
      add(seconds, (from, to) => ({ kind: 'turn', clip: idle, from, to, yawFrom: here.yaw, yawTo: here.yaw + step.angle }), (e) => ({ ...here, yaw: here.yaw + step.angle * turned(e, seconds) }));
    } else {
      const legs = step.points.slice(1).map((p, i) => { const a = step.points[i]!; return { a, p, length: Math.hypot(p[0] - a[0], p[1] - a[1]), heading: Math.atan2(p[0] - a[0], p[1] - a[1]) }; }).filter((l) => l.length > 1e-6);
      // gentle corners are walked through; sharp ones stop and turn in place
      const runs: (typeof legs)[] = [];
      for (const leg of legs) {
        const run = runs[runs.length - 1], before = run?.[run.length - 1];
        if (run && before && Math.abs(shortest(leg.heading - before.heading)) <= LOCOMOTION_LIMITS.sharpCorner) run.push(leg); else runs.push([leg]);
      }
      for (const run of runs) {
        const turn = shortest(run[0]!.heading - yaw);
        if (Math.abs(turn) > 0.02) buildTurn(turn);
        const total = run.reduce((n, l) => n + l.length, 0), ramp = Math.min(step.ramp ?? 0.4, total / step.speed);
        const v0 = step.enter ?? 0, v1 = step.exit ?? 0, chained = v0 > 0 || v1 > 0;
        // chained: accelerate v0 -> speed over `ramp`, cruise, then speed -> v1 over `ramp` (a trapezoid with non-zero ends)
        const inD = ((v0 + step.speed) / 2) * ramp, outD = ((step.speed + v1) / 2) * ramp;
        if (chained && inD + outD > total) throw new RangeError(`a chained walk of ${total.toFixed(2)} m is too short for its ${ramp} s ramps`);
        const seconds = chained ? 2 * ramp + (total - inD - outD) / step.speed : total / step.speed + ramp, base = distance, heading = yaw;
        const travelled = (e: number): number => {
          if (chained) {
            if (e < ramp) return v0 * e + ((step.speed - v0) * e * e) / (2 * ramp);
            if (e > seconds - ramp) { const r = Math.max(0, seconds - e); return total - (v1 * r + ((step.speed - v1) * r * r) / (2 * ramp)); }
            return inD + step.speed * (e - ramp);
          }
          const peak = total / (seconds - ramp);
          if (e < ramp) return (peak * e * e) / (2 * ramp);
          if (e > seconds - ramp) return total - (peak * Math.max(0, seconds - e) ** 2) / (2 * ramp);
          return peak * (e - ramp / 2);
        };
        const stretched = Math.ceil(seconds * LESSON_HZ - 1e-9) / LESSON_HZ;
        add(stretched, (from, to) => ({ kind: 'clip', clip: step.clip, from, to, plant: true, stride: step.stride }), (e) => {
          const d = travelled((e / stretched) * seconds);
          let left = d, i = 0;
          while (i < run.length - 1 && left > run[i]!.length) { left -= run[i]!.length; i++; }
          const leg = run[i]!, u = Math.min(1, left / leg.length), before = run[i - 1];
          const bend = before ? Math.min(0.35, leg.length / 2) : 0, from = before ? yaw0(before.heading) : yaw0(leg.heading);
          const to = yaw0(leg.heading), w = bend ? smoothstep(left / bend) : 1;
          return { x: leg.a[0] + (leg.p[0] - leg.a[0]) * u, z: leg.a[1] + (leg.p[1] - leg.a[1]) * u, yaw: from + (to - from) * w, distance: base + d };
          function yaw0(h: number): number { return heading + shortest(h - heading); }
        });
      }
    }
  }
  function buildTurn(angle: number): void {
    const here = stay(), seconds = Math.ceil(turnSeconds(angle) * LESSON_HZ) / LESSON_HZ;
    add(seconds, (from, to) => ({ kind: 'turn', clip: idle, from, to, yawFrom: here.yaw, yawTo: here.yaw + angle }), (e) => ({ ...here, yaw: here.yaw + angle * turned(e, seconds) }));
  }
  const ticks = Math.round(t * LESSON_HZ);
  const body = Array.from({ length: ticks + 1 }, (_, k) => {
    const s = k / LESSON_HZ, piece = pieces.find((p) => s < p.to - 1e-9) ?? pieces[pieces.length - 1]!;
    return piece.at(Math.min(piece.to - piece.from, Math.max(0, s - piece.from)));
  });
  return { seconds: t, segments, body };
}

/** MOVE and ROTATE events for the body group: the only thing that moves the character. */
export function bodyTracks(id: string, timeline: Timeline, startTick = 0): { tick: number; op: 'SPATIAL_TRACK'; id: string; track: 'MOVE' | 'ROTATE'; duration: number; params: number[] }[] {
  const events: ReturnType<typeof bodyTracks> = [];
  const move = (k: BodyKey): number[] => [Math.round(k.x * 1e6), 0, Math.round(k.z * 1e6)], turn = (k: BodyKey): number[] => [0, Math.round((k.yaw * 1800) / Math.PI), 0];
  for (let i = 1; i < timeline.body.length; i++) {
    for (const [track, of] of [['MOVE', move], ['ROTATE', turn]] as const) {
      const params = of(timeline.body[i]!);
      if (params.join() !== of(timeline.body[i - 1]!).join()) events.push({ tick: startTick + i - 1, op: 'SPATIAL_TRACK', id, track, duration: 1, params });
    }
  }
  return events;
}
