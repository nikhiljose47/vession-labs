import {
  AUDIENCE_REF_PREFIX, audienceOfSourceRefs, COACH_MARKS_REF_PREFIX, coachMarksOfSourceRefs, Op, PALETTE_NAMES, QUESTION_REF_PREFIX, questionDetailsOfSourceRefs,
  SPATIAL_ENVIRONMENT_NAMES, SPATIAL_GENERATOR_NAMES, SPATIAL_PARTICLE_NAMES, styleFromWire, TEACHING_IDS_REF_PREFIX, teachingIdsOfSourceRefs,
  type CborValue, type Color, type IrEvent, type IrLesson,
} from '@vession/protocol';
import { compile } from './compile.js';
import { AUTHORING_OPS, EXTENDED_KEYS, KIND_NAMES, OP_FIELD_KEYS, SPATIAL_MATERIAL_PRESETS, SPATIAL_PROJECTION_NAMES, SPATIAL_TRACK_NAMES } from './fields.js';
import type { SourceEvent, SourceExtendedStyle, SourceLesson, SourceStyle } from './source.js';

const OP_NAMES: Readonly<Record<number, string>> = Object.fromEntries(Object.entries(AUTHORING_OPS).map(([name, code]) => [code, name]));
const EXT_NAMES = Object.fromEntries(Object.entries(EXTENDED_KEYS).map(([name, key]) => [key, name])) as Record<number, keyof SourceExtendedStyle>;
const EFFECTS = ['DUST', 'SMOKE', 'BUBBLES', 'RAIN', 'SPEED_LINES'];
const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const colorName = (c: Color): string => (typeof c === 'number' ? PALETTE_NAMES[c]! : `#${hex(c).toUpperCase()}`);

/**
 * The compiler's `lower` step run backwards (ADR 0160): the same field table, with ids turned back into names. Author names are not in a compiled lesson, so
 * scenes, objects and lines get plain numbered ones; the tutor's own objects (coach marks) get the `vc-` prefix the other tools know them by. What the author
 * wrote as shorthand (derivations, transitions, layer names) comes back as the events it became. Use `liftBytes`, which proves the result.
 */
