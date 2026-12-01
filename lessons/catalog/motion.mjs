// Offline authoring helpers: emit only existing, bounded native lesson instructions.
const constant = (n) => [0, Math.round(n * 1000)];
const add = (a, b) => [2, a, b];
const mul = (a, b) => [4, a, b];
function integer(n, min, max, name) {
  if (!Number.isInteger(n) || n < min || n > max) throw new RangeError(name);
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
