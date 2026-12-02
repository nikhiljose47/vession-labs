import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { Op } from '@vession/protocol';

const base = (extra: Record<string, unknown>, events: unknown[]): string => JSON.stringify({
  schemaVersion: 1, metadata: { lessonId: 'h-batch', revision: 1, title: 't', locale: 'en', classLevel: 9, subject: 'Mathematics', chapter: 'c', division: 'd', objectives: ['o'], sourceRefs: ['s'], layout: 0 },
  main: ['s'], ...extra, scenes: [{ id: 's', title: 'S', view: [600, 400], durationTicks: 20, events }],
});
const add = (extra: Record<string, unknown> = {}) => ({ tick: 0, op: 'ADD', id: 'a', kind: 'circle', geom: [300, 200, 80], style: { color: 'blue' }, ...extra });
const errors = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error');

describe('named layers (authoring only)', () => {
  it('resolve to the integer and need no capability', () => {
    const r = compile(base({ layers: { front: 5 } }, [add({ layer: 'front' })]));
    expect(errors(r)).toEqual([]);
    expect(r.lesson!.scenes[0]!.events.find((e) => e.fields[0] === 1 && e.fields.length > 3)!.fields[3]).toBe(5);
  });
  it('refuse an undeclared name, including a prototype key', () => {
    expect(errors(compile(base({ layers: { front: 5 } }, [add({ layer: 'nope' })]))).length).toBeGreaterThan(0);
    expect(errors(compile(base({}, [add({ layer: 'toString' })]))).length).toBeGreaterThan(0);
  });
});

describe('lineJoin and colour tween capabilities', () => {
  it('lineJoin needs vector3; a plain lesson does not', () => {
    const withJoin = compile(base({}, [add({ style: { color: 'blue', extended: { lineJoin: 1 } } })]));
    expect(errors(withJoin)).toEqual([]);
    expect(JSON.stringify(withJoin.lesson)).toContain('vector3');
    expect(JSON.stringify(compile(base({}, [add()])).lesson)).not.toContain('vector3');
  });
  it('refuses lineJoin 3', () => {
    expect(errors(compile(base({}, [add({ style: { color: 'blue', extended: { lineJoin: 3 } } })]))).length).toBeGreaterThan(0);
  });
  it.each([6, 7])('property %i declares tween2; a bad target is refused', (property) => {
    const ok = compile(base({}, [add(), { tick: 0, op: 'ANIMATE', id: 'a', property, to: 3, duration: 10, easing: 0 }]));
    expect(errors(ok)).toEqual([]);
    expect(JSON.stringify(ok.lesson)).toContain('tween2');
    const bad = compile(base({}, [add(), { tick: 0, op: 'ANIMATE', id: 'a', property, to: [0, 0, 300], duration: 10, easing: 0 }]));
    expect(errors(bad).length).toBeGreaterThan(0);
  });
});

describe('CAMERA_FOLLOW (capability camera2)', () => {
  const follow = (extra: Record<string, unknown> = {}) => ({ tick: 0, op: 'CAMERA_FOLLOW', region: 0, id: 'a', zoom: 2000, duration: 10, easing: 0, ...extra });
  it('compiles and declares camera2; a plain lesson does not', () => {
    const r = compile(base({}, [add(), follow()]));
    expect(errors(r)).toEqual([]);
    expect(JSON.stringify(r.lesson)).toContain('camera2');
    expect(JSON.stringify(compile(base({}, [add()])).lesson)).not.toContain('camera2');
  });
  it('refuses a missing object and a zoom outside 1000..8000', () => {
    expect(errors(compile(base({}, [add(), follow({ id: 'ghost' })]))).length).toBeGreaterThan(0);
    expect(errors(compile(base({}, [add(), follow({ zoom: 500 })]))).length).toBeGreaterThan(0);
  });
});

describe('scene transition (authoring only)', () => {
  const withTransition = (transition: unknown, events: unknown[]) => JSON.stringify({
    schemaVersion: 1, metadata: { lessonId: 'h-trans', revision: 1, title: 't', locale: 'en', classLevel: 9, subject: 'Mathematics', chapter: 'c', division: 'd', objectives: ['o'], sourceRefs: ['s'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'S', view: [600, 400], durationTicks: 100, transition, events }],
  });
  it('lowers to a REVEAL fade-in and an opacity ANIMATE fade-out, with no capability', () => {
    const r = compile(withTransition({ in: 20, out: 20 }, [add()]));
    expect(errors(r)).toEqual([]);
    const ops = r.lesson!.scenes[0]!.events.map((e) => e.opcode);
    expect(ops).toContain(Op.REVEAL);
    expect(ops).toContain(Op.ANIMATE);
    expect(JSON.stringify(r.lesson)).not.toContain('camera2');
  });
  it('adds nothing when no transition is declared, and skips an object deleted before the fade-out', () => {
    expect(compile(withTransition(undefined, [add()])).lesson!.scenes[0]!.events.map((e) => e.opcode)).not.toContain(Op.REVEAL);
    const gone = compile(withTransition({ out: 20 }, [add(), { tick: 10, op: 'DELETE', id: 'a' }]));
    expect(errors(gone)).toEqual([]);
    expect(gone.lesson!.scenes[0]!.events.map((e) => e.opcode)).not.toContain(Op.ANIMATE);
  });
});

describe('clipping a group (capability clip2)', () => {
  const win = { tick: 0, op: 'ADD', id: 'win', kind: 'rect', geom: [150, 100, 300, 200, 0] };
  const group = { tick: 0, op: 'ADD', id: 'g', kind: 'group', geom: [0, 0, 600, 400, 0, 600, 400] };
  const clipG = { tick: 1, op: 'PATCH_STYLE', id: 'g', style: { extended: { clipShape: 'win' } } };
  it('is accepted and declares clip2 (and vector3)', () => {
    const r = compile(base({}, [win, group, clipG]));
    expect(errors(r)).toEqual([]);
    expect(JSON.stringify(r.lesson)).toContain('clip2');
  });
  it('clipping an ordinary shape needs vector3 only, not clip2', () => {
    const r = compile(base({}, [win, add({ id: 'c' }), { tick: 1, op: 'PATCH_STYLE', id: 'c', style: { extended: { clipShape: 'win' } } }]));
    expect(errors(r)).toEqual([]);
    expect(JSON.stringify(r.lesson)).not.toContain('clip2');
  });
});
