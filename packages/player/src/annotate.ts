/**
 * Temporary freehand annotation over the board (A06 v0.1). Player-local only: nothing is written to
 * lesson state or bytes, recognised, graded, stored or exported. Strokes are kept in diagram
 * coordinates, so they follow zoom, pan and resize of the diagram (not reflowed text).
 * Pointer only: there is no keyboard drawing route, so never make a lesson depend on it.
 */
import { IDENTITY, invert, type Transform } from '@vession/runtime';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const MAX_STROKES = 100;
export const MAX_POINTS_PER_STROKE = 2000;
export const MAX_POINTS = 20000;
const MIN_SPACING_PX = 2;

export class AnnotationLayer {
  readonly controls: readonly HTMLButtonElement[];
  private readonly svg: SVGSVGElement;
  private readonly group: SVGGElement;
  private readonly toggle: HTMLButtonElement;
  private strokes: { element: SVGPolylineElement; points: string[] }[] = [];
  private total = 0;
  private current: { pointerId: number; x: number; y: number } | null = null;
  private transform: Transform = IDENTITY;
  private sceneId: number | null = null;
  private drawing = false;
  private blocked = false;
  private interactionId: number | null = null;

  constructor(private readonly stage: HTMLElement, button: (text: string, label: string) => HTMLButtonElement) {
    const doc = stage.ownerDocument;
    this.svg = doc.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.setAttribute('class', 'vp-annotation');
    this.svg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;z-index:5;pointer-events:none;touch-action:none');
    this.group = doc.createElementNS(SVG_NS, 'g');
    this.svg.append(this.group);
    stage.append(this.svg);
    this.toggle = button('Draw', 'Draw temporary notes on the board');
    this.toggle.setAttribute('aria-pressed', 'false');
    const undo = button('Undo stroke', 'Remove the last drawn stroke');
    const clear = button('Clear drawing', 'Remove all drawn strokes');
    this.controls = [this.toggle, undo, clear];
    this.toggle.addEventListener('click', () => this.setDrawing(!this.drawing));
    undo.addEventListener('click', () => this.undo());
    clear.addEventListener('click', () => this.clear());
    this.svg.addEventListener('pointerdown', this.onDown);
    this.svg.addEventListener('pointermove', this.onMove);
    this.svg.addEventListener('pointerup', this.onUp);
    this.svg.addEventListener('pointercancel', this.onUp);
    this.svg.addEventListener('lostpointercapture', this.onUp);
  }

  /** While true the overlay owns the board pointer, so pinch and pan must stand down. */
  get active(): boolean { return this.drawing; }

  setDrawing(on: boolean): void {
    this.drawing = on && !this.blocked;
    this.current = null;
    this.svg.style.pointerEvents = this.drawing ? 'auto' : 'none';
    this.svg.style.cursor = this.drawing ? 'crosshair' : '';
    this.toggle.setAttribute('aria-pressed', String(this.drawing));
    this.toggle.textContent = this.drawing ? 'Stop drawing' : 'Draw';
  }

  /**
   * Called on every player draw. A newly active authored interaction switches drawing off, and it never
   * switches back by itself. A blocking one also disables the button; after a non-blocking one starts the
   * learner may explicitly turn drawing on again.
   */
  update(sceneId: number, width: number, height: number, transform: Transform, interactionId: number | null, blocking: boolean): void {
    if (this.sceneId !== sceneId) { this.sceneId = sceneId; this.clear(); }
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.transform = transform;
    this.group.setAttribute('transform', `translate(${transform.x} ${transform.y}) scale(${transform.scale})`);
    const started = interactionId !== null && interactionId !== this.interactionId;
    this.interactionId = interactionId;
    this.blocked = blocking;
    this.toggle.disabled = blocking;
    if ((blocking || started) && this.drawing) this.setDrawing(false);
  }

  undo(): void {
    this.current = null;
    const last = this.strokes.pop();
    if (!last) return;
    this.total -= last.points.length;
    last.element.remove();
  }

  clear(): void {
    this.current = null;
    this.strokes = [];
    this.total = 0;
    this.group.replaceChildren();
  }

  destroy(): void { this.clear(); this.svg.remove(); }

  private readonly onDown = (event: PointerEvent): void => {
    event.stopPropagation(); // the stage's pinch and pan must not also see this pointer
    if (!this.drawing || this.current || event.button !== 0) return;
    if (this.strokes.length >= MAX_STROKES || this.total >= MAX_POINTS) return;
    event.preventDefault();
    const element = this.stage.ownerDocument.createElementNS(SVG_NS, 'polyline');
    for (const [name, value] of Object.entries({ fill: 'none', stroke: '#000', 'stroke-width': '3',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' })) element.setAttribute(name, value);
    this.group.append(element);
    this.strokes.push({ element, points: [] });
    this.current = { pointerId: event.pointerId, x: -Infinity, y: -Infinity };
    try { this.svg.setPointerCapture(event.pointerId); } catch { /* capture is optional */ }
    this.addPoint(event);
  };

  private readonly onMove = (event: PointerEvent): void => {
    if (this.current?.pointerId !== event.pointerId) return;
    event.preventDefault();
    this.addPoint(event);
  };

  private readonly onUp = (event: PointerEvent): void => {
    if (this.current?.pointerId === event.pointerId) this.current = null;
  };

  private addPoint(event: PointerEvent): void {
    const stroke = this.strokes[this.strokes.length - 1];
    const current = this.current;
    if (!stroke || !current || stroke.points.length >= MAX_POINTS_PER_STROKE || this.total >= MAX_POINTS) return;
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < MIN_SPACING_PX) return;
    const box = this.svg.getBoundingClientRect();
    const point = invert(this.transform, { x: event.clientX - box.left, y: event.clientY - box.top });
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    current.x = event.clientX;
    current.y = event.clientY;
    const text = `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
    // A single point is doubled so that a tap leaves a visible dot.
    stroke.points.push(text);
    this.total++;
    stroke.element.setAttribute('points', (stroke.points.length === 1 ? [text, text] : stroke.points).join(' '));
  }
}
