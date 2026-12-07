// Reusable rotating rigid-body examples (ADR 0105, experimental): plain RigidConfig data plus what is needed to draw it. SI units, +y up.
// `inputs(tick)` supplies solver input for the steps of a lesson tick; `marks` are drawn-only stripes (children of a body) that make spin visible.
const floor = (hx = 3, hz = 1.5) => ({ id: 'floor', mode: 'static', shape: { kind: 'box', half: [hx, 0.05, hz] }, position: [0, -0.05, 0] });
const box = (id, half, position, mass, extra = {}) => ({ id, mode: 'dynamic', mass, shape: { kind: 'box', half }, position, ...extra });
const ball = (id, radius, position, mass, extra = {}) => ({ id, mode: 'dynamic', mass, shape: { kind: 'sphere', radius }, position, ...extra });
const about = (axis, angle) => { const l = Math.hypot(...axis); const s = Math.sin(angle / 2) / l; return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; };

export function tumblingBoxes() {
  return {
    id: 'tumble', title: 'Falling boxes turn and settle', ticks: 55, view: { target: [0, 0.6, 0], radius: 1.8 },
    world: {
      rotation: true,
      bodies: [floor(),
        box('stack-1', [0.25, 0.25, 0.25], [-1, 0.25, 0], 2), box('stack-2', [0.22, 0.22, 0.22], [-1, 0.72, 0], 1.5), box('stack-3', [0.19, 0.19, 0.19], [-1, 1.13, 0], 1),
        box('flat', [0.45, 0.08, 0.2], [0.3, 1.4, 0], 1, { orientation: about([0, 0, 1], 0.6) }),
        box('cube', [0.18, 0.18, 0.18], [1.3, 1.8, 0], 1, { orientation: about([1, 0, 1], 0.7), angularVelocity: [0, 0, 3], restitution: 0.3 })],
    },
  };
}

export function rollingSphere() {
  const th = 0.22, n = [Math.sin(th), Math.cos(th)];
  const top = [-1.5, 0.47]; // a point on the ramp surface near its upper end
  const mid = [top[0] + 0.9 * Math.cos(th), top[1] - 0.9 * Math.sin(th)];
  return {
    id: 'rolling', title: 'A ball rolls down a ramp without slipping', ticks: 24, view: { target: [0.2, 0.25, 0], radius: 1.9 },
    world: {
      rotation: true,
      bodies: [floor(4),
        { id: 'ramp', mode: 'static', shape: { kind: 'box', half: [1.2, 0.05, 0.4] }, position: [mid[0] - 0.05 * n[0], mid[1] - 0.05 * n[1], 0], orientation: about([0, 0, 1], -th) },
        ball('ball', 0.2, [top[0] + 0.2 * n[0], top[1] + 0.2 * n[1], 0], 1)],
    },
    marks: [{ on: 'ball', half: [0.23, 0.035, 0.035] }, { on: 'ball', half: [0.035, 0.23, 0.035] }],
  };
}

export function offCentreHit() {
  return {
    id: 'off-centre', title: 'A hit away from the centre makes the bar spin', ticks: 35, view: { target: [0.2, 0.2, 0], radius: 1.6 },
    world: {
      rotation: true,
      bodies: [floor(),
        box('bar', [0.08, 0.1, 0.6], [0.2, 0.1, 0], 2, { friction: 0.02 }),
        ball('puck', 0.1, [-1.4, 0.1, 0.45], 1, { velocity: [4, 0, 0], friction: 0.02, restitution: 0.6 })],
    },
  };
}

export function hingedDoor() {
  return {
    id: 'door', title: 'A ball pushes a hinged door open', ticks: 45, view: { target: [0.2, 0.7, 0], radius: 1.7 },
    world: {
      rotation: true,
      bodies: [floor(),
        { id: 'post', mode: 'static', shape: { kind: 'box', half: [0.05, 0.75, 0.05] }, position: [-0.1, 0.75, 0] },
        box('door', [0.45, 0.65, 0.03], [0.42, 0.7, 0], 6),
        ball('ball', 0.14, [0.7, 0.85, 1.6], 2, { velocity: [0, 1.5, -3], restitution: 0.4 })],
      joints: [{ id: 'hinge', kind: 'hinge', a: 'post', b: 'door', anchor: [-0.03, 0.7, 0], axis: [0, 1, 0], limits: [-0.1, 1.9] }],
    },
  };
}

/** Motor-driven crank, connecting rod and guided piston: crank radius r, rod length L, in the x-y plane. */
export const CRANK = { r: 0.3, L: 0.9, speed: 3, y: 0.8 };
export function crankSlider() {
  const { r, L, speed, y } = CRANK;
  return {
    id: 'crank', title: 'A turning crank drives a piston', ticks: 63, view: { name: 'SIDE', target: [0.5, 0.8, 0], radius: 1 },
    world: {
      rotation: true, gravity: [0, 0, 0], substeps: 4,
      bodies: [
        box('crank', [r / 2, 0.05, 0.03], [r / 2, y, 0], 1),
        box('rod', [L / 2, 0.035, 0.025], [r + L / 2, y, 0.07], 0.5),
        box('piston', [0.16, 0.14, 0.14], [r + L, y, 0], 1),
        // drawn guide rails: mask 0, so nothing collides with them (the slider joint does the guiding)
        ...[['rail-top', 0.19], ['rail-bottom', -0.19]].map(([id, dy]) => ({ id, mode: 'static', mask: 0, shape: { kind: 'box', half: [0.5, 0.025, 0.1] }, position: [L, y + dy, 0] }))],
      joints: [
        { id: 'shaft', kind: 'hinge', b: 'crank', anchor: [0, y, 0], axis: [0, 0, 1], motor: { speed, maxForce: 200 } },
        { id: 'crank-pin', kind: 'hinge', a: 'crank', b: 'rod', anchor: [r, y, 0], axis: [0, 0, 1] },
        { id: 'wrist-pin', kind: 'hinge', a: 'rod', b: 'piston', anchor: [r + L, y, 0], axis: [0, 0, 1] },
        { id: 'guide', kind: 'slider', b: 'piston', anchor: [r + L, y, 0], axis: [1, 0, 0] }],
    },
  };
}

export const rigidRotationScenes = () => [tumblingBoxes(), rollingSphere(), offCentreHit(), hingedDoor(), crankSlider()];
