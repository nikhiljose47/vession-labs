import { describe, expect, it } from 'vitest';
import { beltConveyor, beltDrive, composeMechanism, crankPress, motorGearbox } from '../src/machines3d.js';
import { sidePanel } from '../src/present2d.js';
import { beatTimeline, boundsOf, dipToWhite, focusOutline, frameBounds, smoothSpeed, splitLayout } from '../src/teach3d.js';
import { compile } from '../src/index.js';

const machine = (detail?: 'high') => composeMechanism({
  id: 'ws', driver: 'gb_motor',
  fragments: [
    motorGearbox({ prefix: 'gb', at: [0, 0.62, 0], ...(detail ? { detail } : {}) }),
    beltConveyor({ prefix: 'cv', head: [0.95, 0.62, 0], length: 2, ...(detail ? { detail } : {}) }),
    crankPress({ prefix: 'pr', at: [2.25, 1.2, 0], gantryDrop: 1.2, ...(detail ? { detail } : {}) }),
    beltDrive({ name: 'vb', from: 'gb_out', to: 'cv_roller', diameters: [0.16, 0.24], z: 0.3, ...(detail ? { detail, guard: true } : {}) }),
    beltDrive({ name: 'pb', from: 'cv_tail', to: 'pr_crank', diameters: [0.12, 0.12], z: 0.4, ...(detail ? { detail } : {}) }),
  ],
});

describe('C02 smooth speed', () => {
  it('ramps without a jump, holds the plateau and integrates the curve exactly at every step boundary', () => {
    const s = smoothSpeed([{ tick: 0, rpm: 0 }, { tick: 20, rpm: 30 }, { tick: 60, rpm: 30 }, { tick: 85, rpm: 5 }], 120);
    expect(s.stages.length).toBeLessThanOrEqual(32);
    for (let i = 1; i < s.stages.length; i++) expect(s.stages[i]!.fromTick).toBe(s.stages[i - 1]!.toTick); // no gaps: never a stop
    // Each step is no further than one step's change from its neighbour: the speed never snaps.
    for (let i = 1; i < s.stages.length; i++) expect(Math.abs(s.stages[i]!.rpm - s.stages[i - 1]!.rpm)).toBeLessThan(6);
    // Turns at a step boundary equal the integral of the ideal curve (rounded speeds aside).
    const ideal = (t: number): number => { let sum = 0; for (let k = 0; k < t * 100; k++) sum += s.rpmAt((k + 0.5) / 100) / 60 * 0.001; return sum; };
    for (const b of [20, 60, 85, 120]) expect(s.turnsAt(b)).toBeCloseTo(ideal(b), 3);
    expect(s.machineSeconds(120, 30)).toBeLessThan(12); // slow motion: less machine time than scene time
  });

  it('keeps within the stage limit by lengthening the steps, and refuses keys out of order', () => {
    const s = smoothSpeed([{ tick: 0, rpm: 0 }, { tick: 40, rpm: 30 }, { tick: 80, rpm: 3 }, { tick: 120, rpm: 30 }, { tick: 160, rpm: 0 }], 160, { maxStages: 20 });
    expect(s.stages.length).toBeLessThanOrEqual(20);
    expect(() => smoothSpeed([{ tick: 10, rpm: 0 }, { tick: 5, rpm: 3 }], 20)).toThrow(/order/);
  });
});

describe('C02 framing and layout', () => {
  const box = { min: [-1, 0, -0.5] as const, max: [1, 1, 0.5] as const };
  it('frames a box with the requested margin, keeps the viewing direction and centres a split region', () => {
    const full = frameBounds(box, { direction: [0, -0.3, -1], aspect: 16 / 9 });
    const dir = full.target.map((t, i) => t - full.eye[i]!);
    const n = Math.hypot(...dir);
    expect(dir[0]! / n).toBeCloseTo(0, 6);
    const left = frameBounds(box, { direction: [0, -0.3, -1], aspect: 16 / 9, region: { x: 0, y: 0, w: 0.5, h: 1 } });
    // The camera moved right of the object (target shifted to +x), so the object sits in the left half.
    expect(left.target[0]).toBeGreaterThan(0);
    expect(Math.hypot(...left.target.map((t, i) => t - left.eye[i]!))).toBeGreaterThan(n);
  });

  it('splits any board from its own size: side by side when landscape, panel on top when portrait', () => {
    expect(splitLayout([1280, 720]).panel).toEqual({ x: 640, y: 0, w: 640, h: 720 });
    expect(splitLayout([1920, 1080]).picture).toEqual({ x: 0, y: 0, w: 960, h: 1080 });
    const tall = splitLayout([720, 1280]);
    expect(tall.side).toBe('top');
    expect(tall.pictureRegion.y).toBeCloseTo(0.5, 6);
    const panel = sidePanel('p', 0, 'Try it', ['Motor at 60 rpm.'], { side: 'top', view: [720, 1280] });
    const lines = panel.events.filter((e) => e['kind'] === 'diagramText');
    for (const l of lines) expect((l['geom'] as number[])[1]).toBeLessThan(640);
  });
});

describe('C02 detail, outline, transitions and beats', () => {
  it('leaves the basic drawing untouched and adds detail only on request, inside the scene budgets', () => {
    const basic = machine(), high = machine('high');
    expect(basic.events.some((e) => String(e['id']).includes('_ribs'))).toBe(false);
    expect(high.events.some((e) => String(e['id']).includes('_ribs'))).toBe(true);
    expect(high.drawnTriangles).toBeLessThan(11_500);
    expect(high.events.filter((e) => e.op === 'SPATIAL_OBJECT').length).toBeLessThan(240);
    const b = boundsOf(high.events, high.parts['gb']!);
    expect(b.min[1]).toBeLessThan(0.05); // the pedestal reaches the floor
  });

  it('compiles a high-detail scene with an outline and dips, and lays beats end to end', () => {
    const high = machine('high');
    const run = high.run([{ fromTick: 0, toTick: 40, rpm: 20 }], { sceneTicks: 40 });
    const outline = focusOutline('focus', boundsOf(high.events, high.parts['gb']!), [{ tick: 5, duration: 20 }], 40);
    const events = [...high.events, ...run.events, ...outline.events, ...dipToWhite('in', 0, 6, [1280, 720], 'in')];
    const source = {
      schemaVersion: 1,
      metadata: { lessonId: 'c02-test', revision: 1, title: 'C02', locale: 'en-IN', classLevel: 11, subject: 'Test', chapter: 'Test', division: 'A', objectives: ['x'], sourceRefs: ['x'], layout: 0 },
      main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 40, view: [1280, 720], events: events.sort((p, q) => p.tick - q.tick) }],
      questions: [], assets: [], simulations: [], narration: [],
    };
    expect(() => compile(source)).not.toThrow();
    const silent = beatTimeline([{ id: 'a', mode: 'VISUAL', minSec: 2, narration: 'one two three four five six seven eight nine ten' }, { id: 'b', mode: 'THEORY', minSec: 3 }], { silent: true });
    expect(silent.map((x) => [x.fromTick, x.toTick, x.timing])).toEqual([[0, 20, 'picture'], [20, 50, 'picture']]);
    const voiced = beatTimeline([{ id: 'a', mode: 'VISUAL', minSec: 2, audioSec: 6 }]);
    expect(voiced[0]!.toTick).toBe(67);
    expect(voiced[0]!.timing).toBe('measured');
  });
});
