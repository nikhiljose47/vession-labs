import { compose, type Transform } from '../layout/viewport.js';
import type { ElementSpec } from './elements.js';
import type { DiagramNode, RenderPlan, TextBlock } from './plan.js';
import { typesetMath, cancelMath } from './math.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let rendererSerial = 0;

/**
 * Applies a render plan to the DOM.
 *
 * Elements are created with DOM APIs and text with `textContent`; authored content is never
 * passed to `innerHTML` and no element is built from a lesson string (spec 04 section 1).
 * Nodes are keyed by object id and reused across frames, so an object keeps its DOM identity.
 */
export class SvgRenderer {
  private readonly definitionPrefix = `vp-${++rendererSerial}-`;
  private readonly svg: SVGSVGElement;
  private readonly textLayer: HTMLElement;
  private readonly byId = new Map<string, Element>();

  constructor(private readonly host: HTMLElement, private readonly doc: Document = host.ownerDocument) {
    this.svg = this.doc.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('aria-hidden', 'false');
    this.svg.style.position = 'absolute';
    this.svg.style.inset = '0';
    this.svg.style.width = '100%';
    this.svg.style.height = '100%';
    this.textLayer = this.doc.createElement('div');
    this.textLayer.style.position = 'relative';
    this.host.style.position = 'relative';
    this.host.append(this.svg, this.textLayer);
  }

  /** Draw a plan, reusing elements whose object id is unchanged. */
  render(plan: RenderPlan): void {
    this.svg.setAttribute('viewBox', `0 0 ${plan.width} ${plan.height}`);
    const live = new Set<string>();

    for (const viewport of plan.viewports) {
      const group = this.element(`viewport:${viewport.region}`, 'g', this.svg, live);
      group.setAttribute('transform', matrix(viewport.transform));
      this.renderNodes(viewport.nodes, group, live, viewport.transform);
    }
    for (const block of plan.text) this.renderText(block, plan, live);

    for (const [key, element] of this.byId) {
      if (!live.has(key)) { element.remove(); this.byId.delete(key); }
    }
  }

  private renderNodes(nodes: readonly DiagramNode[], parent: Element, live: Set<string>, transform: Transform): void {
    for (const node of nodes) {
      let target = parent;
      if (node.motionTransform || node.motionRotation) {
        target = this.element(`motion:${node.id}`, 'g', parent, live);
        // Order: parent <- translate/scale <- rotate about the group centre (rotation is applied first, locally).
        const turn = node.motionRotation ? ` rotate(${node.motionRotation.tenths / 10} ${node.motionRotation.cx} ${node.motionRotation.cy})` : '';
        target.setAttribute('transform', `${node.motionTransform ? matrix(node.motionTransform) : ''}${turn}`.trim());
      }
      if (node.localTransform) {
        const group = this.element(`object:${node.id}`, 'g', target, live);
        group.setAttribute('transform', matrix(node.localTransform));
        setDisplay(group, node.visible);
        this.renderNodes(node.children, group, live, compose(transform, node.localTransform));
        continue;
      }
      if (!node.element) continue; // a type a later task draws
      const element = this.element(`object:${node.id}`, node.element.tag, target, live);
      applySpec(this.doc, element, node.element, this.definitionPrefix);
      setDisplay(element, node.visible);
      if (node.highlight) {
        const overlay = this.element(`highlight:${node.id}`, node.element.tag, target, live);
        applySpec(this.doc, overlay, withHighlight(node.element, node.highlight.color, node.highlight.width), `${this.definitionPrefix}highlight-`);
        overlay.setAttribute('aria-hidden', 'true');
        overlay.setAttribute('pointer-events', 'none');
      }
    }
  }

  private renderText(block: TextBlock, plan: RenderPlan, live: Set<string>): void {
    const rect = plan.regions.get(block.region);
    const isMath = block.kind === 'formula';
    const element = this.element(`text:${block.id}`, isMath ? 'div' : 'div', this.textLayer, live) as HTMLElement;
    // Until an approved TeX engine is selected, expose a readable, non-executable fallback.
    // No authored content is ever parsed as HTML or inserted as markup.
    if (isMath) typesetMath(element, block.content, readableMath(block.content));
    else { cancelMath(element); element.textContent = block.content; }
    const s = element.style;
    s.position = 'absolute';
    s.left = `${rect?.x ?? 0}px`;
    s.top = `${rect?.y ?? 0}px`;
    s.width = `${rect?.width ?? plan.width}px`;
    s.font = `${block.style.fontWeight} ${block.style.fontSizePx}px ${block.style.fontFamily}`;
    s.color = block.style.color;
    s.opacity = String(block.style.opacity);
    s.minWidth = '0';
    s.overflowWrap = 'anywhere'; // long tokens wrap rather than overflow (spec 04 section 2)
    if (isMath) {
      s.fontFamily = 'serif';
      s.whiteSpace = 'pre-wrap';
      element.setAttribute('role', 'math');
      element.setAttribute('aria-label', `Math expression: ${readableMath(block.content)}`);
    } else {
      element.removeAttribute('role');
      element.removeAttribute('aria-label');
    }
    setDisplay(element, block.visible);
  }

