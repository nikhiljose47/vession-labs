// Offline authoring helpers: emit only existing, bounded native lesson instructions.
const constant = (n) => [0, Math.round(n * 1000)];
const add = (a, b) => [2, a, b];
const mul = (a, b) => [4, a, b];
function integer(n, min, max, name) {
  if (!Number.isInteger(n) || n < min || n > max) throw new RangeError(name);
}

/** One linear, no-slip roll from zero motion offsets, in board units and authored ticks.
 * Every wheel must be in parts and must have a centre pivot authored on its own object.
 * The compiler still validates object existence, track overlap and scene duration.
 */
export function rollingWheelEvents({ parts, wheels, distance, radius, startTick, duration }) {
  const validId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 256 ||
      parts.some((id) => !validId(id)) || new Set(parts).size !== parts.length) throw new RangeError('parts must contain 1..256 unique object ids');
  if (!Array.isArray(wheels) || wheels.length < 1 || new Set(wheels).size !== wheels.length ||
      wheels.some((id) => !parts.includes(id))) throw new RangeError('wheels must be unique members of parts');
  integer(distance, -32768, 32768, 'distance');
  integer(radius, 1, 32768, 'radius');
  integer(startTick, 0, 8999, 'startTick');
  integer(duration, 1, 9000 - startTick, 'duration');
  const turn = Math.round(distance / radius * 1800 / Math.PI);
  return [
    ...parts.map((id) => ({ tick: startTick, op: 'ANIMATE', id, property: 1, to: [distance, 0], duration, easing: 0 })),
    ...wheels.map((id) => ({ tick: startTick, op: 'ANIMATE', id, property: 2, to: turn, duration, easing: 0 })),
  ];
}

/** Exact in-line crank-slider model; coordinates are quantized by the native evaluator. */
export function crankSliderBindings({ pin, slider, cx, cy, radius, rodLength, periodTicks, startTick = 0, sliderHalfWidth = 0 }) {
  for (const n of [cx, cy, radius, rodLength, sliderHalfWidth]) {
    if (!Number.isFinite(n) || Math.abs(n) > 10000) throw new RangeError('mechanism dimensions');
  }
  if (radius <= 0 || rodLength <= radius) throw new RangeError('rodLength must exceed positive crank radius');
  integer(periodTicks, 1, 9000, 'periodTicks');
  integer(startTick, 0, 9000, 'startTick');
  const time = [10, constant(0), [3, [12], constant(startTick)]];
  const angle = mul([5, time, constant(periodTicks)], constant(360));
  const dx = mul(constant(radius), [8, angle]);
  const dy = mul(constant(radius), [7, angle]);
  const sliderX = add(add(constant(cx), dx), [6, [3, constant(rodLength * rodLength), mul(dy, dy)]]);
  return [[pin, 1, add(constant(cx), dx)], [pin, 2, add(constant(cy), dy)],
    [slider, 1, [3, sliderX, constant(sliderHalfWidth)]]];
}

/** Uniformly spaced particles on a shared path. Period sets speed; phase sets synchronization.
 * Each particle gets an initial partial lap and then repeated whole laps. No second clock.
 */
export function particleFlow({ ids, path, startTick = 0, endTick, periodTicks, reverse = false, tangent = false, phaseMilli = 0 }) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 256 || new Set(ids).size !== ids.length) throw new RangeError('1..256 unique particle ids');
  integer(startTick, 0, 8999, 'startTick'); integer(endTick, startTick + 1, 9000, 'endTick');
  integer(periodTicks, 1, 9000, 'periodTicks'); integer(phaseMilli, 0, 999, 'phaseMilli');
  const events = [];
  const emit = (id, tick, start, end, duration, repeat = 1) => events.push({ tick, op: 'PATH_FOLLOW', id, path,
    start: reverse ? 1000 - start : start, end: reverse ? 1000 - end : end,
    duration, easing: 0, flags: tangent ? 1 : 0, repeat });
  ids.forEach((id, i) => {
    const phase = (phaseMilli + Math.floor(i * 1000 / ids.length)) % 1000;
    let tick = startTick;
    const first = Math.max(1, Math.round(periodTicks * (1000 - phase) / 1000));
    const duration = Math.min(first, endTick - tick);
    emit(id, tick, phase, Math.min(1000, phase + Math.round((1000 - phase) * duration / first)), duration);
    tick += duration;
    while (endTick - tick >= periodTicks) {
      const repeat = Math.min(1024, Math.floor((endTick - tick) / periodTicks));
      emit(id, tick, 0, 1000, periodTicks, repeat); tick += repeat * periodTicks;
    }
    if (tick < endTick) emit(id, tick, 0, Math.round(1000 * (endTick - tick) / periodTicks), endTick - tick);
  });
  return events.sort((a, b) => a.tick - b.tick);
}

