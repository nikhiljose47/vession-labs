// @vitest-environment jsdom
/**
 * ADR 0048: scientific expression ops traverse authoring -> validate -> encode -> decode -> the
 * real player. jsdom does no painting, so this checks the evaluated geometry handed to the DOM,
 * not pixels. Real-browser review: NOT RUN.
 */
import { compile, type SourceLesson } from '@vession/authoring';
import { buildManifest, decodeLessonStrict } from '@vession/codec';
import { checkCompatibility, PROTOCOL_SUPPORT } from '@vession/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

type Expr = unknown;
/** radius = 100 * f(variable) units; the variable is a dimensionless milli value. */
function source(expr: Expr, initial: number, max = 100_000): SourceLesson {
  return {
    schemaVersion: 1,
    metadata: { lessonId: 'expr2-test', revision: 1, title: 'Exp', locale: 'en', classLevel: 11,
      subject: 'Mathematics', chapter: 'Exponentials', division: 'Test', objectives: [], sourceRefs: ['e = 2.718281828'], layout: 0 },
    main: ['s'], scenes: [{ id: 's', title: 'Growth', durationTicks: 50, events: [
      { tick: 0, op: 'ADD', id: 'disc', kind: 'circle', geom: [500, 375, 10] },
      { tick: 1, op: 'SIM_START', sim: 'g', policy: 0 },
    ] }],
    simulations: [{ id: 'g', templateId: 1, description: 'Radius follows a scientific function of x',
      variables: [[1, 'x', 0, max, 100, initial]],
      bindings: [['disc', 3, expr as never]] }],
  } as SourceLesson;
}
const compiled = (s: SourceLesson) => {
  const result = compile(JSON.stringify(s));
  expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return { result, lesson: decodeLessonStrict(result.bytes!) };
};

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });
const radiusAfterSeek = async (s: SourceLesson): Promise<number> => {
  const host = document.createElement('div'); document.body.append(host);
  player = mountPlayer(host, compiled(s).lesson, { environment: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined } });
  await player.seek(3);
  return Number(host.querySelector('[data-object-id="1"]')!.getAttribute('r'));
};

describe('ADR 0048 in the mounted player', () => {
  it('declares expr2 only when a new op is used, and an older player refuses it', () => {
    const { lesson } = compiled(source([4, [0, 100_000], [14, [1, 1]]], 1000));
    expect(lesson.metadata.requiredCapabilities).toContain('expr2');
    const legacy = compiled(source([4, [0, 100_000], [1, 1]], 1000)).lesson;
    expect(legacy.metadata.requiredCapabilities).not.toContain('expr2');
    const older = { ...PROTOCOL_SUPPORT, capabilities: PROTOCOL_SUPPORT.capabilities.filter((c) => c !== 'expr2') };
    const verdict = checkCompatibility({ major: 1, minor: 0, requiredCapabilities: lesson.metadata.requiredCapabilities }, older);
    expect(verdict.ok === false && verdict.code).toBe('UNSUPPORTED_CAPABILITY');
    expect(checkCompatibility({ major: 1, minor: 0, requiredCapabilities: legacy.metadata.requiredCapabilities }, older).ok).toBe(true);
    expect(buildManifest).toBeTypeOf('function');
  });

  it('compiles deterministically (same source, same bytes)', () => {
    const a = compiled(source([14, [1, 1]], 1000)).result.bytes!;
    const b = compiled(source([14, [1, 1]], 1000)).result.bytes!;
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it.each([
    // radius = binding result milli / 1000, rounded to whole scene units by the property adapter
    ['exp(1) * 100', [4, [0, 100_000], [14, [1, 1]]], 1000, 272],
    ['exp(0) * 100', [4, [0, 100_000], [14, [1, 1]]], 0, 100],
    ['ln(10) * 100', [4, [0, 100_000], [15, [1, 1]]], 10_000, 230],
    ['log10(100) * 100', [4, [0, 100_000], [16, [1, 1]]], 100_000, 200],
  ])('%s evaluates through the compiled lesson', async (_label, expr, initial, want) => {
    expect(await radiusAfterSeek(source(expr, initial))).toBe(want);
  });

  it('keeps the authored radius and no NaN when the domain is violated at runtime', async () => {
    // x = 25 is above the exp bound of 20: the binding fails, the visual state stays valid.
    const r = await radiusAfterSeek(source([14, [1, 1]], 25_000));
    expect(Number.isFinite(r)).toBe(true);
    expect(r).toBe(10);
  });
});
