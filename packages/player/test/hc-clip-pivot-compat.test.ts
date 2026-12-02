// @vitest-environment jsdom
/**
 * H-C: clip shape lifetime / transforms / precedence / seek, pivot rotation and anchors, and
 * old-lesson compatibility. jsdom paints and hit-tests nothing, so these check the structure handed
 * to the browser and the validator's verdicts; the pixels were checked separately in a real browser.
 */
import { decodeCbor, encodeCbor, styleFromWire, styleToWire, checkCompatibility, PROTOCOL_SUPPORT, type CborValue } from '@vession/protocol';
import { compile } from '@vession/authoring';
import { afterEach, describe, expect, it } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

type Ev = Record<string, unknown>;
const lessonSource = (events: Ev[]) => JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'hc-clip', revision: 1, title: 'Clip', locale: 'en-IN', classLevel: 9, subject: 'Mathematics',
    chapter: 'Clip', division: 'A', objectives: ['clip'], sourceRefs: ['test'], layout: 0 },
  main: ['s'],
  scenes: [{ id: 's', durationTicks: 100, title: 'Clip', view: [1000, 750], events }],
  questions: [], assets: [], simulations: [], narration: [],
});
const errors = (events: Ev[]) => compile(lessonSource(events)).diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join(' | ');

const win = (extra: Ev = {}): Ev => ({ tick: 0, op: 'ADD', id: 'win', kind: 'circle', geom: [500, 300, 100], ...extra });
const panel = (extra: Ev = {}): Ev => ({ tick: 0, op: 'ADD', id: 'panel', kind: 'rect', geom: [300, 250, 400, 100, 0], style: { fill: 'red' }, ...extra });
const clip = (tick = 0, id = 'panel', shape = 'win'): Ev => ({ tick, op: 'PATCH_STYLE', id, style: { extended: { clipShape: shape } } });
const unclip = (tick: number): Ev => ({ tick, op: 'PATCH_STYLE', id: 'panel', style: { extended: { maskOpacity: 1000 } } });
const group = (id = 'g'): Ev => ({ tick: 0, op: 'ADD', id, kind: 'group', geom: [0, 0, 1000, 750, 0, 1000, 750] });

