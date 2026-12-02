// @vitest-environment jsdom
/**
 * R03: author-set pivot (extended keys 14/15, capability `rig1`) through authoring -> validate ->
 * player. jsdom paints nothing, so this checks the transform handed to the browser; the resulting
 * position was checked in a real browser (see PROGRESS.md).
 */
import { checkCompatibility, PROTOCOL_SUPPORT } from '@vession/protocol';
import { compile } from '@vession/authoring';
import { afterEach, describe, expect, it } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

type Ev = Record<string, unknown>;
const lesson = (events: Ev[]) => JSON.stringify({
  schemaVersion: 1,
  metadata: { lessonId: 'r03-pivot', revision: 1, title: 'Hinge', locale: 'en-IN', classLevel: 9, subject: 'Physics',
    chapter: 'Levers', division: 'A', objectives: ['hinge'], sourceRefs: ['test'], layout: 0 },
  main: ['s'],
  scenes: [{ id: 's', durationTicks: 100, title: 'Hinge', view: [1000, 750], events }],
  questions: [], assets: [], simulations: [], narration: [],
});
const flap = (extra: Record<string, unknown> = { pivotX: 400, pivotY: 320 }): Ev =>
  ({ tick: 0, op: 'ADD', id: 'flap', kind: 'rect', geom: [400, 300, 200, 40, 0], style: { extended: extra } });
const turn = (to: number): Ev => ({ tick: 0, op: 'ANIMATE', id: 'flap', property: 2, to, duration: 50, easing: 0 });

describe('R03 author-set pivot', () => {
  it('declares rig1 only when used, and an older runtime refuses it', () => {
    const used = compile(lesson([flap()])).lesson!;
    expect(used.metadata.requiredCapabilities).toContain('rig1');
    expect(compile(lesson([{ tick: 0, op: 'ADD', id: 'r', kind: 'rect', geom: [0, 0, 5, 5, 0] }])).lesson!.metadata.requiredCapabilities).not.toContain('rig1');
    const older = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'rig1') };
    const verdict = checkCompatibility({ major: 1, minor: 0, requiredCapabilities: used.metadata.requiredCapabilities }, older);
    expect(verdict.ok === false && verdict.code).toBe('UNSUPPORTED_CAPABILITY');
  });

  it('refuses one half of a pivot and out-of-range values', () => {
    const errs = (e: Ev[]) => compile(lesson(e)).diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join(' | ');
    expect(errs([flap({ pivotX: 400 })])).toMatch(/set together/);
    expect(errs([flap({ pivotX: 99999, pivotY: 0 })])).not.toBe('');
  });

  it('rotates a rect about the hinge, not its centre, and a backward seek restores it', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    player = mountPlayer(host, compile(lesson([flap(), turn(900)])).lesson!);
    const rect = () => host.querySelector('[data-object-id="1"]')!;
    await player.seek(5);   // end of the 5 s turn: 90 degrees
    expect(rect().getAttribute('transform')).toMatch(/rotate\(90(?:\.0+)? 400 320\)/);
    await player.seek(2.5); // halfway: 45 degrees about the same point
    expect(rect().getAttribute('transform')).toMatch(/rotate\(45(?:\.\d+)? 400 320\)/);
    await player.seek(5);
    expect(rect().getAttribute('transform')).toMatch(/rotate\(90(?:\.0+)? 400 320\)/);
  });

  it('without a pivot the same rect turns about its own centre (legacy behaviour unchanged)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    player = mountPlayer(host, compile(lesson([{ tick: 0, op: 'ADD', id: 'flap', kind: 'rect', geom: [400, 300, 200, 40, 0] }, turn(900)])).lesson!);
    await player.seek(5);
    expect(host.querySelector('[data-object-id="1"]')!.getAttribute('transform')).toMatch(/rotate\(90(?:\.0+)? 500 320\)/);
  });

  it('turns a group about an authored hinge', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const events: Ev[] = [
      { tick: 0, op: 'ADD', id: 'g', kind: 'group', geom: [0, 0, 500, 500, 0, 1000, 750], style: { extended: { pivotX: 100, pivotY: 100 } } },
      { tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [200, 100, 30], parent: 'g' },
      { tick: 0, op: 'ANIMATE', id: 'g', property: 2, to: 900, duration: 50, easing: 0 },
    ];
    player = mountPlayer(host, compile(lesson(events)).lesson!);
    await player.seek(5);
    const turned = Array.from(host.querySelectorAll('g')).some((g) => /rotate\(90(?:\.0+)? 100 100\)/.test(g.getAttribute('transform') ?? ''));
    expect(turned).toBe(true);
  });

  it('rotates an image around its rectangle centre and restores the same pivot on seek', async () => {
    const source = JSON.parse(lesson([
      { tick: 0, op: 'ADD', id: 'photo', kind: 'image', geom: ['photo', 100, 200, 80, 60, 0], style: { opacity: 500 } },
      { tick: 0, op: 'ANIMATE', id: 'photo', property: 2, to: 900, duration: 50, easing: 0 },
    ]));
    source.assets = [{ id: 'photo', kind: 1, sha256: '0'.repeat(64), sizeBytes: 8,
      mime: 'image/png', width: 2, height: 2, durationTicks: 0, alt: 'Test image' }];
    const result = compile(JSON.stringify(source));
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const host = document.createElement('div'); document.body.append(host);
    player = mountPlayer(host, result.lesson!);
    expect(host.querySelector('[data-object-id="1"]')?.getAttribute('opacity')).toBe('0.5');
    const rotation = () => Array.from(host.querySelectorAll('[transform]')).map((e) => e.getAttribute('transform')).join(' ');
    await player.seek(5); expect(rotation()).toMatch(/rotate\(90(?:\.0+)? 140 230\)/);
    await player.seek(2.5); expect(rotation()).toMatch(/rotate\(45(?:\.0+)? 140 230\)/);
    await player.seek(5); expect(rotation()).toMatch(/rotate\(90(?:\.0+)? 140 230\)/);
  });
});
