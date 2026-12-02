import { InteractionAxis, InteractionFlag, InteractionMode, SOLID_FACE_IDS } from '@vession/protocol';
import type { InteractionDescriptor } from '@vession/runtime';

/**
 * Object-First Interaction controller (ADR 0025). One interaction is active at a time. It binds
 * to the rendered element of an authored object, never to a detached control, and only moves a
 * transient visual offset: the lesson state, the timeline and the original bytes are untouched.
 * The controller is DOM-only and deterministic; it makes no network or AI call.
 */
export interface InteractionHost {
  /** The board element that contains the rendered objects. */
  readonly stage: HTMLElement;
  /** Optional container for controls outside the board. */
  readonly controlsContainer?: HTMLElement;
  text(stringId: number): string;
  /** Current logical position (geometry x, y) of an object, if it has one. */
  position(objectId: number): [number, number] | null;
  /** Called once when the student completes or skips; the player resumes the clock for blocking cues. */
  resolved(descriptor: InteractionDescriptor, how: 'completed' | 'skipped'): void;
  /** Authored geometry of an object (circle [cx,cy,r], line [x1,y1,x2,y2]), for the built-in bindings. */
  geometry(objectId: number): readonly unknown[] | null;
  /** Current [yawTenths, pitchTenths] of a 3D solid, including any learner override. */
  orientation(objectId: number): readonly [number, number];
  /** Set (or with null clear) the learner's orientation override for a solid, then redraw. */
  setOrientation(objectId: number, value: readonly [number, number] | null): void;
  /** The bounded definition of a simulation variable, for DRAG_PARAM (B02). */
  simVariable(simId: number, varId: number): { minMilli: number; maxMilli: number; stepMilli: number; valueMilli: number } | null;
  /** Drive a simulation variable from a parameter drag; false if the evaluator rejected it. */
  setSimVariable(simId: number, varId: number, valueMilli: number): boolean;
}

const KEY_STEP = 10;
/** Solid rotation: tenths of a degree per screen pixel, key step, and the usable pitch range. */
const ROTATE_TENTHS_PER_PX = 6;
const ROTATE_KEY_TENTHS = 150;
const PITCH_LIMIT = 850;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Comfortable touch target (R03/H07). Smaller objects get an invisible halo, not bigger geometry. */
const MIN_TOUCH_PX = 44;
/** Floor for an authored snap tolerance, in screen pixels, mapped back into logical units. */
const MIN_SNAP_PX = 6;
/**
 * Degenerate tangent policy (R2-03): `|d|` is clamped to the radius itself, so at the rim the
 * chord becomes the tangent point and its two endpoints coincide. That is recoverable rather
 * than a trap, because dragging reads the pointer through the parent matrix and never the
 * chord's own box, so the student can always pull a collapsed chord back into the circle.
 */
const CHORD_D_LIMIT = 1;
/** Keyboard step when turning a free-angle chord: 5 degrees. */
const CHORD_KEY_RADIANS = Math.PI / 36;
/** DRAG_PARAM: one arrow-key press moves the variable by this fraction of its range. */
const PARAM_KEY_FRACTION = 0.05;

interface Matrix { a: number; b?: number; c?: number; d: number; e: number; f: number; inverse(): Matrix }

export class InteractionController {
  private current: InteractionDescriptor | null = null;
  private currentScene = -1;
  private readonly done = new Set<string>();
  private el: Element | null = null;
  private targetEl: Element | null = null;
  /** Decorated element -> its invisible hit halo, for objects too small to tap comfortably. */
  private readonly pads = new Map<Element, Element>();
  /** Board objects whose pointer events are suppressed while this interaction is live. */
  private readonly muted = new Set<SVGElement>();
  private readonly bar: HTMLElement;
  private readonly message: HTMLElement;
  private readonly skip: HTMLButtonElement;
  private pointerId: number | null = null;
  private startLocal: { x: number; y: number } | null = null;
  private offset = { x: 0, y: 0 };
  private lastValid = { x: 0, y: 0 };
  private selected = false;
  private orig = '';
  private applied: string | null = null;
  private revealed = false;
  private destroyed = false;
  /** CHORD_DRAG: signed distance of the chord from the circle centre, in logical units. */
  private chordD: number | null = null;
  /** CHORD_DRAG: the chord's unit normal. Null until set; the horizontal default is (0, 1). */
  private chordN: { x: number; y: number } | null = null;
  /** PICK_FACE: the face element the student has focused or last picked, for feedback only. */
  private pickedFace: Element | null = null;
  /**
   * Completed, persisted chord results keyed by chord object id; transient learner state only.
   * `authored` is the object's authored geometry at the moment the result was held, so a later
   * authored write to the same object can be recognised and the hold released.
   */
  private readonly held = new Map<number, { d: number; n: { x: number; y: number }; circleId: number; authored: string }>();
  /** Incremented on every activation; `finish` resolves a generation at most once. */
  private generation = 0;
  private resolvedGeneration: number | null = null;
  /** ROTATE_SOLID: pointer start and orientation at the start, plus total turning so far (tenths of a degree). */
  private spin: { x: number; y: number; yaw: number; pitch: number } | null = null;
  private turned = 0;

  constructor(private readonly host: InteractionHost) {
    const doc = host.stage.ownerDocument;
    this.bar = doc.createElement('div');
    this.bar.className = 'vp-interaction';
    this.bar.hidden = true;
    this.message = doc.createElement('span');
    this.message.setAttribute('role', 'status');
    this.message.setAttribute('aria-live', 'polite');
    this.skip = doc.createElement('button');
    this.skip.type = 'button';
    this.skip.textContent = 'Skip this activity';
    this.skip.addEventListener('click', this.onSkip);
    this.bar.append(this.message, this.skip);
    if (host.controlsContainer) host.controlsContainer.insertBefore(this.bar, host.stage.nextSibling);
    else host.stage.append(this.bar);
  }

