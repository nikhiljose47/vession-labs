// CF02.5 F025C: a grip fitted to the object's own box. The hand holds the object at a fixed relative transform, fingers close
// joint by joint until their skin reaches the surface, and nothing is allowed to pass through it or the support.
import { add, apply, axisAngle, boxDistance, compose, cross, dot, fromTo, inverse, len, mix, mul, norm, openRig, qinv, qmul, qrot, slerp, smooth, sub } from './cf025-contact.mjs';

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
const SIDES = { R: -1, L: 1 };
const handBone = (owner, side) => new RegExp(`^J_Bip_${side}_(Hand|LowerArm|${FINGERS.join('|')})`).test(owner);
/** Maya's desk in the clip's own space (see cf02-room-blender.py). */
export const DESK = { min: [-0.57, 0.71, -0.275], max: [0.53, 0.76, 0.285] };
const GRAB = 7.2;
/** The notebook the staging was timed for. Weight changes timing and posture by an authored rule, not by muscle dynamics. */
const USUAL_KG = 1.2;

const basis = (finger, palm) => {
  const x = norm(finger), z = norm(sub(palm, mul(x, dot(palm, x))));
  const first = fromTo([1, 0, 0], x), now = qrot(first, [0, 0, 1]);
  const angle = Math.atan2(dot(cross(now, z), x), dot(now, z));
  return qmul(axisAngle(x, angle), first);
};

