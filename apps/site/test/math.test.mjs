// M01: the computed mathematics recipes (math-plane, function-plot, circle-geometry) and the circle / polygon / arc / arrow scene objects.
// Every expected number below is worked by hand in the comment next to it. Fixtures only; no AI, no network.
import { describe, expect, it } from 'vitest';
import { checkScenePlan, planToLesson } from '../scenes.mjs';
import { EXPANDER_CAPABILITIES, expandPlan } from '../expand.mjs';
import { feasibleRegion, linear } from '../math.mjs';

const plan = (recipes, aspect = '16:9', seconds = 12) => ({ id: 'p', title: 't', revision: 1, mode: '2d', aspect, fps: 30, durationFrames: seconds * 30, audio: { mode: 'none' }, scenes: [{ id: 's1', start: 0, end: seconds * 30, objects: [], recipes }] });
const LP = { title: 'Minimise Z = -3x + 4y', xMax: 9, yMax: 7, constraints: [{ a: 1, b: 2, op: '<=', c: 8 }, { a: 3, b: 2, op: '<=', c: 12 }, { a: 1, b: 0, op: '>=', c: 0 }, { a: 0, b: 1, op: '>=', c: 0 }], objective: { a: -3, b: 4, goal: 'min' } };
const run = (recipeId, params, aspect) => expandPlan(plan([{ id: 'r', recipeId, params }], aspect));
const facts = (recipeId, params, aspect) => { const ex = run(recipeId, params, aspect); expect(ex.ok, JSON.stringify(ex.errors)).toBe(true); return ex.plan.recipeFacts['s1/r']; };

describe('the recipes are advertised to the AI instructions', () => {
  it('lists math-plane, function-plot and circle-geometry with parameters and an example', () => {
    const r = EXPANDER_CAPABILITIES().recipes;
    for (const id of ['math-plane', 'function-plot', 'circle-geometry']) { expect(r[id].params.length).toBeGreaterThan(2); expect(r[id].example.recipeId).toBe(id); }
  });
});

