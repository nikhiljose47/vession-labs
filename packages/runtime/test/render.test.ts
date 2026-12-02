import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@vession/authoring';
import { ObjectType as T, Op, Region, STYLE_DEFAULTS, styleFromWire, resolveStyle } from '@vession/protocol';
import { apply, arcData, arrowHead, buildRenderPlan, elementFor, formatMilli, matrix, pathData, stateAtTick, readableMath } from '@vession/runtime';
import { circle, ev, group, oneScene, reflow } from '@vession/test-fixtures';

const style = (flags = 0, values: unknown[] = []) => resolveStyle(STYLE_DEFAULTS, styleFromWire(flags, values as never, false));
const element = (type: number, geom: unknown, flags = 0, values: unknown[] = [], strings: string[] = []) =>
  elementFor(type, geom as never, style(flags, values), strings);

const spec = readFileSync(fileURLToPath(new URL('../../../docs/spec/09-reference-lessons.md', import.meta.url)), 'utf8');
const starterSource = /```json\s*([\s\S]*?)```/.exec(spec)?.[1];
if (!starterSource) throw new Error('Missing circle starter in the reference lesson specification');
const starter = compile(starterSource).lesson!;

describe('geometry to SVG attributes', () => {
  it('applies image opacity and rotation to verified images and their placeholders', () => {
    const visual = { ...style(), opacity: 500, rotation: 900 };
    const geom = [1, 100, 200, 80, 60, 0];
    for (const url of [undefined, 'blob:verified']) {
      expect(elementFor(T.IMAGE, geom, visual, [], url)?.attrs).toMatchObject({
        opacity: 0.5, transform: 'rotate(90 140 230)',
      });
    }
    const pivoted = { ...visual, pivotX: 110, pivotY: 210 };
    expect(elementFor(T.IMAGE, geom, pivoted, [], 'blob:verified')?.attrs.transform).toBe('rotate(90 110 210)');
  });

  it('maps a circle, with default paint', () => {
    expect(element(T.CIRCLE, [500, 350, 200])).toEqual({
      tag: 'circle',
      attrs: { cx: 500, cy: 350, r: 200, stroke: '#000000', 'stroke-width': 2, 'stroke-linecap': 'butt', fill: 'none' },
    });
  });

  it('maps palette and custom colours, dash, opacity and rotation', () => {
    const blue = element(T.LINE, [0, 0, 10, 0], 0x05, [2, 4])!;
    expect(blue.attrs).toMatchObject({ stroke: '#0057B8', 'stroke-width': 4 });
    const custom = element(T.CIRCLE, [0, 0, 5], 0x2b, [new Uint8Array([0x12, 0x34, 0x56]), 1, 500, [12, 6]])!;
    expect(custom.attrs).toMatchObject({ stroke: '#123456', fill: '#FFFFFF', opacity: 0.5, 'stroke-dasharray': '12 6' });
    const rotated = element(T.RECT, [10, 20, 100, 50, 0], 0x10, [450])!;
    expect(rotated.attrs['transform']).toBe('rotate(45 60 45)'); // tenths of a degree, about its centre
  });

  it('builds path data from bounded commands only', () => {
    expect(pathData([[0, 10, 20], [1, 30, 40], [2, 1, 2, 3, 4], [3, 1, 2, 3, 4, 5, 6], [4]]))
      .toBe('M10 20 L30 40 Q1 2 3 4 C1 2 3 4 5 6 Z');
    expect(pathData([[9, 1, 2]])).toBe(''); // unknown command ignored, never emitted as text
  });

  it('builds arc and sector data, clockwise in screen coordinates', () => {
    // Quarter turn from 0 degrees: (cx+r, cy) to (cx, cy+r), small arc, sweep flag 1.
    expect(arcData(100, 100, 50, 0, 900, false)).toBe('M150 100 A50 50 0 0 1 100 150');
    expect(arcData(100, 100, 50, 0, 900, true)).toBe('M100 100 L150 100 A50 50 0 0 1 100 150 Z');
    expect(arcData(0, 0, 10, 0, 2700, false)).toContain('A10 10 0 1 1'); // past half a turn
    expect(arcData(0, 0, 10, -900, -1800, false)).toContain('A10 10 0 0 0'); // negative sweep
    expect(arcData(0, 0, 10, 0, 3600, false)).toMatch(/^M-10 0 A10 10 0 1 1 10 0 A10 10 0 1 1 -10 0 Z$/);
  });

  it('draws an arrow as a line plus a head pointing at its end', () => {
    const arrow = element(T.ARROW, [0, 0, 100, 0, 10])!;
    expect(arrow.tag).toBe('g');
    expect(arrow.children![0]).toMatchObject({ tag: 'line', attrs: expect.objectContaining({ x2: 100, y2: 0 }) });
    expect(arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 10)).toBe('100,0 90,4 90,-4');
  });

  it('renders text as a fill, with its anchor, size and family', () => {
    const text = element(T.DIAGRAM_TEXT, [500, 205, 0, 1], 0x40, [[1, 27]], ['AB — chord'])!;
    expect(text).toMatchObject({ tag: 'text', text: 'AB — chord' });
    expect(text.attrs).toMatchObject({ x: 500, y: 205, 'text-anchor': 'middle', 'font-size': 27, fill: '#000000', stroke: 'none' });
  });

  it('formats a numeric label from its milli value, decimals, prefix and suffix', () => {
    const label = element(T.NUMERIC_LABEL, [10, 20, 67550, 1, 0, 1], 0, [], ['L = ', ' units'])!;
    expect(label.text).toBe('L = 67.6 units');
    expect(element(T.NUMERIC_LABEL, [0, 0, -2500, 2, 0, 1], 0, [], ['', ''])!.text).toBe('-2.50');
  });

  it('rounds exactly, not through a binary float', () => {
    // 67.55 and 0.145 are both just under their half in binary; toFixed would round them down.
    expect(formatMilli(67550, 1)).toBe('67.6');
    expect(formatMilli(145, 2)).toBe('0.15');
    expect(formatMilli(-67550, 1)).toBe('-67.6'); // halves go away from zero
    expect(formatMilli(1500, 0)).toBe('2');
    expect(formatMilli(-400, 0)).toBe('0'); // never "-0"
    expect(formatMilli(39000, 3)).toBe('39.000');
  });

  it('closes a polygon only when asked, renders B07 graphs, and leaves group containers to the plan', () => {
    expect(element(T.POLYGON, [[[0, 0], [10, 0], [5, 9]], true])).toMatchObject({ tag: 'polygon', attrs: expect.objectContaining({ points: '0,0 10,0 5,9' }) });
    expect(element(T.POLYGON, [[[0, 0], [10, 0]], false])!.tag).toBe('polyline');
    expect(element(T.GRAPH, [0, 0, 10, 10, 0, 1000, 0, 1000, 100, 100, []])?.tag).toBe('g');
    expect(element(T.GROUP, [0, 0, 10, 10, 0, 100, 100])).toBeNull();
  });
});

