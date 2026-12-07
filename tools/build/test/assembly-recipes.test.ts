import { describe, expect, it } from 'vitest';
import { applyMoves, compile, isSolved, solvedCube, verifyScrambleInverse, vehicleModel, viewCamera, type GearPair } from '@vession/authoring';
import { ASSEMBLIES, assemblyRecord, expandAssembly, type AssemblyId } from '../src/foundation/assembly-recipes.js';
import { validateRecord } from '../src/foundation/knowledge.js';

const ids = Object.keys(ASSEMBLIES) as AssemblyId[];

describe('I05 assembly recipes', () => {
  it('expands every family into a lesson that compiles, with a valid draft record', () => {
    for (const id of ids) {
      const x = expandAssembly(id);
      const out = compile(JSON.stringify({
        schemaVersion: 1,
        metadata: { lessonId: id, revision: 1, title: id, locale: 'en-IN', classLevel: 9, subject: 'Physics', chapter: 'Machines', division: 'A', objectives: ['see it'], sourceRefs: ['original'], layout: 0 },
        main: ['s'], scenes: [{ id: 's', title: id, durationTicks: 40, view: [1280, 720], events: [viewCamera('CLOSE_UP', [0, 0, 0], 2), ...x.recipe.events] }],
        questions: [], simulations: [], narration: [], assets: [],
      }));
      expect(out.diagnostics.filter((d) => d.severity === 'error'), id).toEqual([]);
      const record = assemblyRecord(id, 'author', '2026-12-07T00:00:00Z');
      expect(validateRecord(record), id).toEqual([]);
      expect(record.reviewState).toBe('draft');
    }
  });

  it('refuses unknown or out-of-range parameters', () => {
    expect(() => expandAssembly('gear-pair', { params: { driverTeeth: 5 } })).toThrow(RangeError);
    expect(() => expandAssembly('gear-pair', { params: { driverTeeth: 12.5 } })).toThrow(RangeError);
    expect(() => expandAssembly('twisty-cube', { params: { colour: 1 } })).toThrow(RangeError);
  });

  it('matches independent gear, vehicle and cube calculations', () => {
    const g = expandAssembly('gear-pair').recipe as GearPair;
    expect(g.ratio).toBeCloseTo(-12 / 36, 12);
    expect(g.centreDistance).toBeCloseTo((0.01 * (12 + 36)) / 2, 12);

    // 1 m/s^2 for 2 s from rest: 2 m travelled, wheel angle = distance / radius.
    const end = vehicleModel({ wheelbase: 2.6, trackWidth: 1.5, wheelRadius: 0.32 }, { start: [0, 0], segments: [{ fromTick: 0, toTick: 20, accel: 1, steerDeg: 0 }] }).at(20);
    expect(end.distance).toBeCloseTo(2, 9);
    expect(end.rollDeg.rl).toBeCloseTo((2 / 0.32) * (180 / Math.PI), 6);

    expect(isSolved(applyMoves(solvedCube(), 'R R R R'))).toBe(true);
    expect(verifyScrambleInverse("R U F'").solved).toBe(true);
    expect(expandAssembly('twisty-cube', { nextMove: 'R' }).preconditions).toHaveLength(1);
  });
});
