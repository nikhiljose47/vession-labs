// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ObjectType as T, Op, Region, TextRole, type CborValue, type IrEvent, type IrLesson } from '@vession/protocol';
import {
  buildRenderPlan, fluidSize, FLUID_MAX_WIDTH, FLUID_MIN_WIDTH, isKnownRole, layoutRegions, LayoutMode,
  MAX_TEXT_COLUMN, MIN_STACKED_TEXT_HEIGHT, roleMetrics, stateAtTick, SvgRenderer,
} from '@vession/runtime';


/**
 * Role-aware responsive typography (ADR 0040).
 *
 * Three things are asserted here: the role table and the fluid ramp are pure numbers, so they
 * are checked exactly; the role-aware layout is opt-in, so a scene without a role must produce
 * the identical rectangles; and the renderer must stack several text blocks in one region
 * instead of drawing them on top of each other.
 *
 * jsdom does no layout, so nothing here proves how a line actually wraps or where a stacked
 * block lands on screen. The DOM structure and the computed styles are what jsdom can show.
 * The widths at 375, 768 and 1280 px were checked in the real demo separately.
 */

// `@vession/test-fixtures` reads its golden directory from `import.meta.url`, which jsdom does
// not give as a file URL, so the few builders this file needs are written out here instead.
const ev = (tick: number, opcode: number, fields: CborValue[], styleFlags?: number): IrEvent =>
  styleFlags === undefined ? { tick, opcode, fields } : { tick, opcode, fields, styleFlags };

const circle = (tick: number, id: number): IrEvent => ev(tick, Op.ADD, [id, T.CIRCLE, 0, 0, [500, 350, 200], []], 0);

const oneScene = (events: IrEvent[], durationTicks = 100): IrLesson => ({
  metadata: {
    lessonId: 'typography', revision: 1, title: 'T', locale: 'en-IN', classLevel: 9, subject: 'M',
    chapter: 'C', division: 'A', durationTicks, main: [1],
    requiredCapabilities: ['core2d', 'responsive'], objectives: [], layout: 0, sourceRefs: ['x'],
  },
  strings: ['Title', 'A sentence long enough to wrap on a narrow board.'],
  scenes: [{ id: 1, durationTicks, events: [ev(0, Op.SCENE_INIT, [0, 0, 1000, 750]), ...events] }],
  questions: [], assets: [], simulations: [], narration: [],
});

/** A reflow text object, with the optional ADR 0040 role slot when a role is given. */
const roleText = (id: number, region: number, role?: number, stringId = 1): IrEvent =>
  ev(0, Op.ADD, [id, T.REFLOW_TEXT, 0, 0, role === undefined ? [region, 0, stringId] : [region, 0, stringId, role], []], 0);

describe('bounded fluid sizes', () => {
  it('is flat below the narrow bound, flat above the wide bound and linear between', () => {
    expect(fluidSize(16, 24, 320)).toBe(16);
    expect(fluidSize(16, 24, FLUID_MIN_WIDTH)).toBe(16);
    expect(fluidSize(16, 24, FLUID_MAX_WIDTH)).toBe(24);
    expect(fluidSize(16, 24, 2560)).toBe(24);
    const middle = fluidSize(16, 24, (FLUID_MIN_WIDTH + FLUID_MAX_WIDTH) / 2);
    expect(middle).toBeCloseTo(20, 1);
    // Monotonic across the ramp: no width makes the text smaller than a narrower one.
    let previous = 0;
    for (let w = 320; w <= 1600; w += 37) {
      const size = fluidSize(16, 24, w);
      expect(size).toBeGreaterThanOrEqual(previous);
      previous = size;
    }
  });

  it('never returns a size outside its own bounds, including for a degenerate width', () => {
    expect(fluidSize(13, 16, Number.NaN)).toBe(13);
    for (const w of [0, 1, 375, 768, 1280, 4000]) {
      const size = fluidSize(13, 16, w);
      expect(size).toBeGreaterThanOrEqual(13);
      expect(size).toBeLessThanOrEqual(16);
    }
  });
});

