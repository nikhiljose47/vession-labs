// @vitest-environment jsdom
/**
 * H-G: drag the load on a beam (DRAG_PARAM, ADR 0037) in the real compiled lesson, mounted in the
 * real player. jsdom has no SVG geometry, so getScreenCTM/getBBox are stubbed here: these tests
 * check the controller and player wiring, NOT what a browser would hit-test. `scale` is the stubbed
 * screen pixels per logical unit, changed mid-drag to model zoom or a resize.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

const P = 12, L = 8; // kN and m, from the lesson; reactions are checked against moments about A
const LOAD_ID = 10, RA_ID = 14, RB_ID = 15;
const xOf = (a: number): number => 80 + 80 * a; // the lesson's own binding: 80 px + 80 px per metre

let player: VessionPlayer | undefined;
let scale = 1;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

beforeEach(() => {
  scale = 1;
  const proto = window.SVGElement.prototype as unknown as Record<string, unknown>;
  const matrix = (): unknown => {
    const m = { a: scale, d: scale, e: 0, f: 0, inverse: (): unknown => ({ a: 1 / scale, d: 1 / scale, e: 0, f: 0, inverse: () => m }) };
    return m;
  };
  proto['getScreenCTM'] = matrix;
  // The load arrow is a thin 6 px group; everything else is comfortably large.
  proto['getBBox'] = function (this: Element) {
    return this.getAttribute('data-object-id') === String(LOAD_ID) ? { x: 0, y: 0, width: 6, height: 104 } : { x: 0, y: 0, width: 100, height: 100 };
  };
  proto['setPointerCapture'] = () => undefined;
  proto['releasePointerCapture'] = () => undefined;
});

const sourceText = (): string => readFileSync(resolve(process.cwd(), 'lessons/reference/civil-beam-drag-load.json'), 'utf8');
const lessonBytes = compile(sourceText()).bytes!;

function mounted() {
  const lesson = decodeLessonStrict(lessonBytes);
  const before = JSON.stringify(lesson);
  const host = document.createElement('div');
  document.body.append(host);
  let now = 0; let next: FrameRequestCallback | undefined;
  player = mountPlayer(host, lesson, { environment: { now: () => now, requestFrame: (cb) => { next = cb; return 1; }, cancelFrame: () => { next = undefined; } } });
  const step = (ms: number): void => { now += ms; const cb = next; next = undefined; cb?.(now); };
  host.querySelector<HTMLButtonElement>('button[aria-label="Play lesson"]')!.click();
  step(26_300); // the simulation's Continue hold at tick 260, where the drag is offered
  const fire = (type: string, x: number, pointerId = 3): void => {
    m.load().dispatchEvent(new window.PointerEvent(type, { pointerId, clientX: x * scale, clientY: 200, bubbles: true, cancelable: true }));
  };
  const m = {
    host, step, lesson, before,
    load: () => host.querySelector(`[data-object-id="${LOAD_ID}"]`)!,
    tail: () => Number(host.querySelector(`[data-object-id="${LOAD_ID}"] line`)!.getAttribute('x1')),
    text: (id: number) => host.querySelector(`[data-object-id="${id}"]`)!.textContent!,
    message: () => host.querySelector('.vp-interaction span')?.textContent ?? '',
    bar: () => host.querySelector<HTMLElement>('.vp-interaction')!,
    status: () => player!.getState().status,
    down: (x: number) => fire('pointerdown', x),
    move: (x: number, pointerId = 3) => fire('pointermove', x, pointerId),
    up: (x: number) => fire('pointerup', x),
    cancel: () => fire('pointercancel', 0),
    key: (k: string) => m.load().dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })),
  };
  return m;
}
const reactions = (a: number): [string, string] => [`RA = ${(P - P * a / L).toFixed(2)} kN`, `RB = ${(P * a / L).toFixed(2)} kN`];
const aFromRb = (text: string): number => Number(/RB = ([\d.]+)/.exec(text)![1]) * L / P;

describe('H-G drag the load on a beam', () => {
  it('offers the drag on the load itself while the simulation holds the clock', () => {
    const m = mounted();
    expect(m.status()).toBe('interaction-paused');
    expect(m.load().getAttribute('role')).toBe('button');
    expect(m.load().getAttribute('tabindex')).toBe('0');
    expect(m.message()).toContain('Drag the load');
    expect(m.bar().hidden).toBe(false);
    expect(m.text(RA_ID)).toBe('RA = 9.00 kN'); // authored a = 2 m, before any student input
  });

  it('gives the thin arrow a real hit halo built from its own parts, not an empty group', () => {
    const m = mounted();
    const pad = m.host.querySelector('[data-vp-pad]')!;
    const parts = Array.from(pad.querySelectorAll('line, polygon'));
    expect(parts.length).toBe(2); // shaft and head
    for (const part of parts) {
      expect(Number(part.getAttribute('stroke-width'))).toBeGreaterThan(30); // about 44 px, not the 5 px stroke
      expect(part.getAttribute('stroke')).toBe('transparent');
      expect(part.getAttribute('data-object-id')).toBeNull(); // a hit area, not a second object
      expect(part.getAttribute('stroke-dasharray')).toBeNull();
    }
    expect(pad.getAttribute('aria-hidden')).toBe('true');
    expect(pad.getAttribute('role')).toBeNull();
    m.down(xOf(2)); m.move(xOf(4));
    // after the redraw the halo follows the moved arrow
    const moved = m.host.querySelector('[data-vp-pad] line')!;
    expect(Number(moved.getAttribute('x1'))).toBe(xOf(4));
    m.up(xOf(4));
  });

  it('moves the load and updates both reactions to the moment equation as the pointer moves', () => {
    const m = mounted();
    m.down(xOf(2));
    m.move(xOf(4));
    expect(m.tail()).toBe(xOf(4));
    expect([m.text(RA_ID), m.text(RB_ID)]).toEqual(reactions(4)); // 6 and 6 kN: the midpoint
    expect(m.status()).toBe('interaction-paused'); // dragging does not move the authored clock
    expect(m.load().getAttribute('transform')).toBeNull(); // simulation geometry, not a visual offset
    m.up(xOf(4));
    expect(m.message()).toContain('The reactions follow the load');
  });

  it('clamps at both supports to the variable range', () => {
    const m = mounted();
    m.down(xOf(2));
    m.move(2000);
    expect([m.text(RA_ID), m.text(RB_ID)]).toEqual(reactions(7.5)); // 0.75 and 11.25 kN
    expect(m.tail()).toBe(xOf(7.5));
    m.move(-500);
    expect([m.text(RA_ID), m.text(RB_ID)]).toEqual(reactions(0.5));
    expect(m.tail()).toBe(xOf(0.5));
    m.up(-500);
  });

  it('never writes the student movement into lesson data or bytes', () => {
    const m = mounted();
    m.down(xOf(2)); m.move(xOf(5)); m.up(xOf(5));
    expect(JSON.stringify(m.lesson)).toBe(m.before);
    expect(compile(sourceText()).bytes).toEqual(lessonBytes);
  });

  it('works from the keyboard without scrubbing the lesson, then Enter completes', () => {
    const m = mounted();
    const seconds = player!.getState().currentSeconds;
    m.key('ArrowRight');
    expect(aFromRb(m.text(RB_ID))).toBeGreaterThan(2);
    m.key('ArrowLeft'); m.key('ArrowLeft');
    expect(aFromRb(m.text(RB_ID))).toBeLessThan(2);
    expect(player!.getState().currentSeconds).toBe(seconds); // arrow keys did not seek
    m.key('Enter');
    expect(m.message()).toContain('The reactions follow the load');
  });

  it('skip ends the activity, leaves the authored values, and the passive explanation still plays', () => {
    const m = mounted();
    m.host.querySelector<HTMLButtonElement>('.vp-interaction button')!.click();
    expect(m.load().getAttribute('role')).toBeNull();
    expect(m.bar().hidden).toBe(true);
    expect(m.tail()).toBe(xOf(2));
    expect(m.status()).toBe('interaction-paused'); // the simulation's own Continue hold remains
    m.host.querySelector<HTMLButtonElement>('[data-simulation-continue]')!.click();
    expect(m.status()).toBe('playing');
    m.step(7_000);
    expect(m.host.textContent).toContain('Closer to a support means that support carries more');
  });

  it('keeps the activity open after a cancelled drag, at the last shown value, and the next drag works', () => {
    const m = mounted();
    m.down(xOf(2)); m.move(xOf(4));
    m.cancel();
    expect(m.load().getAttribute('role')).toBe('button'); // not completed, not skipped
    expect(m.message()).toContain('Drag the load');
    expect(m.tail()).toBe(xOf(4));
    m.down(xOf(4)); m.move(xOf(6)); m.up(xOf(6));
    expect([m.text(RA_ID), m.text(RB_ID)]).toEqual(reactions(6));
    expect(m.message()).toContain('The reactions follow the load');
  });

  it('ignores a second pointer during a drag', () => {
    const m = mounted();
    m.down(xOf(2));
    m.move(xOf(6), 9);
    expect(m.tail()).toBe(xOf(2));
    m.up(xOf(2));
  });

  it('maps the pointer through the current scale, so zoom or resize mid-drag stays accurate', () => {
    const m = mounted();
    m.down(xOf(2)); m.move(xOf(4));
    expect(m.tail()).toBe(xOf(4));
    scale = 2; // the board is now drawn twice as large
    m.move(xOf(6)); // the helper multiplies by the new scale
    expect(m.tail()).toBe(xOf(6));
    scale = 0.5;
    m.move(xOf(3));
    expect(m.tail()).toBe(xOf(3));
    m.up(xOf(3));
  });

  it('restores the authored value on seek and offers the drag again; later seeks leave nothing stuck', async () => {
    const m = mounted();
    m.down(xOf(2)); m.move(xOf(5)); m.up(xOf(5));
    expect(m.text(RB_ID)).toBe(reactions(5)[1]);
    await player!.seek(3); // before the simulation: the load does not exist yet
    expect(m.host.querySelector(`[data-object-id="${LOAD_ID}"]`)).toBeNull();
    expect(m.bar().hidden).toBe(true);
    await player!.seek(26.3); // back at the hold
    expect(m.text(RB_ID)).toBe(reactions(2)[1]); // authored a = 2 m, not the learner value of 5 m
    expect(m.load().getAttribute('role')).toBe('button');
    expect(m.status()).toBe('paused'); // a seek lands paused; Play then re-enters the simulation hold
    await player!.seek(40); // after the simulation: no activity remains
    expect(m.bar().hidden).toBe(true);
    player!.restart();
    expect(m.host.querySelector('[role="button"][data-vp-interactive]')).toBeNull();
  });
});
