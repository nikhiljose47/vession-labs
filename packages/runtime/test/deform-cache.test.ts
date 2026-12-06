import { describe, expect, it } from 'vitest';
import { DeformSampler, encodeDeformCache, headerProblem, parseDeformCache, type DeformHeader } from '../src/deform/index.js';

// AM06 cached deformation (ADR 0080): VDC1 round trip, validation and deterministic sampling.
const header = (o: Partial<DeformHeader> = {}): DeformHeader => ({
  version: 1, meshId: 'test.tri', assetRevision: 'r1', vertexCount: 3, indexCount: 3, frameCount: 3, sampleRateHz: 10,
  units: 'm', coordinateSystem: 'object-local-y-up-right-handed', interpolation: 'linear', bounds: [-1, -1, -1, 2, 2, 3],
  params: { lift: [0, 2] }, appearance: { material: 'cloth' }, physical: { approximate: true, note: 'illustration' }, recipe: 'test', ...o,
});
// One triangle in the z = f plane at frame f (f = 0, 1, 2).
const positions = (): Float32Array => {
  const p = new Float32Array(3 * 3 * 3);
  for (let f = 0; f < 3; f++) p.set([0, 0, f, 1, 0, f, 0, 1, f], f * 9);
  return p;
};
const indices = (): Uint16Array => new Uint16Array([0, 1, 2]);

describe('VDC1 cached deformation format', () => {
  it('encodes and parses back the same header, topology and positions', () => {
    const bytes = encodeDeformCache(header(), indices(), positions());
    const c = parseDeformCache(bytes);
    expect(c.header).toEqual(header());
    expect([...c.indices]).toEqual([0, 1, 2]);
    expect([...c.positions]).toEqual([...positions()]);
  });
  it('refuses a truncated or extended buffer', () => {
    const bytes = encodeDeformCache(header(), indices(), positions());
    expect(() => parseDeformCache(bytes.subarray(0, bytes.length - 4))).toThrow(RangeError);
    const longer = new Uint8Array(bytes.length + 4); longer.set(bytes);
    expect(() => parseDeformCache(longer)).toThrow(RangeError);
  });
  it('refuses a wrong magic, an out-of-range index and a position outside the declared bounds', () => {
    const bytes = encodeDeformCache(header(), indices(), positions());
    const magic = bytes.slice(); magic[0] = 0x58;
    expect(() => parseDeformCache(magic)).toThrow(/VDC1/);
    expect(() => encodeDeformCache(header(), new Uint16Array([0, 1, 3]), positions())).toThrow(/out of range/);
    expect(() => encodeDeformCache(header({ bounds: [-1, -1, -1, 2, 2, 1] }), indices(), positions())).toThrow(/outside declared bounds/);
  });
  it('requires the physical approximation flag and bounded sizes in the header', () => {
    expect(headerProblem(header())).toBeUndefined();
    expect(headerProblem({ ...header(), physical: { approximate: false, note: 'x' } })).toMatch(/approximate/);
    expect(headerProblem(header({ vertexCount: 2001 }))).toMatch(/vertexCount/);
    expect(headerProblem(header({ sampleRateHz: 31 }))).toMatch(/sampleRateHz/);
    expect(headerProblem(header({ indexCount: 4 }))).toMatch(/multiple of 3/);
  });
});

describe('DeformSampler', () => {
  const sampler = (): DeformSampler => new DeformSampler(parseDeformCache(encodeDeformCache(header(), indices(), positions())));
  it('maps lesson ticks onto frames (10 Hz cache: one frame per tick) and interpolates linearly', () => {
    const s = sampler();
    expect(s.durationTicks).toBe(2);
    expect(s.sample(1).positions[2]).toBe(1);
    expect(s.sample(0.5).positions[2]).toBeCloseTo(0.5, 6);
    expect(s.sample(2).positions[8]).toBe(2);
  });
  it('computes unit normals (+z for this triangle)', () => {
    const n = sampler().sample(1).normals;
    for (let v = 0; v < 3; v++) expect([n[v * 3], n[v * 3 + 1], n[v * 3 + 2]]).toEqual([0, 0, 1]);
  });
  it('gives the same result for the same tick after seeking elsewhere (no running state)', () => {
    const s = sampler();
    const a = [...s.sample(1.3).positions];
    s.sample(2); s.sample(0);
    expect([...s.sample(1.3).positions]).toEqual(a);
  });
  it('never extrapolates and refuses use after dispose', () => {
    const s = sampler();
    expect(() => s.sample(2.1)).toThrow(RangeError);
    expect(() => s.sample(-0.1)).toThrow(RangeError);
    s.dispose();
    expect(s.released).toBe(true);
    expect(() => s.sample(0)).toThrow(/disposed/);
  });
});