const mount = (events: Ev[]) => {
  const host = document.createElement('div');
  document.body.append(host);
  player = mountPlayer(host, compile(lessonSource(events)).lesson!);
  return host;
};
const objectEl = (host: Element, id: number) => host.querySelector(`[data-object-id="${id}"]`)!;
/** The panel is the second ADD, so object id 2. */
const clipWrapper = (host: Element, id = 2) => objectEl(host, id).closest('[clip-path]');
const clipShapeOf = (host: Element, wrapper: Element | null) => {
  const ref = /url\(#([^)]+)\)/.exec(wrapper?.getAttribute('clip-path') ?? '')?.[1];
  return ref ? host.querySelector(`[id="${ref}"]`)?.firstElementChild ?? null : null;
};

describe('H-C clip shape: validator lifetime rules', () => {
  it('refuses to clip a group (the style would be dead) and a clip shape that is already in use as one', () => {
    expect(errors([win(), group(), clip(0, 'g')])).toMatch(/group cannot be clipped/);
    // win clips panel; making win itself clipped later would nest.
    expect(errors([win(), panel(), { tick: 0, op: 'ADD', id: 'other', kind: 'circle', geom: [0, 0, 9] }, clip(), clip(0, 'win', 'other')]))
      .toMatch(/already used as a clip shape/);
  });

  it('refuses a REPARENT that would separate a clip from its shape, either way round', () => {
    const base = [group(), win(), panel(), clip()];
    expect(errors([...base, { tick: 1, op: 'REPARENT', id: 'panel', parent: 'g', layer: 0 }])).toMatch(/clipped by object.*clear clipShape/);
    expect(errors([...base, { tick: 1, op: 'REPARENT', id: 'win', parent: 'g', layer: 0 }])).toMatch(/clip shape of object.*clear that clipShape/);
  });

  it('allows the move once the clip is cleared, and clipping again under the new parent', () => {
    const events: Ev[] = [group(), win(), panel(), clip(), unclip(1),
      { tick: 2, op: 'REPARENT', id: 'panel', parent: 'g', layer: 0 }, { tick: 2, op: 'REPARENT', id: 'win', parent: 'g', layer: 0 }, clip(3)];
    expect(errors(events)).toBe('');
  });

  it('refuses to DELETE a shape a surviving object still uses, but accepts owner-first and CLEAR', () => {
    expect(errors([win(), panel(), clip(), { tick: 1, op: 'DELETE', id: 'win' }])).toMatch(/is the clip shape of object 2/);
    expect(errors([win(), panel(), clip(), { tick: 1, op: 'DELETE', id: 'panel' }, { tick: 2, op: 'DELETE', id: 'win' }])).toBe('');
    expect(errors([win(), panel(), clip(), { tick: 1, op: 'CLEAR', scope: 0 }])).toBe('');
    // a deleted id is never reusable, so a stale reference cannot come back to life
    expect(errors([win(), panel(), clip(), { tick: 1, op: 'DELETE', id: 'panel' }, { tick: 2, op: 'DELETE', id: 'win' }, win({ tick: 3 })])).not.toBe('');
  });

  it('keeps the reverse index honest: after unclipping, the shape can be deleted freely', () => {
    expect(errors([win(), panel(), clip(), unclip(1), { tick: 2, op: 'DELETE', id: 'win' }])).toBe('');
  });
});

describe('H-C clip shape: the real player', () => {
  it('keeps the window fixed while the clipped object moves (clip lives outside the motion transform)', async () => {
    const host = mount([win(), panel(), clip(), { tick: 0, op: 'ANIMATE', id: 'panel', property: 1, to: [300, 0], duration: 50, easing: 0 }]);
    await player!.seek(0.1);
    const start = clipShapeOf(host, clipWrapper(host))?.getAttribute('cx');
    await player!.seek(5);
    const el = objectEl(host, 2);
    const motion = el.parentElement!; // motion:<id> wrapper carries the translation
    expect(motion.getAttribute('transform')).toMatch(/matrix\(1 0 0 1 300 0\)/);
    expect(motion.hasAttribute('clip-path')).toBe(false);
    expect(motion.parentElement!.getAttribute('clip-path')).toMatch(/^url\(#.*vession-clip-2\)$/); // wrapper is OUTSIDE the motion
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('cx')).toBe(start); // window did not travel
    expect(start).toBe('500');
  });

  it('moves the window when the shape itself is animated (shape motion is composed, not dropped)', async () => {
    const host = mount([win(), panel(), clip(), { tick: 0, op: 'ANIMATE', id: 'win', property: 1, to: [100, 40], duration: 50, easing: 0 }]);
    await player!.seek(5);
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('transform')).toMatch(/matrix\(1 0 0 1 100 40\)/);
    await player!.seek(0.1);
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('transform') ?? '').not.toMatch(/100 40/);
  });

  it('composes shape rotation about an authored pivot into the window', async () => {
    const host = mount([win(), panel(), clip(), { tick: 0, op: 'PATCH_STYLE', id: 'win', style: { extended: { pivotX: 400, pivotY: 300 } } },
      { tick: 0, op: 'ANIMATE', id: 'win', property: 2, to: 900, duration: 50, easing: 0 }]);
    await player!.seek(5);
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('transform')).toMatch(/rotate\(90(?:\.0+)? 400 300\)/);
  });

  it('is exact across seek: add, remove, add again, and clip-shape geometry changes', async () => {
    const host = mount([win(), panel(), clip(20), { tick: 30, op: 'SET_GEOM', id: 'win', geom: [600, 300, 100] }, unclip(60), clip(80)]);
    await player!.seek(1);   // tick 10: not yet clipped
    expect(clipWrapper(host)).toBeNull();
    await player!.seek(2.5); // tick 25: clipped
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('cx')).toBe('500');
    await player!.seek(4);   // tick 40: window moved
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('cx')).toBe('600');
    await player!.seek(7);   // tick 70: unclipped by the patch
    expect(clipWrapper(host)).toBeNull();
    await player!.seek(9);   // tick 90: clipped again
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('cx')).toBe('600');
    await player!.seek(0.5); // back to the start
    expect(clipWrapper(host)).toBeNull();
    await player!.seek(4);
    expect(clipShapeOf(host, clipWrapper(host))?.getAttribute('cx')).toBe('600');
  });

  it('keeps draw order when a clip starts mid-lesson (found in a real browser: the clipped object jumped above later siblings)', async () => {
    const host = mount([win(), panel(), { tick: 0, op: 'ADD', id: 'top', kind: 'circle', geom: [500, 300, 30] }, clip(20)]);
    const order = () => Array.from(host.querySelectorAll('[data-object-id]')).map((e) => e.getAttribute('data-object-id')).filter((id) => id !== '1');
    await player!.seek(1);
    expect(order()).toEqual(['2', '3']);
    await player!.seek(4);
    expect(clipWrapper(host)).not.toBeNull();
    expect(order()).toEqual(['2', '3']);       // panel (2) still under top (3)
    await player!.seek(0.5);
    expect(order()).toEqual(['2', '3']);
  });

  it('a clip shape deleted by CLEAR leaves the owner unclipped (and the frame intact)', async () => {
    const host = mount([win(), panel(), clip(), { tick: 50, op: 'CLEAR', scope: 0 }, { tick: 50, op: 'ADD', id: 'later', kind: 'rect', geom: [0, 0, 10, 10, 0] }]);
    await player!.seek(2);
    expect(clipWrapper(host)).not.toBeNull();
    await player!.seek(7);
    expect(host.querySelector('[data-object-id="2"]')).toBeNull();
    expect(host.querySelector('[data-object-id="3"]')).not.toBeNull();
  });

  it('a valid clip shape wins over clipInset (the inset is dropped, the mask still applies)', async () => {
    const host = mount([win(), panel(), { tick: 0, op: 'PATCH_STYLE', id: 'panel', style: { extended: { clipShape: 'win', clipInset: 200, maskOpacity: 500 } } }]);
    await player!.seek(1);
    expect(clipWrapper(host)).not.toBeNull();
    const el = objectEl(host, 2);
    expect(el.closest('[clip-path]')?.getAttribute('clip-path')).toMatch(/vession-clip-2/);
    expect(host.querySelectorAll('clipPath[clipPathUnits="objectBoundingBox"]').length).toBe(0); // no inset clip
    expect(host.querySelectorAll('mask').length).toBe(1);
  });

  it('clipInset alone keeps its old structure: inside the object wrapper, objectBoundingBox, no clip wrapper', async () => {
    const host = mount([panel({ style: { fill: 'red', extended: { clipInset: 100 } } })]);
    await player!.seek(1);
    const el = objectEl(host, 1);
    expect(el.querySelector('[clip-path]')).not.toBeNull();
    expect(host.querySelectorAll('clipPath[clipPathUnits="objectBoundingBox"]').length).toBe(1);
    expect(host.querySelectorAll('clipPath[clipPathUnits="userSpaceOnUse"]').length).toBe(0);
  });
});

