import { describe, expect, it } from 'vitest';
import { CUBE_MOVES, applyMove, applyMoves, assertTurnsDoNotOverlap, assertVariantCompatible, cubeProblems, cubeRecipe, cubeTurnSchedule, isSolved, solvedCube } from '../src/index.js';

describe('AM02/AM03 cube family (authoring-only, no wire change)', () => {
  it('solved cube: 26 cubies, 54 stickers, valid', () => {
    const s = solvedCube();
    expect(s.cubies).toHaveLength(26); expect(s.cubies.flatMap((c) => c.stickers)).toHaveLength(54);
    expect(cubeProblems(s)).toEqual([]); expect(isSolved(s)).toBe(true);
  });
  it.each(CUBE_MOVES.filter((m) => !m.includes("'") && !m.includes('2')))('%s four times is the identity, and the move and its inverse cancel', (m) => {
    expect(isSolved(applyMoves(solvedCube(), [m, m, m, m]))).toBe(true);
    expect(isSolved(applyMoves(solvedCube(), [m, `${m}'`]))).toBe(true);
    expect(isSolved(applyMove(solvedCube(), m))).toBe(false);
    expect(cubeProblems(applyMove(solvedCube(), m))).toEqual([]);
  });
  it('the classic six-move trigger has order 6 on a solved cube', () => {
    let s = solvedCube(); for (let i = 0; i < 6; i++) s = applyMoves(s, ['R', 'U', "R'", "U'"]);
    expect(isSolved(s)).toBe(true);
    expect(isSolved(applyMoves(solvedCube(), ['R', 'U', "R'", "U'"]))).toBe(false);
  });
  it('turn schedules are back to back and cannot overlap; a hand-made overlap is refused', () => {
    const t = cubeTurnSchedule('R U', solvedCube(), 20, 5);
    expect(t.map((x) => [x.move, x.tick, x.duration])).toEqual([['R', 5, 20], ['U', 25, 20]]);
    expect(() => assertTurnsDoNotOverlap(t)).not.toThrow();
    expect(() => assertTurnsDoNotOverlap([{ move: 'R', tick: 0, duration: 20 }, { move: 'U', tick: 10, duration: 20 }])).toThrow(/overlap/);
  });
  it('schematic and rich variants are interchangeable: same ids and anchors', () => {
    const a = cubeRecipe({ id: 'c', size: 0.3, variant: 'schematic' }), b = cubeRecipe({ id: 'c', size: 0.3, variant: 'rich' });
    expect(() => assertVariantCompatible(a, b)).not.toThrow();
    expect(a.semantics.cubies).toHaveLength(26); expect(a.semantics.stickers).toHaveLength(54);
  });
  it('a turn animates exactly the layer that moves and ends in the exact discrete state', () => {
    const r = cubeRecipe({ id: 'c', size: 0.3, turn: { move: 'U', tick: 5, duration: 30 } });
    expect(r.turned!.layer).toHaveLength(9); expect(r.turned!.angleDeg).toBe(-90 * 1);
    expect(r.turned!.state.cubies.map((c) => c.pos.join())).toEqual(applyMove(solvedCube(), 'U').cubies.map((c) => c.pos.join()));
    expect(() => cubeRecipe({ id: 'c', turn: { move: 'U', tick: 0, duration: 7 } })).toThrow(/exact SPIN/);
    expect(() => cubeRecipe({ id: 'c', turn: { move: 'Q', tick: 0, duration: 30 } })).toThrow(/unknown move/);
  });
  it('refuses an invalid size', () => { expect(() => cubeRecipe({ size: 9 })).toThrow(RangeError); });
});
