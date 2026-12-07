import { describe, expect, it } from 'vitest';
import { cubeRecipe, cubeTurnSchedule, isSolved, verifyScrambleInverse } from '../src/cube3d.js';

type Ev = { op: string; id: string; parent?: string | null; track?: string; tick: number; params: number[]; duration: number; transform?: number[] };

describe('AD07 multi-face cube turns (ADR 0118)', () => {
  it('nests one spin per turn so every cubie lands where the discrete state says, and the scramble is solved', () => {
    const { scrambled, solution } = verifyScrambleInverse("R U R' U'");
    const turns = cubeTurnSchedule(solution, scrambled, 15).map(({ move, tick, duration }) => ({ move, tick, duration }));
    const r = cubeRecipe({ id: 'c', size: 0.3, state: scrambled, turns });
    expect(isSolved(r.finalState!)).toBe(true);
    const events = r.events as unknown as Ev[];
    const object = new Map(events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => [e.id, e]));
    const spins = events.filter((e) => e.op === 'SPATIAL_TRACK');
    expect(new Set(spins.map((e) => e.id)).size).toBe(spins.length);
    for (const c of scrambled.cubies) {
      let p = object.get(`c_${c.id}`)!.transform!.slice(0, 3);
      for (let at = object.get(`c_${c.id}`)!.parent; at; at = object.get(at)!.parent) {
        const s = spins.find((e) => e.id === at);
        if (!s) continue;
        const axis = s.params.slice(0, 3).findIndex((v) => v !== 0), a = (s.params[3]! * 6 * s.duration) / 10 / 1000 * Math.PI / 180;
        const i = (axis + 1) % 3, j = (axis + 2) % 3, next = [...p];
        next[i] = Math.round(Math.cos(a) * p[i]! - Math.sin(a) * p[j]!);
        next[j] = Math.round(Math.sin(a) * p[i]! + Math.cos(a) * p[j]!);
        p = next;
      }
      expect(p.map((v) => Math.round(v / 100_000) + 0)).toEqual(r.finalState!.cubies.find((x) => x.id === c.id)!.pos.map((v) => v + 0));
    }
  });
});
