// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InteractionMode } from '@vession/protocol';
import type { InteractionDescriptor } from '@vession/runtime';
import { InteractionController, type InteractionHost } from '../src/interaction.js';

/**
 * H03 and H04 under jsdom.
 *
 * What this verifies: which element the controller binds to, that only the intended enabled object
 * responds, the affordances it sets, the drag coordinate maths, bounds and axis clamping, snap and
 * retry decisions, cancel restoration, and listener cleanup.
 *
 * What it does NOT verify, and what a browser pass still owes us: jsdom implements no SVG geometry.
 * `getScreenCTM` and `getBBox` do not exist and `getBoundingClientRect` returns zeros, so the
 * geometry below is stubbed. These tests exercise the controller against a defined geometry
 * contract; real SVG hit-testing, real transform values and real pointer capture are untested here.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The stub transform: 2 screen pixels per logical unit, origin offset by (50, 20). */
const SCALE = 2, ORIGIN_X = 50, ORIGIN_Y = 20;

interface Rect { left: number; top: number; width: number; height: number }

const descriptor = (over: Partial<InteractionDescriptor> = {}): InteractionDescriptor => ({
  id: 1, mode: InteractionMode.TAP_SELECT, objectId: 1, targetId: 0, promptStringId: 0,
  flags: 0, snapRadius: 0, bounds: [], successStringId: 1, retryStringId: 2, tick: 0, ...over,
});

const STRINGS = ['Move the chord', 'Well done', 'That is outside the circle'];

let stage: HTMLElement;
const resolved = vi.fn<(id: number, how: string) => void>();
let orientation: readonly [number, number] = [0, 0];
let controller: InteractionController;

/** Give an SVG element the geometry jsdom does not implement. */
function stubGeometry(el: Element, rect: Rect): void {
  const inverse = { a: 1 / SCALE, d: 1 / SCALE, e: -ORIGIN_X / SCALE, f: -ORIGIN_Y / SCALE, inverse: () => matrix };
  const matrix = { a: SCALE, d: SCALE, e: ORIGIN_X, f: ORIGIN_Y, inverse: () => inverse };
  Object.assign(el, {
    getScreenCTM: () => matrix,
    getBBox: () => ({ x: 0, y: 0, width: rect.width / SCALE, height: rect.height / SCALE }),
    getBoundingClientRect: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }),
  });
}

/** One SVG object on the board, keyed by the id the renderer would have written. */
function addObject(objectId: number, rect: Rect, tag = 'circle'): Element {
  const parent = stage.querySelector('svg')!;
  const el = stage.ownerDocument.createElementNS(SVG_NS, tag);
  el.setAttribute('data-object-id', String(objectId));
  parent.append(el);
  stubGeometry(el, rect);
  // The parent carries the transform the controller inverts to reach logical coordinates.
  stubGeometry(parent, { left: 0, top: 0, width: 1000, height: 750 });
  return el;
}

const pointer = (el: Element, type: string, clientX: number, clientY: number, pointerId = 7): void => {
  el.dispatchEvent(new window.PointerEvent(type, { pointerId, clientX, clientY, bubbles: true, cancelable: true }));
};
const key = (el: Element, k: string): void => {
  el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};
/** Logical units the object has been moved by, read from the transform the controller applied. */
const offsetOf = (el: Element): [number, number] => {
  const m = /translate\((-?[\d.]+) (-?[\d.]+)\)/.exec(el.getAttribute('transform') ?? '');
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
};
const message = (): string => stage.querySelector('.vp-interaction span')?.textContent ?? '';
const skipButton = (): HTMLButtonElement => stage.querySelector('.vp-interaction button')!;

beforeEach(() => {
  document.body.innerHTML = '';
  stage = document.createElement('div');
  stage.append(document.createElementNS(SVG_NS, 'svg'));
  document.body.append(stage);
  resolved.mockClear();
  orientation = [0, 0];
  const host: InteractionHost = {
    stage,
    text: (id) => STRINGS[id] ?? '',
    position: () => [100, 100],
    resolved: (d, how) => resolved(d.id, how),
    geometry: (id) => (id === 5 ? [100, 100, 50] : id === 1 ? [50, 80, 150, 80] : null),
    orientation: () => orientation,
    setOrientation: (_id, value) => { orientation = value ?? [0, 0]; },
    simVariable: () => null,
    setSimVariable: () => false,
  };
  controller = new InteractionController(host);
});