describe('semantic roles', () => {
  it('resolves every named role and refuses NONE and anything unknown', () => {
    expect(isKnownRole(TextRole.NONE)).toBe(false);
    expect(roleMetrics(TextRole.NONE, 1280)).toBeNull();
    expect(roleMetrics(99, 1280)).toBeNull(); // a newer role on an older runtime: plain text, not a guess
    for (const role of [TextRole.HEADING, TextRole.KEY_CONCEPT, TextRole.DEFINITION, TextRole.EQUATION, TextRole.STEP, TextRole.LABEL, TextRole.CAPTION]) {
      expect(isKnownRole(role)).toBe(true);
      expect(roleMetrics(role, 375)).not.toBeNull();
    }
  });

  it('keeps the teaching hierarchy at every width, and a bounded reading measure', () => {
    for (const width of [375, 768, 1280]) {
      const heading = roleMetrics(TextRole.HEADING, width)!;
      const concept = roleMetrics(TextRole.KEY_CONCEPT, width)!;
      const step = roleMetrics(TextRole.STEP, width)!;
      const caption = roleMetrics(TextRole.CAPTION, width)!;
      expect(heading.fontSizePx).toBeGreaterThan(concept.fontSizePx);
      expect(concept.fontSizePx).toBeGreaterThan(step.fontSizePx);
      expect(step.fontSizePx).toBeGreaterThan(caption.fontSizePx);
      // Body-like text stays at or above the 16 px floor of spec 04 once past the narrow bound.
      expect(step.fontSizePx).toBeGreaterThanOrEqual(16);
      // A measure is always set, and never so wide that a line is hard to track back.
      for (const m of [heading, concept, step, caption]) expect(m.maxWidthPx!).toBeLessThanOrEqual(MAX_TEXT_COLUMN);
    }
  });

  it('centres an equation and leaves running text ranged left', () => {
    const equation = roleMetrics(TextRole.EQUATION, 768)!;
    expect(equation.align).toBe('center');
    expect(equation.centred).toBe(true);
    expect(roleMetrics(TextRole.STEP, 768)!.centred).toBe(false);
  });
});

describe('role-aware layout is opt-in', () => {
  const regions = (occupied: number[], width: number, roleAware: boolean, mode: number = LayoutMode.ADAPTIVE) =>
    layoutRegions({ width, height: 800, mode, occupied: new Set(occupied), roleAware });

  it('gives exactly the pre-0040 rectangles when no role is authored', () => {
    for (const width of [375, 768, 1280]) {
      for (const occupied of [[Region.DIAGRAM, Region.CONTENT], [Region.TITLE, Region.DIAGRAM, Region.CONTENT, Region.CAPTION], [Region.CONTENT, Region.EXAMPLE]]) {
        const plain = regions(occupied, width, false);
        const omitted = layoutRegions({ width, height: 800, mode: LayoutMode.ADAPTIVE, occupied: new Set(occupied) });
        expect(omitted.regions).toEqual(plain.regions);
      }
    }
  });

  it('centres a bounded column for a text-only board, only when role-aware', () => {
    const plain = regions([Region.CONTENT], 1280, false, LayoutMode.TEXT_ONLY).regions.get(Region.CONTENT)!;
    expect(plain.x).toBe(0);
    expect(plain.width).toBe(1280);
    const aware = regions([Region.CONTENT], 1280, true, LayoutMode.TEXT_ONLY).regions.get(Region.CONTENT)!;
    expect(aware.width).toBe(MAX_TEXT_COLUMN);
    expect(aware.x).toBe(Math.round((1280 - MAX_TEXT_COLUMN) / 2));
    // On a phone there is nothing to centre: the column is the board.
    expect(regions([Region.CONTENT], 375, true, LayoutMode.TEXT_ONLY).regions.get(Region.CONTENT)!.width).toBe(375);
  });

  it('guarantees the explanation a readable band when a diagram stacks above it', () => {
    const aware = regions([Region.DIAGRAM, Region.CONTENT], 375, true).regions;
    const plain = regions([Region.DIAGRAM, Region.CONTENT], 375, false).regions;
    expect(aware.get(Region.CONTENT)!.height).toBeGreaterThanOrEqual(MIN_STACKED_TEXT_HEIGHT);
    // The old fixed 60% share left the explanation less room on the same board.
    expect(aware.get(Region.CONTENT)!.height).toBeGreaterThan(plain.get(Region.CONTENT)!.height);
    expect(aware.get(Region.DIAGRAM)!.y).toBeLessThan(aware.get(Region.CONTENT)!.y);
    // A short board cannot invent space: the diagram gives way rather than the text going negative.
    const short = layoutRegions({ width: 375, height: 240, mode: LayoutMode.ADAPTIVE, occupied: new Set([Region.DIAGRAM, Region.CONTENT]), roleAware: true }).regions;
    expect(short.get(Region.DIAGRAM)!.height).toBeGreaterThanOrEqual(0);
    expect(short.get(Region.CONTENT)!.height).toBeGreaterThanOrEqual(0);
  });

  it('bounds the text column on a very wide board but keeps the 55/45 columns', () => {
    const aware = regions([Region.DIAGRAM, Region.CONTENT], 2000, true);
    expect(aware.wide).toBe(true);
    expect(aware.regions.get(Region.CONTENT)!.width).toBe(MAX_TEXT_COLUMN);
    expect(aware.regions.get(Region.DIAGRAM)!.width).toBeCloseTo(2000 * 0.55 - 8, 0);
  });
});