  /** The id of the interaction that currently owns input, or null. */
  get activeId(): number | null { return this.current?.id ?? null; }

  /**
   * Call after every draw. `blockingId` is the interaction holding the clock (from the
   * controller), if any. Re-applies affordances the renderer may have reset.
   */
  update(sceneId: number, interactions: readonly InteractionDescriptor[], blockingId: number | null, objectExists: (id: number) => boolean): void {
    if (this.destroyed) return;
    if (sceneId !== this.currentScene) { this.reset(); this.currentScene = sceneId; this.done.clear(); }
    let next: InteractionDescriptor | null = null;
    // A resolved interaction is never re-armed, blocking included. The player clears its blocking
    // id only after `resolved` has been handled, so a redraw in between used to re-activate an
    // activity the student had just finished, and a second completion resumed the clock twice.
    if (blockingId !== null) next = interactions.find((i) => i.id === blockingId && !this.done.has(this.key(i.id))) ?? null;
    else {
      for (const item of interactions) {
        if ((item.flags & InteractionFlag.BLOCKING) === 0 && !this.done.has(this.key(item.id))) next = item;
      }
    }
    if (next && !objectExists(next.objectId)) next = null;
    if (next?.id !== this.current?.id) { this.deactivate(); if (next) this.activate(next); }
    else if (this.current) { this.bind(); this.reapplyOffset(); }
    if (this.held.size > 0) this.reapplyHeld();
  }

  /** Seek, scene change, clear, reset: drop input, capture and transient feedback. */
  reset(): void {
    this.deactivate();
    this.done.clear();
    this.held.clear();
  }

  /**
   * Re-write held chord endpoints onto freshly redrawn elements, from the same circle-local
   * maths `paintChordWith` uses. This is the whole of the `hold` persistence policy: the result
   * lives here, in the learner-state layer, and is laid back over the authored drawing after
   * every redraw. Lesson state, the decoded timeline and the lesson bytes are never touched.
   */
  private reapplyHeld(): void {
    for (const [objectId, { d, n, circleId, authored }] of this.held) {
      // Precedence: the authored timeline wins on an explicit later write. If the lesson has
      // since moved or morphed this object, the student's held result is released and the
      // authored drawing stands, rather than the hold overriding the author for ever.
      if (this.authoredGeometry(objectId) !== authored) { this.held.delete(objectId); continue; }
      const el = this.find(objectId);
      const g = this.host.geometry(circleId) ?? [];
      if (!el || el.namespaceURI !== SVG_NS) continue;
      const cx = Number(g[0]) || 0, cy = Number(g[1]) || 0, r = Math.max(1, Number(g[2]) || 1);
      const dd = Math.min(r * CHORD_D_LIMIT, Math.max(-r * CHORD_D_LIMIT, d));
      const [x1, y1, x2, y2] = InteractionController.endpoints(cx, cy, r, dd, n);
      const set = (k: string, v: number): void => { el.setAttribute(k, String(Math.round(v * 100) / 100)); };
      set('x1', x1); set('y1', y1); set('x2', x2); set('y2', y2);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.reset();
    this.skip.removeEventListener('click', this.onSkip);
    this.bar.remove();
    this.destroyed = true;
  }

  /* ------------------------------------------------------------ lifecycle */

  /** Learner state is keyed by scene and interaction, never by object alone (R2-03). */
  private key(interactionId: number): string { return `${this.currentScene}:${interactionId}`; }

  /**
   * An object's AUTHORED geometry as a comparable string. The host returns the reducer's own
   * geometry, which `SET_GEOM` and `MORPH` write at their start tick, so a change here means the
   * lesson wrote the object and any held learner result for it is stale.
   */
  private authoredGeometry(objectId: number): string {
    return JSON.stringify(this.host.geometry(objectId) ?? null);
  }

  private activate(d: InteractionDescriptor): void {
    this.current = d;
    // One activation resolves at most once. Every path to `finish` checks this token, so a late
    // pointer-up arriving after an Enter press, or a stale callback, cannot resume the clock twice.
    this.generation += 1;
    this.resolvedGeneration = null;
    this.offset = { x: 0, y: 0 };
    this.lastValid = { x: 0, y: 0 };
    this.selected = false;
    this.revealed = false;
    this.chordD = null;
    this.chordN = null;
    this.pickedFace = null;
    this.spin = null;
    this.turned = 0;
    this.bar.hidden = false;
    this.skip.hidden = (d.flags & InteractionFlag.BLOCKING) === 0 && d.mode === InteractionMode.TAP_REVEAL;
    this.say(this.host.text(d.promptStringId));
    this.bind();
  }

  private deactivate(): void {
    this.releasePointer();
    this.restore();
    this.dropBuiltIn(false);
    this.unbind();
    this.current = null;
    this.selected = false;
    this.bar.hidden = true;
    this.message.textContent = '';
  }

  private find(objectId: number): Element | null {
    return this.host.stage.querySelector(`[data-object-id="${objectId}"]`);
  }

  private listen(el: Element, on: boolean): void {
    const method = on ? 'addEventListener' : 'removeEventListener';
    el[method]('pointerdown', this.onDown as EventListener);
    el[method]('pointermove', this.onMove as EventListener);
    el[method]('pointerup', this.onUp as EventListener);
    el[method]('pointercancel', this.onCancel as EventListener);
    el[method]('lostpointercapture', this.onCancel as EventListener);
    el[method]('keydown', this.onKey as EventListener);
    el[method]('click', this.onClick as EventListener);
  }

  /** (Re)attach to the rendered element; the renderer may have replaced or stripped it. */
  private bind(): void {
    const d = this.current;
    if (!d) return;
    const el = this.find(d.objectId);
    if (el !== this.el) {
      this.unbind();
      this.el = el;
      if (el) this.listen(el, true);
    }
    if (this.el) this.decorate(this.el, true, d.promptStringId);
    if (d.mode === InteractionMode.DRAG_DROP) {
      const target = this.find(d.targetId);
      if (target !== this.targetEl) {
        this.targetEl?.removeEventListener('click', this.onTargetClick as EventListener);
        this.targetEl?.removeEventListener('keydown', this.onKey as EventListener);
        this.targetEl = target;
        target?.addEventListener('click', this.onTargetClick as EventListener);
        target?.addEventListener('keydown', this.onKey as EventListener);
      }
      if (this.targetEl) this.decorate(this.targetEl, false, d.promptStringId);
    }
    this.muteBystanders();
  }

  /**
   * Make every other board object transparent to the pointer while an interaction is live.
   *
   * Without this, any object painted later - typically the object's own label - sits on top and
   * swallows the gesture, so the student drags and nothing happens. Hit order then depends on paint
   * order rather than on what the author made interactive. Muting the bystanders makes the outcome
   * deterministic and matches the rule that only enabled, visible, current-scene objects respond.
   * Purely visual: nothing moves, and `undecorate` restores every element it touched.
   */
  private muteBystanders(): void {
    const svg = this.host.stage.querySelector('svg');
    if (!svg) return;
    const nodes = svg.querySelectorAll<SVGElement>('[data-object-id], [data-vp-pad]');
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes.item(i);
      if (node === this.el || node === this.targetEl || this.pads.get(this.el!) === node) continue;
      if (node.style.pointerEvents === 'none') continue;
      this.muted.add(node);
      node.style.pointerEvents = 'none';
    }
  }

