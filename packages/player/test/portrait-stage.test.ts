// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { compile } from '../../authoring/src/index.js';
import { decodeLessonStrict } from '../../codec/src/index.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

// A portrait board (720x1280) gets a taller stage so it is not shrunk into the wide-board height; a wide board keeps the stylesheet height.
// jsdom has no layout, so the stage width is stubbed; real pixels were checked in a browser (see the release log).
let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

const stageFor = (view: [number, number]): HTMLElement => {
  const out = compile(JSON.stringify({
    schemaVersion: 1, metadata: { lessonId: 'portrait-stage', revision: 1, title: 'P', locale: 'en-IN', classLevel: 8, subject: 'Mathematics', chapter: 'Fit', division: 'A', objectives: ['x'], sourceRefs: ['Original.'], layout: 0 },
    main: ['s'], questions: [], simulations: [], narration: [], assets: [],
    scenes: [{ id: 's', title: 'S', durationTicks: 20, view, events: [{ tick: 0, op: 'ADD', id: 'c', kind: 'circle', layer: 1, geom: [100, 100, 40], style: { color: 'black', fill: null, width: 2 } }] }],
  }));
  if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics));
  const host = document.createElement('div'); document.body.append(host);
  player = mountPlayer(host, decodeLessonStrict(out.bytes), { environment: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined } });
  return host.querySelector('.vp-stage') as HTMLElement;
};

describe('portrait stage fit', () => {
  it('makes the stage taller for a portrait board and leaves a wide board to the stylesheet', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 360 });
    const tall = stageFor([720, 1280]);
    expect(tall.style.height).toBe(`${Math.round(Math.min((360 * 1280) / 720, window.innerHeight * 0.8))}px`);
    player?.destroy(); document.body.replaceChildren();
    const wide = stageFor([1280, 720]);
    expect(wide.style.height).toBe('');
  });
});