describe('the render plan carries the role', () => {
  it('reads the optional slot and defaults to NONE', () => {
    const lesson = oneScene([roleText(1, Region.CONTENT, TextRole.KEY_CONCEPT), roleText(2, Region.EXAMPLE)]);
    const plan = buildRenderPlan(stateAtTick(lesson, 1, 0), { width: 1280, height: 800, strings: lesson.strings });
    expect(plan.text.map((b) => b.role)).toEqual([TextRole.KEY_CONCEPT, TextRole.NONE]);
    expect(plan.roleAware).toBe(true);
    const none = oneScene([roleText(1, Region.CONTENT)]);
    expect(buildRenderPlan(stateAtTick(none, 1, 0), { width: 1280, height: 800, strings: none.strings }).roleAware).toBe(false);
  });

  it('leaves a pre-0040 region container at the rectangle the layout gave it', () => {
    // Without a role nothing measures and nothing flows: every container sits on its own rect.
    const lesson = oneScene([roleText(1, Region.CONTENT), roleText(2, Region.EXAMPLE)]);
    const host = document.createElement('div');
    document.body.append(host);
    const renderer = new SvgRenderer(host, document);
    const plan = buildRenderPlan(stateAtTick(lesson, 1, 0), { width: 375, height: 800, strings: lesson.strings });
    renderer.render(plan);
    for (const region of [Region.CONTENT, Region.EXAMPLE]) {
      const container = host.querySelector(`[data-object-id="${region === Region.CONTENT ? 1 : 2}"]`)!.parentElement!;
      expect(container.style.top).toBe(`${plan.regions.get(region)!.y}px`);
    }
    renderer.destroy();
    host.remove();
  });

  it('turns the role-aware layout on for the scene that authors a role, and not otherwise', () => {
    // A phone-width board with a diagram above the explanation: the role-aware stack gives the
    // explanation its readable band, the pre-0040 stack gives it whatever 40% leaves.
    const size = { width: 375, height: 800 };
    const without = oneScene([circle(0, 9), roleText(1, Region.CONTENT)]);
    const with_ = oneScene([circle(0, 9), roleText(1, Region.CONTENT, TextRole.DEFINITION)]);
    const plain = buildRenderPlan(stateAtTick(without, 1, 0), { ...size, strings: without.strings });
    const aware = buildRenderPlan(stateAtTick(with_, 1, 0), { ...size, strings: with_.strings });
    expect(aware.regions.get(Region.CONTENT)!.height).toBeGreaterThan(plain.regions.get(Region.CONTENT)!.height);
    expect(aware.regions.get(Region.CONTENT)!.height).toBeGreaterThanOrEqual(MIN_STACKED_TEXT_HEIGHT);
  });
});

