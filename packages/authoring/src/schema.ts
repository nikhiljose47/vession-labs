import { PALETTE_NAMES, SPATIAL_ENVIRONMENT_NAMES, SPATIAL_GENERATOR_NAMES, SPATIAL_PARTICLE_NAMES } from '@vession/protocol';
import { KIND_NAMES, SPATIAL_MATERIAL_PRESETS, SPATIAL_PROJECTION_NAMES, SPATIAL_TRACK_NAMES, type KindName } from './fields.js';

/**
 * The authoring JSON Schema (draft 2020-12), spec 03 section 1.
 *
 * It owns structure: field names, types, required fields, enumerations and per-kind geometry
 * shapes, with `additionalProperties:false` everywhere. Numeric semantics (coordinate ranges,
 * durations against scene length, references at a tick) belong to the protocol validator,
 * which runs on the compiled IR and reports at the same source paths. Each rule lives in one
 * place.
 *
 * Published as `schema/lesson.schema.json`; a test keeps the file and this object identical.
 */

type Schema = Record<string, unknown>;

const int: Schema = { type: 'integer' };
const nonNeg: Schema = { type: 'integer', minimum: 0 };
const pos: Schema = { type: 'integer', minimum: 1 };
const bool: Schema = { type: 'boolean' };
const text: Schema = { type: 'string' };
const nil: Schema = { type: 'null' };
const slug: Schema = { $ref: '#/$defs/slug' };
const between = (minimum: number, maximum: number): Schema => ({ type: 'integer', minimum, maximum });
const oneOfValues = (...values: number[]): Schema => ({ enum: values });
const orNull = (s: Schema): Schema => ({ anyOf: [nil, s] });
const list = (items: Schema): Schema => ({ type: 'array', items });
/** A layer is a small integer, or the name of an entry in the lesson's top-level `layers` map (authoring only; the wire keeps the integer). */
const layerRef: Schema = { anyOf: [{ type: 'integer' }, { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$', maxLength: 64 }] };
const tuple = (...items: Schema[]): Schema => ({ type: 'array', prefixItems: items, minItems: items.length, items: false });

const color: Schema = {
  anyOf: [{ enum: [...PALETTE_NAMES] }, { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' }],
};

function styleSchema(nullable: boolean): Schema {
  const n = (s: Schema): Schema => (nullable ? orNull(s) : s);
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      color: n(color),
      fill: orNull(color), // fill null always means transparent
      width: n(pos),
      opacity: n(between(0, 1000)),
      rotation: n(int),
      dash: n(list(pos)),
      fontSize: n({ anyOf: [tuple({ const: 0 }, between(0, 7)), tuple({ const: 1 }, pos)] }),
      extended: n({
        type: 'object',
        additionalProperties: false,
        properties: {
          fontWeight: oneOfValues(400, 600, 700),
          fontRole: between(0, 3),
          alt: text,
          lineCap: between(0, 2),
          lineJoin: between(0, 2),
          strokeOpacity: between(0, 1000),
          fillOpacity: between(0, 1000),
          fillRule: between(0, 1),
          gradient: between(0, 2),
          gradientColor: between(0, 16777215),
          gradientAngle: between(-3600, 3600),
          clipInset: between(0, 499),
          maskOpacity: between(0, 1000),
          clipShape: slug,
          pivotX: between(-32768, 32768),
          pivotY: between(-32768, 32768),
        },
      }),
    },
  };
}

/** Geometry per ADD kind: spec 02 section 4, with text and asset positions as readable values. */
const GEOMETRY: Readonly<Record<KindName, Schema>> = {
  circle: tuple(int, int, int),
  line: tuple(int, int, int, int),
  rect: tuple(int, int, int, int, int),
  ellipse: tuple(int, int, int, int),
  path: tuple({ $ref: '#/$defs/pathCommands' }),
  polygon: tuple(list(tuple(int, int)), bool),
  diagramText: tuple(int, int, text, int),
  // The fourth value is the optional semantic text role (ADR 0040): 0 none, 1 heading,
  // 2 key concept, 3 definition, 4 equation, 5 step, 6 label, 7 caption. Omit it for the
  // pre-0040 rendering; the protocol validator checks the range.
  reflowText: { anyOf: [tuple(int, int, text), tuple(int, int, text, int)] },
  formula: { anyOf: [tuple(int, int, text), tuple(int, int, text, int)] },
  image: tuple(slug, int, int, int, int, int),
  group: tuple(int, int, int, int, int, int, int),
  arc: tuple(int, int, int, int, int, bool),
  arrow: tuple(int, int, int, int, int),
  graph: tuple(int, int, int, int, int, int, int, int, int, int, { $ref: '#/$defs/graphSeries' }),
  // The seventh value is the optional solid render-options integer (ADR 0034): bit 0 wireframe,
  // bit 1 hide hidden edges, bit 2 keep hidden edges over filled faces, bits 3-8 perspective
  // camera distance in half-extents. Omit it for the defaults; the validator checks the range.
  primitive3d: { anyOf: [tuple(int, int, int, int, int, { type: 'array' }), tuple(int, int, int, int, int, { type: 'array' }, int)] },
  numericLabel: tuple(int, int, int, int, text, text),
};

function event(op: string, properties: Schema, required: string[] = []): Schema {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['tick', 'op', ...required],
    properties: { tick: nonNeg, op: { const: op }, ...properties },
  };
}

const anchorDescriptor = orNull(tuple(slug, between(1, 5), int, int, int));
const viewportRegion = oneOfValues(0, 5, 6);
const geomArray: Schema = { type: 'array' };

const EVENTS: Schema[] = [
  {
    ...event('ADD', {
      id: slug, kind: { enum: [...KIND_NAMES] }, parent: orNull(slug), layer: layerRef, geom: geomArray, style: styleSchema(false),
      // ADR 0145 (amended): an explicit marker that this object belongs to the tutor layer. Authoring-only; lowered to `vession:coach/1` source references.
      chrome: { const: 'coach' },
    }, ['id', 'kind', 'geom']),
    allOf: KIND_NAMES.map((kind) => ({
      if: { properties: { kind: { const: kind } }, required: ['kind'] },
      then: { properties: { geom: GEOMETRY[kind] } },
    })),
  },
  event('SET_GEOM', { id: slug, geom: geomArray }, ['id', 'geom']),
  event('PATCH_STYLE', { id: slug, style: styleSchema(true) }, ['id', 'style']),
  event('SET_VISIBLE', { id: slug, visible: bool }, ['id', 'visible']),
  event('DELETE', { id: slug }, ['id']),
  event('CLEAR', { scope: between(0, 3) }, ['scope']),
  event('SET_LAYER', { id: slug, layer: layerRef }, ['id', 'layer']),
  event('ANCHOR', { id: slug, property: between(1, 3), anchor: anchorDescriptor }, ['id', 'property', 'anchor']),
  event('REPARENT', { id: slug, parent: orNull(slug), layer: layerRef }, ['id', 'parent', 'layer']),
  event('ANIMATE', {
    id: slug, property: between(1, 7), to: { anyOf: [int, tuple(int, int), tuple(int, int, int)] }, duration: nonNeg, easing: between(0, 3),
  }, ['id', 'property', 'to', 'duration', 'easing']),
  event('ANIMATE_REPEAT', {
    id: slug, property: between(1, 7), to: { anyOf: [int, tuple(int, int), tuple(int, int, int)] }, duration: nonNeg,
    easing: between(0, 3), repeat: between(1, 1024), mode: between(0, 1), delay: nonNeg,
  }, ['id', 'property', 'to', 'duration', 'easing', 'repeat', 'mode', 'delay']),
  event('PATH_FOLLOW', {
    id: slug, path: slug, start: between(0, 1000), end: between(0, 1000), duration: nonNeg,
    easing: between(0, 3), flags: between(0, 7), repeat: between(1, 1024),
  }, ['id', 'path', 'start', 'end', 'duration', 'easing', 'flags', 'repeat']),
  event('REVEAL', { id: slug, duration: nonNeg, mode: between(0, 2) }, ['id', 'duration', 'mode']),
  event('MORPH', { id: slug, geom: geomArray, duration: nonNeg, easing: between(0, 3) }, ['id', 'geom', 'duration', 'easing']),
  event('FOCUS', { id: orNull(slug), duration: nonNeg, dim: between(0, 1000) }, ['id', 'duration', 'dim']),
  event('CAMERA', {
    region: viewportRegion, cx: int, cy: int, zoom: int, duration: nonNeg, easing: between(0, 3),
  }, ['region', 'cx', 'cy', 'zoom', 'duration', 'easing']),
  event('CAMERA_FOLLOW', {
    region: viewportRegion, id: slug, zoom: int, duration: nonNeg, easing: between(0, 3),
  }, ['region', 'id', 'zoom', 'duration', 'easing']),
  event('DERIVATION', {
    id: slug, rows: { type: 'array', minItems: 2, maxItems: 12, items: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'string', maxLength: 160 } } },
    at: list(nonNeg), region: between(2, 4), order: nonNeg,
  }, ['id', 'rows', 'at']),
  event('HIGHLIGHT', { id: slug, color, width: pos, duration: pos }, ['id', 'color', 'width', 'duration']),
  event('LAYOUT', { mode: between(0, 3) }, ['mode']),
  event('SIM_START', { sim: slug, policy: between(0, 2) }, ['sim', 'policy']),
  event('SIM_END', { sim: slug, reset: bool }, ['sim', 'reset']),
  event('QUESTION_SHOW', { question: slug, policy: between(0, 1) }, ['question', 'policy']),
  event('BRANCH', { question: slug, wrongScene: slug, maxVisits: between(1, 3) }, ['question', 'wrongScene', 'maxVisits']),
  event('OFFER', { offer: pos, scene: slug, label: between(1, 4), window: pos, maxVisits: between(1, 3) }, ['offer', 'scene', 'label', 'window', 'maxVisits']),
  event('NARRATE', { cue: slug }, ['cue']),
  event('STOP_NARRATION', {}),
  event('CHECKPOINT', { concept: text }, ['concept']),
  event('EXPLAIN', { id: slug, text }, ['id', 'text']),
  event('SET_VAR', { sim: slug, variable: nonNeg, valueMilli: int }, ['sim', 'variable', 'valueMilli']),
  event('RESET_CAMERA', { region: viewportRegion }, ['region']),
  event('SET_TEXT', { id: slug, text }, ['id', 'text']),
  event('INTERACT', {
    // `target` names another object, or for PICK_FACE is the one-based face index (ADR 0035).
    interaction: pos, mode: between(1, 8), object: slug, target: { anyOf: [nil, slug, pos] }, prompt: text,
    flags: between(0, 31), snap: nonNeg, bounds: { type: 'array', maxItems: 4, items: int }, success: text, retry: text,
  }, ['interaction', 'mode', 'object', 'target', 'prompt', 'flags', 'snap', 'bounds', 'success', 'retry']),
  // Pure 3D, capability `spatial3d` (all numbers are wire units: micrometres, tenths of a degree, milli-RPM,
  // permille, milli-axis, ticks). Parameters are checked by the protocol validator, which owns the generator
  // registry; the schema owns only the shape.
  event('SPATIAL_CAMERA', {
    projection: { enum: [...SPATIAL_PROJECTION_NAMES] }, eye: tuple(int, int, int), lookAt: tuple(int, int, int), lens: int,
  }, ['projection', 'eye', 'lookAt', 'lens']),
  event('SPATIAL_OBJECT', {
    id: slug, generator: { enum: [...SPATIAL_GENERATOR_NAMES] }, version: pos, params: list(int), parent: orNull(slug),
    transform: tuple(int, int, int, int, int, int, int, int, int),
  }, ['id', 'generator', 'version', 'params', 'transform']),
  event('SPATIAL_TRACK', {
    id: orNull(slug), track: { enum: [...SPATIAL_TRACK_NAMES] }, duration: nonNeg, params: list(int),
  }, ['id', 'track', 'duration', 'params']),
  event('SPATIAL_LABEL', { id: slug, text, duration: pos }, ['id', 'text', 'duration']),
  event('EMIT', {
    emitter: pos, effect: { enum: ['DUST', 'SMOKE', 'BUBBLES', 'RAIN', 'SPEED_LINES'] }, follow: orNull(slug), duration: nonNeg, seed: nonNeg,
    rate: pos, lifetime: pos, max: pos, motion: tuple(nonNeg, nonNeg, nonNeg, int), look: tuple(pos, nonNeg, nonNeg, nonNeg, nonNeg),
  }, ['emitter', 'effect', 'duration', 'seed', 'rate', 'lifetime', 'max', 'motion', 'look']),
  event('SPATIAL_ENVIRONMENT', {
    environment: { enum: [...SPATIAL_ENVIRONMENT_NAMES] }, sky: orNull(slug), settings: tuple(between(100, 4000), between(-3600, 3600)),
  }, ['environment', 'settings']),
  event('SPATIAL_EMIT', {
    emitter: pos, particle: { enum: [...SPATIAL_PARTICLE_NAMES] }, follow: orNull(slug), duration: pos, seed: nonNeg,
    motion: tuple(pos, pos, pos, nonNeg, int), offset: tuple(int, int, int), velocity: tuple(int, int, int), appearance: tuple(pos, nonNeg, nonNeg, nonNeg, nonNeg),
  }, ['emitter', 'particle', 'duration', 'seed', 'motion', 'offset', 'velocity', 'appearance']),
  event('SPATIAL_MATERIAL', {
    id: slug, preset: { enum: [...SPATIAL_MATERIAL_PRESETS] }, rgb: between(0, 16_777_215), finish: tuple(between(0, 1000), between(0, 1000), between(50, 1000)),
  }, ['id', 'preset', 'rgb', 'finish']),
  event('END', {}),
];

