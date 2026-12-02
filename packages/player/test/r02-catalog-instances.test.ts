// @vitest-environment jsdom
/**
 * R02: one catalog entry used twice (different scale and position), compiled through the real
 * authoring path and played in the real player. Checks reuse, independent component rotation, and
 * that the entry's named ports land where the drawn parts are. jsdom draws nothing, so shape and
 * proportion are NOT checked here; that needs a human or browser capture (R02 report).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile } from '@vession/authoring';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- authoring-time .mjs helper, no type declarations
import { instantiate } from '../../../lessons/catalog/instantiate.mjs';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

const entry = JSON.parse(readFileSync(resolve(process.cwd(), 'lessons/catalog/car-side/entry.json'), 'utf8'));
type Part = { id: string; kind: string; geom: unknown; layer: number; style: Record<string, unknown>; region?: string };
type Inst = { parts: Part[]; ports: Record<string, [number, number]> };

const A: Inst = instantiate(entry, { prefix: 'a-', scale: 1, ox: 50, oy: 100 });
const B: Inst = instantiate(entry, { prefix: 'b-', scale: 0.5, ox: 550, oy: 300 });
const add = (p: Part) => ({ tick: 0, op: 'ADD', id: p.id, kind: p.kind, geom: p.geom, layer: p.layer, style: p.style }); // the schema has no `region`
const source = JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'r02-instances', revision: 1, title: 'Two cars', locale: 'en-IN', classLevel: 9, subject: 'Physics',
    chapter: 'Motion', division: 'A', objectives: ['reuse'], sourceRefs: ['catalog car-side'], layout: 0 },
  main: ['s'],
  scenes: [{ id: 's', durationTicks: 100, title: 'Two cars', view: [1000, 750], events: [
    ...A.parts.map(add), ...B.parts.map(add),
    // Only car A's front spokes turn: 5730 tenths of a degree (10 rad) over 5 s.
    { tick: 0, op: 'ANIMATE', id: 'a-wheel-front-spokes', property: 2, to: 5730, duration: 50, easing: 0 },
  ] }],
  questions: [], assets: [], simulations: [], narration: [],
});

describe('R02 catalog reuse (car-side x2)', () => {
  it('compiles with no errors from one entry used twice, with distinct ids', () => {
    const result = compile(source);
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const ids = [...A.parts, ...B.parts].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(A.parts.length).toBe(B.parts.length);
  });

  it('draws both instances; only the animated component of one instance turns', async () => {
    const lesson = compile(source).lesson!;
    const host = document.createElement('div');
    document.body.append(host);
    player = mountPlayer(host, lesson);
    await player.seek(5);
    const dom = (slug: string) => {
      const index = [...A.parts, ...B.parts].findIndex((p) => p.id === slug) + 1; // object ids follow ADD order
      return host.querySelector(`[data-object-id="${index}"]`);
    };
    const turned = (slug: string) => /rotate/.test(dom(slug)?.getAttribute('transform') ?? '') || /rotate/.test(dom(slug)?.parentElement?.getAttribute('transform') ?? '');
    expect(dom('a-body')).not.toBeNull();
    expect(dom('b-body')).not.toBeNull();
    expect(turned('a-wheel-front-spokes')).toBe(true);
    expect(turned('a-wheel-rear-spokes')).toBe(false);
    expect(turned('b-wheel-front-spokes')).toBe(false);
  });

  it('places each instance\'s hub on the entry\'s named port, at both scales', () => {
    for (const inst of [A, B]) {
      const prefix = inst === A ? 'a-' : 'b-';
      const hub = inst.parts.find((p) => p.id === `${prefix}wheel-front-hub`)!;
      const [cx, cy] = hub.geom as number[];
      expect(Math.abs(cx! - inst.ports.frontWheelCenter![0])).toBeLessThanOrEqual(1);
      expect(Math.abs(cy! - inst.ports.frontWheelCenter![1])).toBeLessThanOrEqual(1);
    }
    // Scaling is uniform: the wheel-to-wheel distance halves with the scale (no distortion).
    const dx = (i: Inst) => i.ports.frontWheelCenter![0] - i.ports.rearWheelCenter![0];
    expect(dx(B) / dx(A)).toBeCloseTo(0.5, 1);
  });
});
