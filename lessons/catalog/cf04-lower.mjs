// CF04 lowering: a CF03.5 production (Story Bible + scenes + shots) -> a motion-baker plan + native shot list, as plain DATA.
// Trusted code only: the production is untrusted text, so every number below comes from the world anchor tables, never from the reply.
// Consecutive scenes in one world form a SEGMENT; each segment is built by that world's template from the action windows of its shots:
//   room      search / notice / look-around, pack-parcel, relief, carry-parcel / turn-and-leave
//   courtyard walk (walk-with-notebook / carry-parcel / arrive), step-over (the branch)
//   street    arrive, knock, hand-over, joy-reaction
// One courier carries one parcel; the receiver (second character) is built in the street. Anything else is refused with a reason.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MAYA_SHA, PRIYA_SHA } from './cf035-delivery-plan.mjs';
import { doorSegments, doorSweepConflicts, flapSegments } from './cf04-factory.mjs';
import { courtyardTag, fitCamera } from './cf035-compile.mjs';

export const BAKER_VERSION = 'cf035-motion@2026-12-13a';
/** The film lengths the character baker can bake (one clip per character for the whole film). Shown early by Create's capability report. */
export const CHARACTER_SECONDS = Object.freeze([20, 230]);
const PI = Math.PI;
// Priya is the Quaternius-based second character once it has been built (build-cf04-character.mjs writes local/cf04/assets/priya.json);
// until then the CF03.5 recolour variant is used and the catalogue entry says so.
// only a DRESSED build is accepted: the undressed Quaternius base body is never offered, Create falls back to the clothed CF03.5 variant
const distinct = (() => { try { const j = JSON.parse(readFileSync(new URL('../../local/cf04/assets/priya.json', import.meta.url), 'utf8')); return j.dressed === true ? j.sha256 : null; } catch { return null; } })();
export const PRIYA_IS_DISTINCT = Boolean(distinct);
/** The rig digest the baker uses per character (also read by Create's capability report, so both agree). */
export const SHAS = Object.freeze({ maya: MAYA_SHA, priya: distinct ?? PRIYA_SHA });
const ALT = { maya: 'Maya, a student', priya: 'Priya, her friend' };
const SAFE = /^[a-z][a-z0-9-]{0,38}$/;
const BOX = { w: 0.30, d: 0.22, h: 0.14 }, CARRY = [0, 0.2, 0.27], RECV = [0, 0.18, 0.40];
/** Anchors per world, in that world's own coordinates (metres, +Y up), from the reviewed CF03.5 choreography. */
export const ANCHORS = {
  street: { door: [6.18, 1.35, -1.5], courier: { start: [5.1, -12.0], at: [5.75, -1.5] }, receiverX: 5.15, receiverStop: -2.3, camX: [1.2, 4.5], camZ: [-9, 0.7] },
  room: { enter: [1.6, 2.0], desk: [0.05, -0.47], deskTop: [-0.12, 0.83, -0.1], exit: [[0.85, -0.5], [0.85, 1.9]] },
  courtyard: { y: -0.5, gap: 8.5, after: 14.2, branch: { id: 'branch', x0: 10.94, x1: 11.06, z0: -1.6, z1: 0.6, h: 0.107, box: { w: 0.123, d: 2.2, h: 0.107 }, pos: [11, 0.0535, -0.5] } },
};
const ACTIONS = {
  room: ['search', 'notice', 'look-around', 'reach', 'grasp', 'lift', 'pack-parcel', 'relief', 'carry-parcel', 'turn-and-leave'],
  courtyard: ['walk-with-notebook', 'carry-parcel', 'arrive', 'step-over'],
  street: ['arrive', 'walk-with-notebook', 'carry-parcel', 'knock', 'open-door', 'hand-over', 'joy-reaction', 'look-around'],
};
/** Recorded CC0 sources already in the repository (docs/creator/cf03-assets.json lists author, licence and page). Nothing synthetic. */
const SOUND = {
  room: { src: '761024', level: -27 }, garden: { src: '798842', level: -24 },
  paper: { src: '749880', level: -9 }, cover: { src: '382231', from: 2.7, len: 1, level: -15 }, lift: { src: '382231', from: 4.1, len: 1, level: -12 }, carry: { src: '481077', from: 38.2, len: 1.4, level: -24 },
  street: { src: '812416', level: -25 }, knock: { src: '865363', from: 0, len: 2, level: -10 },
};
/** Scene ambience trim (typed edit scene.ambienceDb, -12..+6 dB): the mean over the segment's scenes. */
const ambDb = (g) => (g.amb?.length ? g.amb.reduce((a, b) => a + b, 0) / g.amb.length : 0);
const WALK = ['arrive', 'walk-with-notebook', 'carry-parcel'];