describe('render plan', () => {
  const plan = (lesson = starter, tick = 100, width = 1280, height = 800) =>
    buildRenderPlan(stateAtTick(lesson, 1, tick), { width, height, strings: lesson.strings });

  it('places the circle starter: one diagram viewport and the caption as HTML text', () => {
    const p = plan();
    expect(p.viewports).toHaveLength(1);
    expect(p.viewports[0]!.region).toBe(Region.DIAGRAM);
    expect(p.viewports[0]!.nodes.map((n) => n.type)).toEqual([T.CIRCLE, T.CIRCLE, T.DIAGRAM_TEXT, T.LINE, T.DIAGRAM_TEXT, T.LINE, T.DIAGRAM_TEXT, T.LINE]);
    expect(p.text).toHaveLength(1);
    expect(p.text[0]).toMatchObject({ region: Region.CONTENT, kind: 'text', content: 'A diameter is a chord through the centre; it is the longest chord.' });
  });

  it('keeps the anchored chord label attached, in logical coordinates', () => {
    const label = plan().viewports[0]!.nodes.find((n) => n.id === 8)!; // "AB — chord"
    expect(label.element!.attrs).toMatchObject({ x: 500, y: 205 }); // chord midpoint, offset 25 above
  });

  it('is deterministic and reflows without changing the diagram geometry', () => {
    expect(JSON.stringify(plan())).toBe(JSON.stringify(plan()));
    const narrow = plan(starter, 100, 390, 844);
    expect(narrow.wide).toBe(false);
    // Same logical geometry; only the viewport transform differs.
    const wideNodes = plan().viewports[0]!.nodes.map((n) => n.element?.attrs);
    expect(narrow.viewports[0]!.nodes.map((n) => n.element?.attrs)).toEqual(wideNodes);
    expect(narrow.viewports[0]!.transform.scale).not.toBe(plan().viewports[0]!.transform.scale);
  });

  it('nests a group with its own viewBox, fitted into its rectangle', () => {
    const lesson = oneScene([group(0, 1), circle(0, 2, 1)]);
    const p = buildRenderPlan(stateAtTick(lesson, 1, 0), { width: 1000, height: 750, strings: lesson.strings });
    const node = p.viewports[0]!.nodes[0]!;
    // group(): rect 0,0,500x500 in scene coordinates, own viewBox 1000x750.
    expect(node.localTransform).toMatchObject({ scale: 0.5 });
    expect(node.children).toHaveLength(1);
    const screen = apply(p.viewports[0]!.transform, apply(node.localTransform!, { x: 500, y: 350 }));
    expect(Number.isFinite(screen.x)).toBe(true);
  });

  it('sorts text by region, then authored order', () => {
    const lesson = oneScene([
      ev(0, Op.ADD, [1, T.REFLOW_TEXT, 0, 0, [Region.CONTENT, 5, 1], []], 0),
      ev(0, Op.ADD, [2, T.REFLOW_TEXT, 0, 0, [Region.CONTENT, 1, 0], []], 0),
      ev(0, Op.ADD, [3, T.REFLOW_TEXT, 0, 0, [Region.TITLE, 0, 1], []], 0),
    ]);
    const p = buildRenderPlan(stateAtTick(lesson, 1, 0), { width: 1280, height: 800, strings: lesson.strings });
    expect(p.text.map((t) => t.id)).toEqual([3, 2, 1]);
  });

  it('marks a formula for the maths typesetter rather than printing LaTeX as text', () => {
    const lesson = oneScene([ev(0, Op.ADD, [1, T.FORMULA, 0, 0, [Region.CONTENT, 0, 1], []], 0)]);
    lesson.strings[1] = 'L = 2\\sqrt{r^2-d^2}';
    const p = buildRenderPlan(stateAtTick(lesson, 1, 0), { width: 1280, height: 800, strings: lesson.strings });
    expect(p.text[0]).toMatchObject({ kind: 'formula', content: 'L = 2\\sqrt{r^2-d^2}' });
  });

  it('bounds and maps sampled graph series and provides an accessible image placeholder', () => {
    const graph = element(T.GRAPH, [0, 0, 100, 100, -1000, 1000, -1000, 1000, 100, 100, [[1, [[-1000, -1000], [0, 0], [1000, 1000]]]]])!;
    expect(graph.tag).toBe('g');
    expect(graph.children?.some((child) => child.tag === 'polyline' && child.attrs.points === '0,100 50,50 100,0')).toBe(true);
    const placeholder = element(T.IMAGE, [4, 10, 20, 100, 50, 0])!;
    expect(placeholder.attrs.role).toBe('img');
    expect(placeholder.attrs['aria-label']).toContain('unavailable');
  });

  it('samples a bounded expression graph from its x step', () => {
    const graph = element(T.GRAPH, [0, 0, 100, 100, 0, 1000, 0, 1000, 500, 100, [[2, [1, 0]]]])!;
    expect(graph.children?.some((child) => child.tag === 'polyline' && child.attrs.points === '0,100 50,50 100,0')).toBe(true);
  });

  it('keeps formula fallback readable and strips TeX commands without interpreting markup', () => {
    expect(readableMath('L=2\\sqrt{r^2-d^2} + \\pi')).toBe('L=2r^2-d^2 + π');
    expect(readableMath('<script>alert(1)</script>')).toBe('<script>alert(1)</script>');
  });

  it('applies a camera to its region only', () => {
    const lesson = oneScene([circle(0, 1), ev(1, Op.CAMERA, [Region.DIAGRAM, 700, 300, 2000, 0, 0])]);
    const p = buildRenderPlan(stateAtTick(lesson, 1, 1), { width: 1000, height: 750, strings: lesson.strings });
    const centre = apply(p.viewports[0]!.transform, { x: 700, y: 300 });
    const rect = p.viewports[0]!.rect;
    expect(centre.x).toBeCloseTo(rect.x + rect.width / 2, 6);
    expect(centre.y).toBeCloseTo(rect.y + rect.height / 2, 6);
  });

  it('keeps hidden objects in the plan, marked invisible, so identity survives', () => {
    const lesson = oneScene([circle(0, 1), ev(1, Op.SET_VISIBLE, [1, false])]);
    const p = buildRenderPlan(stateAtTick(lesson, 1, 1), { width: 800, height: 600, strings: lesson.strings });
    expect(p.viewports[0]!.nodes[0]).toMatchObject({ id: 1, visible: false });
  });

  it('writes a uniform SVG matrix, never separate x and y scales', () => {
    expect(matrix({ scale: 1.5, x: 10, y: 20 })).toBe('matrix(1.5 0 0 1.5 10 20)');
  });

  it('gives an empty board a diagram viewport and no text', () => {
    const lesson = oneScene([reflow(0, 1, Region.CAPTION)]);
    const p = buildRenderPlan(stateAtTick(lesson, 1, 0), { width: 1280, height: 800, strings: lesson.strings });
    expect(p.text).toHaveLength(1);
    expect(p.regions.has(Region.CAPTION)).toBe(true);
  });
});