describe('math-plane: the graphical method, computed', () => {
  it('Minimise Z = -3x + 4y: corners (0,0) (4,0) (2,3) (0,4), minimum -12 at (4,0)', () => {
    const f = facts('math-plane', LP);
    // x+2y=8 and 3x+2y=12 meet where 2x = 4 -> x = 2, y = 3. 3x+2y=12 meets y=0 at x=4; x+2y=8 meets x=0 at y=4.
    const key = (k) => `${k.x},${k.y}`;
    expect(f.corners.map(key).sort()).toEqual(['0,0', '0,4', '2,3', '4,0']);
    const z = Object.fromEntries(f.corners.map((k) => [key(k), k.z]));
    expect(z).toEqual({ '0,0': 0, '4,0': -12, '2,3': 6, '0,4': 16 }); // -3(4)+4(0) = -12, -3(2)+4(3) = 6, -3(0)+4(4) = 16
    expect(f.optimum).toEqual({ goal: 'min', z: -12, at: [[4, 0]] });
    expect(f.area).toBe(10); // shoelace of (0,0) (4,0) (2,3) (0,4): 20 / 2
    expect(f.objective.text).toBe('Z = -3x + 4y');
  });
  it('a maximise goal picks the other end: the maximum is 16 at (0, 4)', () => {
    expect(facts('math-plane', { ...LP, objective: { a: -3, b: 4, goal: 'max' } }).optimum).toEqual({ goal: 'max', z: 16, at: [[0, 4]] });
  });
  it('a tie along an edge reports both corners', () => {
    // Z = x + 2y is constant (8) along x + 2y = 8, from (2,3) to (0,4): both are maxima
    const o = facts('math-plane', { ...LP, objective: { a: 1, b: 2, goal: 'max' } }).optimum;
    expect(o.z).toBe(8); expect(o.at.map((p) => p.join(',')).sort()).toEqual(['0,4', '2,3']);
  });
  it('a stated answer is compared with the computed one and refused when it differs', () => {
    expect(run('math-plane', { ...LP, claim: { z: -12, x: 4, y: 0 } }).ok).toBe(true);
    const bad = run('math-plane', { ...LP, claim: { z: -6, x: 2, y: 3 } });
    expect(bad.ok).toBe(false); expect(JSON.stringify(bad.errors)).toContain('computed optimum Z = -12');
  });
  it('refuses empty, unbounded and off-window problems in plain words', () => {
    const noPoint = run('math-plane', { ...LP, constraints: [{ a: 1, b: 0, op: '>=', c: 5 }, { a: 1, b: 0, op: '<=', c: 2 }, { a: 0, b: 1, op: '>=', c: 0 }] });
    expect(noPoint.ok).toBe(false); expect(JSON.stringify(noPoint.errors)).toContain('no point in common');
    const open = run('math-plane', { ...LP, constraints: [{ a: 1, b: 0, op: '>=', c: 0 }, { a: 0, b: 1, op: '>=', c: 0 }] });
    expect(open.ok).toBe(false); expect(JSON.stringify(open.errors)).toContain('not bounded');
    const small = run('math-plane', { ...LP, xMax: 3 });
    expect(small.ok).toBe(false); expect(JSON.stringify(small.errors)).toContain('Enlarge');
  });
  it('feasibleRegion and linear() are exact for the worked numbers', () => {
    expect(feasibleRegion(LP.constraints).vertices.length).toBe(4);
    expect(linear(-3, 4)).toBe('-3x + 4y'); expect(linear(1, 2)).toBe('x + 2y'); expect(linear(3, -1)).toBe('3x - y');
  });
  it('every stage lowers to a valid lesson, the canvas stays put, and earlier steps are on screen without being re-revealed', () => {
    const counts = [];
    for (const stage of ['axes', 'lines', 'region', 'corners', 'values', 'optimum', 'full']) {
      const p = plan([{ id: 'r', recipeId: 'math-plane', params: { ...LP, stage } }]);
      const res = checkScenePlan(p); expect(res.ok, `${stage}: ${JSON.stringify(res.errors)}`).toBe(true);
      const lesson = planToLesson(p); expect(lesson.schemaVersion).toBe(1);
      const ex = expandPlan(p).plan.scenes[0]; counts.push(ex.objects.length);
      const hidden = new Set(ex.tracks.filter((t) => t.property === 'visible').map((t) => t.target));
      if (stage === 'optimum') expect(hidden.has('r-reg')).toBe(false); // the shaded region was drawn on an earlier step
      if (stage === 'optimum') expect(hidden.has('r-best')).toBe(true); // the conclusion is the one new thing
    }
    expect(counts.slice(0, 6)).toEqual([...counts.slice(0, 6)].sort((a, b) => a - b)); // each step keeps everything before it and adds more
    expect(counts[5]).toBe(counts[6]);
  });
  it('works on a tall canvas too', () => { expect(checkScenePlan(plan([{ id: 'r', recipeId: 'math-plane', params: LP }], '9:16')).ok).toBe(true); });
});

describe('function-plot', () => {
  it('y = x^2 - 2x - 3 meets y = x + 1 at x = -1 and x = 4', () => {
    // x^2 - 2x - 3 = x + 1 -> x^2 - 3x - 4 = 0 -> (x - 4)(x + 1) = 0 ; y = x + 1 gives 0 and 5
    const f = facts('function-plot', { xMin: -3, xMax: 5, yMin: -5, yMax: 10, functions: [{ kind: 'quadratic', a: 1, b: -2, c: -3 }, { kind: 'linear', m: 1, k: 1 }] });
    expect(f.intersections).toEqual([[-1, 0], [4, 5]]);
    expect(f.functions[0].roots).toEqual([-1, 3]); expect(f.functions[0].vertex).toEqual([1, -4]); expect(f.functions[0].yIntercept).toBe(-3);
    expect(f.functions[1].roots).toEqual([-1]);
  });
  it('two parallel lines never meet; a quadratic with no real roots says so', () => {
    expect(facts('function-plot', { xMin: -2, xMax: 2, yMin: -2, yMax: 8, functions: [{ kind: 'linear', m: 1, k: 0 }, { kind: 'linear', m: 1, k: 3 }] }).intersections).toEqual([]);
    expect(facts('function-plot', { xMin: -3, xMax: 3, yMin: -1, yMax: 12, functions: [{ kind: 'quadratic', a: 1, b: 0, c: 2 }] }).functions[0].roots).toEqual([]);
  });
  it('lowers every stage', () => { for (const stage of ['axes', 'curves', 'points', 'facts', 'full']) expect(checkScenePlan(plan([{ id: 'r', recipeId: 'function-plot', params: { xMin: -3, xMax: 5, yMin: -5, yMax: 10, stage, functions: [{ kind: 'quadratic', a: 1, b: -2, c: -3 }] } }])).ok, stage).toBe(true); });
});