  private unmuteBystanders(): void {
    for (const node of this.muted) node.style.pointerEvents = '';
    this.muted.clear();
  }

  private unbind(): void {
    const el = this.el;
    if (el) {
      this.listen(el, false);
      this.undecorate(el);
    }
    if (this.targetEl) {
      this.targetEl.removeEventListener('click', this.onTargetClick as EventListener);
      this.targetEl.removeEventListener('keydown', this.onKey as EventListener);
      this.undecorate(this.targetEl);
    }
    this.unmuteBystanders();
    this.el = null;
    this.targetEl = null;
  }

  /** Visible, non-color affordance: dashed outline plus focus support; geometry is unchanged. */
  private decorate(el: Element, primary: boolean, promptId: number): void {
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', primary ? this.host.text(promptId) : 'Drop target');
    el.setAttribute('data-vp-interactive', primary ? 'object' : 'target');
    if (primary && this.current && this.current.mode !== InteractionMode.TAP_REVEAL && this.current.mode !== InteractionMode.TAP_SELECT) {
      el.setAttribute('aria-pressed', String(this.selected));
    }
    const style = (el as HTMLElement).style;
    if (style) {
      style.cursor = primary && this.current && this.current.mode >= InteractionMode.DRAG_MOVE && this.current.mode <= InteractionMode.DRAG_DROP ? 'grab' : 'pointer';
      if (primary) style.touchAction = 'none';
      style.outline = primary ? '2px dashed currentColor' : '2px dotted currentColor';
      style.outlineOffset = '3px';
      // The board default is an unfilled shape, which would otherwise be hit-testable only on its
      // 2px stroke. This also makes an authored transparent hotspot over an image tappable.
      style.pointerEvents = 'all';
    }
    this.pad(el);
  }

  private undecorate(el: Element): void {
    for (const name of ['tabindex', 'role', 'aria-label', 'aria-pressed', 'data-vp-interactive']) el.removeAttribute(name);
    const style = (el as HTMLElement).style;
    if (style) {
      style.cursor = ''; style.touchAction = ''; style.outline = ''; style.outlineOffset = ''; style.pointerEvents = '';
    }
    this.removePad(el);
  }

  private removePad(el: Element): void {
    const padEl = this.pads.get(el);
    if (!padEl) return;
    this.listen(padEl, false);
    padEl.remove();
    this.pads.delete(el);
  }