export const canonical = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
export const digest = (v) => createHash('sha256').update(typeof v === 'string' ? v : canonical(v)).digest('hex').slice(0, 16);
const win = (shots, names) => { const s = shots.filter((h) => names.includes(h.action)); return s.length ? [Math.min(...s.map((h) => h.t0)), Math.max(...s.map((h) => h.t1))] : null; };
const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
const r3 = (v) => +v.toFixed(3);

/** Where an actor is at time t (straight paths only, the same rule the baker uses). */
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
const DIST = { wide: 4.5, medium: 2.6, insert: 1.5 }, HGT = { wide: 1.0, medium: 1.25, insert: 1.3 }, FOV = { wide: 46, medium: 36, insert: 28 };
const SIDES = {
  street: { side: [-1, 0, 0], 'three-quarter': [-0.8, 0, 0.6], front: [0, 0, 1] },
  room: { side: [-0.6, 0, 0.8], 'three-quarter': [0.5, 0, 0.85], front: [0, 0, 1] },
  courtyard: { side: [0, 0, 1], 'three-quarter': [-0.6, 0, 0.8], front: [1, 0, 0.3] },
};
function camera(h, world, who, moves) {
  const at = (t) => posAt(moves[who] ?? Object.values(moves)[0], t);
  const frame = (t, k) => {
    const [x, z] = at(t), d = DIST[h.framing] * k, ty = HGT[h.framing];
    // while knocking the courier faces the door (+X): a camera west of her would film her back
    const v = world === 'street' && h.action === 'knock' && h.camera.side === 'side' ? [-0.3, 0, 0.95] : (SIDES[world][h.camera.side] ?? SIDES[world].side);
    let eye = [x + v[0] * d, ty + 0.15, z + v[2] * d];
    if (world === 'street') eye = [clamp(eye[0], ANCHORS.street.camX), eye[1], clamp(eye[2], ANCHORS.street.camZ)];
    return { eye: eye.map(r3), target: [r3(x), ty, r3(z)], fov: FOV[h.framing] };
  };
  const fit = (c) => (world === 'room' ? fitCamera(c, 'room') : c);
  if (h.camera.move === 'push-in') return { ...fit(frame(h.t0, 1)), to: fit(frame(h.t1, 0.65)) };
  if (h.camera.move === 'track') return { ...fit(frame(h.t0, 1)), to: fit(frame(h.t1, 1)) };
  return fit(frame((h.t0 + h.t1) / 2, 1));
}

