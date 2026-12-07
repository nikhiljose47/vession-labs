import { describe, expect, it } from 'vitest';
import { LiveClothRegistry, parseClothSpec } from '../src/cloth/index.js';

// ADR 0090: the cloth spec is untrusted data, playback is a function of the tick, and student input is transient.
const spec = (over: Record<string, unknown> = {}) => new TextEncoder().encode(JSON.stringify({
  format: 'vession.cloth1', version: 1, meshId: 'cloth.test', width: 1, depth: 1, origin: [0, 1.2, 0], material: 'cotton', thickness: 0.01,
  pins: [{ id: 'l', u: 0, v: 0 }, { id: 'r', u: 1, v: 0 }],
  colliders: [{ id: 'floor', kind: 'plane', point: [0, 0, 0], normal: [0, 1, 0] }],
  durationTicks: 40, tracks: [{ key: 'pin.r.on', mode: 'hold', keys: [[20, 0]] }],
  interactive: [{ key: 'pin.l.on', min: 0, max: 1 }], ...over,
}));
const bound = () => { const r = new LiveClothRegistry('low-mobile'); r.bind(1, parseClothSpec(spec())); return r; };
const at = (r: LiveClothRegistry, tick: number) => Array.from(r.sample(1, tick)!.positions);

describe('live cloth', () => {
  it('refuses unknown fields, unknown inputs and a non-JSON spec', () => {
    expect(() => parseClothSpec(spec({ script: 'x' }))).toThrow(/unknown field/);
    expect(() => parseClothSpec(spec({ interactive: [{ key: 'gravity', min: 0, max: 1 }] }))).toThrow(/not a pin or movable collider/);
    expect(() => parseClothSpec(new Uint8Array([0xff, 0xfe]))).toThrow(RangeError);
  });

  it('allows a recorded fallback only where a recording is an honest stand-in', () => {
    const fallback = 'a'.repeat(64);
    expect(parseClothSpec(spec({ interactive: [], fallback })).fallback).toBe(fallback);
    expect(() => parseClothSpec(spec({ fallback }))).toThrow(/recorded fallback/);
    expect(() => parseClothSpec(spec({ interactive: [], fallback: 'nope' }))).toThrow(/SHA-256/);
  });

  it('reaches the same vertices by seeking as by playing', () => {
    const straight = bound(), seeked = bound();
    for (const t of [0, 10, 20]) at(straight, t);
    for (const t of [35, 5, 40]) at(seeked, t);
    expect(at(seeked, 30)).toEqual(at(straight, 30));
    expect(at(straight, 30)).not.toEqual(at(straight, 0));
  });

  it('accepts only listed input in range, and discards it on a backward seek', () => {
    const reference = bound(), r = bound();
    expect(r.setInput(1, 'pin.r.on', 0)).toMatchObject({ ok: false });
    expect(r.setInput(1, 'pin.l.on', 2)).toMatchObject({ ok: false });
    at(r, 5);
    expect(r.setInput(1, 'pin.l.on', 0)).toEqual({ ok: true });
    expect(at(r, 15)).not.toEqual(at(reference, 15));
    expect(at(r, 10)).toEqual(at(reference, 10));
    expect(at(r, 15)).toEqual(at(reference, 15));
  });

  it('enforces the profile limit on active cloths and releases everything on dispose', () => {
    const r = bound();
    expect(() => r.bind(2, parseClothSpec(spec()))).toThrow(/active cloth/);
    r.dispose();
    expect(r.sample(1, 5)).toBeNull();
  });
});