describe('H-C pivot: text, groups, anchors', () => {
  const hinge = { pivotX: 400, pivotY: 320 };
  const turn = (id: string, to = 900): Ev => ({ tick: 0, op: 'ANIMATE', id, property: 2, to, duration: 50, easing: 0 });

  it('a text label turns about an authored hinge (it used to turn about its own origin)', async () => {
    const host = mount([{ tick: 0, op: 'ADD', id: 'label', kind: 'diagramText', geom: [500, 320, 'x', 0], style: { extended: hinge } }, turn('label')]);
    await player!.seek(5);
    expect(objectEl(host, 1).getAttribute('transform')).toMatch(/rotate\(90(?:\.0+)? 400 320\)/);
  });

  it('keeps an anchored line end on a rect that turns about its hinge', async () => {
    const host = mount([
      { tick: 0, op: 'ADD', id: 'flap', kind: 'rect', geom: [400, 300, 200, 40, 0], style: { extended: hinge } },
      { tick: 0, op: 'ADD', id: 'rod', kind: 'line', geom: [0, 0, 10, 10] },
      { tick: 0, op: 'ANCHOR', id: 'rod', property: 3, anchor: ['flap', 1, 0, 0, 0] },
      turn('flap'),
    ]);
    await player!.seek(5);
    const rod = objectEl(host, 2);
    // the rect centre (500,320) turned 90 degrees about (400,320) lands at (400,420)
    expect(Number(rod.getAttribute('x2'))).toBeCloseTo(400, 3);
    expect(Number(rod.getAttribute('y2'))).toBeCloseTo(420, 3);
  });

  it('scales about the hinge too: translate and scale share the authored pivot', async () => {
    const host = mount([
      { tick: 0, op: 'ADD', id: 'flap', kind: 'rect', geom: [400, 300, 200, 40, 0], style: { extended: hinge } },
      { tick: 0, op: 'ANIMATE', id: 'flap', property: 3, to: 2000, duration: 50, easing: 0 },
    ]);
    await player!.seek(5);
    // matrix(2 0 0 2 x y) with x = pivotX*(1-2) = -400, y = -320
    expect(objectEl(host, 1).parentElement!.getAttribute('transform')).toMatch(/matrix\(2 0 0 2 -400 -320\)/);
  });
});