describe('circle-geometry', () => {
  it('radius 5, chord 8: the centre is 3 from the chord, angle AOB is about 106.26 degrees', () => {
    const f = facts('circle-geometry', { radius: 5, chord: 8, unit: 'cm' });
    expect(f.distanceFromCentre).toBe(3); // sqrt(25 - 16)
    expect(f.angleAOBDegrees).toBeCloseTo(106.2602, 3); // 2 asin(4/5)
    expect(f.check).toBe('r² = 25 = OM² + AM² = 9 + 16');
  });
  it('refuses a chord as long as the diameter', () => { expect(run('circle-geometry', { radius: 5, chord: 10 }).ok).toBe(false); });
  it('lowers every stage through the scene check into circle, arc and polygon objects', () => {
    for (const stage of ['circle', 'chord', 'perpendicular', 'triangle', 'result', 'full']) {
      const p = plan([{ id: 'r', recipeId: 'circle-geometry', params: { radius: 5, chord: 8, stage } }]); expect(checkScenePlan(p).ok, stage).toBe(true);
      const kinds = new Set(planToLesson(p).scenes[0].events.filter((e) => e.op === 'ADD').map((e) => e.kind));
      expect(kinds.has('circle')).toBe(true); if (stage === 'full') { expect(kinds.has('arc')).toBe(true); expect(kinds.has('polygon')).toBe(true); }
    }
  });
});

describe('circle, polygon, arc and arrow are plain scene objects too (dynamically built diagrams)', () => {
  const objects = [{ id: 'c1', type: 'circle', x: 0.3, y: 0.5, r: 0.25, color: '#2471A3', strokeWidth: 4 }, { id: 'pg', type: 'polygon', points: [[0.6, 0.3], [0.9, 0.3], [0.75, 0.7]], fill: '#7DCEA0', opacity: 0.5, color: '#1E8449' },
    { id: 'ac', type: 'arc', x: 0.3, y: 0.5, r: 0.1, start: 0, sweep: 90, sector: true, fill: '#F9E79F' }, { id: 'ar', type: 'arrow', points: [[0.1, 0.9], [0.4, 0.9]], color: '#C0392B' }, { id: 'ds', type: 'line', points: [[0.1, 0.1], [0.9, 0.1]], dash: true }];
  const p = { id: 'p', title: 't', revision: 1, mode: '2d', aspect: '16:9', fps: 30, durationFrames: 60, audio: { mode: 'none' }, scenes: [{ id: 's1', start: 0, end: 60, objects, tracks: [{ target: 'pg', property: 'visible', interpolation: 'hold', keys: [{ frame: 0, value: false }, { frame: 30, value: true }] }] }] };
  it('are accepted and lowered to the native kinds', () => {
    expect(checkScenePlan(p).ok).toBe(true);
    const adds = planToLesson(p).scenes[0].events.filter((e) => e.op === 'ADD' && e.id !== 'bg'); expect(adds.map((e) => e.kind)).toEqual(['circle', 'polygon', 'arc', 'arrow', 'line']);
    expect(adds[0].geom).toEqual([384, 360, 180]); // 0.3 x 1280, 0.5 x 720, 0.25 x 720
    expect(adds[2].geom).toEqual([384, 360, 72, 0, 900, true]); // sweep 90 degrees is 900 tenths
    expect(adds[4].style.dash).toEqual([10, 8]);
  });
  it('refuses unknown fields, a zero sweep, an arrow with three points and a rotating polygon', () => {
    const bad = (o, tracks = []) => checkScenePlan({ ...p, scenes: [{ ...p.scenes[0], objects: [o], tracks }] });
    expect(bad({ id: 'a', type: 'circle', x: 0.5, y: 0.5, r: 0.1, glow: 1 }).ok).toBe(false);
    expect(bad({ id: 'a', type: 'arc', x: 0.5, y: 0.5, r: 0.1, start: 0, sweep: 0 }).ok).toBe(false);
    expect(bad({ id: 'a', type: 'arrow', points: [[0, 0], [1, 1], [0.5, 0.5]] }).ok).toBe(false);
    expect(bad({ id: 'a', type: 'polygon', points: [[0.1, 0.1], [0.9, 0.1], [0.5, 0.9]] }, [{ target: 'a', property: 'rotation', interpolation: 'linear', keys: [{ frame: 0, value: 0 }, { frame: 30, value: 90 }] }]).ok).toBe(false);
  });
});
