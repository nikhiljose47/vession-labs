import { describe, expect, it } from 'vitest';
import { parseDeformCache } from '../src/deform/format.js';
import { bakeWaveSurfaceCache, emitterProblems, evaluateEmitter, particleAdapter, recordEmitterTrack, type EmitterKey, type EmitterSpec } from '../src/world/particles.js';

const spec: EmitterSpec = { id: 'spray', seed: 7, rate: 100, lifetime: 1.5, capacity: 200, speed: 3, spread: 0.2, accel: [0, -9.81, 0], size: 0.02, opacity: 0.8, material: 'water', floor: { y: 0, policy: 'kill' }, overflow: 'drop-oldest', label: 'Illustration of spray, not a flow simulation' };
// a valve opening from tick 10 to tick 30 while the nozzle moves sideways
const track: EmitterKey[] = recordEmitterTrack(60, 2, (tick) => ({ position: [tick / 60, 1, 0], direction: [1, 1, 0], opening: (tick - 10) / 20 }));
const run = (t: number, s = spec) => { const b = new Float32Array(s.capacity * 4); const n = evaluateEmitter(s, track, t, b); return { n, data: [...b.slice(0, n * 4)] }; };

describe('I10 analytic particles', () => {
  it('same seed and history give the same positions, in any seek order; another seed differs', () => {
    const forward = [run(1), run(2.5), run(4)]; const back = [run(4), run(2.5), run(1)].reverse();
    expect(back).toEqual(forward); expect(run(2.5, { ...spec, seed: 8 }).data).not.toEqual(forward[1]!.data);
  });
  it('follows the opening: nothing before the valve opens, more as it opens, bounded by capacity, all expired after closing', () => {
    expect(run(0.9).n).toBe(0); expect(run(1.4).n).toBeGreaterThan(0);
    expect(run(3.4).n).toBeGreaterThan(run(1.4).n); expect(run(5).n).toBeLessThanOrEqual(200);
    const closing: EmitterKey[] = [{ t: 0, position: [0, 5, 0], direction: [0, 1, 0], opening: 1 }, { t: 1, position: [0, 5, 0], direction: [0, 1, 0], opening: 1 }, { t: 1.01, position: [0, 5, 0], direction: [0, 1, 0], opening: 0 }];
    const b = new Float32Array(800);
    expect(evaluateEmitter(spec, closing, 1, b)).toBeGreaterThan(0); expect(evaluateEmitter(spec, closing, 2.6, b)).toBe(0);
  });
  it('overflow policy keeps the newest or the oldest; floor kill removes and stick holds at the floor', () => {
    const small = { ...spec, capacity: 20, floor: undefined };
    const newest = run(5, small), oldest = run(5, { ...small, overflow: 'drop-new' });
    expect(newest.n).toBe(20); expect(oldest.n).toBe(20); expect(newest.data[3]!).toBeLessThan(oldest.data[3]!);
    const stuck = run(5, { ...spec, floor: { y: 0, policy: 'stick' } });
    expect(Math.min(...stuck.data.filter((_, i) => i % 4 === 1))).toBeGreaterThanOrEqual(-1e-5);
    expect(run(5).n).toBeLessThanOrEqual(stuck.n);
  });
  it('refuses out-of-envelope input before allocating', () => {
    expect(emitterProblems(spec, track)).toEqual([]);
    expect(emitterProblems({ ...spec, rate: 1e9, capacity: 5000, label: '' }, track).length).toBeGreaterThan(2);
    expect(emitterProblems({ ...spec, capacity: 10, semanticDensity: true }, track).join()).toMatch(/semantic density/);
    expect(() => particleAdapter('w', [{ spec: { ...spec, speed: NaN }, track }])).toThrow(RangeError);
    expect(() => particleAdapter('w', [{ spec: { ...spec, capacity: 1200 }, track }, { spec: { ...spec, id: 'b' }, track }])).toThrow(/total capacity/);
    expect(() => run(-1)).toThrow(RangeError);
  });
  it('adapter pools bounded memory, exposes proxies, and yields nothing after dispose', () => {
    const a = particleAdapter('valve1', [{ spec, track }]); a.prepare(100);
    expect(a.bytes).toBe(200 * 16);
    expect(a.proxies(40)[0]).toMatchObject({ worldId: 'valve1:spray', opening: 1, floorY: 0 });
    expect(a.sample('spray', 40).buffer).toBe(a.sample('spray', 50).buffer);
    a.dispose(); expect(a.bytes).toBe(0); expect(() => a.sample('spray', 40)).toThrow(/disposed/);
  });
});

describe('I10 cached wave surface', () => {
  const o = { meshId: 'tank-water', width: 2, depth: 1, nx: 24, nz: 12, amplitude: 0.05, wavelength: 1, periodSec: 1, seconds: 2 };
  it('bakes a deterministic VDC1 cache that parses, is labelled approximate and refuses damage and bad input', () => {
    const bytes = bakeWaveSurfaceCache(o);
    expect(bakeWaveSurfaceCache(o)).toEqual(bytes);
    const c = parseDeformCache(bytes);
    expect(c.header.physical.approximate).toBe(true); expect(c.header.vertexCount).toBe(288); expect(c.header.frameCount).toBe(31);
    expect(() => parseDeformCache(bytes.slice(0, -4))).toThrow(RangeError);
    expect(() => bakeWaveSurfaceCache({ ...o, nx: 100, nz: 100 })).toThrow(RangeError);
    expect(() => bakeWaveSurfaceCache({ ...o, seconds: 60 })).toThrow(RangeError);
    expect(() => bakeWaveSurfaceCache({ ...o, amplitude: 9 })).toThrow(RangeError);
  });
});