export function liftLesson(lesson: IrLesson): SourceLesson {
  const text = (id: CborValue): string => lesson.strings[id as number]!;
  const m = lesson.metadata, refs = m.sourceRefs, marks = coachMarksOfSourceRefs(refs), details = questionDetailsOfSourceRefs(refs);
  const scene = (id: number): string => `s${id}`, sim = (id: number): string => `sim${id}`, question = (id: number): string => `q${id}`, cue = (id: number): string => `n${id}`, asset = (id: number): string => `a${id}`;
  const object = (sceneId: number, id: number): string => `${marks.get(sceneId)?.has(id) ? 'vc-' : ''}o${id}`;
  const simScene = new Map<number, number>();

  const style = (flags: number, values: CborValue[], patch: boolean, at: number): SourceStyle => {
    const wire = styleFromWire(flags, values, patch), out: SourceStyle = {};
    if (wire.color !== undefined) out.color = wire.color === null ? null : colorName(wire.color);
    if (wire.fill !== undefined) out.fill = wire.fill === null ? null : colorName(wire.fill);
    for (const key of ['width', 'opacity', 'rotation', 'dash', 'fontSize'] as const) if (wire[key] !== undefined) (out as Record<string, unknown>)[key] = wire[key];
    if (wire.extended === null) out.extended = null;
    else if (wire.extended) {
      out.extended = Object.fromEntries([...wire.extended].map(([key, value]) => {
        const name = EXT_NAMES[key]!;
        return [name, name === 'alt' ? text(value as number) : name === 'clipShape' ? object(at, value as number) : value];
      }));
    }
    return out;
  };
  const geom = (kind: string | undefined, g: CborValue[]): CborValue[] => {
    const out = [...g], word = (i: number): void => { out[i] = text(out[i]!); };
    if (kind === 'diagramText' || kind === 'reflowText' || kind === 'formula') word(2);
    else if (kind === 'numericLabel') { word(4); word(5); }
    else if (kind === 'image') out[0] = asset(out[0] as number);
    else if (kind === 'primitive3d' && out[4] === 6 && Array.isArray(out[5])) out[5] = [asset(out[5][0] as number)];
    return out;
  };
  const event = (e: IrEvent, at: number, kinds: Map<number, string>): SourceEvent => {
    const keys = OP_FIELD_KEYS[e.opcode]!, raw = Object.fromEntries(keys.map((key, i) => [key, e.fields[i]!])) as Record<string, CborValue>;
    const obj = (v: CborValue): string | null => (v === 0 ? null : object(at, v as number));
    if (e.opcode === Op.ADD) kinds.set(raw['id'] as number, KIND_NAMES[(raw['kind'] as number) - 1]!);
    if (e.opcode === Op.SIM_START && !simScene.has(raw['sim'] as number)) simScene.set(raw['sim'] as number, at);
    const out: SourceEvent = { tick: e.tick, op: OP_NAMES[e.opcode]! };
    for (const key of keys) {
      const v = raw[key]!;
      out[key] = ((): unknown => {
        switch (key) {
          case 'id': case 'object': case 'path': case 'parent': case 'follow': return obj(v);
          case 'kind': return KIND_NAMES[(v as number) - 1];
          case 'generator': return SPATIAL_GENERATOR_NAMES[(v as number) - 1];
          case 'track': return SPATIAL_TRACK_NAMES[(v as number) - 1];
          case 'preset': return SPATIAL_MATERIAL_PRESETS[(v as number) - 1];
          case 'projection': return SPATIAL_PROJECTION_NAMES[v as number];
          case 'environment': return SPATIAL_ENVIRONMENT_NAMES[(v as number) - 1];
          case 'effect': return EFFECTS[(v as number) - 1];
          case 'particle': return SPATIAL_PARTICLE_NAMES[(v as number) - 1];
          case 'sky': return v === 0 ? null : asset(v as number);
          case 'target': return v === 0 ? null : raw['mode'] === 8 ? sim(v as number) : raw['mode'] === 7 ? v : obj(v); // 7 is PICK_FACE: a face number
          case 'geom': return geom(kinds.get(raw['id'] as number), v as CborValue[]);
          case 'style': return style(e.styleFlags ?? 0, v as CborValue[], e.opcode === Op.PATCH_STYLE, at);
          case 'anchor': return Array.isArray(v) ? [object(at, v[0] as number), ...v.slice(1)] : v;
          case 'color': return colorName(v as Color);
          case 'text': case 'prompt': case 'success': case 'retry': case 'concept': return text(v);
          case 'sim': return sim(v as number);
          case 'question': return question(v as number);
          case 'scene': case 'wrongScene': return scene(v as number);
          case 'cue': return cue(v as number);
          default: return v;
        }
      })();
    }
    if (e.opcode === Op.ADD && marks.get(at)?.has(raw['id'] as number)) out['chrome'] = 'coach';
    return out;
  };

  const scenes = lesson.scenes.map((s) => {
    const kinds = new Map<number, string>(), [title, , width, height] = s.events[0]!.fields;
    return { id: scene(s.id), title: text(title!), durationTicks: s.durationTicks, view: [width, height] as [number, number], events: s.events.slice(1).map((e) => event(e, s.id, kinds)) };
  });
  const audience = audienceOfSourceRefs(refs), ids = teachingIdsOfSourceRefs(refs);
  const own = [AUDIENCE_REF_PREFIX, TEACHING_IDS_REF_PREFIX, COACH_MARKS_REF_PREFIX, QUESTION_REF_PREFIX]; // written again by the compiler
  return {
    schemaVersion: 1,
    metadata: {
      lessonId: m.lessonId, revision: m.revision, title: m.title, locale: m.locale, ...(audience ? { audience } : { classLevel: m.classLevel }), ...(Object.keys(ids).length ? { teachingIds: ids } : {}),
      subject: m.subject, chapter: m.chapter, division: m.division, objectives: [...m.objectives], sourceRefs: refs.filter((r) => !own.some((p) => r.startsWith(p))), layout: m.layout,
    },
    main: m.main.map(scene), scenes,
    questions: lesson.questions.map((q) => {
      const d = details.get(q.id);
      return {
        id: question(q.id), kind: q.kind, prompt: text(q.promptStringId), options: q.optionStringIds.map(text), correct: q.correct as number | number[], explanation: text(q.explanationStringId), concept: text(q.conceptStringId),
        ...(d?.why ? { optionFeedback: [...d.why] } : {}), ...(d?.hints ? { hints: [...d.hints] } : {}), ...(d?.level ? { difficulty: d.level } : {}), ...(d?.id ? { questionId: d.id } : {}), ...(d?.concept ? { conceptId: d.concept } : {}),
        ...(d?.at ? { reviewAt: { scene: scene(d.at.sceneId), tick: d.at.tick } } : {}),
      };
    }),
    assets: lesson.assets.map((a) => ({ id: asset(a.id), kind: a.kind, sha256: hex(a.sha256), sizeBytes: a.sizeBytes, mime: text(a.mimeStringId), width: a.width, height: a.height, durationTicks: a.durationTicks, alt: a.altStringId === null ? null : text(a.altStringId) })),
    simulations: lesson.simulations.map((s) => ({
      id: sim(s.id), templateId: s.templateId, variables: s.variables.map((v) => [v.varId, text(v.nameStringId), v.minMilli, v.maxMilli, v.stepMilli, v.initialMilli] as [number, string, number, number, number, number]),
      bindings: s.bindings.map((b) => [object(simScene.get(s.id) ?? 0, b.objectId), b.propertyId, b.expr] as [string, number, unknown]), description: text(s.descriptionStringId),
    })),
    narration: lesson.narration.map((n) => ({ id: cue(n.cueId), scene: scene(n.sceneId), startTick: n.startTick, durationTicks: n.durationTicks, text: text(n.textStringId), audio: n.audioAssetId === null ? null : asset(n.audioAssetId), offsetTicks: n.offsetTicks })),
  };
}

export type LiftResult = { ok: true; source: SourceLesson } | { ok: false; reason: string };

/** An editable source for a compiled lesson, only when that source compiles to exactly the same bytes. Anything else is refused, never guessed. */
export function liftBytes(bytes: Uint8Array, lesson: IrLesson): LiftResult {
  let source: SourceLesson;
  try { source = liftLesson(lesson); } catch (e) { return { ok: false, reason: e instanceof Error ? e.message : String(e) }; }
  const made = compile(source);
  if (!made.bytes) { const d = made.diagnostics.find((x) => x.severity === 'error'); return { ok: false, reason: d ? `${d.path}: ${d.message}` : 'the source does not compile' }; }
  if (made.bytes.length !== bytes.length || made.bytes.some((b, i) => b !== bytes[i])) return { ok: false, reason: 'the source does not compile to the same file' };
  return { ok: true, source };
}
