// CF02.5 F025D: walking planned on the ground itself. Footholds are chosen on level ground (never straddling a riser), a planted
// foot stays where it is until released, the swing clears the step, and the pelvis follows the supporting feet.
import { add, apply, axisAngle, len, mix, mul, openRig, qinv, qmul, qrot, slerp, smooth, sub } from './cf025-contact.mjs';

/** The CF02 street (cf02-street-blender.py), as a height under any point. */
export const streetGround = (x) => {
  const a = Math.abs(x);
  if (a >= 3.6 && a < 3.75) return 0.17;
  if (a >= 3.75 && a <= 6.7) return 0.15;
  if (a >= 3.2 && a <= 3.3) return 0.004;
  for (let i = 0; i < 7; i++) if (x >= -2.9 + i * 0.92 && x <= -2.4 + i * 0.92) return 0.006;
  return 0;
};

/** A polyline walked by distance, with the heading eased round its corners. */
function pathOf(points) {
  const parts = points.slice(1).map((b, i) => ({ a: points[i], b, length: Math.hypot(b[0] - points[i][0], b[1] - points[i][1]) }));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const at = (s) => {
    let rest = Math.max(0, Math.min(total, s));
    for (const p of parts) {
      if (rest <= p.length || p === parts.at(-1)) { const u = rest / p.length; return [p.a[0] + (p.b[0] - p.a[0]) * u, p.a[1] + (p.b[1] - p.a[1]) * u]; }
      rest -= p.length;
    }
    return points[0];
  };
  const heading = (s) => { const a = at(Math.min(total - 0.5, Math.max(0, s - 0.35))), b = at(Math.min(total, Math.max(0.5, s + 0.35))); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
  return { total, at, heading };
}

export async function fitWalk(rigPath, outPath, { path, ground = streetGround, seconds = 18, start = 5, stop = 12.4, name = 'ground-walk' }) {
  const rig = await openRig(rigPath);
  const root = rig.node('root');
  const feet = ['l', 'r'].map((s) => ({
    chain: [rig.node(`thigh_${s}`), rig.node(`calf_${s}`), rig.node(`foot_${s}`)],
    sole: rig.surface((owner) => [`foot_${s}`, `ball_${s}`, `ball_leaf_${s}`].includes(owner)),
  }));
  const walkSeconds = rig.document.getRoot().listAnimations().find((a) => a.getName() === 'Walk_Loop').listSamplers()[0].getInput().getMax([])[0];

  // What the in-place clip does with each foot: when it is down, and how far apart footfalls are.
  const phases = Array.from({ length: 120 }, (_, i) => i / 120);
  const clipFeet = phases.map((u) => { const w = rig.world(rig.sample('Walk_Loop', u * walkSeconds, true)); return feet.map((f) => ({ p: w.get(f.chain[2]).p, q: w.get(f.chain[2]).q })); });
  const gait = feet.map((f, k) => {
    const ys = clipFeet.map((c) => c[k].p[1]), floor = Math.min(...ys);
    const down = clipFeet.map((c, i) => c[k].p[1] < floor + 0.035 && clipFeet[(i + 1) % 120][k].p[2] < c[k].p[2]);
    let best = [0, 0];
    for (let i = 0; i < 120; i++) { if (!down[i] || down[(i + 119) % 120]) continue; let n = 0; while (down[(i + n) % 120] && n < 120) n++; if (n > best[1]) best = [i, n]; }
    const [from, count] = best, to = from + count - 1;
    const speed = (clipFeet[from][k].p[2] - clipFeet[to % 120][k].p[2]) / ((count - 1) / 120); // metres per cycle
    return { a: from / 120, length: count / 120, stride: speed, ankle: floor, lift: ys.map((y) => y - floor), mid: clipFeet[(from + (count >> 1)) % 120][k].p };
  });
  const stride = (gait[0].stride + gait[1].stride) / 2;

  const route = pathOf(path);
  // Distance walked: ease in, steady, ease out.
  const ramp = 0.7, duration = stop - start, cruise = route.total / (duration - ramp);
  const walked = (t) => {
    const u = Math.max(0, Math.min(duration, t - start));
    if (u < ramp) return (cruise * u * u) / (2 * ramp);
    if (u > duration - ramp) return route.total - (cruise * (duration - u) ** 2) / (2 * ramp);
    return cruise * (u - ramp / 2);
  };

  const yaw = (h) => axisAngle([0, 1, 0], h);
  const placeAt = (s, local) => { const [x, z] = route.at(s), q = yaw(route.heading(s)); return add([x, 0, z], qrot(q, [local[0], 0, local[2]])); };
  const idleWorld = rig.world(rig.sample('Idle_Loop', 0, true));
  const stand = feet.map((f) => idleWorld.get(f.chain[2]).p);
  const HEEL = 0.08, TOE = 0.2;
  /** Move a footfall off a riser: the whole sole belongs to one level. */
  function foothold(s, local) {
    const h = route.heading(s), ahead = [Math.sin(h), 0, Math.cos(h)];
    const at = placeAt(s, local);
    const level = (shift) => {
      const ys = Array.from({ length: 12 }, (_, i) => { const p = add(at, mul(ahead, shift - HEEL + ((HEEL + TOE) * i) / 11)); return ground(p[0], p[2]); });
      return Math.max(...ys) - Math.min(...ys) < 0.04;
    };
    let shift = 0;
    for (let d = 0.02; d <= 0.4 && !level(shift); d += 0.02) shift = level(-d) ? -d : level(d) ? d : 0;
    const p = add(at, mul(ahead, shift));
    const under = Array.from({ length: 12 }, (_, i) => { const q = add(p, mul(ahead, -HEEL + ((HEEL + TOE) * i) / 11)); return ground(q[0], q[2]); });
    return { x: p[0], z: p[2], y: Math.max(...under), heading: h };
  }

  // Footfalls of each foot, in gait cycles. Phase 0 of the clip at distance 0.
  const cycles = route.total / stride;
  const falls = gait.map((g, k) => {
    const list = [{ from: -9, to: 0, ...foothold(0, stand[k]) }];
    for (let n = -1; n < cycles + 1; n++) {
      const from = n + g.a, to = from + g.length;
      if (from <= 0.05) { if (to > list[0].to) list[0].to = to; continue; }
      if (to >= cycles - 0.05) break;
      const mid = (from + to) / 2;
      list.push({ from, to, ...foothold(mid * stride, g.mid) });
    }
    const last = list.at(-1);
    list.push({ from: Math.max(last.to + 0.3, cycles - 0.15), to: Infinity, ...foothold(route.total, stand[k]) });
    return list;
  });

  function footAt(k, phase) {
    const list = falls[k];
    let i = list.findIndex((f) => phase <= f.to);
    const now = list[i];
    if (phase >= now.from) return { x: now.x, z: now.z, y: now.y, lift: 0, planted: i, heading: now.heading };
    const prev = list[i - 1], u = (phase - prev.to) / (now.from - prev.to), e = smooth(u, 0, 1);
    const step = now.y - prev.y, high = Math.abs(step) > 0.05;
    const rise = high ? (step > 0 ? smooth(u, 0, 0.5) : smooth(u, 0.5, 1)) : e;
    const clipLift = gait[k].lift[Math.floor(((((phase % 1) + 1) % 1) * 120)) % 120];
    return { x: prev.x + (now.x - prev.x) * e, z: prev.z + (now.z - prev.z) * e, y: prev.y + step * rise, lift: Math.sin(Math.PI * u) * (high ? 0.11 : 0.02) + clipLift * Math.sin(Math.PI * u), planted: -1, heading: prev.heading + (now.heading - prev.heading) * e };
  }

  const frames = Math.round(seconds * rig.fps) + 1;
  const state = Array.from({ length: frames }, (_, i) => {
    const t = i / rig.fps, s = walked(t), phase = s / stride;
    return { t, s, phase, feet: [0, 1].map((k) => footAt(k, phase)), moving: smooth(t, start, start + 0.45) * (1 - smooth(t, stop - 0.5, stop)) };
  });
  // The pelvis follows the lower foot, averaged over a third of a second so that it never jumps.
  const support = state.map((_, i) => {
    let sum = 0, n = 0;
    for (let j = i - 6; j <= i + 6; j++) { const f = state[Math.max(0, Math.min(frames - 1, j))].feet; sum += Math.min(f[0].y, f[1].y) * 0.7 + Math.max(f[0].y, f[1].y) * 0.3; n++; }
    return sum / n;
  });

  const worst = { penetrationMm: { mm: 0 }, slipMm: { mm: 0 }, floatMm: { mm: 0 }, shortfallMm: 0 };
  const held = [null, null];
  const sole = (pose, k) => {
    const w = rig.world(pose);
    return feet[k].sole.reduce((m, x) => { const p = rig.place(x, w); return Math.min(m, p[1] - ground(p[0], p[2])); }, Infinity);
  };
  const poses = state.map((frame, i) => {
    const { t, s, phase, moving } = frame;
    const idle = rig.sample('Idle_Loop', t, true), walk = rig.sample('Walk_Loop', (((phase % 1) + 1) % 1) * walkSeconds, true);
    const pose = new Map([...idle].map(([n, v]) => [n, { p: mix(v.p, walk.get(n).p, moving), q: slerp(v.q, walk.get(n).q, moving) }]));
    const [x, z] = route.at(s), q = yaw(route.heading(s));
    const rest = pose.get(root);
    pose.set(root, { p: [x, support[i], z], q: qmul(q, rest.q) });
    const clip = rig.world(pose);
    feet.forEach((foot, k) => {
      const f = frame.feet[k], end = foot.chain[2];
      const turned = clip.get(end).q;
      // Planted: the foot keeps the heading it landed with and lies flat on its own level.
      const flat = qmul(yaw(f.heading), idleWorld.get(end).q);
      const footQ = slerp(flat, turned, f.planted >= 0 ? 0 : moving * 0.7);
      let target = [f.x, f.y + gait[k].ankle + f.lift, f.z];
      for (let pass = 0; pass < 10; pass++) {
        const short = rig.reach(pose, foot.chain, target, qrot(q, [0, 0, 1]));
        rig.setWorldRotation(pose, end, footQ);
        if (short > 0.002) { pose.get(root).p = add(pose.get(root).p, [0, -short * 1.2, 0]); continue; }
        const low = sole(pose, k);
        if (low >= -0.001 && (f.planted < 0 || low <= 0.002)) break;
        target = add(target, [0, f.planted >= 0 ? 0.0005 - low : Math.max(0, 0.0005 - low), 0]);
      }
    });
    // The second leg may have lowered the body: put both feet back once more.
    feet.forEach((foot, k) => {
      const w = rig.world(pose), end = foot.chain[2], low = sole(pose, k), f = frame.feet[k];
      const target = [f.x, w.get(end).p[1] + (low < -0.001 || (f.planted >= 0 && low > 0.002) ? 0.0005 - low : 0), f.z];
      const footQ = w.get(end).q;
      worst.shortfallMm = Math.max(worst.shortfallMm, +(rig.reach(pose, foot.chain, target, qrot(q, [0, 0, 1])) * 1000).toFixed(1));
      rig.setWorldRotation(pose, end, footQ);
    });
    const world = rig.world(pose);
    feet.forEach((foot, k) => {
      const f = frame.feet[k], low = sole(pose, k), at = { frame: i, seconds: +t.toFixed(2), foot: 'lr'[k] };
      if (-low * 1000 > worst.penetrationMm.mm) worst.penetrationMm = { mm: +(-low * 1000).toFixed(1), ...at };
      const ankle = world.get(foot.chain[2]).p;
      if (f.planted < 0) { held[k] = null; return; }
      if (low * 1000 > worst.floatMm.mm) worst.floatMm = { mm: +(low * 1000).toFixed(1), ...at };
      if (held[k]?.step !== f.planted) held[k] = { step: f.planted, p: ankle };
      const slip = Math.hypot(ankle[0] - held[k].p[0], ankle[2] - held[k].p[2]) * 1000;
      if (slip > worst.slipMm.mm) worst.slipMm = { mm: +slip.toFixed(1), ...at };
    });
    return pose;
  });

  // The CF02 baseline for the same route: the clip in place, carried in a straight line at one height.
  const before = { penetrationMm: { mm: 0 }, footMm: 0 };
  for (let i = Math.round(start * rig.fps); i < Math.round(stop * rig.fps); i += 2) {
    const t = i / rig.fps, u = (t - start) / (stop - start), pose = rig.sample('Walk_Loop', (t - start) % walkSeconds, true);
    const [x, z] = route.at(u * route.total);
    pose.set(root, { p: [x, 0, z], q: qmul(yaw(route.heading(u * route.total)), pose.get(root).q) });
    for (const k of [0, 1]) { const low = sole(pose, k); if (-low * 1000 > before.penetrationMm.mm) before.penetrationMm = { mm: +(-low * 1000).toFixed(1), frame: i, seconds: +t.toFixed(2), foot: 'lr'[k] }; }
  }

  // The player drops the root joint's translation (ADR 0081), so the travel is carried by the pelvis below it.
  const pelvis = rig.node('pelvis'), home = [...root.getTranslation()];
  for (const pose of poses) {
    const at = rig.world(pose).get(pelvis).p;
    pose.get(root).p = [...home];
    const base = rig.world(pose).get(root);
    pose.get(pelvis).p = qrot(qinv(base.q), sub(at, base.p));
  }
  await rig.write(name, poses, outPath);
  const bind = rig.surface(() => true).flatMap((s) => s.mix.map((v) => v.bind));
  const min = [0, 1, 2].map((k) => bind.reduce((m, p) => Math.min(m, p[k]), Infinity)), max = [0, 1, 2].map((k) => bind.reduce((m, p) => Math.max(m, p[k]), -Infinity));
  return { min, max, trail: (t) => route.at(walked(t)), strideM: +stride.toFixed(3), routeM: +route.total.toFixed(2), speedMps: +cruise.toFixed(2), method: 'sole vertices, edge midpoints and face centres against the ground height function', before, after: worst };
}