/** Lower a production. Returns { ok:true, spec, bakeKey, specKey, seconds, roles, segments } or { ok:false, reasons }. */
export function lowerProduction(d, inv) {
  const R = [];
  if (!d.scenes.length) return { ok: false, reasons: ['No scenes: complete stages 1-3 first.'] };
  let t = 0; const segs = []; const art = {}; const deskLifts = [];
  for (const s of d.scenes) {
    const w = ACTIONS[s.world] ? s.world : null;
    if (!w) { R.push(`scene ${s.id}: world ${s.world} cannot be built by Create yet (supported: ${Object.keys(ACTIONS).join(', ')})`); continue; }
    let seg = segs.at(-1);
    if (!seg || seg.world !== w) segs.push(seg = { world: w, key: `w-${w}-${segs.length + 1}`, t0: t, t1: t, shots: [], scenes: [], cast: new Set() });
    const base = s.shots[0]?.start ?? 0, rows = [];
    for (const h of s.shots) {
      const row = { id: h.id, scene: s.id, action: h.action ?? null, subject: h.subject, framing: h.framing, camera: { side: h.camera?.side ?? 'side', move: h.camera?.move ?? 'static' }, t0: +(t + h.start - base).toFixed(3), t1: +(t + h.end - base).toFixed(3) };
      if (!SAFE.test(row.id)) R.push(`shot id "${row.id}" is not a safe identifier`);
      if (row.action && !ACTIONS[w].includes(row.action)) R.push(`${row.id}: action ${row.action} is not built in the ${w} world (built: ${ACTIONS[w].join(', ')})`);
      seg.shots.push(row); rows.push(row);
    }
    (s.cast ?? []).forEach((c) => seg.cast.add(c));
    if (typeof s.ambienceDb === 'number') (seg.amb ??= []).push(s.ambienceDb);
    for (const k of ['door', 'doorAngle', 'parcelOpens', 'walkCurve']) if (s[k] !== undefined) seg[k] = s[k];
    seg.scenes.push({ id: s.id, shots: rows }); t = rows.at(-1)?.t1 ?? t; seg.t1 = t;
  }
  const S = +t.toFixed(2);
  const cast = [...new Set(d.scenes.flatMap((s) => s.cast ?? []))];
  for (const c of cast) if (!SHAS[c] || inv.characters?.[c]?.status !== 'READY') R.push(`character ${c} has no ready rig (ready: ${Object.keys(SHAS).join(', ')})`);
  const props = [...new Set(d.scenes.flatMap((s) => s.props ?? []))].filter((p) => p !== 'notebook');
  if (props.some((p) => p !== 'parcel')) R.push(`prop ${props.find((p) => p !== 'parcel')} has no baked object yet (ready: parcel)`);
  if (!cast.length || cast.length > 2) R.push(`one or two characters are supported (cast: ${cast.join(', ') || 'none'})`);
  if (S < CHARACTER_SECONDS[0] || S > CHARACTER_SECONDS[1]) R.push(`duration ${S} s is outside the ${CHARACTER_SECONDS[0]}-${CHARACTER_SECONDS[1]} s this builder bakes`);
  if (segs.some((g) => g.t1 - g.t0 > 112)) R.push('one world lasts more than 112 s; the baked clip limit is 120 s per world');
  if (R.length) return { ok: false, reasons: R };

  const holds0 = Object.values(d.scenes[0].holds ?? {})[0];
  const courier = holds0 && cast.includes(holds0) ? holds0 : cast[0];
  const receiver = cast.find((c) => c !== courier) ?? null;
  const tracks = Object.fromEntries(cast.map((c) => [c, { move: [], grips: [], gestures: [], looks: [] }]));
  const show = {}, present = Object.fromEntries(cast.map((c) => [c, []]));
  let parcelFrom = 0, handoverAt = null, parcelOnDesk = null, obstacle = null;
  const beds = [], cues = [], pending = [];
  const stand = (id, t0, t1, at, heading, turn) => { if (t1 > t0 + 1e-6) tracks[id].move.push({ t0, t1, kind: 'stand', at, heading, ...(turn !== undefined ? { turn } : {}) }); };
  const walk = (id, t0, t1, path) => tracks[id].move.push({ t0, t1, kind: 'walk', path });
  // a bowed walk (typed edit scene.walkCurve, metres): the mid-point moves sideways (towards -x, away from facades) and the
  // baker follows a Catmull-Rom curve through the points
  const walkBowed = (id, t0, t1, [a, b], bow) => { if (!(bow > 0)) return walk(id, t0, t1, [a, b]); const m = [(a[0] + b[0]) / 2 - bow, (a[1] + b[1]) / 2]; tracks[id].move.push({ t0, t1, kind: 'walk', path: [a, m, b], curve: true }); };

  for (const g of segs) {
    const W = win(g.shots, WALK), a = g.t0, b = g.t1, len = b - a;
    for (const c of g.cast) present[c].push([a, b]);
    if (!g.cast.has(courier)) { R.push(`segment ${g.key} (${g.world}): the courier ${courier} must be in every scene`); continue; }
    if (g.world === 'room') {
      const A = ANCHORS.room, P = win(g.shots, ['pack-parcel']), C = win(g.shots, ['carry-parcel', 'turn-and-leave']), nextWorld = segs[segs.indexOf(g) + 1];
      const inT = Math.min(3.5, len / 3), deskAt = A.desk;
      if (len < 8) R.push(`room segment is ${len.toFixed(1)} s; it needs at least 8 s`);
      stand(courier, a, a + 0.5, A.enter, PI, 0.01); walk(courier, a + 0.5, a + inT, [A.enter, [1.2, deskAt[1]], deskAt]);
      const pEnd = C ? C[0] - 1.5 : b;
      stand(courier, a + inT, pEnd, deskAt, 0, 1);
      if (P) { const p0 = Math.max(a + inT + 1, P[0]); tracks[courier].grips.push({ t0: p0, t1: Math.max(p0 + 2, Math.min(P[1], pEnd)), hand: 'L', object: 'parcel', mode: 'press', ramp: 0.8 }, { t0: p0 + 1.5, t1: Math.max(p0 + 3.5, Math.min(P[1], pEnd)), hand: 'R', object: 'parcel', mode: 'tape', ramp: 0.8 }); }
      parcelOnDesk = parcelOnDesk ?? { pos: A.deskTop };
      // reach / grasp / lift: the verified desk pickup in phases. Reach = both hands ramp onto the box's sides, grasp = the grip
      // holds, lift = the box rides with the hands (the carry offset) and is set back on the desk before anything else uses it
      const RG = win(g.shots, ['reach', 'grasp', 'lift']), LF = win(g.shots, ['lift']);
      if (RG) {
        const r0 = Math.max(RG[0], a + inT + 0.3), g0 = win(g.shots, ['grasp'])?.[0] ?? r0 + 1, end = (LF ? LF[1] : RG[1]) - 0.3;
        if (end - r0 < 2) R.push(`the reach/grasp/lift window is ${(end - r0).toFixed(1)} s after the walk to the desk; it needs at least 2 s`);
        tracks[courier].grips.push({ t0: r0, t1: end, hand: 'both', object: 'parcel', mode: 'sides', ramp: Math.max(0.6, Math.min(1.5, g0 - r0)) });
        if (LF) { const l0 = Math.max(LF[0], g0 + 0.3), l1 = Math.max(l0 + 1.6, end - 0.8); deskLifts.push([l0, l1]); cues.push({ id: `${g.key}-raise`, ...SOUND.lift, at: l0 + 0.4, align: 'peak' }); }
      }
      beds.push({ id: `${g.key}-tone`, ...SOUND.room, level: SOUND.room.level + ambDb(g), start: a, end: b, fadeIn: 0.8, fadeOut: 3 });
      if (P) { const p0 = Math.max(a + inT + 1, P[0]); cues.push({ id: `${g.key}-cover`, ...SOUND.cover, at: p0 + 0.8, align: 'peak' }, { id: `${g.key}-paper`, ...SOUND.paper, at: p0 + 2.3, align: 'peak' }); }
      if (C) {
        if (C[1] - C[0] < 6) R.push(`the carry/leave window is ${(C[1] - C[0]).toFixed(1)} s; it needs at least 6 s`);
        cues.push({ id: `${g.key}-lift`, ...SOUND.lift, at: C[0] - 0.6, align: 'peak' }, { id: `${g.key}-carry`, ...SOUND.carry, at: C[0] + 1.2, align: 'peak' });
        parcelFrom = C[0]; tracks[courier].grips.push({ t0: C[0] - 1.5, t1: b + 0.5, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 });
        // she keeps facing the desk until the parcel is in her hands and has lifted, then turns, then walks (never turned sideways to the box)
        const wS = Math.max(C[0] + 2.4, b - 5.5);
        stand(courier, pEnd, C[0] + 1, deskAt, 0);
        stand(courier, C[0] + 1, wS, deskAt, PI / 2, 1.2);
        walk(courier, wS, b - 1, [deskAt, ...A.exit]); stand(courier, b - 1, b + 1, A.exit[1], PI, 1.2);
      } else if (nextWorld) R.push('the story leaves the room with the parcel, so the room needs a carry-parcel or turn-and-leave action');
      else { stand(courier, pEnd, b + 1, deskAt, 0, 1); parcelFrom = null; }
      tracks[courier].looks.push({ t0: a + inT, t1: C ? C[0] : b, at: [A.deskTop[0], 0.9, A.deskTop[2]] });
      const rel = win(g.shots, ['relief']); if (rel) tracks[courier].gestures.push({ kind: 'emote', t0: rel[0], t1: rel[1], emotion: 'joy', strength: 0.35 });
      const no = win(g.shots, ['notice']); if (no) tracks[courier].gestures.push({ kind: 'emote', t0: no[0], t1: Math.min(no[1], no[0] + 3), emotion: 'surprised', strength: 0.6 });
    } else if (g.world === 'courtyard') {
      const A = ANCHORS.courtyard, SO = win(g.shots, ['step-over']), y = A.y;
      if (!W && !SO) { R.push('courtyard segment needs a walk or step-over action'); continue; }
      const wk = W ? [W[0], SO ? Math.min(W[1], SO[0]) : W[1]] : null;
      if (SO) {
        if (SO[1] - SO[0] < 4) R.push(`the step-over window is ${(SO[1] - SO[0]).toFixed(1)} s; it needs at least 4 s`);
        // a long step-over window: she stops before the branch and looks at it, then steps over in the last 9 s (one action)
        if (SO[1] - SO[0] > 11) { const s0 = SO[1] - 9; tracks[courier].looks.push({ t0: SO[0], t1: s0, at: [A.branch.pos[0], 0.1, y] }); SO[0] = s0; }
        obstacle = A.branch;
        const dur = wk ? wk[1] - wk[0] : 0, sx = A.gap - Math.min(14, dur);
        stand(courier, a, wk && dur > 1 ? wk[0] : SO[0], [wk && dur > 1 ? sx : 8.5, y], PI / 2, 0.01);
        if (wk && dur > 1) { walk(courier, wk[0], wk[1], [[sx, y], [8.5, y]]); stand(courier, wk[1], SO[0], [8.5, y], PI / 2); }
        walk(courier, SO[0], SO[1], [[8.5, y], [A.after, y]]); stand(courier, SO[1], b + 1, [A.after, y], PI / 2);
      } else {
        const dur = wk[1] - wk[0], dist = Math.min(17, dur), sx = -3;
        if (dur < 3) R.push('the courtyard walk is shorter than 3 s');
        stand(courier, a, wk[0], [sx, y], PI / 2, 0.01); walk(courier, wk[0], wk[1], [[sx, y], [sx + dist, y]]); stand(courier, wk[1], b + 1, [sx + dist, y], PI / 2);
      }
      tracks[courier].grips.push({ t0: a + 0.2, t1: b + 0.5, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 });
      beds.push({ id: `${g.key}-birds`, ...SOUND.garden, level: SOUND.garden.level + ambDb(g), start: a, end: b + 2, fadeIn: 3, fadeOut: 3 });
    } else { // street
      const A = ANCHORS.street, K = win(g.shots, ['knock']), H = win(g.shots, ['hand-over']), J = win(g.shots, ['joy-reaction']);
      const [cx, cz] = A.courier.at, [sx, sz] = A.courier.start, door = A.door;
      if (H && !receiver) R.push('a hand-over needs a second character');
      if (H && receiver && !g.cast.has(receiver)) R.push('the receiver must be in the street scenes');
      if (H && !K) R.push('the hand-over follows a knock at the door; add a knock shot');
      if (K && K[1] - K[0] < 4) R.push(`the knock shot window is ${(K[1] - K[0]).toFixed(1)} s; it needs at least 4 s`);
      if (H && H[1] - H[0] < 5) R.push(`the hand-over window is ${(H[1] - H[0]).toFixed(1)} s; it needs at least 5 s`);
      if (K && H && !(K[0] < H[0])) R.push('the knock must come before the hand-over');
      let walkEnd = a, walkStart = a;
      if (W) { walkEnd = Math.min(W[1], K ? K[0] : W[1]); walkStart = Math.min(W[0], walkEnd - 3); const sp = Math.hypot(cx - sx, cz - sz) / (walkEnd - walkStart); if (sp > 1.6 || sp < 0.5) R.push(`the courier's walk (${sp.toFixed(2)} m/s) must be between 0.5 and 1.6 m/s; lengthen or shorten the walk shots`); }
      if (R.length) continue;
      const kt0 = K ? K[0] : b, kt1 = K ? K[1] : b, th = H ? H[0] + 0.6 * (H[1] - H[0]) : null;
      if (W) { stand(courier, a, walkStart, [sx, sz], 0, 0.01); walk(courier, walkStart, walkEnd, [[sx, sz], [cx, cz]]); } else stand(courier, a, a + 0.01, [cx, cz], PI / 2, 0.01);
      stand(courier, W ? walkEnd : a + 0.01, kt1, [cx, cz], PI / 2, 0.9);
      stand(courier, kt1, b + 1, [cx, cz], PI, 1);
      beds.push({ id: `${g.key}-street`, ...SOUND.street, level: SOUND.street.level + ambDb(g), start: a, end: b + 1, fadeIn: 2, fadeOut: 2 });
      // one recorded knock phrase (three raps) on the knock gesture's first beat
      if (K) cues.push({ id: `${g.key}-knock`, ...SOUND.knock, at: +(kt0 + 0.5 + 0.5 * (kt1 - kt0 - 1) / 3).toFixed(2), align: 'peak' });
      // look-around: a gaze sweep (left, ahead, right along the street) by whoever is in the street; posture unchanged
      const LA = win(g.shots, ['look-around']);
      if (LA) for (const id of [courier, receiver].filter((c) => c && g.cast.has(c))) { const q = (LA[1] - LA[0]) / 3; [[4.0, 1.5, -6], [3.5, 1.5, -1.5], [4.0, 1.5, 3]].forEach((at, i) => tracks[id].looks.push({ t0: LA[0] + i * q, t1: LA[0] + (i + 1) * q, at })); }
      const O = win(g.shots, ['open-door']);
      if (O && g.door === 'closed') R.push('an open-door shot needs the door to open (scene.door = opens)');
      if ((K || O) && g.door !== 'closed') art.door = { at: [6.20, 0.15, -1.5], opensAt: O ? Math.max(O[0], kt1) + 0.3 : kt1 - 0.3, angle: g.doorAngle ?? 80 };
      if (J && receiver && g.parcelOpens !== 'no') art.parcelOpenAt = J[0] + 0.6;
      if (K) tracks[courier].gestures.push({ kind: 'knock', t0: kt0 + 0.5, t1: kt1 - 0.5, hand: 'R', at: door, normal: [-1, 0, 0], count: 3 });
      tracks[courier].looks.push({ t0: Math.max(a, walkEnd - 1), t1: K ? kt1 : b, at: [door[0], 1.4, door[2]] });
      const grip = (t0, t1, hand) => tracks[courier].grips.push({ t0, t1, hand, object: 'parcel', mode: 'sides', ramp: hand === 'L' ? 0.5 : 0.8 });
      const gripFrom = Math.max(a, parcelFrom ? parcelFrom - 1.5 : a), gripTo = th ? th + 4.5 : b + 0.5;
      if (K) { grip(gripFrom, kt0, 'both'); grip(kt0, kt1, 'L'); grip(kt1, gripTo, 'both'); } else grip(gripFrom, gripTo, 'both');
      if (H) {
        handoverAt = th;
        cues.push({ id: `${g.key}-take-handling`, ...SOUND.carry, from: 74.8, at: th - 0.3, align: 'peak' }, { id: `${g.key}-take-touch`, ...SOUND.cover, level: -14, at: th, align: 'peak' }, { id: `${g.key}-take-paper`, ...SOUND.paper, level: -14, at: th + 0.05, align: 'peak' });
        const rWalk0 = Math.max(a + 0.5, kt0 + 0.5 * (kt1 - kt0)), rWalk1 = Math.max(rWalk0 + 4, th - 1.5), rDur = rWalk1 - rWalk0, rStart = Math.min(14, 0.95 * rDur) + Math.abs(A.receiverStop);
        if (O && art.door) {
          // open-door: the receiver opens it from inside and steps out (inside the building until the leaf has swung clear)
          const out0 = art.door.opensAt + 1.3, out1 = out0 + 5, inside = [7.3, -1.75], stop = [cx, cz - 1.0]; // face to face with the courier, 1 m apart
          if (out1 > th - 2.2) R.push('the hand-over comes too soon after the door opens; leave at least 6 s');
          stand(receiver, a, out0, inside, -PI / 2, 0.01); tracks[receiver].move.push({ t0: out0, t1: out1, kind: 'walk', path: [inside, [6.05, -2.3], [stop[0] + 0.1, stop[1] - 0.45], stop], curve: true }); // around the held box, arriving face on stand(receiver, out1, b + 1, stop, 0, 1.2);
          show[receiver] = Math.max(a, out0 - 1);
        } else { stand(receiver, a, rWalk0, [A.receiverX, -rStart], 0, 0.01); walkBowed(receiver, rWalk0, rWalk1, [[A.receiverX, -rStart], [A.receiverX, A.receiverStop]], g.walkCurve); stand(receiver, rWalk1, b + 1, [A.receiverX, A.receiverStop], 0); }
        tracks[receiver].grips.push({ t0: th - 1.5, t1: b + 1, hand: 'both', object: 'parcel', mode: 'support', ramp: 0.8 });
        tracks[receiver].looks.push({ t0: rWalk1, t1: b, actor: courier }); show[receiver] ??= Math.max(a, rWalk0 - 0.2);
        tracks[courier].looks.push({ t0: kt1 + 0.5, t1: b, actor: receiver });
        if (J) for (const id of [courier, receiver]) tracks[id].gestures.push({ kind: 'emote', t0: J[0] + 0.3, t1: Math.min(b, J[1]), emotion: 'joy', strength: 0.9 });
      } else if (J) tracks[courier].gestures.push({ kind: 'emote', t0: J[0] + 0.3, t1: Math.min(b, J[1]), emotion: 'joy', strength: 0.9 });
    }
  }
  if (R.length) return { ok: false, reasons: [...new Set(R)] };
  // every actor gets a move track covering the whole film; where an actor is not in a world it just stands out of frame (not drawn)
  for (const [id, tr] of Object.entries(tracks)) {
    tr.move.sort((p, q) => p.t0 - q.t0);
    if (!tr.move.length) { R.push(`${id} has nothing to do in this story`); continue; }
    const at = (m, end) => (m.kind === 'stand' ? m.at : end ? m.path.at(-1) : m.path[0]);
    if (tr.move[0].t0 > 0) tr.move.unshift({ t0: 0, t1: tr.move[0].t0, kind: 'stand', at: at(tr.move[0], false), heading: tr.move[0].heading ?? 0, turn: 0.01 });
    for (let i = 1; i < tr.move.length; i++) if (tr.move[i].t0 > tr.move[i - 1].t1 + 1e-6) { const prev = tr.move[i - 1]; tr.move.splice(i, 0, { t0: prev.t1, t1: tr.move[i].t0, kind: 'stand', at: at(prev, true), heading: prev.heading ?? 0 }); i++; }
    const last = tr.move.at(-1); if (last.t1 < S + 1) tr.move.push({ t0: last.t1, t1: S + 1, kind: 'stand', at: at(last, true), heading: last.heading ?? 0 });
  }
  if (R.length) return { ok: false, reasons: R };

  // the parcel: on the desk (room) until picked up, with the courier until the hand-over, then with the receiver
  const segments = [];
  // desk segments, split by any lifts (the box rides with the hands, then is set back on the same spot)
  const deskTo = parcelOnDesk ? (parcelFrom ?? S + 1) : 0;
  if (parcelOnDesk && (parcelFrom || deskLifts.length)) {
    let from = 0;
    for (const [l0, l1] of deskLifts.filter(([l0]) => l0 < deskTo)) { segments.push({ t0: from, t1: l0, kind: 'fixed', pos: parcelOnDesk.pos, yaw: 0, ...(from ? { blend: 1.0 } : {}) }, { t0: l0, t1: l1, kind: 'rel', actor: courier, offset: CARRY, blend: 1.0 }); from = l1; }
    if (parcelFrom || deskLifts.length) segments.push({ t0: from, t1: deskTo, kind: 'fixed', pos: parcelOnDesk.pos, yaw: 0, ...(from ? { blend: 1.0 } : {}) });
  }
  const carryFrom = segments.length ? parcelFrom : 0, carryTo = handoverAt === null ? S + 1 : handoverAt + 2;
  if (parcelOnDesk && parcelFrom === null && !deskLifts.length) segments.push({ t0: 0, t1: S + 1, kind: 'fixed', pos: parcelOnDesk.pos, yaw: 0 });
  else if (parcelOnDesk && parcelFrom === null) { /* desk-only story with lifts: the desk segments above run to the end */ }
  else segments.push({ t0: carryFrom, t1: carryTo, kind: 'rel', actor: courier, offset: CARRY, ...(segments.length ? { blend: 1.2 } : {}) });
  if (handoverAt !== null) segments.push({ t0: carryTo, t1: S + 1, kind: 'rel', actor: receiver, offset: RECV, yaw: PI, blend: 2.4 });
  const objects = { parcel: { box: BOX, segments } };
  // articulated props (cf04-factory): the street door (frame fixed, leaf hinged) and an opening carton (body + four flaps)
  const propIds = [], propAssets = {};
  if (art.door) {
    const doorSpec = { at: art.door.at, yaw: PI / 2, hinge: 'left', opens: 'in', sequence: [[0, 0], [art.door.opensAt, art.door.angle]], t1: S + 1 };
    // path validation: nobody may stand or walk in the leaf's sweep once it starts opening
    const hit = doorSweepConflicts(doorSpec, Object.fromEntries(cast.map((c) => [c, tracks[c].move])));
    if (hit.length) return { ok: false, reasons: hit.map((h) => `${h.actor} is in the door's swing at ${h.t.toFixed(1)} s (${h.at.join(', ')}); keep the door closed (scene.door) or move the action`) };
    const dz = doorSegments(doorSpec);
    objects['door-frame'] = { box: { w: 1.13, d: 0.12, h: 2.29 }, segments: dz.frame }; objects['door-leaf'] = { box: { w: 0.95, d: 0.045, h: 2.2 }, segments: dz.leaf };
    propIds.push('door-frame', 'door-leaf'); Object.assign(propAssets, { 'door-frame': { asset: 'door-frame', alt: 'the front door frame' }, 'door-leaf': { asset: 'door-leaf', alt: 'the front door' } });
  }
  if (art.parcelOpenAt != null) {
    const fl = flapSegments({ parent: 'parcel', box: BOX, sequence: [[0, 0], [art.parcelOpenAt, 215]], t1: S + 1 });
    for (const [k, segs] of Object.entries(fl)) { objects[`flap-${k}`] = { box: { w: 0.3, d: 0.11, h: 0.004 }, segments: segs }; propIds.push(`flap-${k}`); propAssets[`flap-${k}`] = { asset: k === 'left' || k === 'right' ? 'parcel-open-flap-lr' : 'parcel-open-flap-fb', alt: `the parcel's ${k} flap` }; }
  }
  if (obstacle) objects.branch = { box: obstacle.box, segments: [{ t0: 0, t1: S + 1, kind: 'fixed', pos: obstacle.pos, yaw: 0 }] };

  // actor clips: one baked clip per stretch where the actor is present, split at world boundaries, under 115 s
  const clips = {};
  for (const [id, runs] of Object.entries(present)) {
    const merged = []; for (const [x, y] of runs) { const l = merged.at(-1); if (l && Math.abs(l[1] - x) < 1e-6 && y - l[0] <= 115) l[1] = y; else merged.push([x, y]); }
    clips[id] = merged;
  }
  const plan = { fps: 30, seconds: S, obstacles: obstacle ? [{ id: obstacle.id, x0: obstacle.x0, x1: obstacle.x1, z0: obstacle.z0, z1: obstacle.z1, h: obstacle.h }] : [], actors: Object.fromEntries(cast.map((c) => [c, { rigSha: SHAS[c], clips: clips[c] }])), objects, tracks };
  const worlds = segs.map((g) => ({ key: g.key, id: g.world, t0: g.t0, t1: g.t1, actors: cast.filter((c) => g.cast.has(c)), objects: ['parcel', ...(g.world === 'courtyard' && obstacle ? ['branch'] : []), ...(g.world === 'street' ? propIds : [])], ...(g.world === 'courtyard' && pinnedVariant(d, g) ? { variant: pinnedVariant(d, g) } : {}), ...(receiver && g.cast.has(receiver) && show[receiver] != null ? { show: { [receiver]: show[receiver] } } : {}) }));
  const movesOf = Object.fromEntries(cast.map((c) => [c, tracks[c].move]));
  const holder = (tt) => (handoverAt !== null && tt >= handoverAt + 2 ? receiver : courier);
  const scenes = segs.flatMap((g) => g.scenes.map((sc) => ({ id: sc.id, world: g.key, shots: sc.shots.map((h) => [h.id, h.t0, h.t1, camera(h, g.world, h.subject === 'parcel' ? holder(h.t0) : cast.includes(h.subject) && g.cast.has(h.subject) ? h.subject : courier, movesOf)]) })));
  const spec = { id: d.productionId.slice(0, 30), title: d.title.slice(0, 80), seconds: S, plan, actors: Object.fromEntries(cast.map((c) => [c, { alt: ALT[c] }])), objects: { parcel: art.parcelOpenAt != null ? { asset: 'parcel-open-body', alt: 'a cardboard parcel that opens' } : { asset: 'parcel-m', alt: 'a taped cardboard parcel' }, ...propAssets, ...(obstacle ? { branch: { asset: 'branch-m', alt: 'a fallen branch' } } : {}) }, worlds, scenes, sound: { beds, cues, pending, footsteps: 'from baked foot contacts; no footstep recording in the library yet' } };
  const bakeKey = digest({ plan, baker: BAKER_VERSION, parcel: art.parcelOpenAt != null ? 'parcel-open' : 'parcel-m', props: propIds, rigs: cast.map((c) => SHAS[c]) });
  return { ok: true, spec, seconds: S, bakeKey, specKey: digest(spec), roles: { courier, receiver }, segments: segs.map((g) => ({ key: g.key, world: g.world, t0: g.t0, t1: g.t1 })) };
}
/** A courtyard scene may pin an approved environment profile (CF03.5 profiles); the tag is what the courtyard builder produced for it. */
function pinnedVariant(d, g) {
  const sc = d.scenes.find((s) => g.scenes.some((x) => x.id === s.id) && s.profile && Object.keys(s.worldParams ?? {}).length);
  return sc ? courtyardTag(sc) : undefined;
}

export const LOWERED_ACTIONS = ACTIONS;
