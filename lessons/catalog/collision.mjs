// Author-time ideal 1D contact. Emits only native, linear ANIMATE events on the lesson clock.
// It models point centres and fixed radii on one axis, without friction or multiple collisions.
const idOk = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);
function integer(value, min, max, name) {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(name);
}
function exact(value, name) {
  const rounded = Math.round(value);
  if (!Number.isFinite(value) || Math.abs(value - rounded) > 1e-8 || Math.abs(rounded) > 32768) throw new RangeError(`${name} must be exactly representable in board units`);
  return rounded || 0;
}

/**
 * Centres, radii and velocities are in mm and mm/s; masses in kg; scale is board units/m.
 * A collision inside the interval must fall exactly on an authored 0.1 s tick. Position
 * offsets at segment boundaries must be exact integer board units; otherwise this recipe
 * refuses the inputs instead of silently approximating the contact or conservation laws.
 */
export function collision1dEvents({ left, right, leftMm, rightMm, leftRadiusMm, rightRadiusMm,
  leftMassKg, rightMassKg, leftVelocityMmPerSec, rightVelocityMmPerSec,
  restitutionMilli, unitsPerMeter, startTick = 0, durationTicks }) {
  if (!idOk(left) || !idOk(right) || left === right) throw new RangeError('two distinct object ids required');
  for (const [name, value] of Object.entries({ leftMm, rightMm })) integer(value, -1_000_000, 1_000_000, name);
  for (const [name, value] of Object.entries({ leftRadiusMm, rightRadiusMm })) integer(value, 1, 100_000, name);
  for (const [name, value] of Object.entries({ leftMassKg, rightMassKg })) integer(value, 1, 10_000, name);
  for (const [name, value] of Object.entries({ leftVelocityMmPerSec, rightVelocityMmPerSec })) integer(value, -100_000, 100_000, name);
  integer(restitutionMilli, 0, 1000, 'restitutionMilli');
  integer(unitsPerMeter, 1, 1000, 'unitsPerMeter');
  integer(startTick, 0, 8999, 'startTick');
  integer(durationTicks, 1, 9000 - startTick, 'durationTicks');
  const gap = rightMm - rightRadiusMm - leftMm - leftRadiusMm;
  if (gap <= 0) throw new RangeError('initial bodies must have positive separation');
  const relative = leftVelocityMmPerSec - rightVelocityMmPerSec;
  const contact = relative > 0 ? gap * 10 / relative : Infinity;
  const hit = contact <= durationTicks;
  if (hit && (!Number.isInteger(contact) || contact < 1)) throw new RangeError('contact must fall on a positive authored tick');
  const momentum = leftMassKg * leftVelocityMmPerSec + rightMassKg * rightVelocityMmPerSec;
  const totalMass = leftMassKg + rightMassKg, e = restitutionMilli / 1000;
  const leftAfter = hit ? (momentum - rightMassKg * e * relative) / totalMass : leftVelocityMmPerSec;
  const rightAfter = hit ? (momentum + leftMassKg * e * relative) / totalMass : rightVelocityMmPerSec;
  const offset = (v, ticks) => v * ticks * unitsPerMeter / 10_000;
  const preTicks = hit ? contact : durationTicks;
  const before = [exact(offset(leftVelocityMmPerSec, preTicks), 'left contact'), exact(offset(rightVelocityMmPerSec, preTicks), 'right contact')];
  const events = [left, right].map((id, i) => ({ tick: startTick, op: 'ANIMATE', id, property: 1,
    to: [before[i], 0], duration: preTicks, easing: 0 }));
  if (hit && preTicks < durationTicks) {
    const afterTicks = durationTicks - preTicks;
    const ends = [exact(before[0] + offset(leftAfter, afterTicks), 'left end'), exact(before[1] + offset(rightAfter, afterTicks), 'right end')];
    events.push(...[left, right].map((id, i) => ({ tick: startTick + preTicks, op: 'ANIMATE', id, property: 1,
      to: [ends[i], 0], duration: afterTicks, easing: 0 })));
  }
  return { events, contactTick: hit ? startTick + contact : null,
    leftAfterMmPerSec: leftAfter, rightAfterMmPerSec: rightAfter };
}
