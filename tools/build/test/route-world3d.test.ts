import { describe, expect, it } from 'vitest';
import { checkCompiled, profileById, routeRequest } from '../src/foundation/route.js';

// Pro 0.1 (ADR 0121): the controlled-world generation profile is chosen only by explicit effect, fabric, vehicle or physics words, never for 2D.
describe('world3d route profile', () => {
  it('routes effect and physics requests to world3d and leaves the other routes unchanged', () => {
    expect(routeRequest({ text: 'operate the workshop handwheel valve so the spray opens', mode: '3d' }).id).toBe('world3d');
    expect(routeRequest({ text: 'a cart drives into parcels' }).id).toBe('world3d');
    expect(routeRequest({ text: 'smoke from a fire', mode: '2d' }).id).toBe('basic2d');
    expect(routeRequest({ text: 'a person walks to the table' }).id).toBe('articulated3d');
    expect(routeRequest({ text: 'gear mechanism' }).id).toBe('mechanism3d');
    expect(routeRequest({ text: 'Pythagoras theorem' }).id).toBe('basic2d');
  });
  it('accepts the workshop capability closure and still rejects what it does not list', () => {
    const p = profileById('world3d')!;
    const workshop = ['camera3d', 'cloth1', 'cloth2', 'core2d', 'coupling1', 'env3d', 'images', 'model3d', 'model3dpbr', 'particles1', 'particles2', 'physics1', 'pose3d', 'responsive', 'skin3d', 'spatial3d'];
    expect(checkCompiled(workshop, p).ok).toBe(true);
    expect(checkCompiled(['regions1'], p).ok).toBe(true); // added for the two-room world (ADR 0126)
    expect(checkCompiled(['regions1'], profileById('articulated3d')!).outsideProfile).toContain('regions1');
    expect(checkCompiled(['particles2'], profileById('articulated3d')!).ok).toBe(false);
  });
});