describe('the renderer stacks several text blocks in one region', () => {
  const draw = (lesson: ReturnType<typeof oneScene>, width = 1280) => {
    const host = document.createElement('div');
    document.body.append(host);
    const renderer = new SvgRenderer(host, document);
    renderer.render(buildRenderPlan(stateAtTick(lesson, 1, 0), { width, height: 800, strings: lesson.strings }));
    return { host, renderer };
  };

  it('puts every block of a region in one positioned container, in plan order', () => {
    const lesson = oneScene([
      ev(0, Op.ADD, [2, T.REFLOW_TEXT, 0, 0, [Region.CONTENT, 1, 1], []], 0),
      ev(0, Op.ADD, [1, T.REFLOW_TEXT, 0, 0, [Region.CONTENT, 0, 1], []], 0),
    ]);
    const { host, renderer } = draw(lesson);
    const containers = host.querySelectorAll('div > div[style*="absolute"]');
    expect(containers.length).toBe(1);
    const blocks = Array.from(containers[0]!.children) as HTMLElement[];
    // Both blocks exist (before this they shared one position and the second hid the first)
    // and they follow the authored order, not the object id.
    expect(blocks.map((b) => b.getAttribute('data-object-id'))).toEqual(['1', '2']);
    for (const block of blocks) expect(block.style.position).toBe('static');
    renderer.destroy();
    host.remove();
  });

  it('applies the role metrics and leaves an unroled block on its authored size', () => {
    const lesson = oneScene([roleText(1, Region.CONTENT, TextRole.HEADING), roleText(2, Region.CONTENT)]);
    const { host, renderer } = draw(lesson, 1280);
    const blocks = Array.from(host.querySelectorAll('[data-object-id]')) as HTMLElement[];
    const heading = blocks.find((b) => b.getAttribute('data-object-id') === '1')!;
    const plain = blocks.find((b) => b.getAttribute('data-object-id') === '2')!;
    expect(heading.style.fontSize).toBe(`${roleMetrics(TextRole.HEADING, 1280)!.fontSizePx}px`);
    expect(heading.style.fontWeight).toBe(String(roleMetrics(TextRole.HEADING, 1280)!.fontWeight));
    expect(heading.style.maxWidth).toBe(`${roleMetrics(TextRole.HEADING, 1280)!.maxWidthPx}px`);
    // No role: the authored reflow body token, with no measure cap and no role spacing.
    expect(plain.style.fontSize).toBe('16px');
    expect(plain.style.maxWidth).toBe('');
    expect(plain.style.marginTop).toBe('0px');
    renderer.destroy();
    host.remove();
  });

  it('grows a role with the board between the two bounds', () => {
    const lesson = oneScene([roleText(1, Region.CONTENT, TextRole.HEADING)]);
    const sizes = [375, 768, 1280].map((width) => {
      const { host, renderer } = draw(lesson, width);
      const size = (host.querySelector('[data-object-id="1"]') as HTMLElement).style.fontSize;
      renderer.destroy();
      host.remove();
      return Number.parseFloat(size);
    });
    expect(sizes[0]!).toBeLessThan(sizes[1]!);
    expect(sizes[1]!).toBeLessThan(sizes[2]!);
  });

  it('actually hides a hidden text block', () => {
    const lesson = oneScene([roleText(1, Region.CONTENT, TextRole.STEP), ev(0, Op.SET_VISIBLE, [1, false])]);
    const { host, renderer } = draw(lesson);
    // `display` is an SVG presentation attribute; on a div only the style property hides it.
    expect((host.querySelector('[data-object-id="1"]') as HTMLElement).style.display).toBe('none');
    renderer.destroy();
    host.remove();
  });
});
