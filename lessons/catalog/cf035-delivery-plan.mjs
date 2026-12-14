// CF03.5 "A Special Delivery" (fixture film, ~180 s): plan DATA only. Every coordinate is in the coordinates of the world it happens in.
// The plan is data for the generic baker (cf035-motion.mjs) and assembler (cf035-assemble.mjs); nothing here is compiler code.
// Maya: carries a parcel across a room, a garden and a street, knocks, hands it to Priya, who is delighted. Door opening and parcel opening are unsupported
// (recorded limitations): Priya arrives along the pavement instead of opening the door, and the parcel is received closed.
const PI = Math.PI, DESK_B = [-0.12, 0.83, -0.1], DESK_A = [0.05, 0.83, -0.1];
const MAYA_ROOM = [0.05, -0.47];
const CARRY = [0, 0.2, 0.27];

// Rebuilt 2026-12-14 from the same CC0 sources and scripts (cf03-story-blender.py, then build-cf02-pack.mjs maya-story) after the
// local file of the earlier build (7d10a7105fa39f6a38ae1caa923c0b8ac278522f4d4162942d78a83dd02b083b) was lost; bytes differ, rig contract is the same.
export const MAYA_SHA = 'd5ef83579d0371f0026d44d095666d529d2d1a0861918c336e85b783f0c5feb1';
export const PRIYA_SHA = '788a01843bac491264a59674fcb4e77a0c7537556c08ec5a326f9e770346b26b';
export const SECONDS = 180;
export const ID = 'a-special-delivery', TITLE = 'A Special Delivery';
export const ACTORS = { maya: { alt: 'Maya, a student' }, priya: { alt: 'Priya, her friend' } };
export const OBJECTS = { parcel: { asset: 'parcel-m', alt: 'a taped cardboard parcel' }, branch: { asset: 'branch-m', alt: 'a fallen branch' } };

export const WORLDS = [
  { key: 'w-home', id: 'room', t0: 0, t1: 68, actors: ['maya'], objects: ['parcel'] },
  { key: 'w-garden', id: 'courtyard', variant: 'gardendepthv2', t0: 68, t1: 108, actors: ['maya'], objects: ['parcel', 'branch'] },
  { key: 'w-street', id: 'street', t0: 108, t1: SECONDS, actors: ['maya', 'priya'], objects: ['parcel'], show: { priya: 136.5 } },
];

