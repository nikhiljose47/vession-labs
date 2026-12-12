// CF03.5 second, independent story "The Thank-You Parcel" (48 s): Priya brings a small parcel to Maya, steps over a branch, knocks, and Maya receives it.
// Same generic baker, assembler and renderer as "A Special Delivery": different lead, a different parcel size, a different obstacle position, the
// handover in the other direction and a different door. Plan DATA only; no compiler change.
import { MAYA_SHA, PRIYA_SHA } from './cf035-delivery-plan.mjs';
const PI = Math.PI, CARRY = [0, 0.19, 0.24];
export const SECONDS = 48;
export const ID = 'thank-you-parcel', TITLE = 'The Thank-You Parcel';
export const ACTORS = { priya: { alt: 'Priya, who brings a thank-you gift' }, maya: { alt: 'Maya, who receives it' } };
export const OBJECTS = { parcel: { asset: 'parcel-s', alt: 'a small taped parcel' }, branch: { asset: 'branch-m', alt: 'a fallen branch' } };
export const WORLDS = [
  { key: 'w-garden', id: 'courtyard', variant: 'gardendepthv2', t0: 0, t1: 16, actors: ['priya'], objects: ['parcel', 'branch'] },
  { key: 'w-street', id: 'street', t0: 16, t1: SECONDS, actors: ['priya', 'maya'], objects: ['parcel'], show: { maya: 29.5 } },
];
export function planFor(assetPath) {
  return {
    fps: 30, seconds: SECONDS, only: process.env.ONLY ? process.env.ONLY.split(',').map(Number) : undefined,
    actors: { priya: { rig: assetPath(PRIYA_SHA), clips: [[0, SECONDS]] }, maya: { rig: assetPath(MAYA_SHA), clips: [[16, SECONDS]] } },
    obstacles: [{ id: 'branch', x0: 3.44, x1: 3.56, z0: -1.6, z1: 0.6, h: 0.107 }],
    objects: {
      parcel: { box: { w: 0.22, d: 0.16, h: 0.10 }, segments: [
        { t0: 0, t1: 41.5, kind: 'rel', actor: 'priya', offset: CARRY },
        { t0: 41.5, t1: SECONDS, kind: 'rel', actor: 'maya', offset: [0, 0.17, 0.26], yaw: PI, blend: 2.4 },
      ] },
      branch: { box: { w: 0.123, d: 2.2, h: 0.107 }, segments: [{ t0: 0, t1: SECONDS, kind: 'fixed', pos: [3.5, 0.0535, -0.5], yaw: 0 }] },
    },
    tracks: {
      priya: {
        move: [
          { t0: 0, t1: 1.5, kind: 'stand', at: [-3, -0.5], heading: PI / 2, turn: 0.01 },
          { t0: 1.5, t1: 10, kind: 'walk', path: [[-3, -0.5], [6.5, -0.5]], obstacle: 'branch' },
          { t0: 10, t1: 16, kind: 'stand', at: [6.5, -0.5], heading: PI / 2 },
          { t0: 16, t1: 18, kind: 'stand', at: [-5.0, 2.0], heading: PI, turn: 0.01 },
          { t0: 18, t1: 27, kind: 'walk', path: [[-5.0, 2.0], [-5.6, -7.5]] },
          { t0: 27, t1: 34, kind: 'stand', at: [-5.6, -7.5], heading: -PI / 2, turn: 0.9 },
          { t0: 34, t1: SECONDS + 1, kind: 'stand', at: [-5.6, -7.5], heading: PI, turn: 1 },
        ],
        grips: [
          { t0: 0.2, t1: 27.5, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 },
          { t0: 27.5, t1: 34, hand: 'L', object: 'parcel', mode: 'sides', ramp: 0.5 },
          { t0: 34, t1: 43.5, hand: 'both', object: 'parcel', mode: 'sides', ramp: 0.8 },
        ],
        gestures: [
          { kind: 'emote', t0: 11, t1: 15.5, emotion: 'joy', strength: 0.3 },
          { kind: 'knock', t0: 28, t1: 33, hand: 'R', at: [-6.27, 1.3, -7.5], normal: [1, 0, 0], count: 3 },
          { kind: 'emote', t0: 43, t1: 48, emotion: 'joy', strength: 0.9 },
        ],
        looks: [{ t0: 3, t1: 6, at: [3.5, 0.1, -0.5] }, { t0: 27, t1: 34, at: [-6.27, 1.4, -7.5] }, { t0: 35, t1: SECONDS, actor: 'maya' }],
      },
      maya: {
        move: [
          { t0: 0, t1: 30, kind: 'stand', at: [-5.6, -16], heading: 0, turn: 0.01 },
          { t0: 30, t1: 38.5, kind: 'walk', path: [[-5.6, -16], [-5.6, -8.2]] },
          { t0: 38.5, t1: SECONDS + 1, kind: 'stand', at: [-5.6, -8.2], heading: 0 },
        ],
        grips: [{ t0: 40, t1: SECONDS + 1, hand: 'both', object: 'parcel', mode: 'support', ramp: 0.8 }],
        gestures: [{ kind: 'emote', t0: 43, t1: 48, emotion: 'joy', strength: 0.9 }],
        looks: [{ t0: 38, t1: SECONDS, actor: 'priya' }],
      },
    },
  };
}
const C = (eye, target, fov = 40, extra = {}) => ({ eye, target, fov, ...extra });
export const SCENES = [
  { id: 'sc-b-garden', world: 'w-garden', shots: [
    ['sh-b-1', 0, 5, C([-1.0, 1.3, 3.5], [-0.5, 0.95, -0.5], 45)],
    ['sh-b-2', 5, 10, C([3.4, 0.9, 2.6], [3.5, 0.5, -0.5], 40)],
    ['sh-b-3', 10, 16, C([7.0, 1.3, 2.6], [6.5, 1.1, -0.5], 38)]] },
  { id: 'sc-b-street', world: 'w-street', shots: [
    ['sh-b-4', 16, 23, C([-2.0, 1.8, 2.5], [-5.4, 1.1, -5.0], 36)],
    ['sh-b-5', 23, 28, C([-2.6, 1.5, -4.0], [-5.4, 1.2, -7.5], 40)],
    ['sh-b-6', 28, 34, C([-2.9, 1.5, -5.6], [-6.0, 1.3, -7.5], 32)],
    ['sh-b-7', 34, 40, C([-1.5, 1.4, -11.0], [-5.6, 1.1, -12.0], 42, { to: C([-1.5, 1.4, -8.0], [-5.6, 1.1, -8.0], 42) })],
    ['sh-b-8', 40, 44, C([-2.8, 1.3, -7.85], [-5.6, 1.15, -7.85], 30)],
    ['sh-b-9', 44, 48, C([-2.0, 1.5, -7.85], [-5.6, 1.3, -7.85], 38)]] },
];
