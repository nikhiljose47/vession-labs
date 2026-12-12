// CF04 lowering: a CF03.5 production (Story Bible + scenes + shots) -> a motion-baker plan + native shot list, as plain DATA.
// Trusted code only: the production is untrusted text, so every number below comes from the world's anchor table, never from the reply.
// Supported today: the STREET world, a courier who carries a parcel to a door, knocks, hands it over to a receiver who is delighted
// (actions arrive / walk-with-notebook / carry-parcel, knock, hand-over, joy-reaction). Anything else is refused with a reason; nothing is substituted.
import { createHash } from 'node:crypto';
import { MAYA_SHA, PRIYA_SHA } from './cf035-delivery-plan.mjs';

export const BAKER_VERSION = 'cf035-motion@2026-12-12';
const PI = Math.PI;
const SHAS = { maya: MAYA_SHA, priya: PRIYA_SHA };
const ALT = { maya: 'Maya, a student', priya: 'Priya, her friend' };
/** Street anchors in street coordinates (metres, +Y up), taken from the reviewed street choreography of CF03.5. */
export const STREET = { door: [6.27, 1.35, -1.5], courier: { start: [5.1, -12.0], at: [5.75, -1.5] }, receiver: { x: 5.75, stop: -2.2 }, box: { w: 0.30, d: 0.22, h: 0.14 }, carry: [0, 0.2, 0.27], camX: [1.2, 4.5], camZ: [-9, 0.7] };
const WALK = ['arrive', 'walk-with-notebook', 'carry-parcel'];
const SAFE = /^[a-z][a-z0-9-]{0,38}$/;

const win = (shots, names) => { const s = shots.filter((h) => names.includes(h.action)); return s.length ? [Math.min(...s.map((h) => h.t0)), Math.max(...s.map((h) => h.t1))] : null; };
export const canonical = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const digest = (v) => createHash('sha256').update(typeof v === 'string' ? v : canonical(v)).digest('hex').slice(0, 16);

/** Where an actor is at time t (the same rule the baker uses for stand and walk segments, straight paths only). */
function posAt(moves, t) {
  for (const m of moves) {
    if (t > m.t1) continue;
    if (m.kind === 'stand') return m.at;
    const f = Math.max(0, Math.min(1, (t - m.t0) / (m.t1 - m.t0)));
    const L = m.path.slice(1).map((p, i) => Math.hypot(p[0] - m.path[i][0], p[1] - m.path[i][1])), tot = L.reduce((a, b) => a + b, 0);
    let d = f * tot;
    for (let i = 0; i < L.length; i++) { if (d <= L[i] || i === L.length - 1) { const k = L[i] ? Math.min(1, d / L[i]) : 0; return [m.path[i][0] + (m.path[i + 1][0] - m.path[i][0]) * k, m.path[i][1] + (m.path[i + 1][1] - m.path[i][1]) * k]; } d -= L[i]; }
  }
  const last = moves.at(-1); return last.kind === 'stand' ? last.at : last.path.at(-1);
}
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const DIST = { wide: 4.5, medium: 2.6, insert: 1.5 }, HGT = { wide: 1.0, medium: 1.25, insert: 1.3 }, FOV = { wide: 46, medium: 36, insert: 28 };
const SIDE = { side: [-1, 0, 0], 'three-quarter': [-0.8, 0, 0.6], front: [0, 0, 1] };
function camera(h, tracks, parcelHolder) {
  const who = h.subject === 'parcel' ? parcelHolder(h.t0) : h.subject;
  const mv = tracks[who]?.move ?? tracks[Object.keys(tracks)[0]].move;
  const at = (t) => posAt(mv, t);
  const frame = (t, k) => {
    // while knocking the courier faces the door (+X): a camera west of her would film her back, so a 'side' shot looks at her face from the street side
    const [x, z] = at(t), d = DIST[h.framing] * k, v = h.action === 'knock' && h.camera.side === 'side' ? [-0.3, 0, 0.95] : SIDE[h.camera.side] ?? SIDE.side, ty = HGT[h.framing];
    return { eye: [+clamp(x + v[0] * d, STREET.camX).toFixed(3), +(ty + 0.15).toFixed(3), +clamp(z + v[2] * d, STREET.camZ).toFixed(3)], target: [+x.toFixed(3), +ty.toFixed(3), +z.toFixed(3)], fov: FOV[h.framing] };
  };
  const mid = (h.t0 + h.t1) / 2;
  if (h.camera.move === 'push-in') return { ...frame(h.t0, 1), to: frame(h.t1, 0.65) };
  if (h.camera.move === 'track') return { ...frame(h.t0, 1), to: frame(h.t1, 1) };
  return frame(mid, 1);
}

