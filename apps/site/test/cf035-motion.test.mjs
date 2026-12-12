import { describe, expect, it } from 'vitest';
import { anchors, locomotion, objectPose, objectTracks } from '../../../lessons/catalog/cf035-motion.mjs';
import { planFor, SCENES, WORLDS } from '../../../lessons/catalog/cf035-delivery-plan.mjs';
import { planFor as planB, SCENES as SCENES_B } from '../../../lessons/catalog/cf035-story-b-plan.mjs';

const cycle = { stride: 1.3 };
const track = { move: [
  { t0: 0, t1: 1, kind: 'stand', at: [0, 0], heading: 0 },
  { t0: 1, t1: 11, kind: 'walk', path: [[0, 0], [10, 0]] },
  { t0: 11, t1: 12, kind: 'stand', at: [10, 0], heading: Math.PI / 2, turn: 1 },
] };

describe('CF03.5 motion baker (pure parts)', () => {
  it('walks a route by distance: starts and ends at rest, covers the whole path', () => {
    expect(locomotion(track, 1, cycle).pos[0]).toBeCloseTo(0, 6);
    expect(locomotion(track, 10.999, cycle).pos[0]).toBeCloseTo(10, 1);
    const mid = locomotion(track, 6, cycle);
    expect(mid.moving).toBeGreaterThan(0.9);
    expect(mid.heading).toBeCloseTo(Math.PI / 2, 3); // along +x
    expect(locomotion(track, 1.0, cycle).speed).toBeCloseTo(0, 6);
  });
  it('turns in place smoothly after a walk', () => {
    const a = locomotion(track, 11.0, cycle).heading, b = locomotion(track, 11.5, cycle).heading;
    expect(a).toBeCloseTo(Math.PI / 2, 3);
    expect(b).toBeCloseTo(Math.PI / 2, 3);
  });
  it('places grasp anchors on the faces of a box, by the grasper\'s sides', () => {
    const box = { w: 0.3, d: 0.2, h: 0.14 };
    const a = anchors(box, { p: [0, 1, 0], yaw: 0 }, 'sides');
    expect(a.L.p[0]).toBeCloseTo(0.162, 3); expect(a.R.p[0]).toBeCloseTo(-0.162, 3);
    const lid = anchors(box, { p: [0, 1, 0], yaw: 0 }, 'press');
    expect(lid.L.p[1]).toBeGreaterThan(1.07);
  });
  it('blends an object between holders without a jump', () => {
    const obj = { segments: [{ t0: 0, t1: 5, kind: 'fixed', pos: [0, 1, 0], yaw: 0 }, { t0: 5, t1: 10, kind: 'fixed', pos: [1, 1, 0], yaw: 0, blend: 2 }] };
    expect(objectPose(obj, 3.9, () => null).p[0]).toBeCloseTo(0, 6);
    expect(objectPose(obj, 5, () => null).p[0]).toBeCloseTo(0.5, 6);
    expect(objectPose(obj, 6.1, () => null).p[0]).toBeCloseTo(1, 6);
  });
  it('turns object poses into ordinary MOVE tracks and skips still ticks', () => {
    const poses = Array.from({ length: 61 }, (_, i) => ({ p: [i < 30 ? 0 : (i - 30) * 0.01, 1, 0], yaw: 0 }));
    const events = objectTracks({ id: 'parcel', poses }, { fps: 30 });
    expect(events.every((e) => e.op === 'SPATIAL_TRACK' && ['MOVE', 'ROTATE'].includes(e.track))).toBe(true);
    expect(events.filter((e) => e.track === 'MOVE').length).toBeLessThan(15);
  });
});

describe('CF03.5 stories are data', () => {
  it('shots tile each scene without a gap and the films end at their length', () => {
    for (const scenes of [SCENES, SCENES_B]) for (const s of scenes) for (let i = 1; i < s.shots.length; i++) expect(s.shots[i][1]).toBe(s.shots[i - 1][2]);
    expect(SCENES.at(-1).shots.at(-1)[2]).toBe(planFor(() => 'x').seconds);
    expect(SCENES_B.at(-1).shots.at(-1)[2]).toBe(48);
    expect(WORLDS.at(-1).t1).toBe(180);
  });
  it('the second story uses no code of its own: only the same plan shape', () => {
    const a = planFor(() => 'x'), b = planB(() => 'x');
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
  });
});