export function planFor(assetPath) {
  return {
    fps: 30, seconds: SECONDS, only: process.env.ONLY ? process.env.ONLY.split(',').map(Number) : undefined,
    actors: { maya: { rig: assetPath(MAYA_SHA), clips: [[0, 108], [108, SECONDS]] }, priya: { rig: assetPath(PRIYA_SHA), clips: [[108, SECONDS]] } },
    obstacles: [{ id: 'branch', x0: 10.94, x1: 11.06, z0: -1.6, z1: 0.6, h: 0.107 }],
    objects: {
      parcel: { box: { w: 0.30, d: 0.22, h: 0.14 }, segments: [
        { t0: 0, t1: 23, kind: 'fixed', pos: DESK_A, yaw: 0 },
        { t0: 23, t1: 56, kind: 'fixed', pos: DESK_B, yaw: 0, blend: 5 },
        { t0: 56, t1: 150.5, kind: 'rel', actor: 'maya', offset: CARRY, blend: 1.2 },
        { t0: 150.5, t1: SECONDS, kind: 'rel', actor: 'priya', offset: [0, 0.18, 0.28], yaw: PI, blend: 2.4 },
      ] },
      branch: { box: { w: 0.123, d: 2.2, h: 0.107 }, segments: [{ t0: 0, t1: SECONDS, kind: 'fixed', pos: [11, 0.0535, -0.5], yaw: 0 }] },
    },
    tracks: {
      maya: {
        move: [
          { t0: 0, t1: 2, kind: 'stand', at: [1.6, 2.0], heading: PI, turn: 0.01 },
          { t0: 2, t1: 5.5, kind: 'walk', path: [[1.6, 2.0], [1.2, -0.47], MAYA_ROOM] },
          { t0: 5.5, t1: 57, kind: 'stand', at: MAYA_ROOM, heading: 0, turn: 1 },
          { t0: 57, t1: 59, kind: 'stand', at: MAYA_ROOM, heading: PI / 2 },
          { t0: 59, t1: 63.5, kind: 'walk', path: [MAYA_ROOM, [0.85, -0.5], [0.85, 1.9]] },
          { t0: 63.5, t1: 68, kind: 'stand', at: [0.85, 1.9], heading: PI, turn: 1.2 },
          { t0: 68, t1: 70, kind: 'stand', at: [-3, -0.5], heading: PI / 2, turn: 0.01 },
          { t0: 70, t1: 84, kind: 'walk', path: [[-3, -0.5], [8.5, -0.5]] },
          { t0: 84, t1: 91.5, kind: 'stand', at: [8.5, -0.5], heading: PI / 2 },
          { t0: 91.5, t1: 98.5, kind: 'walk', path: [[8.5, -0.5], [14.2, -0.5]], obstacle: 'branch' },
          { t0: 98.5, t1: 108, kind: 'stand', at: [14.2, -0.5], heading: PI / 2 },
          { t0: 108, t1: 111, kind: 'stand', at: [5.1, -12.0], heading: 0, turn: 0.01 },
          { t0: 111, t1: 122, kind: 'walk', path: [[5.1, -12.0], [5.75, -1.5]] },
          { t0: 122, t1: 138.5, kind: 'stand', at: [5.75, -1.5], heading: PI / 2, turn: 0.9 },
          { t0: 138.5, t1: SECONDS + 1, kind: 'stand', at: [5.75, -1.5], heading: PI, turn: 1 },
        ],
        grips: [
          { t0: 19.5, t1: 27.5, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.7 },
          { t0: 36, t1: 51, hand: 'L', object: 'parcel', mode: 'press', ramp: 0.8 },
          { t0: 37.5, t1: 51, hand: 'R', object: 'parcel', mode: 'tape', ramp: 0.8 },
          { t0: 54.5, t1: 128, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 },
          { t0: 128, t1: 138, hand: 'L', object: 'parcel', mode: 'sides', ramp: 0.5 },
          { t0: 138, t1: 153, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 },
        ],
        gestures: [
          { kind: 'emote', t0: 9.5, t1: 12, emotion: 'surprised', strength: 0.6 },
          { kind: 'emote', t0: 12, t1: 16, emotion: 'joy', strength: 0.8 },
          { kind: 'emote', t0: 51, t1: 54, emotion: 'joy', strength: 0.35 },
          { kind: 'emote', t0: 100, t1: 107, emotion: 'joy', strength: 0.3 },
          { kind: 'knock', t0: 129, t1: 136, hand: 'R', at: [6.27, 1.35, -1.5], normal: [-1, 0, 0], count: 3 },
          { kind: 'emote', t0: 161, t1: 177, emotion: 'joy', strength: 0.9 },
        ],
        looks: [
          { t0: 8, t1: 16, at: [0.05, 0.85, 0.0] }, { t0: 16, t1: 34, at: DESK_A }, { t0: 34, t1: 53, at: DESK_B },
          { t0: 84.5, t1: 96, at: [11, 0.1, -0.5] }, { t0: 122, t1: 128, at: [6.27, 1.5, -1.5] }, { t0: 129, t1: 137, at: [6.27, 1.4, -1.5] },
          { t0: 139, t1: SECONDS, actor: 'priya' },
        ],
      },
      priya: {
        move: [
          { t0: 0, t1: 137, kind: 'stand', at: [5.75, -10], heading: 0, turn: 0.01 },
          { t0: 137, t1: 146, kind: 'walk', path: [[5.75, -10], [5.75, -2.2]] },
          { t0: 146, t1: SECONDS + 1, kind: 'stand', at: [5.75, -2.2], heading: 0 },
        ],
        grips: [{ t0: 148.5, t1: SECONDS + 1, hand: 'both', object: 'parcel', mode: 'support', ramp: 0.8 }],
        gestures: [{ kind: 'emote', t0: 158, t1: 178, emotion: 'joy', strength: 0.9 }],
        looks: [{ t0: 146, t1: 150, actor: 'maya' }, { t0: 154, t1: 160, at: [5.75, 1.15, -1.75] }, { t0: 160, t1: SECONDS, actor: 'maya' }],
      },
    },
  };
}