export async function fitGrasp(path, outPath, options = {}) {
  const overhang = options.overhang ?? 0.065, thicknessScale = options.thicknessScale ?? 1;
  const massKg = options.massKg ?? USUAL_KG, heft = Math.sqrt(massKg / USUAL_KG), strain = Math.max(0, heft - 1);
  // Heavier: a longer hold before it moves, a slower and flatter lift, a lower carry, a settle at the end and a lean back.
  const MOVE_AT = 7.35 + 0.3 * Math.min(1, strain), LIFT = Math.min(11.4, MOVE_AT + 1.55 * (0.45 + 0.55 * heft));
  const rig = await openRig(path);
  const prop = rig.node('prop');
  const hands = Object.fromEntries(['R', 'L'].map((s) => [s, {
    arm: ['UpperArm', 'LowerArm', 'Hand'].map((n) => rig.node(`J_Bip_${s}_${n}`)),
    hand: rig.node(`J_Bip_${s}_Hand`),
    skin: rig.surface((owner) => handBone(owner, s)),
  }]));
  if (thicknessScale !== 1) {
    // A second object for the same recipe: the same notebook, made thicker about its own middle.
    const parts = rig.document.getRoot().listNodes().filter((n) => n.getName().startsWith('book-')).flatMap((n) => n.getMesh().listPrimitives()).map((p) => p.getAttribute('POSITION'));
    const all = parts.flatMap((a) => Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])));
    const extent = [0, 1, 2].map((k) => Math.max(...all.map((p) => p[k])) - Math.min(...all.map((p) => p[k])));
    const thin = extent.indexOf(Math.min(...extent));
    const middle = (Math.max(...all.map((p) => p[thin])) + Math.min(...all.map((p) => p[thin]))) / 2;
    for (const a of parts) for (let i = 0; i < a.getCount(); i++) { const v = a.getElement(i, []); v[thin] = middle + (v[thin] - middle) * thicknessScale; a.setElement(i, v); }
  }
  const bookSkin = rig.surface((owner) => owner === 'prop');
  const bindLocal = bookSkin.flatMap((s) => s.mix.map((v) => v.parts[0].local));
  const box = { min: [0, 1, 2].map((i) => Math.min(...bindLocal.map((p) => p[i]))), max: [0, 1, 2].map((i) => Math.max(...bindLocal.map((p) => p[i]))) };
  const size = box.max.map((v, i) => v - box.min[i]);
  const T = size.indexOf(Math.min(...size)), L = size.indexOf(Math.max(...size)), W = 3 - T - L;
  const half = box.max.map((v, i) => (v - box.min[i]) / 2), centre = box.max.map((v, i) => (v + box.min[i]) / 2);

  const frames = Math.round(12 * rig.fps) + 1;
  const originals = Array.from({ length: frames }, (_, i) => rig.sample('story', i / rig.fps));
  const rest = rig.sample('story', 0), restBook = rig.world(rest).get(prop), endBook = rig.world(originals[frames - 1]).get(prop);
  // The notebook overhangs the near edge of the desk so that fingers can reach under it.
  const bookAtRest = { p: [restBook.p[0], restBook.p[1], DESK.min[2] - overhang + half[L]], q: restBook.q };

  const axis = (q, i, toward) => { const v = qrot(q, [0, 1, 2].map((k) => +(k === i))); return dot(v, toward) < 0 ? mul(v, -1) : v; };
  const up = axis(bookAtRest.q, T, [0, 1, 0]), away = axis(bookAtRest.q, L, [0, 0, 1]), herRight = axis(bookAtRest.q, W, [-1, 0, 0]);
  const frame = (v) => qrot(qinv(bookAtRest.q), v); // world direction at rest -> book space

  // Palm frame of each hand, read from the bind pose (fingers sideways, palm down).
  const bindPose = new Map(rig.order.map((n) => [n, { p: [...n.getTranslation()], q: [...n.getRotation()] }])), bind = rig.world(bindPose);
  for (const [s, h] of Object.entries(hands)) {
    const q = bind.get(h.hand).q;
    h.finger = qrot(qinv(q), norm(sub(bind.get(rig.node(`J_Bip_${s}_Middle1`)).p, bind.get(h.hand).p)));
    h.palm = qrot(qinv(q), [0, -1, 0]);
  }

  /** The wrist frame, in book space, that grips an edge: fingers run under the object, the thumb comes over the top. */
  function gripFrame(s, edge, inward, roll) {
    const h = hands[s], d = norm(inward), n = frame(up);
    const wrist = add(edge, add(mul(d, -(options.back ?? 0.078)), mul(n, -(half[T] + 0.017))));
    const palm = qrot(axisAngle(d, roll * -SIDES[s]), n);
    return { p: wrist, q: qmul(basis(d, palm), qinv(basis(h.finger, h.palm))) };
  }
  const nearEdge = add(centre, add(mul(frame(away), -half[L]), mul(frame(herRight), half[W] * 0.45)));
  const leftEdge = add(centre, add(mul(frame(herRight), -half[W]), mul(frame(away), -half[L] * 0.25)));
  const grips = { R: gripFrame('R', nearEdge, frame(away), 0.35), L: gripFrame('L', leftEdge, frame(herRight), 0.2) };

  const clearance = (point, book, desk) => {
    const inBook = inverse(book), local = apply(inBook, point), hit = boxDistance(local, box);
    let best = { distance: hit.distance, out: qrot(book.q, hit.out) };
    if (desk) { const other = boxDistance(point, DESK); if (other.distance < best.distance) best = other; }
    return best;
  };
  const deepest = (samples, world, book, desk) => samples.reduce((m, s) => { const c = clearance(rig.place(s, world), book, desk); return c.distance < m.distance ? c : m; }, { distance: Infinity, out: [0, 1, 0] });

  /** Solve one hand's finger rotations against the object once; they are then rigid relative to the hand. */
  function closeFingers(s, pose, book, desk) {
    const h = hands[s], solved = new Map(), report = {};
    for (const finger of FINGERS) {
      const chain = [1, 2, 3].map((i) => rig.node(`J_Bip_${s}_${finger}${i}`));
      chain.forEach((joint, i) => {
        const below = new Set(chain.slice(i).map((n) => n.getName()));
        const samples = h.skin.filter((x) => below.has(x.owner));
        const start = [...pose.get(joint).q];
        let world = rig.world(pose);
        const from = world.get(joint).p, next = i < 2 ? world.get(chain[i + 1]).p : add(from, sub(from, world.get(chain[i - 1]).p));
        const dir = norm(sub(next, from));
        const palm = qrot(world.get(h.hand).q, h.palm);
        const toward = finger === 'Thumb' ? sub(apply(book, add(nearOrLeft(s), mul(frame(up), half[T] + 0.006))), from) : palm;
        let hinge = cross(dir, toward);
        if (len(hinge) < 1e-4) hinge = cross(dir, palm);
        const at = (degrees) => {
          pose.get(joint).q = start;
          rig.turn(pose, joint, axisAngle(hinge, (degrees * Math.PI) / 180));
          return deepest(samples, rig.world(pose), book, desk).distance;
        };
        const limit = finger === 'Thumb' ? 55 : 85;
        let best = null, bestScore = Infinity;
        for (let a = -45; a <= limit; a += 2.5) {
          const gap = at(a);
          // Never through the surface; then as close to touching as possible with the least bending.
          const score = gap < -0.0008 ? 10 - gap : Math.abs(gap - 0.0008) + Math.abs(a) * 2e-6;
          if (score < bestScore) { bestScore = score; best = a; }
        }
        at(best);
        solved.set(joint, [...pose.get(joint).q]);
      });
      const world = rig.world(pose), names = new Set(chain.map((n) => n.getName()));
      report[finger] = +(deepest(h.skin.filter((x) => names.has(x.owner)), world, book, desk).distance * 1000).toFixed(1);
    }
    // Pre-shape: open the jaws before arriving, thumb above the object and fingers below it.
    const open = new Map(solved);
    for (const finger of FINGERS) {
      const [first, second] = [1, 2].map((i) => rig.node(`J_Bip_${s}_${finger}${i}`));
      const keep = [...pose.get(first).q], world = rig.world(pose);
      const dir = norm(sub(world.get(second).p, world.get(first).p));
      const jaw = qrot(book.q, mul(frame(up), finger === 'Thumb' ? 1 : -1));
      const hinge = cross(dir, jaw);
      if (len(hinge) > 1e-4) rig.turn(pose, first, axisAngle(hinge, finger === 'Thumb' ? 0.75 : 0.4));
      open.set(first, [...pose.get(first).q]);
      pose.get(first).q = keep;
    }
    return { solved, open, report };
  }
  function nearOrLeft(s) { return s === 'R' ? nearEdge : leftEdge; }

  const pole = (s) => [SIDES[s] * 0.7, -0.55, -0.45];
  const legs = ['L', 'R'].map((s) => ['UpperLeg', 'LowerLeg', 'Foot'].map((n) => rig.node(`J_Bip_${s}_${n}`)));
  const hips = rig.node('J_Bip_C_Hips'), spines = ['Spine', 'Chest'].map((n) => rig.node(`J_Bip_C_${n}`));
  /** An out-of-reach target is met with the body: knees bend (feet stay put) and the spine leans, no more than needed. */
  function assist(pose, s, target) {
    const [upper, lower, end] = hands[s].arm;
    const start = [hips, ...spines, ...legs.flat()].map((n) => [n, { p: [...pose.get(n).p], q: [...pose.get(n).q] }]);
    const feet = legs.map(([, , foot]) => rig.world(pose).get(foot));
    const apply_ = (k) => {
      for (const [n, v] of start) pose.set(n, { p: [...v.p], q: [...v.q] });
      const up = rig.world(pose).get(rig.parent.get(hips));
      pose.get(hips).p = add(pose.get(hips).p, qrot(qinv(up.q), [0, -0.2 * k, 0]));
      legs.forEach((chain, i) => { rig.reach(pose, chain, feet[i].p, [0, 0, 1]); rig.setWorldRotation(pose, chain[2], feet[i].q); });
      for (const spine of spines) {
        const w = rig.world(pose), from = w.get(spine).p;
        const hinge = cross(sub(w.get(upper).p, from), sub(target, w.get(upper).p));
        if (len(hinge) > 1e-5) rig.turn(pose, spine, axisAngle(hinge, 0.28 * k));
      }
      const w = rig.world(pose);
      const arm = len(sub(w.get(lower).p, w.get(upper).p)) + len(sub(w.get(end).p, w.get(lower).p));
      return len(sub(target, w.get(upper).p)) - arm * 0.985;
    };
    if (apply_(0) <= 0) return 0;
    let low = 0, high = 1;
    for (let i = 0; i < 10; i++) { const mid = (low + high) / 2; if (apply_(mid) > 0) low = mid; else high = mid; }
    apply_(high);
    return high;
  }
  /** Arm to a wrist frame, then slide the whole hand out of anything it still crosses. */
  function setWrist(pose, s, target, obstacles) {
    const h = hands[s];
    let p = target.p, short = 0;
    for (let i = 0; i < 12; i++) {
      short = rig.reach(pose, h.arm, p, pole(s));
      rig.setWorldRotation(pose, h.hand, target.q);
      if (!obstacles) break;
      const palmOnly = obstacles.whole ? h.skin : h.skin.filter((x) => x.owner === h.hand.getName() || x.owner.endsWith('LowerArm'));
      const hit = deepest(palmOnly, rig.world(pose), obstacles.book, obstacles.desk);
      if (hit.distance >= -0.0008) break;
      p = add(p, mul(hit.out, -hit.distance));
    }
    return { short, at: p };
  }

  /** Whatever the transition did, no part of the hand ends a frame inside the object or the desk. */
  function guard(pose, s, book) {
    const h = hands[s];
    for (let k = 0; k < 10; k++) {
      const world = rig.world(pose);
      let low = Infinity, out = [0, 1, 0];
      for (const x of h.skin) {
        const p = rig.place(x, world), hit = boxDistance(apply(inverse(book), p), box), desk = boxDistance(p, DESK).distance;
        if (hit.distance < low) { low = hit.distance; out = qrot(book.q, hit.out); }
        if (desk < low) { low = desk; out = [0, 1, 0]; }
      }
      if (low >= -0.0012) return;
      const at = world.get(h.hand);
      setWrist(pose, s, { p: add(at.p, mul(out, 0.001 - low)), q: at.q }, null);
    }
  }

  // Solve each grip once, on a scratch pose of the moment it is made.
  const fingers = {}, ready_ = {}, gaps = {}, nudge = {};
  const bookAt = (t) => {
    const s = smooth(t, MOVE_AT, LIFT);
    const settle = Math.sin(Math.PI * Math.max(0, Math.min(1, (t - LIFT) / 0.7)));
    const carry = add(endBook.p, [0, -0.07 * Math.min(1.5, strain), 0]);
    const p = add(mix(bookAtRest.p, carry, s), [0, (0.07 / heft) * Math.sin(Math.PI * s) - 0.025 * Math.min(1.5, strain) * settle, -0.02 * Math.sin(Math.PI * s)]);
    return { p, q: slerp(bookAtRest.q, endBook.q, smooth(t, MOVE_AT + 0.35, LIFT)) };
  };
  for (const [s, t, desk] of [['R', GRAB, true], ['L', LIFT, false]]) {
    const pose = rig.sample('story', t), book = bookAt(t), target = compose(book, grips[s]);
    assist(pose, s, target.p);
    const placed = setWrist(pose, s, target, { book, desk });
    const made = closeFingers(s, pose, book, desk);
    fingers[s] = made.solved; ready_[s] = made.open; gaps[s] = made.report;
    nudge[s] = qrot(qinv(book.q), sub(placed.at, target.p));
  }

  const worst = { before: { mm: 0 }, after: { mm: 0 } }, reach = { shortMm: 0 }, deskWorst = { mm: 0 };
  const measure = (key, pose, i, desk) => {
    const world = rig.world(pose), book = world.get(prop);
    for (const [s, h] of Object.entries(hands)) {
      const inBook = deepest(h.skin, world, book, false);
      if (-inBook.distance * 1000 > worst[key].mm) worst[key] = { mm: +(-inBook.distance * 1000).toFixed(1), frame: i, seconds: +(i / rig.fps).toFixed(2), hand: s };
      if (key === 'after' && desk) {
        const d = h.skin.reduce((m, x) => Math.min(m, boxDistance(rig.place(x, world), DESK).distance), Infinity);
        if (-d * 1000 > deskWorst.mm) Object.assign(deskWorst, { mm: +(-d * 1000).toFixed(1), seconds: +(i / rig.fps).toFixed(2), hand: s });
      }
    }
  };

  let crouch = 0;
  const poses = originals.map((original, i) => {
    const t = i / rig.fps;
    if (t > 5.5) measure('before', original, i, false);
    const pose = new Map([...original].map(([n, v]) => [n, { p: [...v.p], q: [...v.q] }]));
    const book = bookAt(t);
    if (strain > 0 && t > MOVE_AT) rig.turn(pose, spines[0], axisAngle([1, 0, 0], -0.09 * Math.min(1.5, strain) * smooth(t, MOVE_AT, LIFT)));
    for (const [s, h] of Object.entries(hands)) {
      const weight = s === 'R' ? smooth(t, 5.7, 6.7) : smooth(t, 7.5, LIFT);
      if (weight <= 0) {
        guard(pose, s, book);
        continue;
      }
      const animated = rig.world(original).get(h.hand);
      const grip = compose(book, { p: add(grips[s].p, nudge[s]), q: grips[s].q });
      // Arrive from outside the edge, not through the object.
      const back = qrot(grip.q, h.finger);
      const early = s === 'R' ? 1 - smooth(t, 6.7, GRAB - 0.05) : 1 - smooth(t, 8.2, LIFT - 0.15);
      const approach = add(grip.p, add(mul(back, -0.075 * early), [0, -0.035 * early, 0]));
      const target = { p: mix(animated.p, approach, weight), q: slerp(animated.q, grip.q, weight) };
      if (s === 'R') crouch = Math.max(crouch, assist(pose, s, target.p));
      // While the hand is still open every part of it is kept out; once closing, the fitted fingers own the contact.
      setWrist(pose, s, target, t < (s === 'R' ? MOVE_AT : LIFT) ? { book, desk: t < MOVE_AT, whole: t < (s === 'R' ? GRAB - 0.08 : LIFT - 0.15) } : null);
      const closing = s === 'R' ? smooth(t, GRAB - 0.08, GRAB + 0.12) : smooth(t, LIFT - 0.15, LIFT + 0.05);
      const opening = s === 'R' ? smooth(t, 6.0, 6.8) : smooth(t, 7.6, 8.2);
      for (const [joint, q] of fingers[s]) {
        // Straight and ready while approaching, then closing onto the surface.
        const ready = slerp(original.get(joint).q, ready_[s].get(joint), opening);
        pose.get(joint).q = slerp(ready, q, closing);
      }
      if (t > 5.5) {
        // A finger that would cross the object part-way through closing waits, more open, for the hand to arrive.
        const world = () => rig.world(pose);
        for (const finger of FINGERS) {
          const chain = [1, 2, 3].map((k) => rig.node(`J_Bip_${s}_${finger}${k}`)), names = new Set(chain.map((n) => n.getName()));
          const samples = h.skin.filter((x) => names.has(x.owner));
          const wanted = chain.map((joint) => [...pose.get(joint).q]);
          for (const towards of [0, 0.35, 0.7, 1]) {
            if (towards) chain.forEach((joint, k) => { pose.get(joint).q = slerp(wanted[k], ready_[s].get(joint), towards); });
            if (deepest(samples, world(), book, false).distance >= -0.0012) break;
          }
        }
        guard(pose, s, book);
      }
      // After the lift each hand must stay put on the object.
      if (t >= LIFT + 0.1) reach.shortMm = Math.max(reach.shortMm, +(len(sub(rig.world(pose).get(h.hand).p, compose(book, { p: add(grips[s].p, nudge[s]), q: grips[s].q }).p)) * 1000).toFixed(1));
    }
    // The book is a root-level bone: its pose is its world pose.
    const w = rig.world(pose), parent = rig.parent.get(prop);
    const local = parent ? compose(inverse(w.get(parent)), book) : book;
    pose.set(prop, local);
    if (t > 5.5) measure('after', pose, i, true);
    return pose;
  });

  await rig.write('story', poses, outPath);
  return {
    weight: { massKg, liftSeconds: +(LIFT - MOVE_AT).toFixed(2), startsMovingAt: +MOVE_AT.toFixed(2), rule: 'authored from mass, illustrative' },
    object: { thicknessMm: +(size[T] * 1000).toFixed(1), widthMm: +(size[W] * 1000).toFixed(1), lengthMm: +(size[L] * 1000).toFixed(1), overhangMm: overhang * 1000 },
    method: 'skinned vertices, edge midpoints and face centres against the object box (exact for this box-shaped book)',
    penetrationBeforeMm: worst.before, penetrationAfterMm: worst.after, deskPenetrationAfterMm: deskWorst,
    holdGapMm: gaps, holdDriftMm: reach.shortMm, bodyAssist: +crouch.toFixed(2),
  };
}
