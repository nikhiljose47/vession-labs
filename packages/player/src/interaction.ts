import { InteractionAxis, InteractionFlag, InteractionMode } from '@vession/protocol';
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
}

const KEY_STEP = 10;
/** Solid rotation: tenths of a degree per screen pixel, key step, and the usable pitch range. */
const ROTATE_TENTHS_PER_PX = 6;
const ROTATE_KEY_TENTHS = 150;
const PITCH_LIMIT = 850;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Comfortable touch target (R03/H07). Smaller objects get an invisible halo, not bigger geometry. */
const MIN_TOUCH_PX = 44;

interface Matrix { a: number; d: number; e: number; f: number; inverse(): Matrix }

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
  /** CHORD_DRAG: signed offset of the chord from the circle centre, in logical units. */
  private chordD: number | null = null;
  /** Completed, persisted chord results keyed by chord object id; transient learner state only. */
  private readonly held = new Map<number, { d: number; circleId: number }>();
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
    host.stage.append(this.bar);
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
    if (blockingId !== null) next = interactions.find((i) => i.id === blockingId) ?? null;
    else {
      for (const item of interactions) {
        if ((item.flags & InteractionFlag.BLOCKING) === 0 && !this.done.has(`${sceneId}:${item.id}`)) next = item;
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

  /** Re-write held chord endpoints onto freshly redrawn elements (circle-local geometry, same maths as paintChord). */
  private reapplyHeld(): void {
    for (const [objectId, { d, circleId }] of this.held) {
      const el = this.find(objectId);
      const g = this.host.geometry(circleId) ?? [];
      if (!el || el.namespaceURI !== SVG_NS) continue;
      const cx = Number(g[0]) || 0, cy = Number(g[1]) || 0, r = Math.max(1, Number(g[2]) || 1);
      const dd = Math.min(r, Math.max(-r, d));
      const h = Math.sqrt(Math.max(0, r * r - dd * dd));
      const set = (k: string, v: number): void => { el.setAttribute(k, String(Math.round(v * 100) / 100)); };
      set('x1', cx - h); set('x2', cx + h); set('y1', cy + dd); set('y2', cy + dd);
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

  private activate(d: InteractionDescriptor): void {
    this.current = d;
    this.offset = { x: 0, y: 0 };
    this.lastValid = { x: 0, y: 0 };
    this.selected = false;
    this.revealed = false;
    this.chordD = null;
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
    if (padEl.parentNode !== parent) parent.insertBefore(padEl, el);
  }

  private say(text: string): void { this.message.textContent = text; }

  /* ----------------------------------------------------- coordinates / pose */

  private parentMatrix(): Matrix | null {
    const parent = (this.el?.parentNode ?? null) as unknown as { getScreenCTM?: () => Matrix | null } | null;
    const m = parent && typeof parent.getScreenCTM === 'function' ? parent.getScreenCTM() : null;
    if (!m || !Number.isFinite(m.a) || m.a === 0) return null;
    return m;
  }

  /** Pointer in the object's parent coordinate system (scene/group logical units). */
  private toLocal(clientX: number, clientY: number): { x: number; y: number } | null {
    const m = this.parentMatrix();
    if (!m) return null;
    const inv = m.inverse();
    return { x: inv.a * clientX + inv.e, y: inv.d * clientY + inv.f };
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
      || d.mode === InteractionMode.CHORD_DRAG || d.mode === InteractionMode.ROTATE_SOLID) && this.isSvgObject();
  }

  private readonly onDown = (e: PointerEvent): void => {
    const d = this.current;
    if (!d || this.pointerId !== null || !this.el) return; // one pointer only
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
    if (d?.mode === InteractionMode.CHORD_DRAG) { this.setChord(local.y - this.circle().cy); return; }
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

  private readonly onClick = (): void => {
    const d = this.current;
    if (!d) return;
    if (d.mode === InteractionMode.TAP_REVEAL) {
      this.revealed = !this.revealed;
      this.say(this.revealed ? this.host.text(d.successStringId) : this.host.text(d.promptStringId));
      if ((d.flags & InteractionFlag.BLOCKING) !== 0 && this.revealed) this.finish('completed', d.successStringId);
    } else if (d.mode === InteractionMode.TAP_SELECT) {
      this.finish('completed', d.successStringId);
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
      if (d.mode === InteractionMode.DRAG_DROP) { this.toggleSelect(); return; }
      if (d.mode === InteractionMode.DRAG_MOVE) this.finish('completed', d.successStringId);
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
    if (d.mode === InteractionMode.CHORD_DRAG && this.movable() && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      consume();
      this.setChord((this.chordD ?? this.startChordD()) + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP));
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

  /** The chord's authored offset from the centre, used until the student has moved it. */
  private startChordD(): number {
    const g = this.host.geometry(this.current?.objectId ?? 0) ?? [];
    return (Number(g[1]) || 0) - this.circle().cy;
  }

  /** Write the chord endpoints from the circle equation: h = sqrt(r^2 - d^2), ends (cx -/+ h, cy + d). */
  private paintChord(d: number): void {
    const el = this.el;
    if (!el) return;
    const { cx, cy, r } = this.circle();
    const h = Math.sqrt(Math.max(0, r * r - d * d));
    const set = (k: string, v: number): void => { el.setAttribute(k, String(Math.round(v * 100) / 100)); };
    set('x1', cx - h); set('x2', cx + h); set('y1', cy + d); set('y2', cy + d);
  }

  private chordShare(d: number): number {
    const { r } = this.circle();
    return Math.round(Math.sqrt(Math.max(0, r * r - d * d)) / r * 100);
  }

  private setChord(raw: number): void {
    const { r } = this.circle();
    const d = Math.min(r, Math.max(-r, raw));
    this.chordD = d;
    this.paintChord(d);
    this.say(`Chord length: ${this.chordShare(d)}% of the diameter. Distance from the centre: ${Math.round(Math.abs(d) / r * 100)}% of the radius.`);
  }

  private evaluateChord(): void {
    const d = this.current;
    if (!d) return;
    const offset = this.chordD ?? this.startChordD();
    if (Math.abs(offset) <= d.snapRadius) {
      this.setChord(0);
      this.finish('completed', d.successStringId);
    } else {
      this.say(`${this.host.text(d.retryStringId)} (Chord length: ${this.chordShare(offset)}% of the diameter.)`);
    }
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
    if (needed > 0) this.say(this.host.text(d.retryStringId));
  }

  /** Clear the transient pose of a built-in binding unless the authored persist flag keeps it. */
  private dropBuiltIn(keep: boolean): void {
    const d = this.current;
    // Learner-state layer: a completed, persisted chord is remembered here (not in lesson state) and
    // re-applied after every redraw until a seek, scene change or reset clears it.
    if (d?.mode === InteractionMode.CHORD_DRAG && keep && this.chordD !== null) {
      this.held.set(d.objectId, { d: this.chordD, circleId: d.targetId ?? 0 });
    }
    if (d?.mode === InteractionMode.ROTATE_SOLID && !keep) this.host.setOrientation(d.objectId, null);
    if (d?.mode === InteractionMode.CHORD_DRAG && !keep && this.chordD !== null && this.el) this.paintChord(this.startChordD());
    if (d?.mode !== InteractionMode.CHORD_DRAG || !keep) this.chordD = null;
    this.turned = 0;
  }

  private readonly onSkip = (): void => { this.finish('skipped', null); };

  private finish(how: 'completed' | 'skipped', messageId: number | null): void {
    const d = this.current;
    if (!d) return;
    const blocking = (d.flags & InteractionFlag.BLOCKING) !== 0;
    const keep = how === 'completed' && (d.flags & InteractionFlag.PERSIST) !== 0;
    if (!keep) { this.offset = { x: 0, y: 0 }; this.restore(); }
    this.dropBuiltIn(keep);
    this.done.add(`${this.currentScene}:${d.id}`);
    if (messageId !== null && how === 'completed' && d.mode !== InteractionMode.TAP_REVEAL) this.say(this.host.text(messageId));
    this.releasePointer();
    if (blocking) {
      this.unbind();
      this.current = null;
      this.bar.hidden = true;
    } else if (d.mode !== InteractionMode.TAP_REVEAL) {
      this.unbind();
      this.current = null;
    }
    this.host.resolved(d, how);
  }
}
