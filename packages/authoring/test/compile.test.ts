import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile, type SourceLesson } from '@vession/authoring';
import { decodeLessonStrict } from '@vession/codec';
import { ObjectType as T, Op } from '@vession/protocol';
import { createRng } from '@vession/test-fixtures';

const text = (name: string): string => {
  const spec = name === 'circle-starter' ? '09-reference-lessons.md' : name === 'spec03-example' ? '03-authoring-codec.md' : undefined;
  if (!spec) throw new Error(`Unknown specification example: ${name}`);
  const markdown = readFileSync(fileURLToPath(new URL(`../../../docs/spec/${spec}`, import.meta.url)), 'utf8');
  const match = /```json\s*([\s\S]*?)```/.exec(markdown);
  if (!match?.[1]) throw new Error(`Missing JSON example in ${spec}`);
  return match[1];
};
const source = (name: string): SourceLesson => JSON.parse(text(name)) as SourceLesson;
const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/**
 * Compiler determinism golden (spec 02 section 9: "Compiler output for same normalized source
 * must be identical independent of platform/clock"). Changing the compiled bytes means an
 * assignment rule changed: amend ADR 0005, then update this hash deliberately.
 */
const CIRCLE_STARTER_SHA256 = '7dd506102267a83385e7de2154f2f417dae6e6e6965d663721dc4b59e1d0490f';

const errorsOf = (r: ReturnType<typeof compile>) => r.diagnostics.filter((d) => d.severity === 'error');

describe('A05 gate: compile the spec 09 circle starter', () => {
  const result = compile(text('circle-starter'));
  const lesson = result.lesson!;
  const [intro, fresh] = lesson.scenes as [typeof lesson.scenes[0], typeof lesson.scenes[0]];

  it('compiles with no diagnostics and emits bytes', () => {
    expect(result.diagnostics).toEqual([]);
    expect(result.bytes).toBeInstanceOf(Uint8Array);
  });

  it('produces the pinned deterministic bytes', () => {
    expect(sha256(result.bytes!)).toBe(CIRCLE_STARTER_SHA256);
  });

  it('matches the spec\'s stated expectations: 180 ticks, two scenes, quiz index 1', () => {
    expect(result.stats.durationTicks).toBe(180);
    expect(lesson.metadata.main).toEqual([1, 2]);
    expect(lesson.questions[0]!.correct).toBe(1);
    expect(result.stats.capabilities).toEqual(['assessment', 'core2d', 'responsive']);
  });

  it('generates SCENE_INIT from each scene title and view', () => {
    expect(intro.events[0]).toEqual({ tick: 0, opcode: Op.SCENE_INIT, fields: [0, 0, 1000, 750] });
    expect(lesson.strings[0]).toBe('Parts of a circle');
  });

  it('numbers objects per scene by ADD order, restarting in a fresh scene', () => {
    const adds = (s: typeof intro) => s.events.filter((e) => e.opcode === Op.ADD).map((e) => e.fields[0]);
    expect(adds(intro)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(adds(fresh)).toEqual([1, 2, 3]);
  });

  it('resolves the chord label anchor to the chord object', () => {
    const anchor = intro.events.find((e) => e.opcode === Op.ANCHOR)!;
    expect(anchor.fields).toEqual([8, 1, [7, 4, 0, 0, -25]]); // cl -> chord midpoint, 25 above
  });

  it('compiles styles: palette names, custom RGB, font size, dash', () => {
    const add = (s: typeof intro, id: number) => s.events.find((e) => e.opcode === Op.ADD && e.fields[0] === id)!;
    expect(add(intro, 3)).toMatchObject({ styleFlags: 0x02, fields: [3, T.CIRCLE, 0, 0, [500, 350, 5], [0]] }); // fill black
    expect(add(intro, 9).fields[5]).toEqual([6, 4, [12, 6]]);                                                    // purple, width 4, dash
    expect(add(intro, 6)).toMatchObject({ styleFlags: 0x40, fields: [6, T.DIAGRAM_TEXT, 0, 0, [600, 380, 4, 1], [[1, 27]]] });
    const sector = add(fresh, 2);
    expect(sector.styleFlags).toBe(0x03);
    expect([...(sector.fields[5] as [number, Uint8Array])[1]]).toEqual([0xdd, 0xee, 0xff]);
  });

  it('shares one dictionary entry for text used twice', () => {
    expect(lesson.strings.filter((s) => s === 'parts-of-circle')).toHaveLength(1);
    expect(result.stats.strings).toBe(17);
  });

  it('decodes back to the same IR', () => {
    expect(decodeLessonStrict(result.bytes!)).toEqual(lesson);
  });
});

describe('the spec 03 example compiles', () => {
  it('with no diagnostics', () => {
    const r = compile(text('spec03-example'));
    expect(r.diagnostics).toEqual([]);
    expect(r.stats).toMatchObject({ scenes: 1, events: 5, durationTicks: 80 });
  });
});

describe('determinism', () => {
  it('is identical across repeated compiles', () => {
    expect(sha256(compile(text('circle-starter')).bytes!)).toBe(sha256(compile(text('circle-starter')).bytes!));
  });

  it('is identical from text and from a parsed object', () => {
    expect(sha256(compile(source('circle-starter')).bytes!)).toBe(CIRCLE_STARTER_SHA256);
  });

  it('does not depend on the order of keys within source objects', () => {
    const reverse = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(reverse)
        : v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reverse(x)]))
          : v;
    expect(sha256(compile(reverse(source('circle-starter'))).bytes!)).toBe(CIRCLE_STARTER_SHA256);
  });

  it('does not depend on whitespace or formatting', () => {
    expect(sha256(compile(JSON.stringify(source('circle-starter'), null, 4)).bytes!)).toBe(CIRCLE_STARTER_SHA256);
  });
});