/** Node and depth count of an expression, against the protocol limits (128 nodes, depth 16). */
export function expressionSize(expr) {
  let nodes = 0;
  const walk = (e, depth) => {
    nodes++;
    let deepest = depth;
    if (e[0] === 0 || e[0] === 1) return deepest;
    for (let i = 1; i < e.length; i++) deepest = Math.max(deepest, walk(e[i], depth + 1));
    return deepest;
  };
  const depth = walk(expr, 1);
  return { nodes, depth };
}

/**
 * Two-link arm solved by inverse kinematics, compiled to existing expression ops (needs capability
 * `expr2` for ACOS and ATAN). The target is given as two expressions in absolute board pixels, for
 * example variable leaves `[1, id]` bound to a slider or a dragged handle.
 *
 * Bounded domain, stated up front: the first link must be longer than the second (l1 > l2), and the
 * target must lie to the RIGHT of the shoulder (target x > shoulder x), because the angle uses a
 * single arctangent. A target out of reach, or on the wrong side, makes the evaluator report an
 * error instead of drawing a wrong pose. `branch` -1 is elbow up, +1 elbow down (screen y down).
 */
export function twoLinkArmBindings({ shoulder, l1, l2, branch = -1, targetX, targetY, elbow, upper, fore }) {
  const [sx, sy] = shoulder;
  for (const n of [sx, sy, l1, l2]) if (!Number.isFinite(n) || Math.abs(n) > 10000) throw new RangeError('arm dimensions');
  if (!(l2 > 0 && l1 > l2)) throw new RangeError('l1 must exceed l2, both positive');
  if (branch !== 1 && branch !== -1) throw new RangeError('branch must be 1 or -1');
  const sub = (a, b) => [3, a, b];
  const div = (a, b) => [5, a, b];
  const tx = sub(targetX, constant(sx)), ty = sub(targetY, constant(sy));
  const cosB = div(sub(add(mul(tx, tx), mul(ty, ty)), constant(l1 * l1 + l2 * l2)), constant(2 * l1 * l2));
  // l2 * sin(B) = branch * l2 * sqrt(1 - cos(B)^2); folding the sign into the constant saves a level.
  const inner = div(mul(constant(branch * l2), [6, sub(constant(1), mul(cosB, cosB))]), add(constant(l1), mul(constant(l2), cosB)));
  // Zero times sqrt(tx): an error when the target is left of the shoulder, otherwise it adds nothing.
  const side = mul(constant(0), [6, tx]);
  const angle = sub([19, div(ty, tx)], [19, inner]);
  const ex = add(add(constant(sx), side), mul(constant(l1), [8, angle]));
  const ey = add(add(constant(sy), side), mul(constant(l1), [7, angle]));
  for (const e of [ex, ey]) {
    const { nodes, depth } = expressionSize(e);
    if (nodes > 128 || depth > 16) throw new RangeError(`arm expression too large (${nodes} nodes, depth ${depth}); use simpler target expressions`);
  }
  return [[elbow, 1, ex], [elbow, 2, ey], [upper, 6, ex], [upper, 7, ey], [fore, 4, ex], [fore, 5, ey],
    [fore, 6, targetX], [fore, 7, targetY]];
}
