import { SimTemplate, type IrSimulation } from '@vession/protocol';
import { circleChord, geometryTemplateVariables, triangleAngles } from '@vession/runtime';

const NS = 'http://www.w3.org/2000/svg';
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const formatAngle = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const BASE = 100;

/** An independent template diagram. Authored board objects still follow their AST bindings. */
export function createGeometryPreview(
  doc: Document,
  sim: IrSimulation,
  change: (values: ReadonlyMap<number, number>) => void,
): { node: HTMLElement; draw: (values: ReadonlyMap<number, number>, canEdit: boolean) => void } | null {
  const roles = geometryTemplateVariables(sim);
  if (!roles) return null;
  const { first, second } = roles;
  const circle = sim.templateId === SimTemplate.CIRCLE_CHORD;
  const node = doc.createElement('div');
  const svg = doc.createElementNS(NS, 'svg');
  const readout = doc.createElement('p');
  node.className = 'vp-geometry';
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', circle ? 'Circle with radius and horizontal chord' : 'Triangle with vertices A, B and C');
  node.append(svg, readout);
  const rim = doc.createElementNS(NS, circle ? 'circle' : 'polygon');
  rim.setAttribute('fill', 'none');
  rim.setAttribute('stroke', 'currentColor');
  rim.setAttribute('vector-effect', 'non-scaling-stroke');
  const radius = doc.createElementNS(NS, 'line');
  radius.setAttribute('stroke', 'currentColor');
  radius.setAttribute('stroke-dasharray', '4 3');
  radius.setAttribute('vector-effect', 'non-scaling-stroke');
  const chord = doc.createElementNS(NS, 'line');
  chord.setAttribute('stroke', 'currentColor');
  chord.setAttribute('stroke-width', '2');
  chord.setAttribute('vector-effect', 'non-scaling-stroke');
  // Size the pointer target in CSS pixels regardless of the diagram's scale.
  const handle = doc.createElementNS(NS, 'circle');
  handle.setAttribute('fill', 'currentColor');
  handle.setAttribute('class', 'vp-geometry-handle');
  const labels = circle ? [] : ['A', 'B', 'C'].map((name) => {
    const element = doc.createElementNS(NS, 'text');
    element.textContent = name;
    element.setAttribute('text-anchor', 'middle');
    return element;
  });
  svg.append(rim);
  if (circle) svg.append(radius, chord);
  svg.append(...labels, handle);

  let current: ReadonlyMap<number, number> = new Map();
  let editable = false;
  let drag: { id: number; inverse: DOMMatrix; dx: number; dy: number } | null = null;
  let radiusValue = 1;
  function attrs(element: SVGElement, values: Record<string, number>) {
    for (const [key, value] of Object.entries(values)) element.setAttribute(key, String(value));
  }
  function draw(values: ReadonlyMap<number, number>, canEdit: boolean) {
    current = values;
    editable = canEdit;
    handle.classList.toggle('is-editable', canEdit);
    const a = (values.get(first.varId) ?? first.initialMilli) / 1000;
    const b = (values.get(second.varId) ?? second.initialMilli) / 1000;
    if (circle) {
      const g = circleChord(0, 0, a, b);
      radiusValue = g.radius;
      const extent = Math.max(a * 1.22, first.maxMilli / 1000 * 1.15);
      if (!drag) svg.setAttribute('viewBox', `${-extent} ${-extent} ${2 * extent} ${2 * extent}`);
      attrs(rim, { r: a });
      attrs(radius, { x1: 0, y1: 0, x2: 0, y2: -a });
      attrs(chord, { x1: g.start.x, y1: g.start.y, x2: g.end.x, y2: g.end.y });
      attrs(handle, { cx: 0, cy: g.offset });
      readout.textContent = `Radius ${format.format(a)} · Distance from center ${format.format(g.distance)} · Chord length ${format.format(g.length)}`;
    } else {
      const g = triangleAngles(a, b, BASE);
      const points = [g.a, g.b, g.c];
      const [left, right] = [Math.min(0, g.c.x), Math.max(BASE, g.c.x)];
      const span = Math.max(right - left, -g.c.y);
      const pad = span * 0.14;
      if (!drag) svg.setAttribute('viewBox', `${left - pad} ${g.c.y - pad} ${right - left + 2 * pad} ${-g.c.y + 2 * pad}`);
      rim.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '));
      labels.forEach((element, index) => {
        const point = points[index]!;
        attrs(element, { x: point.x, y: point.y + pad * (index === 2 ? -0.43 : 0.68), 'font-size': pad * 0.68 });
      });
      attrs(handle, { cx: g.c.x, cy: g.c.y });
      readout.textContent = `A ${formatAngle.format(a)}° + B ${formatAngle.format(b)}° + C ${formatAngle.format(g.angles[2])}° = 180°`;
    }
    const scale = svg.getScreenCTM();
    const pixelsPerUnit = scale && Math.hypot(scale.a, scale.b);
    if (pixelsPerUnit) attrs(handle, { r: 12 / pixelsPerUnit });
  }
  function location(event: PointerEvent, inverse: DOMMatrix) {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    return point.matrixTransform(inverse);
  }
  handle.addEventListener('pointerdown', (event) => {
    const matrix = svg.getScreenCTM();
    if (!editable || drag || event.button !== 0 || !matrix) return;
    const inverse = matrix.inverse();
    const point = location(event, inverse);
    drag = { id: event.pointerId, inverse, dx: handle.cx.baseVal.value - point.x, dy: handle.cy.baseVal.value - point.y };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', (event) => {
    if (!editable || drag?.id !== event.pointerId) return;
    const point = location(event, drag.inverse);
    const x = point.x + drag.dx;
    const y = point.y + drag.dy;
    if (circle) {
      const fraction = Math.max(-1, Math.min(1, y / radiusValue));
      change(new Map([[second.varId, Math.round(fraction * 1000)]]));
    } else if (y < 0) {
      const toMilliDegrees = 180000 / Math.PI;
      change(new Map([
        [first.varId, Math.round(Math.atan2(-y, x) * toMilliDegrees)],
        [second.varId, Math.round(Math.atan2(-y, BASE - x) * toMilliDegrees)],
      ]));
    }
  });
  handle.addEventListener('lostpointercapture', (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    draw(current, editable);
  });
  return { node, draw };
}
