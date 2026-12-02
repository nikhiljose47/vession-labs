import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LESSON_SCHEMA, validateSchema } from '@vession/authoring';

const SCHEMA_FILE = fileURLToPath(new URL('../schema/lesson.schema.json', import.meta.url));
const fixture = (name: string): unknown => {
  const spec = name === 'circle-starter' ? '09-reference-lessons.md' : name === 'spec03-example' ? '03-authoring-codec.md' : undefined;
  if (!spec) throw new Error(`Unknown specification example: ${name}`);
  const markdown = readFileSync(fileURLToPath(new URL(`../../../docs/spec/${spec}`, import.meta.url)), 'utf8');
  const match = /```json\s*([\s\S]*?)```/.exec(markdown);
  if (!match?.[1]) throw new Error(`Missing JSON example in ${spec}`);
  return JSON.parse(match[1]) as unknown;
};
const published = `${JSON.stringify(LESSON_SCHEMA, null, 2)}\n`;

/** A minimal valid lesson to mutate in tests. */
const base = () => ({
  schemaVersion: 1,
  metadata: {
    lessonId: 'x', revision: 1, title: 'X', locale: 'en', classLevel: 1, subject: 's', chapter: 'c',
    division: 'd', objectives: [], sourceRefs: ['r'], layout: 0,
  },
  main: ['s1'],
  scenes: [{ id: 's1', title: 'S', durationTicks: 10, events: [] as unknown[] }],
});

describe('published schema file', () => {
  it('is identical to the schema the compiler enforces', () => {
    // Regenerate deliberately with: SCHEMA_WRITE=1 npx vitest run packages/authoring/test/schema.test.ts
    if (process.env['SCHEMA_WRITE'] === '1') {
      mkdirSync(dirname(SCHEMA_FILE), { recursive: true });
      writeFileSync(SCHEMA_FILE, published);
    }
    expect(existsSync(SCHEMA_FILE), 'schema/lesson.schema.json is missing').toBe(true);
    expect(readFileSync(SCHEMA_FILE, 'utf8')).toBe(published);
  });
});

describe('spec examples agree with the schema (spec 03: "examples and actual schema must agree")', () => {
  it.each(['circle-starter', 'spec03-example'])('%s validates', (name) => {
    expect(validateSchema(fixture(name))).toEqual([]);
  });
  it('accepts a minimal lesson with optional sections omitted', () => {
    expect(validateSchema(base())).toEqual([]);
  });
});

describe('schema rejections, reported at precise source paths', () => {
  it('rejects unknown fields everywhere (additionalProperties:false)', () => {
    const l = base() as Record<string, unknown> & ReturnType<typeof base>;
    l['extra'] = 1;
    (l.metadata as Record<string, unknown>)['author'] = 'me';
    l.scenes[0]!.events.push({ tick: 0, op: 'DELETE', id: 'a', force: true });
    const paths = validateSchema(l).map((d) => d.path).sort();
    expect(paths).toEqual(['/extra', '/metadata/author', '/scenes/0/events/0/force']);
  });

  it('names missing required fields', () => {
    const l = base() as Record<string, unknown>;
    delete l['main'];
    expect(validateSchema(l)).toContainEqual(expect.objectContaining({ path: '/main', message: 'missing required field "main"' }));
  });

  it('reports an unknown op at the op field, without listing every other op shape', () => {
    const l = base();
    l.scenes[0]!.events.push({ tick: 0, op: 'TELEPORT', id: 'a' });
    const d = validateSchema(l);
    expect(d).toHaveLength(1);
    expect(d[0]!.path).toBe('/scenes/0/events/0/op');
  });

  it('checks each op only against its own fields', () => {
    const l = base();
    l.scenes[0]!.events.push({ tick: 0, op: 'CLEAR', scope: 9 });
    expect(validateSchema(l).map((d) => d.path)).toEqual(['/scenes/0/events/0/scope']);
  });

  it('checks geometry shape per ADD kind', () => {
    const l = base();
    l.scenes[0]!.events.push(
      { tick: 0, op: 'ADD', id: 't', kind: 'diagramText', geom: [0, 0, 42, 0] },  // text must be a string
      { tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [0, 0] },               // too short
    );
    const paths = validateSchema(l).map((d) => d.path);
    expect(paths).toContain('/scenes/0/events/0/geom/2');
    expect(paths).toContain('/scenes/0/events/1/geom');
  });

  it('collapses union failures into one readable error', () => {
    const l = base();
    l.scenes[0]!.events.push({ tick: 0, op: 'ADD', id: 'c', kind: 'circle', geom: [0, 0, 5], style: { color: 'chartreuse' } });
    const d = validateSchema(l);
    expect(d).toEqual([expect.objectContaining({ path: '/scenes/0/events/0/style/color', message: 'value does not match any allowed form' })]);
  });

  it('enforces slug syntax and the asset hash format', () => {
    const l = { ...base(), main: ['has space'], assets: [{ id: 'a', kind: 1, sha256: 'ABC', sizeBytes: 1, mime: 'image/png', width: 1, height: 1, durationTicks: 0, alt: 'x' }] };
    const paths = validateSchema(l).map((d) => d.path);
    expect(paths).toContain('/main/0');
    expect(paths).toContain('/assets/0/sha256');
  });

  it('allows a $schema key for editor tooling, and only schemaVersion 1', () => {
    expect(validateSchema({ ...base(), $schema: './lesson.schema.json' })).toEqual([]);
    expect(validateSchema({ ...base(), schemaVersion: 2 }).map((d) => d.path)).toEqual(['/schemaVersion']);
  });
});
