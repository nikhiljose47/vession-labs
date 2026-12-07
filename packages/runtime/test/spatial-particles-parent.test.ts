import { describe, expect, it } from 'vitest';
import { spatialParticlesAt } from '@vession/runtime/spatial';
import type { SpatialObjectState, SpatialState } from '@vession/runtime';

// ADR 0068: an emitter on a child object is born at the child's WORLD position, parents included.
const object = (id: number, parent: number, order: number, x: number): SpatialObjectState => ({
  id, parent, order, generator: 1, generatorVersion: 1, params: [], position: [x, 0, 0], rotationTenths: [0, 0, 0], scale: [1000, 1000, 1000], visible: true,
});

describe('3D particle emitter under nested parents', () => {
  it('adds every ancestor transform to the birth position', () => {
    const metre = 1_000_000;
    const state: SpatialState = {
      camera: null, tracks: [], labels: [],
      objects: new Map([[1, object(1, 0, 0, metre)], [2, object(2, 1, 1, metre)], [3, object(3, 2, 2, metre)]]),
      emitters: [{ id: 1, kind: 1, targetId: 3, startTick: 0, durationTicks: 10, seed: 1, rateMilli: 1000, lifetimeTicks: 10, maxParticles: 10, spreadTenths: 0, gravity: 0, offset: [0, 0, 0], velocity: [0, 0, 0], appearance: [1000, 1000, 1000, 1000, 0] }],
    };
    const particle = spatialParticlesAt(state, 2)[0]!.particles[0]!;
    expect(particle.position[0]).toBeCloseTo(3, 9);
  });
});
