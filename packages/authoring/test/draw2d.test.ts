import { describe, expect, it } from 'vitest';
import { compile } from '../src/compile.js';
import { draw2d, STYLE_PROFILE_NAMES, wrapText } from '../src/draw2d.js';

function lesson(style: (typeof STYLE_PROFILE_NAMES)[number]) {
  const d = draw2d(style);
  const events = [
    ...d.card('card', { x: 10, y: 10, w: 300, h: 120 }, { title: 'Title', body: ['A short body line'] }),
    ...d.numberedCallout('n', [400, 40], 1, { target: [450, 90] }),
    ...d.flowArrow('flow', [[20, 200], [120, 200], [120, 300]]),
    ...d.dimension('dim', [20, 340], [220, 340], '2 m'),
    ...d.table('table', [320, 200], { columns: [100, 100], rows: [['a', 'b'], ['1', '2']] }),
    ...d.cutaway('cut', { x: 500, y: 20, w: 60, h: 40 }),
    d.highlight('hl', { x: 500, y: 80, w: 60, h: 40 }),
  ];
  return {
    schemaVersion: 1,
    metadata: {
      lessonId: 'draw2d-test', revision: 1, title: 't', locale: 'en-IN', classLevel: 8, subject: 's', chapter: 'c',
      division: 'A', objectives: ['o'], sourceRefs: ['test'], layout: 0,
    },
    main: ['s'],
    scenes: [{ id: 's', title: 't', durationTicks: 50, view: [1000, 600], events }],
  };
}

describe('draw2d', () => {
  it.each(STYLE_PROFILE_NAMES)('compiles every recipe in the %s style, deterministically', (style) => {
    const first = compile(JSON.stringify(lesson(style)));
    const second = compile(JSON.stringify(lesson(style)));
    expect(first.diagnostics).toEqual([]);
    expect(first.bytes?.length).toBeGreaterThan(0);
    expect(second.bytes).toEqual(first.bytes);
    expect(lesson(style)).toEqual(lesson(style));
  });

  it('refuses text that does not fit instead of dropping it', () => {
    expect(() => wrapText('extraordinarily', 20, 40)).toThrow(RangeError);
    expect(() => draw2d().table('t', [0, 0], { columns: [20], rows: [['far too long']] })).toThrow(RangeError);
  });
});
