import { describe, expect, it } from 'vitest';
import { SpatialGenerator } from '@vession/protocol';
import { geometryOwner } from '../src/spatial/index.js';

describe('geometry ownership: one writer per object', () => {
  it('assigns by wire version: v3 skeleton, v4 deformation (reserved), anything else static', () => {
    expect(geometryOwner(SpatialGenerator.MODEL, 3)).toEqual({ owner: 'skin' });
    expect(geometryOwner(SpatialGenerator.MODEL, 4)).toEqual({ owner: 'deformation' });
    for (const v of [1, 2]) expect(geometryOwner(SpatialGenerator.MODEL, v)).toEqual({ owner: 'static' });
    expect(geometryOwner(SpatialGenerator.SPHERE, 1)).toEqual({ owner: 'static' });
  });
  it('refuses a deformation source on a skinned or static object, never both writers', () => {
    expect(geometryOwner(SpatialGenerator.MODEL, 3, true)).toMatchObject({ owner: 'skin', refused: expect.stringMatching(/skeleton owns/) });
    expect(geometryOwner(SpatialGenerator.SPHERE, 1, true)).toMatchObject({ owner: 'static', refused: expect.any(String) });
    expect(geometryOwner(SpatialGenerator.MODEL, 4, true)).toEqual({ owner: 'deformation' });
  });
});
