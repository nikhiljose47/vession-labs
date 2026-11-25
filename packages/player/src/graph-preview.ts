import { SimTemplate, type IrSimulation } from '@vession/protocol';

/** Template 2 uses the first two declared variables as slope and intercept. */
export function createGraphPreview(doc: Document, sim: IrSimulation): { node: HTMLElement; draw: (values: ReadonlyMap<number, number>) => void } | null {
  const [slope, intercept] = sim.variables;
  if (sim.templateId !== SimTemplate.GRAPH || !slope || !intercept) return null;
  const slopeVariable = slope;
  const interceptVariable = intercept;
  const ns = 'http://www.w3.org/2000/svg';
  const node = doc.createElement('div');
  node.className = 'vp-geometry';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-11 -11 22 22');
  svg.setAttribute('role', 'img');
  const axes = doc.createElementNS(ns, 'path');
  axes.setAttribute('d', 'M-10 0H10 M0-10V10');
  axes.setAttribute('stroke', '#777');
  axes.setAttribute('stroke-width', '.08');
  const line = doc.createElementNS(ns, 'polyline');
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', '#000');
  line.setAttribute('stroke-width', '.15');
  svg.append(axes, line);
  const readout = doc.createElement('p');
  node.append(svg, readout);
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
  function draw(values: ReadonlyMap<number, number>) {
    const m = (values.get(slopeVariable.varId) ?? slopeVariable.initialMilli) / 1000;
    const b = (values.get(interceptVariable.varId) ?? interceptVariable.initialMilli) / 1000;
    let low = -10, high = 10;
    if (m !== 0) {
      const first = (-10 - b) / m;
      const second = (10 - b) / m;
      low = Math.max(low, Math.min(first, second));
      high = Math.min(high, Math.max(first, second));
    }
    const visible = low <= high && (m !== 0 || Math.abs(b) <= 10);
    line.setAttribute('points', visible ? `${low},${-(m * low + b)} ${high},${-(m * high + b)}` : '');
    const xIntercept = m === 0 ? (b === 0 ? 'every x' : 'none') : format.format(-b / m);
    readout.textContent = `y = ${format.format(m)}x + (${format.format(b)}). x-intercept: ${xIntercept}; y-intercept: ${format.format(b)}. At x = −1, 0, 1: ${[-1, 0, 1].map(x => format.format(m * x + b)).join(', ')}. Axes show −10 to 10.`;
    svg.setAttribute('aria-label', readout.textContent);
  }
  return { node, draw };
}