describe('diagnostics are JSON pointers into the source', () => {
  const starter = () => source('circle-starter');

  it('maps a protocol geometry error to the spec\'s own example path /scenes/0/events/3/geom/2', () => {
    const s = starter();
    (s.scenes[0]!.events[3]!['geom'] as number[])[2] = 0; // the centre dot "o": radius 0
    const r = compile(s);
    expect(r.bytes).toBeUndefined();
    expect(errorsOf(r)).toEqual([expect.objectContaining({ code: 'SCHEMA_INVALID', path: '/scenes/0/events/3/geom/2' })]);
  });

  it('reports an unknown object once, at its reference, without a cascade', () => {
    const s = starter();
    s.scenes[0]!.events[7]!['id'] = 'captoin'; // SET_TEXT with a typo
    const errs = errorsOf(compile(s));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ code: 'REFERENCE_INVALID', path: '/scenes/0/events/7/id', message: expect.stringMatching(/unknown object "captoin"/) });
  });

  it('rejects a forward reference: objects must be added before use', () => {
    const s = starter();
    s.scenes[0]!.events[1]!['id'] = 'r'; // REVEAL r before ADD r
    expect(errorsOf(compile(s))[0]).toMatchObject({ path: '/scenes/0/events/1/id' });
  });

  it('reports unknown scenes, questions and duplicate object ids at their source fields', () => {
    const s = starter();
    s.main[1] = 'missing';
    s.scenes[0]!.events[16]!['question'] = 'q9';
    s.scenes[1]!.events[1]!['id'] = 'c2';
    const paths = errorsOf(compile(s)).map((d) => d.path).sort();
    expect(paths).toEqual(['/main/1', '/scenes/0/events/16/question', '/scenes/1/events/1/id']);
  });

  it('reports out-of-order ticks at the offending event, rather than sorting silently', () => {
    const s = starter();
    s.scenes[0]!.events[4]!.tick = 1; // the "O" label, now earlier than the caption at tick 10 before it
    expect(errorsOf(compile(s))).toContainEqual(expect.objectContaining({ path: '/scenes/0/events/4/tick' }));
  });

  it('maps string-table limits to the first place the text is used', () => {
    const s = starter();
    s.scenes[0]!.events[2]!['geom'] = [2, 0, 'x'.repeat(20_000)];
    expect(errorsOf(compile(s))).toContainEqual(expect.objectContaining({ code: 'LIMIT_EXCEEDED', path: '/scenes/0/events/2/geom/2' }));
  });

  it('maps record field names back to source names', () => {
    const s = starter();
    s.questions![0]!.correct = 7;
    expect(errorsOf(compile(s))).toContainEqual(expect.objectContaining({ path: '/questions/0/correct' }));
  });

  it('never emits bytes when there is an error', () => {
    const s = starter();
    s.scenes[0]!.durationTicks = 15_001;
    const r = compile(s);
    expect(errorsOf(r).length).toBeGreaterThan(0);
    expect(r.bytes).toBeUndefined();
  });

  it('rejects duplicate keys and prototype keys in raw text before anything else', () => {
    const raw = text('circle-starter').replace('"revision": 1,', '"revision": 1, "revision": 2, "__proto__": {},');
    const paths = compile(raw).diagnostics.map((d) => d.path).sort();
    expect(paths).toEqual(['/metadata/__proto__', '/metadata/revision']);
  });
});

