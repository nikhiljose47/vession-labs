// @vitest-environment jsdom
/**
 * R02 / ADR 0044: an arbitrary clip shape (extended style key 13, capability `vector3`) traverses
 * authoring -> validate -> encode -> decode -> the real player. jsdom does no painting or
 * hit-testing, so this checks the structure handed to the browser (clipPath + clip-path), not the
 * pixels; the pixels are checked in a real browser (docs/9plus/R02-visual-objects.md).
 */
import { checkCompatibility, PROTOCOL_SUPPORT } from '@vession/protocol';
import { compile } from '@vession/authoring';
import { afterEach, describe, expect, it } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

type Ev = Record<string, unknown>;
const lessonSource = (events: Ev[]) => JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'r02-clip', revision: 1, title: 'Clip', locale: 'en-IN', classLevel: 9, subject: 'Mathematics',
    chapter: 'Clip', division: 'A', objectives: ['clip'], sourceRefs: ['test'], layout: 0 },
  main: ['s'],
  scenes: [{ id: 's', durationTicks: 100, title: 'Clip', view: [1000, 750], events }],
  questions: [], assets: [], simulations: [], narration: [],
});

const triangle = (pts: number[][]): Ev => ({ tick: 0, op: 'ADD', id: 'win', kind: 'polygon', geom: [pts, true] });
const panel: Ev = { tick: 0, op: 'ADD', id: 'panel', kind: 'rect', geom: [100, 100, 600, 400, 0], style: { fill: 'red' } };
const clipped = (id = 'panel'): Ev => ({ tick: 0, op: 'PATCH_STYLE', id, style: { extended: { clipShape: 'win' } } });

const good = () => lessonSource([
  triangle([[200, 150], [600, 150], [400, 450]]), panel, clipped(),
  { tick: 50, op: 'SET_GEOM', id: 'win', geom: [[[300, 150], [650, 150], [500, 450]], true] },
]);

describe('R02 clip shape: authoring and validation', () => {
  it('compiles, and the lesson declares vector3 (a legacy lesson does not)', () => {
    const result = compile(good());
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(result.bytes).toBeDefined();
    expect(result.lesson!.metadata.requiredCapabilities).toContain('vector3');
    const legacy = compile(lessonSource([panel]));
    expect(legacy.lesson!.metadata.requiredCapabilities).not.toContain('vector3');
  });

  it('is rejected cleanly by a runtime that predates vector3', () => {
    const lesson = compile(good()).lesson!;
    const older = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'vector3') };
    const verdict = checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lesson.metadata.requiredCapabilities }, older);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok === false && verdict.code).toBe('UNSUPPORTED_CAPABILITY');
  });

  const errors = (events: Ev[]) => compile(lessonSource(events)).diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join(' | ');

  it('refuses a forward reference, itself, a non-shape, a nested clip and a different parent', () => {
    expect(errors([panel, clipped(), triangle([[0, 0], [10, 0], [5, 9]])])).toMatch(/win/);
    expect(errors([{ tick: 0, op: 'ADD', id: 'win', kind: 'rect', geom: [0, 0, 5, 5, 0], style: { extended: { clipShape: 'win' } } }])).toMatch(/own clip shape|win/);
    expect(errors([{ tick: 0, op: 'ADD', id: 'win', kind: 'diagramText', geom: [0, 0, 'x', 0] }, panel, clipped()])).toMatch(/circle, rect, ellipse, path or polygon/);
    expect(errors([triangle([[0, 0], [10, 0], [5, 9]]), panel, clipped(),
      { tick: 0, op: 'ADD', id: 'other', kind: 'rect', geom: [0, 0, 9, 9, 0] },
      { tick: 0, op: 'PATCH_STYLE', id: 'other', style: { extended: { clipShape: 'panel' } } }])).toMatch(/cannot itself be clipped/);
    expect(errors([{ tick: 0, op: 'ADD', id: 'g', kind: 'group', geom: [0, 0, 500, 500, 0, 1000, 750] },
      { ...triangle([[0, 0], [10, 0], [5, 9]]), parent: 'g' }, panel, clipped()])).toMatch(/share the parent/);
  });
});

describe('R02 clip shape: the real player', () => {
  const mount = () => {
    const host = document.createElement('div');
    document.body.append(host);
    player = mountPlayer(host, compile(good()).lesson!);
    return host;
  };
  const clipInfo = (host: HTMLElement) => {
    const el = host.querySelector('[data-object-id="2"]')!; // the panel (second ADD)
    // ADR 0044 (amended): the clip-path sits on a wrapper OUTSIDE the object (and its motion transform).
    const ref = /url\(#([^)]+)\)/.exec(el.closest('[clip-path]')?.getAttribute('clip-path') ?? '')?.[1];
    const clip = ref ? host.querySelector(`[id="${ref}"]`) : null;
    return { has: !!clip, tag: clip?.tagName.toLowerCase(), child: clip?.firstElementChild?.tagName.toLowerCase(), points: clip?.firstElementChild?.getAttribute('points') };
  };

  it('clips with the polygon, follows SET_GEOM on the shape, and restores on backward seek', async () => {
    const host = mount();
    await player!.seek(1);
    const before = clipInfo(host);
    expect(before).toMatchObject({ has: true, tag: 'clippath', child: 'polygon' });
    expect(before.points).toContain('200,150');
    await player!.seek(8);
    expect(clipInfo(host).points).toContain('300,150'); // the window moved
    await player!.seek(1);
    expect(clipInfo(host).points).toBe(before.points);  // seek back is exact
  });

  it('draws the clip shape itself unchanged (it is an ordinary object)', async () => {
    const host = mount();
    await player!.seek(1);
    expect(host.querySelector('[data-object-id="1"]')).not.toBeNull();
  });
});