const record = (properties: Schema, required: string[]): Schema =>
  ({ type: 'object', additionalProperties: false, required, properties });

/** Optional Intermediate action plan (I03, ADR 0087). Structure only; every semantic rule lives in the protocol validator `validateActionPlan`.
 *  The plan is a compile gate and is NOT written to the .ves bytes. */
const idStr: Schema = { type: 'string', pattern: '^[A-Za-z0-9_.@:-]{1,80}$' };
const num: Schema = { type: 'number' };
const bounded = (items: Schema, maxItems: number): Schema => ({ type: 'array', maxItems, items });
const entityRef: Schema = record({ entityId: idStr, partId: idStr }, ['entityId']);
const stateField: Schema = { enum: ['pose', 'skeleton', 'deformation', 'hierarchy'] };
const condition: Schema = {
  anyOf: [
    record({ kind: { const: 'exists' }, role: idStr }, ['kind', 'role']),
    record({ kind: { const: 'owned-by' }, role: idStr, field: stateField, writer: idStr }, ['kind', 'role', 'field', 'writer']),
    record({ kind: { const: 'has-part' }, role: idStr, partId: idStr }, ['kind', 'role', 'partId']),
  ],
};
const ACTION_PLAN_SCHEMA: Schema = record({
  contract: { const: 1 }, maxTick: pos,
  entities: bounded(record({ id: idStr, parts: bounded(idStr, 64), owners: record({ pose: idStr, skeleton: idStr, deformation: idStr, hierarchy: idStr }, []) }, ['id']), 256),
  actions: bounded(record({
    contract: { const: 1 }, actionId: idStr, revision: pos,
    participants: bounded(record({ role: idStr, ref: entityRef }, ['role', 'ref']), 16),
    preconditions: bounded(condition, 16), postconditions: bounded(condition, 16),
    params: bounded(record({ name: idStr, unit: { type: 'string', minLength: 1, maxLength: 16 }, min: num, max: num, value: num }, ['name', 'unit', 'min', 'max', 'value']), 16),
    window: tuple(nonNeg, nonNeg), phases: bounded(record({ id: idStr, startTick: nonNeg, endTick: nonNeg }, ['id', 'startTick', 'endTick']), 16),
    writes: bounded(record({ ref: entityRef, field: stateField, writer: idStr }, ['ref', 'field', 'writer']), 32),
    constraints: bounded(record({
      id: idStr, type: { enum: ['attachment', 'target', 'contact-proxy', 'pin', 'drive'] }, a: entityRef, b: entityRef, axis: tuple(num, num, num), limits: tuple(num, num),
      owner: idStr, activeTicks: tuple(nonNeg, nonNeg), priority: int, failure: { enum: ['hold-last', 'stop-scene', 'ignore'] },
    }, ['id', 'type', 'a', 'owner', 'activeTicks', 'priority', 'failure']), 32),
    fallback: { anyOf: [record({ kind: { enum: ['skip', 'hold', 'stop-scene'] } }, ['kind']), record({ kind: { const: 'action' }, actionId: idStr }, ['kind', 'actionId'])] },
    capabilities: bounded({ type: 'string', maxLength: 40 }, 16), evidence: bounded({ type: 'string', maxLength: 80 }, 16), approximation: { type: 'string', maxLength: 300 },
  }, ['contract', 'actionId', 'revision', 'participants', 'preconditions', 'params', 'window', 'phases', 'writes', 'constraints', 'postconditions', 'fallback', 'capabilities', 'evidence']), 128),
}, ['contract', 'maxTick', 'entities', 'actions']);