/** Lower a production. Returns { ok:true, spec, key, seconds } or { ok:false, reasons }. `inv` is the capability inventory. */
export function lowerProduction(d, inv) {
  const R = [];
  if (!d.scenes.length) return { ok: false, reasons: ['No scenes: complete stages 1-3 first.'] };
  const worlds = [...new Set(d.scenes.map((s) => s.world))];
  if (worlds.length !== 1 || worlds[0] !== 'street') R.push(`The video builder supports one street world today (this production uses ${worlds.join(', ')}). Courtyard, room and multi-world films are produced by the CF03.5 scripts, not by Create yet.`);
  let t = 0; const shots = [], scenes = [];
  for (const s of d.scenes) {
    const base = s.shots[0]?.start ?? 0, ss = [];
    for (const h of s.shots) {
      const row = { id: h.id, scene: s.id, action: h.action ?? null, subject: h.subject, framing: h.framing, camera: { side: h.camera?.side ?? 'side', move: h.camera?.move ?? 'static' }, t0: +(t + h.start - base).toFixed(3), t1: +(t + h.end - base).toFixed(3) };
      if (!SAFE.test(row.id)) R.push(`shot id "${row.id}" is not a safe identifier`);
      shots.push(row); ss.push(row);
    }
    scenes.push({ id: s.id, world: 'w-street', shots: ss });
    t = ss.at(-1)?.t1 ?? t;
  }
  const seconds = +t.toFixed(2);
  const cast = [...new Set(d.scenes.flatMap((s) => s.cast ?? []))];
  for (const c of cast) if (!SHAS[c] || inv.characters?.[c]?.status !== 'READY') R.push(`character ${c} has no ready rig (ready: ${Object.keys(SHAS).join(', ')})`);
  if (cast.length !== 2) R.push(`two characters are needed for the courier/receiver choreography (cast: ${cast.join(', ') || 'none'})`);
  const props = [...new Set(d.scenes.flatMap((s) => s.props ?? []))].filter((p) => p !== 'notebook');
  if (props.some((p) => p !== 'parcel')) R.push(`prop ${props.find((p) => p !== 'parcel')} has no baked object yet (ready: parcel)`);
  if (seconds < 20 || seconds > 115) R.push(`duration ${seconds} s is outside the 20-115 s this builder bakes in one clip set`);
  const W = win(shots, WALK), K = win(shots, ['knock']), H = win(shots, ['hand-over']), J = win(shots, ['joy-reaction']);
  if (!W) R.push('no shot has an arrive / walk-with-notebook / carry-parcel action'); if (!K) R.push('no shot has the knock action'); if (!H) R.push('no shot has the hand-over action');
  if (R.length) return { ok: false, reasons: R };
  if (!(W[0] < K[0] + 0.01 && K[0] < H[0] && (!J || H[0] <= J[0] + 0.01))) R.push(`actions must run in order walk, knock, hand-over, joy (windows: walk ${W}, knock ${K}, hand-over ${H}${J ? `, joy ${J}` : ''})`);
  if (K[1] - K[0] < 4) R.push(`the knock shot window is ${(K[1] - K[0]).toFixed(1)} s; the knock gesture needs at least 4 s`);
  if (W[1] - W[0] < 3) R.push('the walk window is shorter than 3 s');
  if (H[1] - H[0] < 5) R.push(`the hand-over window is ${(H[1] - H[0]).toFixed(1)} s; it needs at least 5 s (receiver arrives, takes the parcel)`);
  if (R.length) return { ok: false, reasons: R };

  // courier = who holds the parcel at the start (scene `holds`), receiver = the other character
  const holder0 = Object.values(d.scenes[0].holds ?? {})[0] ?? cast[0];
  const courier = cast.includes(holder0) ? holder0 : cast[0], receiver = cast.find((c) => c !== courier);
  const lastHold = Object.values(d.scenes.at(-1).holds ?? {})[0];
  if (lastHold && lastHold !== receiver) R.push(`the parcel ends with ${lastHold}, but the hand-over gives it to ${receiver}; change the holds or the cast order`);
  if (R.length) return { ok: false, reasons: R };

  const S = seconds, [, dz] = [0, STREET.receiver.stop];
  const walkEnd = Math.min(W[1], K[0]), walkStart = Math.min(W[0], walkEnd - 3);
  const kt0 = K[0], kt1 = K[1], th = H[0] + 0.6 * (H[1] - H[0]); // th: receiver's hands arrive
  const rWalk0 = Math.max(0.5, kt0 + 0.5 * (kt1 - kt0)), rWalk1 = Math.max(rWalk0 + 4, th - 1.5), rDur = rWalk1 - rWalk0;
  const rStart = Math.min(14, 0.95 * rDur) + Math.abs(dz);
  const [cx, cz] = STREET.courier.at, [sx, sz] = STREET.courier.start;
  const cdist = Math.hypot(cx - sx, cz - sz), wdur = walkEnd - walkStart; // authored speed check: the walk gait is set by distance / time
  if (cdist / wdur > 1.6 || cdist / wdur < 0.5) R.push(`the courier's walk (${cdist.toFixed(1)} m in ${wdur.toFixed(1)} s = ${(cdist / wdur).toFixed(2)} m/s) must be between 0.5 and 1.6 m/s; lengthen or shorten the walk shots`);
  if (R.length) return { ok: false, reasons: R };

  const door = STREET.door, joy = (J ?? [H[1], S]), ea = joy[0];
  const plan = {
    fps: 30, seconds: S,
    actors: { [courier]: { rigSha: SHAS[courier], clips: [[0, S]] }, [receiver]: { rigSha: SHAS[receiver], clips: [[0, S]] } },
    obstacles: [],
    objects: { parcel: { box: STREET.box, segments: [{ t0: 0, t1: th + 2, kind: 'rel', actor: courier, offset: STREET.carry }, { t0: th + 2, t1: S, kind: 'rel', actor: receiver, offset: [0, 0.18, 0.28], yaw: PI, blend: 2.4 }] } },
    tracks: {
      [courier]: {
        move: [
          { t0: 0, t1: walkStart, kind: 'stand', at: [sx, sz], heading: 0, turn: 0.01 },
          { t0: walkStart, t1: walkEnd, kind: 'walk', path: [[sx, sz], [cx, cz]] },
          { t0: walkEnd, t1: kt1, kind: 'stand', at: [cx, cz], heading: PI / 2, turn: 0.9 },
          { t0: kt1, t1: S + 1, kind: 'stand', at: [cx, cz], heading: PI, turn: 1 },
        ],
        grips: [{ t0: 0.2, t1: kt0, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 }, { t0: kt0, t1: kt1, hand: 'L', object: 'parcel', mode: 'sides', ramp: 0.5 }, { t0: kt1, t1: th + 4.5, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 }],
        gestures: [{ kind: 'knock', t0: kt0 + 0.5, t1: kt1 - 0.5, hand: 'R', at: door, normal: [-1, 0, 0], count: 3 }, ...(J ? [{ kind: 'emote', t0: ea + 0.3, t1: Math.min(S, joy[1]), emotion: 'joy', strength: 0.9 }] : [])],
        looks: [{ t0: Math.max(0, walkEnd - 1), t1: kt1, at: [door[0], 1.4, door[2]] }, { t0: kt1 + 0.5, t1: S, actor: receiver }],
      },
      [receiver]: {
        move: [
          { t0: 0, t1: rWalk0, kind: 'stand', at: [STREET.receiver.x, -rStart], heading: 0, turn: 0.01 },
          { t0: rWalk0, t1: rWalk1, kind: 'walk', path: [[STREET.receiver.x, -rStart], [STREET.receiver.x, dz]] },
          { t0: rWalk1, t1: S + 1, kind: 'stand', at: [STREET.receiver.x, dz], heading: 0 },
        ],
        grips: [{ t0: th - 1.5, t1: S + 1, hand: 'both', object: 'parcel', mode: 'support', ramp: 0.8 }],
        gestures: J ? [{ kind: 'emote', t0: ea + 0.3, t1: Math.min(S, joy[1]), emotion: 'joy', strength: 0.9 }] : [],
        looks: [{ t0: rWalk1, t1: S, actor: courier }],
      },
    },
  };
  const holder = (tt) => (tt >= th + 2 ? receiver : courier);
  const outShots = shots.map((h) => ({ id: h.id, scene: h.scene, t0: h.t0, t1: h.t1, camera: camera(h, plan.tracks, holder) }));
  const spec = {
    id: d.productionId.slice(0, 30), title: d.title.slice(0, 80), seconds: S, plan,
    actors: Object.fromEntries([courier, receiver].map((c) => [c, { alt: ALT[c] }])),
    objects: { parcel: { asset: 'parcel-m', alt: 'a taped cardboard parcel' } },
    worlds: [{ key: 'w-street', id: 'street', t0: 0, t1: S, actors: [courier, receiver], objects: ['parcel'], show: { [receiver]: Math.max(0, rWalk0 - 0.2) } }],
    scenes: scenes.map((s) => ({ id: s.id, world: s.world, shots: outShots.filter((h) => h.scene === s.id).map((h) => [h.id, h.t0, h.t1, h.camera]) })),
  };
  // the baked clips depend on the plan only (cameras and titles do not), so the bake cache is keyed on it plus the baker version and the asset revisions
  const bakeKey = digest({ plan, baker: BAKER_VERSION, parcel: 'parcel-m', rigs: [SHAS[courier], SHAS[receiver]] });
  return { ok: true, spec, seconds: S, bakeKey, specKey: digest(spec), roles: { courier, receiver }, windows: { walk: W, knock: K, handover: H, joy: J } };
}