describe('assets, simulations and narration', () => {
  const sha = 'ab'.repeat(32);
  const lessonWith = (extra: Partial<SourceLesson>, events: unknown[]): SourceLesson => ({
    schemaVersion: 1,
    metadata: { lessonId: 'm', revision: 1, title: 'M', locale: 'en', classLevel: 1, subject: 's', chapter: 'c', division: 'd', objectives: [], sourceRefs: ['r'], layout: 0 },
    main: ['s1'],
    scenes: [{ id: 's1', title: 'S', durationTicks: 50, events: events as SourceLesson['scenes'][0]['events'] }],
    ...extra,
  });

  it('leaves out unused assets with a warning and numbers used ones by order', () => {
    const assets = [
      { id: 'unused', kind: 1, sha256: sha, sizeBytes: 10, mime: 'image/png', width: 4, height: 4, durationTicks: 0, alt: 'nothing' },
      { id: 'pic', kind: 1, sha256: sha, sizeBytes: 10, mime: 'image/png', width: 4, height: 4, durationTicks: 0, alt: 'A diagram' },
    ];
    const r = compile(lessonWith({ assets }, [{ tick: 0, op: 'ADD', id: 'img', kind: 'image', geom: ['pic', 0, 0, 100, 100, 0] }]));
    expect(errorsOf(r)).toEqual([]);
    expect(r.diagnostics).toEqual([expect.objectContaining({ severity: 'warning', path: '/assets/0' })]);
    expect(r.lesson!.assets.map((a) => a.id)).toEqual([1]);
    expect(r.lesson!.scenes[0]!.events[1]!.fields[4]).toEqual([1, 0, 0, 100, 100, 0]);
    expect(r.stats.capabilities).toContain('images');
  });

  it('resolves simulation binding slugs in the scene that starts the simulation', () => {
    const simulations = [{
      id: 'chord', templateId: 1, description: 'Chord explorer',
      variables: [[1, 'radius', 10000, 200000, 1000, 39000]] as [number, string, number, number, number, number][],
      bindings: [['circ', 3, [1, 1]]] as [string, number, unknown][],
    }];
    const r = compile(lessonWith({ simulations }, [
      { tick: 0, op: 'ADD', id: 'other', kind: 'line', geom: [0, 0, 1, 1] },
      { tick: 0, op: 'ADD', id: 'circ', kind: 'circle', geom: [500, 350, 39] },
      { tick: 1, op: 'SIM_START', sim: 'chord', policy: 2 },
    ]));
    expect(errorsOf(r)).toEqual([]);
    expect(r.lesson!.simulations[0]!.bindings[0]).toEqual({ objectId: 2, propertyId: 3, expr: [1, 1] });
  });

  it('reports an unknown binding object at its source tuple position', () => {
    const simulations = [{
      id: 'chord', templateId: 1, description: 'd',
      variables: [[1, 'r', 0, 10, 1, 0]] as [number, string, number, number, number, number][],
      bindings: [['nope', 3, [1, 1]]] as [string, number, unknown][],
    }];
    const r = compile(lessonWith({ simulations }, [{ tick: 0, op: 'SIM_START', sim: 'chord', policy: 0 }]));
    expect(errorsOf(r)).toEqual([expect.objectContaining({ path: '/simulations/0/bindings/0/0' })]);
  });

  it('compiles narration cues and extended alt text', () => {
    const narration = [{ id: 'n1', scene: 's1', startTick: 0, durationTicks: 10, text: 'Hello', audio: null, offsetTicks: 0 }];
    const r = compile(lessonWith({ narration }, [
      { tick: 0, op: 'NARRATE', cue: 'n1' },
      { tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [5, 5, 5], style: { extended: { fontWeight: 700, alt: 'A small circle' } } },
    ]));
    expect(errorsOf(r)).toEqual([]);
    const add = r.lesson!.scenes[0]!.events[2]!;
    expect(add.styleFlags).toBe(0x80);
    const ext = (add.fields[5] as [Map<number, number>])[0];
    expect(r.lesson!.strings[ext.get(3)!]).toBe('A small circle');
    expect(ext.get(1)).toBe(700);
  });
});

describe('property: random valid sources compile and round-trip', () => {
  it('compiles 300 generated lessons without errors', () => {
    const kinds = ['circle', 'line', 'rect', 'reflowText'] as const;
    for (let seed = 1; seed <= 300; seed++) {
      const rng = createRng(seed);
      const live: string[] = [];
      const events: unknown[] = [];
      let tick = 0;
      let next = 0;
      for (let k = rng.range(1, 20); k > 0; k--) {
        tick = Math.min(99, tick + rng.int(3));
        if (live.length === 0 || rng.chance(0.5)) {
          const kind = rng.pick(kinds);
          const id = `o${next++}`;
          const geom = kind === 'circle' ? [rng.range(0, 999), rng.range(0, 749), rng.range(1, 300)]
            : kind === 'line' ? [0, 0, rng.range(1, 999), rng.range(1, 749)]
              : kind === 'rect' ? [0, 0, rng.range(1, 99), rng.range(1, 99), 0]
                : [rng.range(2, 4), 0, `Text ${rng.int(5)}`];
          events.push({ tick, op: 'ADD', id, kind, geom, ...(rng.chance(0.5) ? { style: { color: rng.pick(['blue', 'red', '#123abc']) } } : {}) });
          live.push(id);
        } else {
          const id = live.splice(rng.int(live.length), 1)[0]!;
          events.push({ tick, op: 'DELETE', id });
        }
      }
      const r = compile({
        schemaVersion: 1,
        metadata: { lessonId: 'p', revision: 1, title: 'P', locale: 'en', classLevel: 1, subject: 's', chapter: 'c', division: 'd', objectives: [], sourceRefs: ['r'], layout: 0 },
        main: ['s'], scenes: [{ id: 's', title: 'S', durationTicks: 100, events }],
      });
      expect(errorsOf(r), `seed ${seed}`).toEqual([]);
      expect(decodeLessonStrict(r.bytes!), `seed ${seed}`).toEqual(r.lesson);
    }
  });
});