  /**
   * Give a small object a comfortable touch target (R03.1, H07) with an invisible sibling that
   * carries a wide transparent stroke. The authored geometry and the visible drawing never change;
   * the pad only widens where a pointer counts as a hit.
   */
  private pad(el: Element): void {
    const parent = el.parentNode as Element | null;
    if (!parent || el.namespaceURI !== SVG_NS) return;
    let box: { width: number; height: number };
    try { box = (el as SVGGraphicsElement).getBBox(); } catch { return; }
    const m = this.parentMatrix();
    const scale = m ? Math.abs(m.a) : 1;
    const shortest = Math.min(box.width, box.height) * scale;
    if (!Number.isFinite(shortest) || shortest >= MIN_TOUCH_PX) { this.removePad(el); return; }
    let padEl = this.pads.get(el);
    if (!padEl || padEl.tagName !== el.tagName) {
      if (padEl) { this.listen(padEl, false); padEl.remove(); }
      padEl = this.host.stage.ownerDocument.createElementNS(SVG_NS, el.tagName);
      this.pads.set(el, padEl);
      if (el === this.el) this.listen(padEl, true); // the halo behaves exactly like the object
    }
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes.item(i)!;
      if (attr.name !== 'style' && attr.name !== 'data-object-id' && attr.name !== 'tabindex') padEl.setAttribute(attr.name, attr.value);
    }
    // The halo is a hit area, not a second object: it must not repeat the object's semantics.
    for (const name of ['role', 'aria-label', 'aria-pressed', 'data-vp-interactive']) padEl.removeAttribute(name);
    padEl.setAttribute('data-vp-pad', '');
    padEl.setAttribute('fill', 'transparent');
    padEl.setAttribute('stroke', 'transparent');
    padEl.setAttribute('stroke-width', String(Math.max(1, (MIN_TOUCH_PX - shortest) / scale)));
    padEl.setAttribute('aria-hidden', 'true');
    (padEl as unknown as HTMLElement).style.pointerEvents = 'all';
    // A group object (an arrow is a line plus a head) draws through its children. A shallow copy
    // is an empty group that hits nothing, so a thin arrow could only be grabbed on its own stroke.
    // Copy the children, strip their object ids and dash settings, and make each one a wide
    // transparent hit area. Rebuilt every pass because a simulation re-derives the geometry.
    if (el.children.length > 0) {
      const width = padEl.getAttribute('stroke-width')!;
      const clones = Array.from(el.children).map((child) => {
        const clone = child.cloneNode(true) as Element;
        for (const node of [clone, ...Array.from(clone.querySelectorAll('*'))]) {
          for (const name of ['data-object-id', 'pathLength', 'stroke-dasharray', 'stroke-dashoffset']) node.removeAttribute(name);
          node.setAttribute('fill', 'transparent');
          node.setAttribute('stroke', 'transparent');
          node.setAttribute('stroke-width', width);
          node.setAttribute('pointer-events', 'all');
        }
        return clone;
      });
      padEl.replaceChildren(...clones);
    }
    if (padEl.parentNode !== parent) parent.insertBefore(padEl, el);
  }

  private say(text: string): void { this.message.textContent = text; }

  /* ----------------------------------------------------- coordinates / pose */

  /**
   * The parent's screen matrix, or null when it cannot carry a pointer reliably. A collapsed
   * or near-collapsed axis (an object animated through scale 0, or a group fitted into a
   * zero-height region) makes the inverse explode or not exist, so the contract is to disable
   * hit mapping rather than crash or drop the pointer somewhere absurd. Both axes are checked:
   * only `a` was, so a zero `d` reached `inverse()` and threw.
   */
  private parentMatrix(): Matrix | null {
    const parent = (this.el?.parentNode ?? null) as unknown as { getScreenCTM?: () => Matrix | null } | null;
    const m = parent && typeof parent.getScreenCTM === 'function' ? parent.getScreenCTM() : null;
    if (!m) return null;
    const usable = (v: number): boolean => Number.isFinite(v) && Math.abs(v) >= 1e-6;
    return usable(m.a * m.d - (m.b ?? 0) * (m.c ?? 0)) ? m : null;
  }

  /** Pointer in the object's parent coordinate system (scene/group logical units). */
  private toLocal(clientX: number, clientY: number): { x: number; y: number } | null {
    const m = this.parentMatrix();
    if (!m) return null;
    let inv: Matrix;
    try { inv = m.inverse(); } catch { return null; }
    const x = inv.a * clientX + (inv.c ?? 0) * clientY + inv.e;
    const y = (inv.b ?? 0) * clientX + inv.d * clientY + inv.f;
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  private isSvgObject(): boolean { return !!this.el && this.el.namespaceURI === SVG_NS && this.parentMatrix() !== null; }

  private applyOffset(): void {
    const el = this.el;
    if (!el) return;
    this.restore();
    if (this.offset.x === 0 && this.offset.y === 0) return;
    this.orig = el.getAttribute('transform') ?? '';
    this.applied = `translate(${this.offset.x} ${this.offset.y}) ${this.orig}`.trim();
    el.setAttribute('transform', this.applied);
  }

  private reapplyOffset(): void {
    if (this.current?.mode === InteractionMode.CHORD_DRAG && this.chordD !== null) { this.paintChord(this.chordD); return; }
    const el = this.el;
    if (!el || (this.offset.x === 0 && this.offset.y === 0)) return;
    if (this.applied !== null && el.getAttribute('transform') === this.applied) return;
    this.applied = null; // the renderer redrew the element; layer the offset on its value again
    this.applyOffset();
  }

  private restore(): void {
    const el = this.el;
    if (el && this.applied !== null && el.getAttribute('transform') === this.applied) {
      if (this.orig) el.setAttribute('transform', this.orig); else el.removeAttribute('transform');
    }
    this.applied = null;
  }

  private clamp(dx: number, dy: number): { x: number; y: number } {
    const d = this.current!;
    let x = dx, y = dy;
    const axis = (d.flags & InteractionFlag.AXIS_MASK) >> InteractionFlag.AXIS_SHIFT;
    if (axis === InteractionAxis.X) y = 0;
    if (axis === InteractionAxis.Y) x = 0;
    const base = this.host.position(d.objectId);
    if (d.bounds.length === 4 && base) {
      const [x0, y0, x1, y1] = d.bounds as [number, number, number, number];
      x = Math.min(x1 - base[0], Math.max(x0 - base[0], x));
      y = Math.min(y1 - base[1], Math.max(y0 - base[1], y));
    }
    return { x, y };
  }

  /* ---------------------------------------------------------------- input */

  private movable(): boolean {
    const d = this.current;
    return !!d && (d.mode === InteractionMode.DRAG_MOVE || d.mode === InteractionMode.DRAG_DROP
      || d.mode === InteractionMode.CHORD_DRAG || d.mode === InteractionMode.ROTATE_SOLID
      || d.mode === InteractionMode.DRAG_PARAM) && this.isSvgObject();
  }

  private readonly onDown = (e: PointerEvent): void => {
    const d = this.current;
    if (!d || this.pointerId !== null || !this.el) return; // one pointer only
    // Clicking an SVG element does not focus it the way clicking a button does, so a student who
    // starts with the mouse and then reaches for the arrow keys would find them scrubbing the
    // lesson instead of turning the object. Taking focus on the press hands the keyboard route
    // over at the moment the student touches the object.
    (this.el as Partial<HTMLElement>).focus?.({ preventScroll: true });
    if (!this.movable()) return;
    const local = this.toLocal(e.clientX, e.clientY);
    if (!local) return;
    this.pointerId = e.pointerId;
    if (d.mode === InteractionMode.ROTATE_SOLID) {
      const o = this.host.orientation(d.objectId);
      this.spin = { x: e.clientX, y: e.clientY, yaw: o[0], pitch: o[1] };
    }
    this.startLocal = { x: local.x - this.offset.x, y: local.y - this.offset.y };
    this.lastValid = { ...this.offset };
    try { (this.el as Element).setPointerCapture(e.pointerId); } catch { /* capture is best effort */ }
    e.preventDefault();
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId || !this.startLocal) return;
    const d = this.current;
    if (d?.mode === InteractionMode.ROTATE_SOLID && this.spin) {
      this.rotateTo(this.spin.yaw + (e.clientX - this.spin.x) * ROTATE_TENTHS_PER_PX, this.spin.pitch + (e.clientY - this.spin.y) * ROTATE_TENTHS_PER_PX);
      return;
    }
    const local = this.toLocal(e.clientX, e.clientY);
    if (!local) return;
    if (d?.mode === InteractionMode.CHORD_DRAG) { this.setChordFromPoint(local); return; }
    // B02: the object itself is not offset. The drag sets a bounded simulation variable and the
    // existing evaluator re-derives every bound geometry and label from it.
    if (d?.mode === InteractionMode.DRAG_PARAM) { this.setParamFromPoint(d, local); return; }
    this.offset = this.clamp(local.x - this.startLocal.x, local.y - this.startLocal.y);
    this.applyOffset(); // only this element changes; no board re-render per move
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.releasePointer();
    this.evaluate(e.clientX, e.clientY);
  };

  /** Cancel, lost capture, teardown: restore the last valid position and keep the activity open. */
  private readonly onCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    this.releasePointer();
    if (this.current?.mode === InteractionMode.CHORD_DRAG || this.current?.mode === InteractionMode.ROTATE_SOLID) return; // the pose already shown is valid
    this.offset = { ...this.lastValid };
    this.applyOffset();
  };

  private releasePointer(): void {
    if (this.pointerId !== null && this.el) {
      try { this.el.releasePointerCapture(this.pointerId); } catch { /* already released */ }
    }
    this.pointerId = null;
    this.startLocal = null;
    this.spin = null;
  }

  private readonly onClick = (e?: MouseEvent): void => {
    const d = this.current;
    if (!d) return;
    if (d.mode === InteractionMode.TAP_REVEAL) {
      this.revealed = !this.revealed;
      this.say(this.revealed ? this.host.text(d.successStringId) : this.host.text(d.promptStringId));
      if ((d.flags & InteractionFlag.BLOCKING) !== 0 && this.revealed) this.finish('completed', d.successStringId);
    } else if (d.mode === InteractionMode.TAP_SELECT) {
      this.finish('completed', d.successStringId);
    } else if (d.mode === InteractionMode.PICK_FACE) {
      // `detail` is 0 for a click the browser synthesised from Enter or Space on a focused
      // element, which carries no useful position: that route judges the focused face instead.
      const local = e && e.detail > 0 ? this.toLocal(e.clientX, e.clientY) : null;
      if (local) this.pickFaceAt(local); else this.judgeFace();
    } else if (!this.movable() && (d.mode === InteractionMode.DRAG_MOVE || d.mode === InteractionMode.DRAG_DROP)) {
      this.toggleSelect(); // non-SVG object: tap-select-then-tap-target
    }
  };

  private readonly onTargetClick = (): void => {
    const d = this.current;
    if (d && d.mode === InteractionMode.DRAG_DROP && this.selected) this.dropOnTarget();
  };

  private toggleSelect(): void {
    this.selected = !this.selected;
    this.el?.setAttribute('aria-pressed', String(this.selected));
    const d = this.current!;
    this.say(this.selected && d.mode === InteractionMode.DRAG_DROP ? 'Selected. Now choose the target.' : this.host.text(d.promptStringId));
  }

  /**
   * Keyboard: Enter/Space select or confirm, arrow keys move a draggable object.
   *
   * A key this handler acts on is also stopped from propagating. The player's own shortcuts bind
   * Space to play/pause and the arrows to seek, and they exempt only form controls, not a board
   * object. Without this, moving an object with the arrow keys would scrub the lesson at the same
   * time. Keys this handler does not use still reach the player and the page.
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    const d = this.current;
    if (!d) return;
    const onTarget = e.currentTarget === this.targetEl && e.currentTarget !== this.el;
    const consume = (): void => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Enter' || e.key === ' ') {
      consume();
      if (onTarget) { if (this.selected) this.dropOnTarget(); return; }
      if (d.mode === InteractionMode.TAP_REVEAL || d.mode === InteractionMode.TAP_SELECT) { this.onClick(); return; }
      if (d.mode === InteractionMode.PICK_FACE) { this.judgeFace(); return; }
      if (d.mode === InteractionMode.DRAG_DROP) { this.toggleSelect(); return; }
      if (d.mode === InteractionMode.DRAG_MOVE || d.mode === InteractionMode.DRAG_PARAM) this.finish('completed', d.successStringId);
      if (d.mode === InteractionMode.CHORD_DRAG) this.evaluateChord();
      if (d.mode === InteractionMode.ROTATE_SOLID) this.evaluateSolid(true);
      return;
    }
    if (d.mode === InteractionMode.ROTATE_SOLID && this.movable() && e.key.startsWith('Arrow')) {
      consume();
      const o = this.host.orientation(d.objectId);
      const dyaw = e.key === 'ArrowLeft' ? -ROTATE_KEY_TENTHS : e.key === 'ArrowRight' ? ROTATE_KEY_TENTHS : 0;
      const dpitch = e.key === 'ArrowUp' ? -ROTATE_KEY_TENTHS : e.key === 'ArrowDown' ? ROTATE_KEY_TENTHS : 0;
      this.rotateTo(o[0] + dyaw, o[1] + dpitch);
      this.evaluateSolid(false);
      return;
    }
    if (d.mode === InteractionMode.DRAG_PARAM && this.movable() && e.key.startsWith('Arrow')) {
      const variable = this.host.simVariable(d.targetId, d.snapRadius);
      if (!variable) return;
      consume();
      const step = Math.max(variable.stepMilli, Math.round((variable.maxMilli - variable.minMilli) * PARAM_KEY_FRACTION));
      const delta = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : -step;
      this.host.setSimVariable(d.targetId, d.snapRadius, variable.valueMilli + delta);
      return;
    }
    if (d.mode === InteractionMode.CHORD_DRAG && this.movable() && e.key.startsWith('Arrow')) {
      const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
      // Up and down move the chord across the circle; with the free-angle flag, left and right
      // turn it. Without that flag the chord is horizontal and the sideways keys do nothing here,
      // so they are left to the player's own shortcuts.
      if (!vertical && !this.freeAngle()) return;
      consume();
      if (vertical) { this.setChord((this.chordD ?? this.startChordD()) + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP)); return; }
      const n = this.chordNormal();
      const a = Math.atan2(n.y, n.x) + (e.key === 'ArrowRight' ? CHORD_KEY_RADIANS : -CHORD_KEY_RADIANS);
      this.setChord(this.chordD ?? this.startChordD(), { x: Math.cos(a), y: Math.sin(a) });
      return;
    }
    if (d.mode === InteractionMode.PICK_FACE && e.key.startsWith('Arrow')) {
      consume();
      this.stepFace(e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (onTarget || !this.movable() || !e.key.startsWith('Arrow')) return;
    consume();
    const step = KEY_STEP;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    this.offset = this.clamp(this.offset.x + dx, this.offset.y + dy);
    this.lastValid = { ...this.offset };
    this.applyOffset();
  };

  /* ------------------------------------------------------------- outcomes */

  /**
   * Map a pointer position to a bounded simulation variable (B02). The authored `bounds` rectangle
   * is the drag extent in logical units; the axis flag picks x or y, the free-angle flag maps the
   * angle about the rectangle's centre, and with neither the radius from that centre is used.
   * Clamping, the step grid and every dependent geometry come from the existing evaluator.
   */
  private setParamFromPoint(d: InteractionDescriptor, local: { x: number; y: number }): void {
    const variable = this.host.simVariable(d.targetId, d.snapRadius);
    const b = d.bounds;
    if (!variable || b.length !== 4) return;
    const [x0, y0, x1, y1] = b as [number, number, number, number];
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const axis = (d.flags & InteractionFlag.AXIS_MASK) >> InteractionFlag.AXIS_SHIFT;
    let t: number;
    if ((d.flags & InteractionFlag.FREE_ANGLE) !== 0) {
      const degrees = (Math.atan2(local.y - cy, local.x - cx) * 180 / Math.PI + 360) % 360;
      t = degrees / 360;
    } else if (axis === InteractionAxis.X) t = (local.x - x0) / (x1 - x0);
    else if (axis === InteractionAxis.Y) t = (local.y - y0) / (y1 - y0);
    else {
      const reach = Math.max(1e-6, Math.min(x1 - x0, y1 - y0) / 2);
      t = Math.hypot(local.x - cx, local.y - cy) / reach;
    }
    const clamped = Math.max(0, Math.min(1, t));
    const value = Math.round(variable.minMilli + (variable.maxMilli - variable.minMilli) * clamped);
    this.host.setSimVariable(d.targetId, d.snapRadius, value);
  }

  private evaluate(clientX: number, clientY: number): void {
    const d = this.current;
    if (!d) return;
    if (d.mode === InteractionMode.DRAG_MOVE) {
      this.lastValid = { ...this.offset };
      this.finish('completed', d.successStringId);
      return;
    }
    if (d.mode === InteractionMode.CHORD_DRAG) { this.evaluateChord(); return; }
    if (d.mode === InteractionMode.ROTATE_SOLID) { this.evaluateSolid(false); return; }
    if (d.mode === InteractionMode.DRAG_PARAM) { this.finish('completed', d.successStringId); return; }
    if (d.mode !== InteractionMode.DRAG_DROP) return;
    const m = this.parentMatrix();
    const target = this.targetEl;
    if (!m || !target) { this.retry(); return; }
    const r = target.getBoundingClientRect();
    const slack = d.snapRadius * Math.abs(m.a);
    const inside = clientX >= r.left - slack && clientX <= r.right + slack && clientY >= r.top - slack && clientY <= r.bottom + slack;
    if (inside) this.dropOnTarget(); else this.retry();
  }

  /** Snap the object's centre to the target's centre, then complete. */
  private dropOnTarget(): void {
    const d = this.current;
    const m = this.parentMatrix();
    if (!d || !this.el || !this.targetEl || !m) return;
    const a = this.el.getBoundingClientRect();
    const t = this.targetEl.getBoundingClientRect();
    const scale = Math.abs(m.a);
    this.offset = {
      x: this.offset.x + ((t.left + t.width / 2) - (a.left + a.width / 2)) / scale,
      y: this.offset.y + ((t.top + t.height / 2) - (a.top + a.height / 2)) / scale,
    };
    this.lastValid = { ...this.offset };
    this.applyOffset();
    this.finish('completed', d.successStringId);
  }

  /** Wrong placement: say why in the board, return to the last valid pose, stay active. No penalty. */
  private retry(): void {
    const d = this.current;
    if (!d) return;
    this.offset = { ...this.lastValid };
    this.applyOffset();
    this.selected = false;
    this.say(this.host.text(d.retryStringId));
  }

  /* -------------------------------------------------- built-in bindings (ADR 0031) */

  private circle(): { cx: number; cy: number; r: number } {
    const g = this.host.geometry(this.current?.targetId ?? 0) ?? [];
    return { cx: Number(g[0]) || 0, cy: Number(g[1]) || 0, r: Math.max(1, Number(g[2]) || 1) };
  }

  /**
   * A chord of the circle, in the circle's own local coordinates (R2-03).
   *
   * The chord is a unit normal `n` and a signed distance `d` from the centre. Its midpoint is
   * `c + d*n`, its direction is the perpendicular `t = (-n.y, n.x)`, and its half-length is
   * `h = sqrt(max(0, r^2 - d^2))`, so the endpoints are `c + d*n -/+ h*t`. With the horizontal
   * default `n = (0, 1)` this is exactly the arithmetic the player used before, which is why a
   * lesson written before R2-03 behaves identically.
   *
   * Degenerate policy: `|d|` is clamped to `D_LIMIT * r`, just inside the radius, so the chord
   * never collapses to the tangent point and leaves the student with an invisible object to drag.
   */
  private readonly DEFAULT_NORMAL = { x: 0, y: 1 };

  private chordNormal(): { x: number; y: number } { return this.chordN ?? this.DEFAULT_NORMAL; }

  private freeAngle(): boolean { return ((this.current?.flags ?? 0) & InteractionFlag.FREE_ANGLE) !== 0; }

  /** The chord's authored distance from the centre, used until the student has moved it. */
  private startChordD(): number {
    const g = this.host.geometry(this.current?.objectId ?? 0) ?? [];
    return (Number(g[1]) || 0) - this.circle().cy;
  }

  private static endpoints(cx: number, cy: number, r: number, d: number, n: { x: number; y: number }): [number, number, number, number] {
    const h = Math.sqrt(Math.max(0, r * r - d * d));
    const mx = cx + d * n.x, my = cy + d * n.y;
    const tx = n.y, ty = -n.x;
    return [mx - h * tx, my - h * ty, mx + h * tx, my + h * ty];
  }

  private paintChordWith(d: number, n: { x: number; y: number }): void {
    const el = this.el;
    if (!el) return;
    const { cx, cy, r } = this.circle();
    const [x1, y1, x2, y2] = InteractionController.endpoints(cx, cy, r, d, n);
    const set = (k: string, v: number): void => { el.setAttribute(k, String(Math.round(v * 100) / 100)); };
    set('x1', x1); set('y1', y1); set('x2', x2); set('y2', y2);
  }

  private paintChord(d: number): void { this.paintChordWith(d, this.chordNormal()); }

  private chordShare(d: number): number {
    const { r } = this.circle();
    return Math.round(Math.sqrt(Math.max(0, r * r - d * d)) / r * 100);
  }

  private setChord(raw: number, normal?: { x: number; y: number }): void {
    const { r } = this.circle();
    const d = Math.min(r * CHORD_D_LIMIT, Math.max(-r * CHORD_D_LIMIT, raw));
    if (normal) this.chordN = normal;
    this.chordD = d;
    this.paintChord(d);
    const angle = this.freeAngle() ? ` Tilt: ${Math.round(Math.atan2(this.chordNormal().x, this.chordNormal().y) * 180 / Math.PI)} degrees from level.` : '';
    this.say(`Chord length: ${this.chordShare(d)}% of the diameter. Distance from the centre: ${Math.round(Math.abs(d) / r * 100)}% of the radius.${angle}`);
  }

  /** Set the chord from a pointer in circle-local coordinates: the student drags its midpoint. */
  private setChordFromPoint(p: { x: number; y: number }): void {
    const { cx, cy } = this.circle();
    const vx = p.x - cx, vy = p.y - cy;
    if (!this.freeAngle()) { this.setChord(vy, this.DEFAULT_NORMAL); return; }
    const len = Math.hypot(vx, vy);
    // Too near the centre to read an angle from: keep the one already shown and sit on the centre.
    if (len < 1e-6) { this.setChord(0); return; }
    this.setChord(len, { x: vx / len, y: vy / len });
  }

  /**
   * The authored tolerance is in logical units, but at a small view scale it can be worth less
   * than a pixel, which no student can hit. The effective tolerance is the authored one or the
   * logical equivalent of a few screen pixels, whichever is larger, so the activity stays
   * winnable on a phone without ever becoming looser than the lesson asked for on a large screen.
   */
  private snapTolerance(authored: number): number {
    const scale = Math.abs(this.parentMatrix()?.a ?? 0);
    return scale > 1e-6 ? Math.max(authored, MIN_SNAP_PX / scale) : authored;
  }

  private evaluateChord(): void {
    const d = this.current;
    if (!d) return;
    const offset = this.chordD ?? this.startChordD();
    if (Math.abs(offset) <= this.snapTolerance(d.snapRadius)) {
      this.setChord(0);
      this.finish('completed', d.successStringId);
    } else {
      this.say(`${this.host.text(d.retryStringId)} (Chord length: ${this.chordShare(offset)}% of the diameter.)`);
    }
  }

  /* -------------------------------------------------------- PICK_FACE (ADR 0035) */

  /**
   * The drawn faces of the subject solid, nearest first.
   *
   * `solids.ts` emits visible faces far to near and tags each with its topological id, so document
   * order is draw order and reversing it puts the nearest face first. Only front-facing faces are
   * drawn at all, so hidden geometry is never in this list and can never be picked.
   */
  private faceElements(): Element[] {
    const el = this.el;
    if (!el) return [];
    return Array.from(el.querySelectorAll('[data-solid-face]')).reverse();
  }

  /** The face id this interaction wants, from the one-based index authored in `targetId`. */
  private wantedFace(): string | null {
    const d = this.current, el = this.el;
    if (!d || !el) return null;
    const shape = Number(el.getAttribute('data-solid-shape'));
      if (shape === 8) return `part-${d.targetId}`;
    return SOLID_FACE_IDS[shape]?.[d.targetId - 1] ?? null;
  }

  /** Even-odd point-in-polygon on a drawn face, in the solid's own coordinates. */
  private static hits(points: string, p: { x: number; y: number }): boolean {
    const pts: [number, number][] = [];
    for (const pair of points.trim().split(/\s+/)) {
      const [a, b] = pair.split(',').map(Number);
      if (Number.isFinite(a) && Number.isFinite(b)) pts.push([a as number, b as number]);
    }
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
      if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
    }
    return inside;
  }

  private highlightFace(face: Element | null): void {
    if (this.pickedFace && this.pickedFace !== face) {
      this.pickedFace.removeAttribute('data-vp-picked');
      this.pickedFace.setAttribute('stroke', 'none');
      this.pickedFace.removeAttribute('stroke-width');
    }
    this.pickedFace = face;
    if (!face) return;
    // Feedback is a thick accent outline on the face itself, next to the object and never over
    // the mathematics. Colour alone is never the message: the status line says it in words too.
    face.setAttribute('data-vp-picked', '');
    face.setAttribute('stroke', '#0057B8');
    face.setAttribute('stroke-width', '4');
  }

  /** Keyboard route: cycle the visible faces, nearest first, and name each one as it is focused. */
  private stepFace(delta: number): void {
    const faces = this.faceElements();
    if (faces.length === 0) return;
    const at = this.pickedFace ? faces.indexOf(this.pickedFace) : -1;
    const next = faces[((at + delta) % faces.length + faces.length) % faces.length]!;
    this.highlightFace(next);
    this.say(`Face ${next.getAttribute('data-solid-face')} of ${faces.length} you can see. Press Enter to choose it.`);
  }

  private pickFaceAt(local: { x: number; y: number }): void {
    const face = this.faceElements().find((f) => InteractionController.hits(f.getAttribute('points') ?? '', local)) ?? null;
    if (!face) { this.say('That is not one of the faces you can see. Try again on the solid itself.'); return; }
    this.highlightFace(face);
    this.judgeFace();
  }

  private judgeFace(): void {
    const d = this.current;
    if (!d || !this.pickedFace) return;
    const picked = this.pickedFace.getAttribute('data-solid-face');
    if (picked !== null && picked === this.wantedFace()) this.finish('completed', d.successStringId);
    else this.say(this.host.text(d.retryStringId)); // wrong answer keeps the pose and the activity open
  }

  private rotateTo(yaw: number, pitch: number): void {
    const d = this.current;
    if (!d) return;
    const before = this.host.orientation(d.objectId);
    const nextPitch = Math.min(PITCH_LIMIT, Math.max(-PITCH_LIMIT, pitch));
    this.turned += Math.abs(yaw - before[0]) + Math.abs(nextPitch - before[1]);
    this.host.setOrientation(d.objectId, [Math.round(yaw), Math.round(nextPitch)]);
  }

  /** Complete once the solid has been turned by the authored amount; exploration (snap 0) ends on Enter. */
  private evaluateSolid(confirm: boolean): void {
    const d = this.current;
    if (!d) return;
    const needed = d.snapRadius * 10;
    if (needed === 0 ? confirm : this.turned >= needed) { this.finish('completed', d.successStringId); return; }
    // Immediate feedback in words: how far the solid has been turned against what the lesson asks,
    // so "keep turning" is a measurable instruction rather than a guess.
    if (needed > 0) this.say(`${this.host.text(d.retryStringId)} (Turned ${Math.round(this.turned / 10)} of ${d.snapRadius} degrees.)`);
  }

  /** Clear the transient pose of a built-in binding unless the authored persist flag keeps it. */
  private dropBuiltIn(keep: boolean): void {
    const d = this.current;
    // Learner-state layer: a completed, persisted chord is remembered here (not in lesson state) and
    // re-applied after every redraw until a seek, scene change or reset clears it.
    if (d?.mode === InteractionMode.CHORD_DRAG && keep && this.chordD !== null) {
      this.held.set(d.objectId, { d: this.chordD, n: this.chordNormal(), circleId: d.targetId ?? 0, authored: this.authoredGeometry(d.objectId) });
    }
    if (d?.mode === InteractionMode.ROTATE_SOLID && !keep) this.host.setOrientation(d.objectId, null);
    if (d?.mode === InteractionMode.CHORD_DRAG && !keep && this.chordD !== null && this.el) this.paintChordWith(this.startChordD(), this.DEFAULT_NORMAL);
    if (d?.mode !== InteractionMode.CHORD_DRAG || !keep) { this.chordD = null; this.chordN = null; }
    // A face highlight is feedback, not an answer: it never outlives the activity.
    this.highlightFace(null);
    this.turned = 0;
  }

  private readonly onSkip = (): void => { this.finish('skipped', null); };

  private finish(how: 'completed' | 'skipped', messageId: number | null): void {
    const d = this.current;
    if (!d) return;
    // The lifecycle is inactive -> active -> (retry)* -> completed or skipped -> resume ONCE.
    // This is the gate on that last arrow: one activation resolves once, whichever path got here.
    if (this.resolvedGeneration === this.generation) return;
    this.resolvedGeneration = this.generation;
    const blocking = (d.flags & InteractionFlag.BLOCKING) !== 0;
    const keep = how === 'completed' && (d.flags & InteractionFlag.PERSIST) !== 0;
    if (!keep) { this.offset = { x: 0, y: 0 }; this.restore(); }
    this.dropBuiltIn(keep);
    this.done.add(this.key(d.id));
    if (messageId !== null && how === 'completed' && d.mode !== InteractionMode.TAP_REVEAL) this.say(this.host.text(messageId));
    this.releasePointer();
    if (blocking) {
      this.unbind();
      this.current = null;
      this.bar.hidden = true;
    } else if (d.mode !== InteractionMode.TAP_REVEAL) {
      this.unbind();
      this.current = null;
      // A skipped, non-blocking activity must not leave its prompt and Skip control on the board:
      // nothing is interactive any more. A completed one keeps its success text as feedback.
      if (how === 'skipped') { this.bar.hidden = true; this.message.textContent = ''; }
    }
    this.host.resolved(d, how);
  }
}