  /** Fetch or create the element for a key, keeping it under `parent`. */
  private element(key: string, tag: string, parent: Element, live: Set<string>): Element {
    live.add(key);
    let element = this.byId.get(key);
    if (!element || element.tagName.toLowerCase() !== tag.toLowerCase()) {
      element?.remove();
      element = tag === 'div'
        ? this.doc.createElement('div')
        : this.doc.createElementNS(SVG_NS, tag);
      this.byId.set(key, element);
      // Spec 04 section 1: every element maps to an object ID. Exposed so review tools can
      // resolve a click to an object; it carries a number only, never authored text.
      const owner = /^(?:object|text):(\d+)$/.exec(key);
      if (owner?.[1]) element.setAttribute('data-object-id', owner[1]);
    }
    if (element.parentNode !== parent) parent.appendChild(element);
    return element;
  }

  /** Remove every element this renderer created. */
  destroy(): void {
    for (const element of this.byId.values()) element.remove();
    this.byId.clear();
    this.svg.remove();
    this.textLayer.remove();
  }
}

/** Small safe fallback: remove TeX control syntax and retain its readable operands. */
export function readableMath(source: string): string {
  return source.slice(0, 16_384)
    .replace(/\\(cdot|times)\b/g, ' · ')
    .replace(/\\pi\b/g, 'π').replace(/\\theta\b/g, 'θ')
    .replace(/\\alpha\b/g, 'α').replace(/\\beta\b/g, 'β')
    .replace(/\\(?:frac|sqrt|mathrm|text)\b/g, '')
    .replace(/[{}]/g, '').replace(/\\([%$#&_])/g, '$1').trim();
}

function withHighlight(spec: ElementSpec, color: string, width: number): ElementSpec {
  const attrs = { ...spec.attrs, stroke: color, 'stroke-width': width, fill: 'none', opacity: 1 };
  const children = spec.children?.map((child) => withHighlight(child, color, width));
  return { ...spec, attrs, children };
}

const setDisplay = (element: Element, visible: boolean): void => {
  if (visible) element.removeAttribute('display');
  else element.setAttribute('display', 'none');
};

/** A uniform transform as an SVG matrix: scale on both axes, never separately. */
export const matrix = (t: Transform): string => `matrix(${t.scale} 0 0 ${t.scale} ${t.x} ${t.y})`;

/** Write a spec's attributes, text and children onto an element, clearing what it no longer sets. */
/**
 * Attributes the renderer must not delete even though it did not author them.
 *
 * The renderer owns an element's drawing attributes and strips anything else it finds, which is
 * how a stale attribute from an earlier frame is cleaned up. But the interaction layer decorates
 * these same elements to make them focusable and announceable, and removing `tabindex` from the
 * element a student is holding focus on BLURS it. That ended the keyboard route silently in the
 * middle of an activity: the next arrow key went to the player and scrubbed the lesson instead of
 * turning the object. jsdom cannot see this, which is why it survived until a browser pass.
 */
const FOREIGN_ATTRIBUTES = new Set([
  'display', 'data-object-id', 'tabindex', 'aria-pressed', 'data-vp-interactive', 'data-vp-pad', 'data-vp-picked',
]);

export function applySpec(doc: Document, element: Element, spec: ElementSpec, definitionPrefix = ''): void {
  for (const name of Array.from({ length: element.attributes.length }, (_, i) => element.attributes.item(i)!.name)) {
    if (!FOREIGN_ATTRIBUTES.has(name) && !(name in spec.attrs)) element.removeAttribute(name);
  }
  for (const [name, value] of Object.entries(spec.attrs)) {
    if (value === '' || value === undefined) element.removeAttribute(name);
    else {
      const text = String(value);
      element.setAttribute(name, name === 'id' ? definitionPrefix + text
        : text.startsWith('url(#vession-') ? text.replace('url(#', `url(#${definitionPrefix}`) : text);
    }
  }
  if (spec.text !== undefined && element.textContent !== spec.text) element.textContent = spec.text;
  if (!spec.children) {
    if (spec.text === undefined) element.replaceChildren();
    return;
  }
  const existing = Array.from({ length: element.children.length }, (_, i) => element.children.item(i)!);
  spec.children.forEach((child, i) => {
    let node = existing[i];
    if (!node || node.tagName.toLowerCase() !== child.tag.toLowerCase()) {
      node?.remove();
      node = doc.createElementNS(SVG_NS, child.tag);
      element.appendChild(node);
    }
    applySpec(doc, node, child, definitionPrefix);
  });
  for (const extra of existing.slice(spec.children.length)) extra.remove();
}
