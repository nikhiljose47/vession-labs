/** Lazy MathML output: native browser math layout needs no external CSS or font assets. */
export interface MathTypesetter {
  renderToString(source: string, options: { output: 'mathml'; throwOnError: boolean; trust: boolean;
    strict: 'error'; maxExpand: number; maxSize: number; macros: Record<string, string>; displayMode: boolean }): string;
}
let loader: () => Promise<MathTypesetter> = () => import('katex').then(module => module.default);
let engine: Promise<MathTypesetter> | undefined;
/** Host supplies a lazy typesetter loader; called only when a formula is rendered. */
export function configureMathTypesetter(load: () => Promise<MathTypesetter>): void { loader = load; engine = undefined; }
const requested = new WeakMap<HTMLElement, string>();
export function cancelMath(element: HTMLElement): void { requested.delete(element); }

export function typesetMath(element: HTMLElement, source: string, fallback: string): void {
  if (requested.get(element) === source) return;
  requested.set(element, source);
  element.textContent = fallback;
  if (source.length > 4096) return;
  engine ??= loader();
  void engine.then((module) => {
    if (requested.get(element) !== source || !element.parentNode) return;
    const markup = module.renderToString(source, { output: 'mathml', throwOnError: true,
      trust: false, strict: 'error', maxExpand: 100, maxSize: 20, macros: {}, displayMode: true });
    const Parser = element.ownerDocument.defaultView?.DOMParser;
    if (!Parser) return;
    const parsed = new Parser().parseFromString(markup, 'text/html');
    const math = parsed.querySelector('math');
    if (!math) return;
    // Copy only MathML, never the HTML wrapper or authored URLs/styles.
    for (const node of [math, ...Array.from(math.querySelectorAll('*'))]) {
      if (node.namespaceURI !== 'http://www.w3.org/1998/Math/MathML') throw new Error('Unexpected math namespace');
      for (const attr of Array.from(node.attributes)) {
        if (/^(?:on|href|src|style)/i.test(attr.name)) node.removeAttribute(attr.name);
      }
    }
    applyColumnAlignment(math);
    element.replaceChildren(element.ownerDocument.importNode(math, true));
  }).catch(() => { /* The readable fallback remains visible. */ });
}

/**
 * MathML Core drops `columnalign`, so a browser centres every cell and an `aligned` derivation no
 * longer lines up on its relation sign. KaTeX still writes the intended alignment as the table's
 * `columnalign` ("right left" for `aligned`), so read it and set `text-align` on each cell. Only the
 * three alignment keywords are accepted; anything else leaves the browser default.
 */
function applyColumnAlignment(math: Element): void {
  for (const table of Array.from(math.querySelectorAll('mtable'))) {
    const aligns = (table.getAttribute('columnalign') ?? '').split(/\s+/).filter((a) => a === 'left' || a === 'right' || a === 'center');
    if (aligns.length === 0) continue;
    for (const row of Array.from(table.children)) {
      Array.from(row.children).forEach((cell, i) => {
        if (cell.localName === 'mtd') (cell as HTMLElement).style.textAlign = aligns[i % aligns.length]!;
      });
    }
  }
}