/**
 * Teacher V4 audience (ADR 0145). Structure only; the stage-specific rules (class for school, year/semester for degrees,
 * proficiency for professionals) are checked by `checkAudience` in @vession/protocol during lowering. One of
 * `classLevel` or `audience` must be given.
 */
const teachingIdsSchema: Schema = {
  type: 'object', additionalProperties: false,
  properties: { conceptId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$' }, problemId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$' }, topicId: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$' } },
};

const audienceSchema: Schema = {
  type: 'object', additionalProperties: false, required: ['audienceVersion', 'stage'],
  properties: {
    audienceVersion: { const: 1 },
    stage: { enum: ['school', 'undergraduate', 'postgraduate', 'research', 'professional'] },
    class: between(1, 12), year: between(1, 6), semester: between(1, 12),
    discipline: { type: 'string', minLength: 1, maxLength: 60 }, specialisation: { type: 'string', minLength: 1, maxLength: 60 },
    proficiency: { enum: ['unknown', 'beginner', 'intermediate', 'advanced'] },
    prerequisites: { type: 'array', maxItems: 12, items: { type: 'string', minLength: 1, maxLength: 80 } },
  },
};

export const LESSON_SCHEMA: Schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'urn:vession:authoring:lesson:1',
  title: 'Vession authoring lesson, schemaVersion 1',
  description: 'Readable lesson source compiled to canonical .ves bytes. See docs/spec/03-authoring-codec.md and ADR 0005.',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'metadata', 'main', 'scenes'],
  properties: {
    $schema: text,
    schemaVersion: { const: 1 },
    metadata: record({
      lessonId: slug, revision: pos, title: text, locale: text, classLevel: pos, audience: audienceSchema, teachingIds: teachingIdsSchema,
      subject: text, chapter: text, division: text, objectives: list(text), sourceRefs: list(text),
      layout: { const: 0 },
    }, ['lessonId', 'revision', 'title', 'locale', 'subject', 'chapter', 'division', 'objectives', 'sourceRefs', 'layout']),
    main: { type: 'array', minItems: 1, items: slug },
    layers: { type: 'object', propertyNames: { pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$', maxLength: 64 }, additionalProperties: between(-1000, 1000) },
    scenes: {
      type: 'array',
      minItems: 1,
      items: record({
        id: slug, title: text, durationTicks: pos, view: tuple(pos, pos),
        transition: record({ in: nonNeg, out: nonNeg }, []),
        events: {
          type: 'array',
          items: {
            type: 'object',
            required: ['op'],
            properties: { op: { type: 'string' } },
            discriminator: { propertyName: 'op' },
            oneOf: EVENTS,
          },
        },
      }, ['id', 'title', 'durationTicks', 'events']),
    },
    questions: list(record({
      id: slug, kind: oneOfValues(1, 2, 3), prompt: text, options: list(text),
      correct: { anyOf: [int, list(int)] }, explanation: text, concept: text,
      // ADR 0148: optional teaching details, authoring-only; lowered to one `vession:question/1` source reference.
      optionFeedback: { ...list(orNull(text)), maxItems: 6 }, hints: { ...list(text), minItems: 1, maxItems: 3 },
      difficulty: { enum: ['easy', 'medium', 'hard'] }, questionId: text, conceptId: text,
      reviewAt: record({ scene: slug, tick: nonNeg }, ['scene', 'tick']),
    }, ['id', 'kind', 'prompt', 'options', 'correct', 'explanation', 'concept'])),
    assets: list(record({
      id: slug, kind: oneOfValues(1, 2, 3, 4, 5, 6, 7, 8, 9), sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' }, sizeBytes: pos,
      mime: text, width: nonNeg, height: nonNeg, durationTicks: nonNeg, alt: orNull(text),
    }, ['id', 'kind', 'sha256', 'sizeBytes', 'mime', 'width', 'height', 'durationTicks', 'alt'])),
    simulations: list(record({
      id: slug, templateId: { enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 18] },
      variables: list(tuple(nonNeg, text, int, int, pos, int)),
      bindings: list(tuple(slug, between(1, 13), { $ref: '#/$defs/expression' })),
      description: text,
    }, ['id', 'templateId', 'variables', 'bindings', 'description'])),
    actionPlan: ACTION_PLAN_SCHEMA,
    narration: list(record({
      id: slug, scene: slug, startTick: nonNeg, durationTicks: pos, text, audio: orNull(slug), offsetTicks: nonNeg,
    }, ['id', 'scene', 'startTick', 'durationTicks', 'text', 'audio', 'offsetTicks'])),
  },
  $defs: {
    slug: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]*$', maxLength: 64 },
    pathCommands: { type: 'array', minItems: 1, items: { type: 'array', minItems: 1, items: int } },
    expression: { type: 'array', minItems: 1, items: { anyOf: [int, { $ref: '#/$defs/expression' }] } },
    graphSeries: list(tuple(between(1, 2), { type: 'array' })),
  },
};