/** Activate one interaction and return its element. */
function activate(d: InteractionDescriptor, objectRect: Rect = { left: 250, top: 220, width: 100, height: 100 }): Element {
  const el = addObject(d.objectId, objectRect);
  if (d.mode === InteractionMode.DRAG_DROP) addObject(d.targetId, { left: 600, top: 420, width: 80, height: 80 }, 'rect');
  controller.update(1, [d], (d.flags & 1) !== 0 ? d.id : null, () => true);
  return el;
}

describe('H03 tap, reveal and object targeting', () => {
  it('places controls outside the board when a player container is supplied', () => {
    const root = document.createElement('div');
    const board = document.createElement('div');
    const following = document.createElement('div');
    root.append(board, following);
    const external = new InteractionController({
      stage: board, controlsContainer: root, text: () => '', position: () => null,
      resolved: () => {}, geometry: () => null, orientation: () => [0, 0],
      setOrientation: () => {}, simVariable: () => null, setSimVariable: () => false,
    });
    expect(board.nextElementSibling?.className).toBe('vp-interaction');
    expect(board.querySelector('.vp-interaction')).toBeNull();
    external.destroy();
    expect(board.nextElementSibling).toBe(following);
  });
  it('binds to the intended object and makes it discoverable and operable', () => {
    const el = activate(descriptor());
    expect(controller.activeId).toBe(1);
    expect(el.getAttribute('role')).toBe('button');
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('aria-label')).toBe('Move the chord');
    expect(el.getAttribute('data-vp-interactive')).toBe('object');
    // A default board shape is unfilled, so without this only its 2px stroke would be tappable.
    expect((el as unknown as HTMLElement).style.pointerEvents).toBe('all');
    expect(message()).toBe('Move the chord');
  });

  it('completes on a tap, exactly once', () => {
    const el = activate(descriptor());
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(resolved).toHaveBeenCalledTimes(1);
  });

  it('never activates on an object that is not on the board', () => {
    addObject(1, { left: 0, top: 0, width: 10, height: 10 });
    controller.update(1, [descriptor()], null, () => false);
    expect(controller.activeId).toBeNull();
  });

  it('leaves every other object inert, so an overlapping object cannot steal the action', () => {
    activate(descriptor({ objectId: 1 }));
    const other = addObject(2, { left: 250, top: 220, width: 100, height: 100 });
    other.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    pointer(other, 'pointerdown', 300, 260);
    pointer(other, 'pointerup', 400, 300);
    expect(resolved).not.toHaveBeenCalled();
    expect(other.hasAttribute('data-vp-interactive')).toBe(false);
    expect(other.hasAttribute('tabindex')).toBe(false);
  });

  it('toggles an explanation on reveal without ending a non-blocking activity', () => {
    const el = activate(descriptor({ mode: InteractionMode.TAP_REVEAL }));
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(message()).toBe('Well done');
    expect(resolved).not.toHaveBeenCalled();
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(message()).toBe('Move the chord');
  });

  it('completes from the keyboard with Enter and with Space', () => {
    key(activate(descriptor()), 'Enter');
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
    controller.reset();
    key(activate(descriptor({ id: 2, objectId: 2 })), ' ');
    expect(resolved).toHaveBeenLastCalledWith(2, 'completed');
  });

  it('gives a small object an invisible halo instead of changing its geometry', () => {
    const el = activate(descriptor(), { left: 250, top: 220, width: 20, height: 20 });
    const halo = stage.querySelector('circle[aria-hidden="true"]');
    expect(halo).not.toBeNull();
    expect(halo!.getAttribute('stroke')).toBe('transparent');
    expect(halo!.getAttribute('fill')).toBe('transparent');
    expect(Number(halo!.getAttribute('stroke-width'))).toBeGreaterThan(0);
    expect(el.getAttribute('r')).toBe(halo!.getAttribute('r')); // authored geometry untouched
    // The halo behaves exactly like the object it pads.
    halo!.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
  });

  it('leaves a comfortably sized object unpadded', () => {
    activate(descriptor(), { left: 250, top: 220, width: 100, height: 100 });
    expect(stage.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('offers skip, and a skip resolves without claiming completion', () => {
    activate(descriptor({ flags: 1 }));
    skipButton().dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(resolved.mock.calls).toEqual([[1, 'skipped']]);
    expect(message()).not.toBe('Well done');
  });
});

describe('H04 drag, bounds, drop and cancel', () => {
  const drag = descriptor({ mode: InteractionMode.DRAG_MOVE, flags: 1 });

  it('moves the object by the pointer delta in logical units', () => {
    const el = activate(drag);
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointermove', 400, 360); // 100 screen px at scale 2 = 50 logical units
    expect(offsetOf(el)).toEqual([50, 50]);
    pointer(el, 'pointerup', 400, 360);
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
  });

  it('clamps movement to the authored bounds, never producing NaN', () => {
    // The object sits at logical (100,100); bounds allow x in 80..130, y in 90..160.
    const el = activate(descriptor({ mode: InteractionMode.DRAG_MOVE, bounds: [80, 90, 130, 160] }));
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointermove', 3000, 3000);
    expect(offsetOf(el)).toEqual([30, 60]);
    pointer(el, 'pointermove', -3000, -3000);
    expect(offsetOf(el)).toEqual([-20, -10]);
    expect(offsetOf(el).every(Number.isFinite)).toBe(true);
  });

  it('locks movement to the authored axis', () => {
    const el = activate(descriptor({ mode: InteractionMode.DRAG_MOVE, flags: 2 })); // axis x only
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointermove', 400, 500);
    expect(offsetOf(el)).toEqual([50, 0]);
  });

  it('restores the last valid position on pointer cancel and stays active', () => {
    const el = activate(drag);
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointermove', 400, 360);
    pointer(el, 'pointercancel', 400, 360);
    expect(offsetOf(el)).toEqual([0, 0]);
    expect(controller.activeId).toBe(1);
    expect(resolved).not.toHaveBeenCalled();
    // No stuck gesture: a fresh drag still works.
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointermove', 360, 260);
    expect(offsetOf(el)).toEqual([30, 0]);
  });

  it('ignores a second pointer during a drag', () => {
    const el = activate(drag);
    pointer(el, 'pointerdown', 300, 260, 7);
    pointer(el, 'pointerdown', 500, 500, 8);
    pointer(el, 'pointermove', 900, 900, 8);
    expect(offsetOf(el)).toEqual([0, 0]);
    pointer(el, 'pointermove', 400, 360, 7);
    expect(offsetOf(el)).toEqual([50, 50]);
  });

  it('moves by arrow keys for a non-drag route', () => {
    const el = activate(drag);
    key(el, 'ArrowRight');
    key(el, 'ArrowDown');
    expect(offsetOf(el)).toEqual([10, 10]);
    key(el, 'ArrowLeft');
    expect(offsetOf(el)).toEqual([0, 10]);
  });

  it('completes and snaps to the target when the outcome is authored to persist', () => {
    // Flags: blocking (1) + persist (8). Snapped: the object centre (300,270) moves onto the
    // target centre (640,460), divided by the stub scale of 2.
    const el = activate(descriptor({ mode: InteractionMode.DRAG_DROP, targetId: 2, flags: 1 | 8 }));
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointerup', 630, 450); // inside the target rect at 600,420, 80x80
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
    expect(offsetOf(el)).toEqual([170, 95]);
  });

  it('returns the object to its authored position when the outcome does not persist', () => {
    const el = activate(descriptor({ mode: InteractionMode.DRAG_DROP, targetId: 2, flags: 1 }));
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointerup', 630, 450);
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
    // Student movement is transient: the lesson's own state is what the board shows afterwards.
    expect(offsetOf(el)).toEqual([0, 0]);
  });

  it('explains an invalid drop, restores the object and allows a free retry', () => {
    const d = descriptor({ mode: InteractionMode.DRAG_DROP, targetId: 2, flags: 1 });
    const el = activate(d);
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointermove', 340, 300);
    pointer(el, 'pointerup', 100, 100); // nowhere near the target
    expect(message()).toBe('That is outside the circle');
    expect(resolved).not.toHaveBeenCalled();
    expect(controller.activeId).toBe(1);
    expect(offsetOf(el)).toEqual([0, 0]);
    // Retry succeeds, with no penalty for the first attempt.
    pointer(el, 'pointerdown', 300, 260);
    pointer(el, 'pointerup', 630, 450);
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
  });

  it('accepts tap-source then tap-target as the accessible route to a drop', () => {
    const d = descriptor({ mode: InteractionMode.DRAG_DROP, targetId: 2, flags: 1 });
    const el = activate(d);
    const target = stage.querySelector('[data-object-id="2"]')!;
    expect(target.getAttribute('data-vp-interactive')).toBe('target');
    key(el, 'Enter');
    expect(el.getAttribute('aria-pressed')).toBe('true');
    key(target, 'Enter');
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
  });
});

describe('browser-pass regressions', () => {
  /**
   * Found by dragging in a real browser: the token's own label is painted over it, so
   * `elementFromPoint` returned the label and the gesture was swallowed. jsdom has no hit-testing,
   * so only the DOM consequence is asserted here - every bystander is made transparent to the
   * pointer while an interaction is live, which is what makes the hit deterministic.
   */
  it('mutes other board objects so an overlapping label cannot swallow the gesture', () => {
    const el = activate(descriptor());
    const label = addObject(9, { left: 250, top: 220, width: 100, height: 100 }, 'text');
    controller.update(1, [descriptor()], null, () => true); // a redraw re-binds
    expect((label as unknown as HTMLElement).style.pointerEvents).toBe('none');
    expect((el as unknown as HTMLElement).style.pointerEvents).toBe('all');
    controller.reset();
    expect((label as unknown as HTMLElement).style.pointerEvents).toBe('');
  });

  /**
   * Found in a real browser: the player binds Space to play/pause and the arrows to seek, and
   * exempts only form controls. Moving an object with the keyboard also scrubbed the lesson.
   */
  it('stops a key it acts on from reaching the player shortcuts', () => {
    const el = activate(descriptor({ mode: InteractionMode.DRAG_MOVE, flags: 1 }));
    const seen: string[] = [];
    stage.ownerDocument.body.addEventListener('keydown', (e) => seen.push(e.key));
    for (const k of ['ArrowDown', 'ArrowRight']) key(el, k);
    expect(offsetOf(el)).toEqual([10, 10]);
    expect(seen).toEqual([]); // consumed, so the player never sees them
    key(el, 'Enter');
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
    expect(seen).toEqual([]);
  });

  it('lets a key it does not use through, so page navigation still works', () => {
    const el = activate(descriptor());
    const seen: string[] = [];
    stage.ownerDocument.body.addEventListener('keydown', (e) => seen.push(e.key));
    key(el, 'Tab');
    key(el, 'f');
    expect(seen).toEqual(['Tab', 'f']);
  });
});

describe('H06 teardown leaves nothing behind', () => {
  it('reset clears the board decorations, the halo and the prompt', () => {
    const el = activate(descriptor(), { left: 250, top: 220, width: 20, height: 20 });
    expect(stage.querySelector('[aria-hidden="true"]')).not.toBeNull();
    controller.reset();
    expect(controller.activeId).toBeNull();
    expect(stage.querySelector('[aria-hidden="true"]')).toBeNull();
    expect(el.hasAttribute('data-vp-interactive')).toBe(false);
    expect((el as unknown as HTMLElement).style.pointerEvents).toBe('');
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(resolved).not.toHaveBeenCalled();
  });

  it('a scene change drops the previous scene activity', () => {
    const el = activate(descriptor());
    controller.update(2, [], null, () => true);
    expect(controller.activeId).toBeNull();
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    expect(resolved).not.toHaveBeenCalled();
  });

  it('destroy removes the control strip and every listener', () => {
    const el = activate(descriptor());
    controller.destroy();
    expect(stage.querySelector('.vp-interaction')).toBeNull();
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    pointer(el, 'pointerdown', 300, 260);
    expect(resolved).not.toHaveBeenCalled();
    controller.destroy(); // idempotent
    controller.update(1, [descriptor()], null, () => true);
    expect(controller.activeId).toBeNull();
  });
});

describe('ADR 0031 built-in bindings (jsdom, stubbed geometry)', () => {
  const chord = (): Element => {
    const el = addObject(1, { left: 150, top: 180, width: 200, height: 0 }, 'line');
    addObject(5, { left: 100, top: 120, width: 200, height: 200 });
    controller.update(1, [descriptor({ mode: InteractionMode.CHORD_DRAG, objectId: 1, targetId: 5, flags: 1, snapRadius: 4 })], 1, () => true);
    return el;
  };
  // client y = ORIGIN_Y + SCALE * logical y; the circle centre is at logical y = 100.
  const clientY = (logicalY: number): number => ORIGIN_Y + SCALE * logicalY;

  it('moves the chord by the circle equation and keeps it a true chord', () => {
    const el = chord();
    pointer(el, 'pointerdown', 150, clientY(80));
    pointer(el, 'pointermove', 150, clientY(70)); // d = -30, r = 50, so h = 40
    expect(el.getAttribute('y1')).toBe('70');
    expect(Number(el.getAttribute('x2')) - Number(el.getAttribute('x1'))).toBe(80);
    expect(message()).toMatch(/80% of the diameter/);
  });

  it('stays active with the retry text when released away from the centre, and completes at the centre', () => {
    const el = chord();
    pointer(el, 'pointerdown', 150, clientY(80));
    pointer(el, 'pointermove', 150, clientY(90));
    pointer(el, 'pointerup', 150, clientY(90));
    expect(resolved).not.toHaveBeenCalled();
    expect(message()).toContain('That is outside the circle');
    pointer(el, 'pointerdown', 150, clientY(90));
    pointer(el, 'pointermove', 150, clientY(101)); // |d| = 1 <= tolerance 4: snaps to the diameter
    pointer(el, 'pointerup', 150, clientY(101));
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
  });

  it('never lets the chord leave the circle', () => {
    const el = chord();
    pointer(el, 'pointerdown', 150, clientY(80));
    pointer(el, 'pointermove', 150, clientY(400));
    expect(Number(el.getAttribute('y1'))).toBe(150);
    expect(el.getAttribute('x1')).toBe('100');
    expect(el.getAttribute('x2')).toBe('100');
  });

  it('turns a solid by dragging and completes once the authored turn is reached', () => {
    const el = addObject(1, { left: 100, top: 100, width: 200, height: 200 }, 'g');
    controller.update(1, [descriptor({ mode: InteractionMode.ROTATE_SOLID, objectId: 1, flags: 1, snapRadius: 90 })], 1, () => true);
    pointer(el, 'pointerdown', 200, 200);
    pointer(el, 'pointermove', 230, 200); // 30 px * 0.6 deg
    pointer(el, 'pointerup', 230, 200);
    expect(orientation[0]).toBe(180);
    expect(resolved).not.toHaveBeenCalled();
    expect(message()).toContain('That is outside the circle'); // the retry text, shown as a hint
    pointer(el, 'pointerdown', 230, 200);
    pointer(el, 'pointermove', 380, 200); // 150 px = 90 degrees in total with the first drag
    pointer(el, 'pointerup', 380, 200);
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
    expect(orientation).toEqual([0, 0]); // no persist flag: the authored view returns
  });

  it('clamps pitch and supports arrow keys without scrubbing the lesson', () => {
    const el = addObject(1, { left: 100, top: 100, width: 200, height: 200 }, 'g');
    controller.update(1, [descriptor({ mode: InteractionMode.ROTATE_SOLID, objectId: 1, flags: 0, snapRadius: 0 })], null, () => true);
    for (let i = 0; i < 20; i++) key(el, 'ArrowDown');
    expect(orientation[1]).toBe(850);
    const stopped = new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    el.dispatchEvent(stopped);
    expect(stopped.defaultPrevented).toBe(true);
    expect(orientation[0]).toBe(150);
    key(el, 'Enter'); // exploration ends on an explicit confirmation
    expect(resolved.mock.calls).toEqual([[1, 'completed']]);
  });
});