// ---- shots: [id, t0, t1, camera]; camera is {eye,target,fov} or a builder over the world
const C = (eye, target, fov = 40, extra = {}) => ({ eye, target, fov, ...extra });
export const SCENES = [
  { id: 'sc-gift-idea', world: 'w-home', shots: [
    ['sh-gift-1', 0, 5.5, C([-0.9, 1.4, 1.9], [0.9, 0.95, 0.3], 46)],
    ['sh-gift-2', 5.5, 10, C([0.0, 1.3, 1.5], [0.05, 1.15, -0.47], 40)],
    ['sh-gift-3', 10, 16, C([0.1, 1.42, 0.62], [0.05, 1.42, -0.47], 30)]] },
  { id: 'sc-making', world: 'w-home', shots: [
    ['sh-making-1', 16, 22, C([0.2, 1.5, 2.0], [0.0, 0.95, -0.2], 52)],
    ['sh-making-2', 22, 28, C([-0.7, 1.4, 0.6], [-0.02, 0.9, -0.2], 40)],
    ['sh-making-3', 28, 34, C([0.1, 1.35, 1.2], [0.05, 1.1, -0.47], 38)]] },
  { id: 'sc-packing', world: 'w-home', shots: [
    ['sh-pack-1', 34, 40, C([0.55, 1.35, 0.7], [-0.05, 0.9, -0.3], 38)],
    ['sh-pack-2', 40, 47, C([-0.45, 1.3, 0.5], [-0.12, 0.88, -0.2], 34)],
    ['sh-pack-3', 47, 54, C([0.0, 1.45, 1.1], [0.05, 1.2, -0.47], 40)]] },
  { id: 'sc-leaving', world: 'w-home', shots: [
    ['sh-leave-1', 54, 59, C([0.1, 1.2, 1.3], [-0.02, 1.0, -0.3], 40)],
    ['sh-leave-2', 59, 64, C([-0.9, 1.5, 1.9], [0.9, 1.0, -0.2], 40)],
    ['sh-leave-3', 64, 68, C([1.6, 1.4, 2.2], [0.85, 1.2, 1.9], 40)]] },
  { id: 'sc-garden-walk', world: 'w-garden', shots: [
    ['sh-garden-1', 68, 75, C([-0.5, 1.3, 3.6], [-1.0, 0.9, -0.5], 45)],
    ['sh-garden-2', 75, 84, C([0.3, 1.3, 3.2], [0.9, 0.95, -0.5], 42, { to: C([8.2, 1.3, 3.2], [8.8, 0.95, -0.5], 42) })],
    ['sh-garden-3', 84, 90, C([9.6, 1.4, 2.4], [8.5, 1.15, -0.5], 36)]] },
  { id: 'sc-obstacle', world: 'w-garden', shots: [
    ['sh-obstacle-1', 90, 96, C([9.2, 1.1, 3.0], [10.5, 0.7, -0.5], 42)],
    ['sh-obstacle-2', 96, 100, C([11.0, 0.35, 1.5], [11.0, 0.35, -0.5], 38)],
    ['sh-obstacle-3', 100, 108, C([13.2, 1.3, 2.6], [14.2, 1.1, -0.5], 38)]] },
  { id: 'sc-street', world: 'w-street', shots: [
    ['sh-street-1', 108, 114, C([0.5, 1.8, -6.0], [5.2, 1.0, -11.0], 46)],
    ['sh-street-2', 114, 122, C([1.8, 1.4, -8.5], [5.4, 1.0, -8.0], 42, { to: C([1.8, 1.4, -1.0], [5.7, 1.0, -1.2], 42) })],
    ['sh-street-3', 122, 128, C([2.5, 1.5, 0.0], [5.75, 1.15, -1.5], 36)]] },
  { id: 'sc-door', world: 'w-street', shots: [
    ['sh-door-1', 128, 133, C([3.6, 1.5, 0.2], [6.0, 1.3, -1.5], 34)],
    ['sh-door-2', 133, 138, C([4.5, 1.4, 0.7], [6.0, 1.3, -1.5], 28)],
    ['sh-door-3', 138, 142, C([2.4, 1.6, -3.0], [5.75, 1.2, -4.8], 44)]] },
  { id: 'sc-handover', world: 'w-street', shots: [
    ['sh-hand-1', 142, 147, C([1.6, 1.4, -1.2], [5.75, 1.1, -3.2], 44)],
    ['sh-hand-2', 147, 153, C([2.9, 1.3, -1.85], [5.75, 1.15, -1.85], 30)],
    ['sh-hand-3', 153, 160, C([3.4, 1.4, -1.0], [5.75, 1.2, -1.9], 36)]] },
  { id: 'sc-joy', world: 'w-street', shots: [
    ['sh-joy-1', 160, 167, C([3.4, 1.45, -3.1], [5.75, 1.45, -2.2], 30)],
    ['sh-joy-2', 167, 174, C([3.5, 1.45, -0.6], [5.75, 1.45, -1.5], 30)],
    ['sh-joy-3', 174, 180, C([1.2, 1.7, -1.8], [5.75, 1.2, -1.85], 46)]] },
];