describe('H-C old-lesson compatibility', () => {
  it('declares neither new capability for a lesson that uses neither key (legacy extended keys do not)', () => {
    const caps = (events: Ev[]) => compile(lessonSource(events)).lesson!.metadata.requiredCapabilities;
    const legacy = caps([panel({ style: { fill: 'red', extended: { clipInset: 100, maskOpacity: 500, gradient: 1 } } })]);
    expect(legacy).not.toContain('vector3');
    expect(legacy).not.toContain('rig1');
    expect(caps([win(), panel(), clip()])).toContain('vector3');
    expect(caps([win(), panel(), clip()])).not.toContain('rig1');
    expect(caps([panel({ style: { extended: { pivotX: 1, pivotY: 2 } } })])).not.toContain('vector3');
  });

  it('a runtime that lacks either capability refuses a lesson that uses it, and accepts one that does not', () => {
    const lessonOf = (events: Ev[]) => compile(lessonSource(events)).lesson!;
    const without = (cap: string) => ({ ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== cap) });
    const verdict = (events: Ev[], cap: string) => checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lessonOf(events).metadata.requiredCapabilities }, without(cap));
    expect(verdict([win(), panel(), clip()], 'vector3').ok).toBe(false);
    expect(verdict([panel({ style: { extended: { pivotX: 1, pivotY: 2 } } })], 'rig1').ok).toBe(false);
    expect(verdict([panel()], 'vector3').ok).toBe(true);
    expect(verdict([panel()], 'rig1').ok).toBe(true);
  });

  it('the wire bytes of legacy extended styles are unchanged (additive keys only)', () => {
    const legacy = styleToWire({ extended: new Map([[11, 100], [12, 500]]) }, false);
    expect(Buffer.from(encodeCbor(legacy.values[0] as CborValue)).toString('hex')).toBe('a20b18640c1901f4');
    const added = styleToWire({ extended: new Map([[13, 7], [14, 400], [15, 320]]) }, false);
    const back = styleFromWire(added.flags, (decodeCbor(encodeCbor(added.values)) as CborValue[]), false);
    expect([...back.extended!.entries()]).toEqual([[13, 7], [14, 400], [15, 320]]);
    expect(Buffer.from(encodeCbor(added.values[0] as CborValue)).toString('hex')).toBe('a30d070e1901900f190140');
  });

  it('a lesson with no clip, pivot, group opacity or focus renders no new wrapper or attribute', async () => {
    const host = mount([group(), { ...panel(), parent: 'g' }, win()]);
    await player!.seek(1);
    expect(host.querySelectorAll('[clip-path]').length).toBe(0);
    expect(host.querySelectorAll('clipPath').length).toBe(0);
    expect(Array.from(host.querySelectorAll('g')).some((g) => g.hasAttribute('opacity'))).toBe(false);
  });

  it('FOCUS on a flat (ungrouped) scene still dims every other object exactly once, as before', async () => {
    const host = mount([win(), panel(), { tick: 0, op: 'ADD', id: 'third', kind: 'circle', geom: [100, 100, 20] },
      { tick: 0, op: 'FOCUS', id: 'panel', duration: 50, dim: 300 }]);
    await player!.seek(1);
    const opacityOf = (id: number) => objectEl(host, id).getAttribute('opacity') ?? objectEl(host, id).querySelector('[opacity]')?.getAttribute('opacity');
    expect(opacityOf(1)).toBe('0.3');
    expect(opacityOf(3)).toBe('0.3');
    expect(opacityOf(2) ?? '1').toBe('1');
  });

  it('group opacity is new behaviour: an animated group fade now shows, a plain group adds no attribute', async () => {
    const host = mount([group(), { ...panel(), parent: 'g' }, { tick: 0, op: 'ANIMATE', id: 'g', property: 4, to: 500, duration: 50, easing: 0 }]);
    await player!.seek(5);
    expect(objectEl(host, 1).getAttribute('opacity')).toBe('0.5');
  });
});
