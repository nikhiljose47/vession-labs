import { describe, expect, it } from 'vitest';
import { applyMoves, CUBE_FACES, cubeProblems, isSolved, solvedCube, verifyScrambleInverse } from '../src/cube3d.js';
import { stoppingDistance, vehicleModel } from '../src/vehicle3d.js';

describe('I05 vehicle and cube (ADR 0088)', () => {
  const spec = { wheelbase: 2.5, trackWidth: 1.5, wheelRadius: 0.3 };
  it('drives the closed-form distance, rolls the wheels to match and never reverses on braking', () => {
    // 2 m/s^2 for 2 s covers 4 m and reaches 4 m/s; 4 m/s^2 braking for 1 s covers 2 m more and stops
    const car = vehicleModel(spec, { start: [0, 0], segments: [{ fromTick: 0, toTick: 20, accel: 2, steerDeg: 0 }, { fromTick: 20, toTick: 30, accel: -4, steerDeg: 0 }] });
    const end = car.at(30);
    expect(end.distance).toBeCloseTo(6, 9);
    expect(end.speed).toBeCloseTo(0, 9);
    expect(end.rollDeg.rl).toBeCloseTo((6 / 0.3) * (180 / Math.PI), 6);
    expect(stoppingDistance(4, 4)).toBeCloseTo(2, 12);
    expect(() => vehicleModel(spec, { start: [0, 0], speed: 1, segments: [{ fromTick: 0, toTick: 20, accel: -4, steerDeg: 0 }] })).toThrow(/reverse/);
  });
  it('keeps cube turns legal: four quarter turns restore, and a scramble is undone by its inverse', () => {
    for (const face of CUBE_FACES) expect(isSolved(applyMoves(solvedCube(), [face, face, face, face]))).toBe(true);
    const scrambled = applyMoves(solvedCube(), "R U F' D2 L B");
    expect(isSolved(scrambled)).toBe(false);
    expect(cubeProblems(scrambled)).toEqual([]);
    expect(verifyScrambleInverse("R U F' D2 L B").solved).toBe(true);
    expect(isSolved(applyMoves(solvedCube(), "R U U' R'"))).toBe(true);
  });
});
