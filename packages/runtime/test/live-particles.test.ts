import { SpatialGenerator } from '@vession/protocol';
import { describe, expect, it } from 'vitest';
import { LiveParticleRegistry } from '../src/particles/registry.js';
import { parseParticlesSpec } from '../src/particles/spec.js';
import { planRuntime } from '../src/selective.js';
import type { SpatialObjectState, SpatialState } from '../src/state.js';

const bytes = (v: object): Uint8Array => new TextEncoder().encode(JSON.stringify({ format: 'vession.particles1', ...v }));
const emitter = { id: 'jet', effect: 'spray', seed: 4 };
const object = (id: number, parent: number, order: number, x: number, over: Partial<SpatialObjectState> = {}): [number, SpatialObjectState] =>
  [id, { id, parent, order, generator: 1, generatorVersion: 1, params: [], position: [x, 0, 0], rotationTenths: [0, 0, 0], scale: [1000, 1000, 1000], visible: true, ...over }];
// a body at x = 5 m carrying a part at 1 m carrying the anchor
const scene = (): SpatialState => ({ camera: null, tracks: [], labels: [], objects: new Map([
  object(1, 0, 0, 5_000_000), object(2, 1, 1, 1_000_000), object(3, 2, 2, 0, { generator: SpatialGenerator.MODEL, generatorVersion: 4, params: [1, 2000, 4] }),
]) });
const live = (spec: object): LiveParticleRegistry => {
  const r = new LiveParticleRegistry();
  r.bind(1, parseParticlesSpec(bytes(spec)));
  return r;
};
const at = (r: LiveParticleRegistry, tick: number) => { r.setScene(scene(), 1, tick); return r.groupsAt(tick); };

describe('ADR 0102 live particles', () => {
  it('refuses unknown fields, out-of-range values and a recording behind an interactive emitter', () => {
    expect(() => parseParticlesSpec(bytes({ emitters: [{ ...emitter, script: 'x' }] }))).toThrow(/unknown field/);
    expect(() => parseParticlesSpec(bytes({ emitters: [{ ...emitter, rate: 1e9 }] }))).toThrow(/rate/);
    expect(() => parseParticlesSpec(bytes({ emitters: [{ ...emitter, interactive: true }], fallback: 'a'.repeat(64) }))).toThrow(/recorded fallback/);
  });
  it('emits from the composed parent chain and repeats exactly after seeking', () => {
    const r = live({ emitters: [emitter] });
    const first = at(r, 20);
    expect(first[0]!.particles.length).toBeGreaterThan(0);
    expect(Math.min(...first[0]!.particles.map((p) => p.position[0]))).toBeGreaterThan(5);
    at(r, 45);
    expect(at(r, 20)).toEqual(first);
  });
  it('takes input only from interactive emitters, discards it on a backward seek and draws nothing after dispose', () => {
    const r = live({ emitters: [{ ...emitter, interactive: true }] });
    at(r, 20);
    expect(r.setInput(1, 'other', 0).ok).toBe(false);
    expect(r.setInput(1, 'jet', 0).ok).toBe(true);
    expect(at(r, 40)).toEqual([]);
    at(r, 10);
    expect(at(r, 40).length).toBe(1);
    r.dispose();
    expect(r.groupsAt(40)).toEqual([]);
  });
  it('is not part of a plan unless the lesson declares it', () => {
    const empty = { metadata: { durationTicks: 0 }, scenes: [], simulations: [], questions: [], narration: [], assets: [] as { id: number; kind: number }[] };
    expect(planRuntime(empty as never).modules).not.toContain('particles');
    expect(planRuntime({ ...empty, assets: [{ id: 1, kind: 7 }] } as never).modules).toContain('particles');
  });
});
