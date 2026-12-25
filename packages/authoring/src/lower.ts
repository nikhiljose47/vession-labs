import {
  audienceSourceRef, AUDIENCE_REF_PREFIX, checkAudience, checkTeachingIds, classLevelOf, COACH_MARKS_REF_PREFIX, coachMarksSourceRefs, TEACHING_IDS_REF_PREFIX, teachingIdsSourceRef,
  MAX_HINT, MAX_OPTION_FEEDBACK, QUESTION_REF_PREFIX, QuestionKind, questionSourceRef, TEACHING_ID_RE, deriveCapabilities, Op, PALETTE_NAMES, SPATIAL_ENVIRONMENT_NAMES, SPATIAL_GENERATOR_NAMES, SPATIAL_PARTICLE_NAMES, styleToWire, VessionError,
  type CborValue, type Color, type Diagnostic, type ErrorCode, type IrAsset, type IrEvent, type IrLesson,
  type IrNarration, type IrQuestion, type IrScene, type IrSimulation, type Style,
} from '@vession/protocol';
import { expandDerivation } from './derivation.js';
import {
  AUTHORING_OPS, EXTENDED_KEYS, KIND_NAMES, OP_FIELD_KEYS, SPATIAL_MATERIAL_PRESETS, SPATIAL_PROJECTION_NAMES, SPATIAL_TRACK_NAMES,
} from './fields.js';
import type { SourceExtendedStyle, SourceLesson, SourceScene, SourceStyle } from './source.js';

/** Where compiled values came from, so protocol diagnostics can be reported at source paths. */
export interface SourceMap {
  /** Opcode of every IR event, per scene; IR event 0 is the generated SCENE_INIT. */
  eventOps: number[][];
  /** IR asset index -> source asset index (unused assets are left out). */
  assetSource: number[];
  /** String id -> source path of its first use. */
  stringFirstUse: string[];
  /** `${sceneIndex}:${irEventIndex}` of each SIM_START -> source simulation index. */
  simStartSource: Map<string, number>;
}

export interface Lowered {
  lesson: IrLesson;
  map: SourceMap;
  diagnostics: Diagnostic[];
}

const DEFAULT_VIEW: readonly [number, number] = [1000, 750];

interface SceneObjects {
  bySlug: Map<string, { id: number; kind: string }>;
  nextId: number;
}

/** Lower schema-valid source to IR. Assignment rules are fixed by ADR 0005. */
export function lower(source: SourceLesson): Lowered {
  return new Lowerer(source).run();
}

/**
 * Expand `scene.transition` into ordinary events (no new opcode, no capability). Root objects added at tick 0
 * get a REVEAL fade-in; root objects still alive `out` ticks before the end get an opacity ANIMATE to 0.
 * Generated events carry j = -1. An author's own opacity animation or reveal on the same object is
 * rejected by the normal validator, so a clash is reported rather than silently overridden.
 */
function transitionEvents(s: SourceScene, out: { e: SourceScene['events'][number]; j: number }[]): { e: SourceScene['events'][number]; j: number }[] {
  const fadeIn = s.transition?.in ?? 0, fadeOut = s.transition?.out ?? 0;
  if (fadeIn <= 0 && fadeOut <= 0) return out;
  const isRoot = (e: SourceScene['events'][number]) => e.op === 'ADD' && (e['parent'] === null || e['parent'] === undefined);
  const outStart = s.durationTicks - fadeOut;
  const roots = new Set<string>();
  for (const { e } of out) {
    if (e.tick > outStart) break;
    if (isRoot(e)) roots.add(String(e['id']));
    else if (e.op === 'DELETE') roots.delete(String(e['id']));
    else if (e.op === 'CLEAR') roots.clear();
  }
  const generated: { e: SourceScene['events'][number]; at: number }[] = [];
  if (fadeIn > 0) {
    for (const { e } of out) {
      if (e.tick === 0 && isRoot(e)) generated.push({ e: { tick: 0, op: 'REVEAL', id: e['id'], duration: fadeIn, mode: 2 }, at: 0 });
    }
  }
  if (fadeOut > 0 && outStart > 0) {
    for (const slug of roots) generated.push({ e: { tick: outStart, op: 'ANIMATE', id: slug, property: 4, to: 0, duration: fadeOut, easing: 0 }, at: outStart });
  }
  // Insert each generated event after every authored event at or before its tick, so ordering holds.
  for (const g of generated) {
    let at = out.length;
    while (at > 0 && out[at - 1]!.e.tick > g.at) at--;
    out.splice(at, 0, { e: g.e, j: -1 });
  }
  return out;
}

class Lowerer {
  private readonly diags: Diagnostic[] = [];
  private readonly strings: string[] = [];
  private readonly stringIds = new Map<string, number>();
  private readonly firstUse: string[] = [];
  private readonly sceneIds: Map<string, number>;
  private readonly questionIds: Map<string, number>;
  private readonly simIds: Map<string, number>;
  private readonly cueIds: Map<string, number>;
  private readonly assetIds = new Map<string, number>();
  private readonly assetSource: number[] = [];
  private readonly sceneObjects: SceneObjects[] = [];
  /** Simulation slug -> index of the scene that first starts it. */
  private readonly simScene = new Map<string, number>();
  private readonly eventOps: number[][] = [];
  private readonly simStartSource = new Map<string, number>();

  constructor(private readonly src: SourceLesson) {
    this.sceneIds = this.index(src.scenes, '/scenes', 'scene');
    this.questionIds = this.index(src.questions ?? [], '/questions', 'question');
    this.simIds = this.index(src.simulations ?? [], '/simulations', 'simulation');
    this.cueIds = this.index(src.narration ?? [], '/narration', 'narration cue');
  }

  run(): Lowered {
    this.selectUsedAssets();
    // Traversal order fixes the string dictionary order (ADR 0005): scenes, questions,
    // assets, simulations, narration.
    const scenes = this.src.scenes.map((s, i) => this.scene(s, i));
    const questions = (this.src.questions ?? []).map((q, i) => this.question(i, q));
    const assets = this.assets();
    const simulations = (this.src.simulations ?? []).map((s, i) => this.simulation(i, s));
    const narration = (this.src.narration ?? []).map((n, i) => this.narration(i, n));

    const main = this.src.main.map((slug, i) => this.ref(this.sceneIds, slug, `/main/${i}`, 'scene'));
    const durations = new Map(scenes.map((s) => [s.id, s.durationTicks] as const));
    const m = this.src.metadata;
    const { classLevel, sourceRefs: audienceRefs } = this.audience();
    const sourceRefs = [...audienceRefs, ...this.teachingRefs(), ...this.questionRefs()];
    const lesson: IrLesson = {
      metadata: {
        lessonId: m.lessonId, revision: m.revision, title: m.title, locale: m.locale, classLevel,
        subject: m.subject, chapter: m.chapter, division: m.division,
        durationTicks: main.reduce((n, id) => n + (durations.get(id) ?? 0), 0),
        main, requiredCapabilities: [], objectives: [...m.objectives], layout: m.layout, sourceRefs,
      },
      strings: this.strings, scenes, questions, assets, simulations, narration,
    };
    lesson.metadata.requiredCapabilities = deriveCapabilities(lesson);
    return {
      lesson,
      map: { eventOps: this.eventOps, assetSource: this.assetSource, stringFirstUse: this.firstUse, simStartSource: this.simStartSource },
      diagnostics: this.diags,
    };
  }

  /* -------------------------------------------------------------- helpers */

  /**
   * ADR 0145: `metadata.audience` (optional) is lowered to the existing wire fields only. classLevel becomes the documented
   * audience code (`classLevelOf`) and the full descriptor is appended as one `vession:audience/1` source reference.
   * Without an audience, classLevel and sourceRefs pass through unchanged, so every older lesson compiles to the same bytes.
   */
  private audience(): { classLevel: number; sourceRefs: string[] } {
    const m = this.src.metadata, refs = [...m.sourceRefs];
    if (m.audience === undefined) {
      if (m.classLevel === undefined) this.err('SCHEMA_INVALID', '/metadata/classLevel', 'give classLevel or audience');
      return { classLevel: m.classLevel ?? 1, sourceRefs: refs };
    }
    const issues = checkAudience(m.audience, '/metadata/audience');
    for (const i of issues) this.err('SCHEMA_INVALID', i.path, i.message);
    if (issues.length) return { classLevel: m.classLevel ?? 1, sourceRefs: refs };
    const code = classLevelOf(m.audience);
    if (m.classLevel !== undefined && m.classLevel !== code) {
      this.err('SCHEMA_INVALID', '/metadata/classLevel', `classLevel ${m.classLevel} disagrees with the audience (its code is ${code}); omit classLevel when audience is given`);
    }
    if (refs.some((r) => r.startsWith(AUDIENCE_REF_PREFIX))) this.err('SCHEMA_INVALID', '/metadata/sourceRefs', 'do not write a vession:audience/1 reference by hand; give metadata.audience');
    return { classLevel: code, sourceRefs: [...refs, audienceSourceRef(m.audience)] };
  }

  /**
   * ADR 0145 (amended): `metadata.teachingIds` and `chrome: "coach"` markers are lowered to `vession:ids/1` and `vession:coach/1` source
   * references. Hand-written references with those prefixes are refused so the compiler is the only writer. Nothing is derived or guessed.
   */
  private teachingRefs(): string[] {
    const m = this.src.metadata;
    if (m.sourceRefs.some((r) => r.startsWith(TEACHING_IDS_REF_PREFIX) || r.startsWith(COACH_MARKS_REF_PREFIX))) {
      this.err('SCHEMA_INVALID', '/metadata/sourceRefs', 'do not write vession:ids/1 or vession:coach/1 references by hand; give metadata.teachingIds and chrome: "coach"');
    }
    const out: string[] = [];
    if (m.teachingIds !== undefined) {
      const issues = checkTeachingIds(m.teachingIds);
      for (const i of issues) this.err('SCHEMA_INVALID', i.path, i.message);
      const ref = issues.length ? null : teachingIdsSourceRef(m.teachingIds);
      if (ref) out.push(ref);
    }
    this.coachMarks.forEach((ids, sceneId) => out.push(...coachMarksSourceRefs(sceneId, ids)));
    return out;
  }

  private coachMarks = new Map<number, number[]>();

  /** ADR 0148: optional question details become one `vession:question/1` source reference each. A question without them adds nothing. */
  private questionRefs(): string[] {
    if (this.src.metadata.sourceRefs.some((r) => r.startsWith(QUESTION_REF_PREFIX))) {
      this.err('SCHEMA_INVALID', '/metadata/sourceRefs', 'do not write vession:question/1 references by hand; give optionFeedback, hints, difficulty, questionId, conceptId or reviewAt on the question');
    }
    const out: string[] = [];
    (this.src.questions ?? []).forEach((q, i) => {
      const p = `/questions/${i}`;
      const bad = (path: string, message: string): void => this.err('SCHEMA_INVALID', `${p}/${path}`, message);
      for (const key of ['questionId', 'conceptId'] as const) {
        if (q[key] !== undefined && !TEACHING_ID_RE.test(q[key])) bad(key, 'an id is 1 to 64 ASCII letters, digits or . _ : - and starts with a letter or digit');
      }
      q.hints?.forEach((h, j) => { if (!h.trim() || h.length > MAX_HINT) bad(`hints/${j}`, `a hint is 1 to ${MAX_HINT} characters`); });
      if (q.optionFeedback) {
        if (q.kind === QuestionKind.NUMERIC) bad('optionFeedback', 'a numeric question has no options to explain');
        else if (q.optionFeedback.length !== q.options.length) bad('optionFeedback', `give one entry per option (${q.options.length}), null for a right option`);
        else q.optionFeedback.forEach((text, j) => {
          const right = Array.isArray(q.correct) ? q.correct.includes(j) : q.correct === j;
          if (right ? text !== null : text === null || !text.trim() || text.length > MAX_OPTION_FEEDBACK) {
            bad(`optionFeedback/${j}`, right ? 'this option is right: use null here and explain it in "explanation"' : `say in 1 to ${MAX_OPTION_FEEDBACK} characters why this wrong option is wrong`);
          }
        });
      }
      let at: { sceneId: number; tick: number } | undefined;
      if (q.reviewAt) {
        const scene = this.src.scenes.find((s) => s.id === q.reviewAt!.scene);
        if (!scene || !this.src.main.includes(scene.id)) bad('reviewAt/scene', 'must name a scene on the main playlist');
        else if (q.reviewAt.tick >= scene.durationTicks) bad('reviewAt/tick', `must be before the end of the scene (${scene.durationTicks} ticks)`);
        else at = { sceneId: this.sceneIds.get(scene.id)!, tick: q.reviewAt.tick };
      }
      const ref = questionSourceRef(i + 1, {
        ...(q.optionFeedback ? { why: q.optionFeedback } : {}), ...(q.hints ? { hints: q.hints } : {}), ...(q.difficulty ? { level: q.difficulty } : {}),
        ...(q.questionId ? { id: q.questionId } : {}), ...(q.conceptId ? { concept: q.conceptId } : {}), ...(at ? { at } : {}),
      });
      if (ref) out.push(ref);
    });
    return out;
  }

  private err(code: ErrorCode, path: string, message: string): void {
    this.diags.push({ code, severity: 'error', path, message });
  }

  private index(items: readonly { id: string }[], base: string, what: string): Map<string, number> {
    const ids = new Map<string, number>();
    items.forEach((item, i) => {
      if (ids.has(item.id)) this.err('SCHEMA_INVALID', `${base}/${i}/id`, `duplicate ${what} id "${item.id}"`);
      else ids.set(item.id, i + 1);
    });
    return ids;
  }

  /** Intern a string; the first use fixes its dictionary id. */
  private str(value: unknown, path: string): number {
    if (typeof value !== 'string') {
      this.err('SCHEMA_INVALID', path, 'text expected');
      return 0;
    }
    let id = this.stringIds.get(value);
    if (id === undefined) {
      id = this.strings.push(value) - 1;
      this.stringIds.set(value, id);
      this.firstUse.push(path);
    }
    return id;
  }

  private ref(ids: ReadonlyMap<string, number>, slug: unknown, path: string, what: string): number {
    const id = typeof slug === 'string' ? ids.get(slug) : undefined;
    if (id === undefined) {
      this.err('REFERENCE_INVALID', path, `unknown ${what} "${String(slug)}"`);
      return 0;
    }
    return id;
  }

  private objRef(scene: SceneObjects, slug: unknown, path: string): number {
    const id = typeof slug === 'string' ? scene.bySlug.get(slug)?.id : undefined;
    if (id === undefined) {
      this.err('REFERENCE_INVALID', path, `unknown object "${String(slug)}" (objects must be added before they are referenced)`);
      return 0;
    }
    return id;
  }

  private color(value: string): Color {
    const index = (PALETTE_NAMES as readonly string[]).indexOf(value);
    if (index >= 0) return index;
    // #RRGGBB stays a custom colour, even when it equals a palette entry (ADR 0005).
    return Uint8Array.from([1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)));
  }

  /* -------------------------------------------------------------- assets */

  /** Number assets by order among those actually used; leave the rest out with a warning. */
  private selectUsedAssets(): void {
    const used = new Set<string>();
    for (const scene of this.src.scenes) {
      const kinds = new Map<string, unknown>();
      for (const e of scene.events) {
        if (e.op === 'ADD') kinds.set(String(e['id']), e['kind']);
        const kind = e.op === 'ADD' ? e['kind'] : e.op === 'SET_GEOM' || e.op === 'MORPH' ? kinds.get(String(e['id'])) : undefined;
        const g = e['geom'];
        if (!Array.isArray(g)) continue;
        if (kind === 'image' && typeof g[0] === 'string') used.add(g[0]);
        if (kind === 'primitive3d' && g[4] === 6 && Array.isArray(g[5]) && typeof g[5][0] === 'string') used.add(g[5][0]);
      }
    }
    // A MODEL object names its asset by 1-based position in the source asset list (see `event`, which maps it to the wire id).
    for (const scene of this.src.scenes) {
      for (const e of scene.events) {
        const params = e['params'];
        if (e.op === 'SPATIAL_ENVIRONMENT' && typeof e['sky'] === 'string') used.add(e['sky']);
        if (e.op === 'SPATIAL_OBJECT' && e['generator'] === 'MODEL' && Array.isArray(params) && typeof params[0] === 'number') {
          const a = this.src.assets?.[params[0] - 1];
          if (a) used.add(a.id);
        }
      }
    }
    for (const n of this.src.narration ?? []) if (n.audio !== null) used.add(n.audio);
    // ADR 0100: a region declaration names model assets by compiled number (source order), so it and every model beside it are kept.
    if ((this.src.assets ?? []).some((x) => x.kind === 6)) for (const x of this.src.assets ?? []) if (x.kind === 3 || x.kind === 6) used.add(x.id);
    // ADR 0090, 0102: a cloth or particle declaration may name a recorded fallback by digest, so the recordings beside it are kept.
    if ((this.src.assets ?? []).some((x) => x.kind === 5 || x.kind === 7))for (const x of this.src.assets ?? []) if (x.kind === 4) used.add(x.id);

    const seen = new Set<string>();
    (this.src.assets ?? []).forEach((a, i) => {
      if (seen.has(a.id)) return this.err('SCHEMA_INVALID', `/assets/${i}/id`, `duplicate asset id "${a.id}"`);
      seen.add(a.id);
      if (!used.has(a.id)) {
        this.diags.push({ code: 'SEMANTIC_INVALID', severity: 'warning', path: `/assets/${i}`, message: `asset "${a.id}" is never used and was left out` });
        return;
      }
      this.assetSource.push(i);
      this.assetIds.set(a.id, this.assetSource.length);
    });
  }

  private assets(): IrAsset[] {
    const src = this.src.assets ?? [];
    return this.assetSource.map((si, k) => {
      const a = src[si]!;
      const p = `/assets/${si}`;
      return {
        id: k + 1, kind: a.kind,
        sha256: Uint8Array.from(a.sha256.match(/../g)!.map((h) => parseInt(h, 16))),
        sizeBytes: a.sizeBytes, mimeStringId: this.str(a.mime, `${p}/mime`),
        width: a.width, height: a.height, durationTicks: a.durationTicks,
        altStringId: a.alt === null ? null : this.str(a.alt, `${p}/alt`),
      };
    });
  }

  /* -------------------------------------------------------------- scenes */

  private scene(s: SourceScene, i: number): IrScene {
    const sp = `/scenes/${i}`;
    const view = s.view ?? DEFAULT_VIEW;
    const objects: SceneObjects = { bySlug: new Map(), nextId: 1 };
    this.sceneObjects[i] = objects;
    const events: IrEvent[] = [{ tick: 0, opcode: Op.SCENE_INIT, fields: [this.str(s.title, `${sp}/title`), 0, view[0], view[1]] }];
    this.expandDerivations(s, sp).forEach(({ e, j }) => {
      const ir = this.event(e, j >= 0 ? `${sp}/events/${j}` : `${sp}/transition`, objects, i);
      // Binding problems are reported on SIM_START; remember which simulation it names.
      if (ir.opcode === Op.SIM_START && typeof ir.fields[0] === 'number' && ir.fields[0] > 0) {
        this.simStartSource.set(`${i}:${events.length}`, ir.fields[0] - 1);
      }
      events.push(ir);
      if (e.op === 'ADD' && e['chrome'] === 'coach') {
        const marked = objects.bySlug.get(String(e['id']));
        if (marked) this.coachMarks.set(i + 1, [...(this.coachMarks.get(i + 1) ?? []), marked.id]);
      }
    });
    this.eventOps[i] = events.map((e) => e.opcode);
    return { id: i + 1, durationTicks: s.durationTicks, events };
  }

  /** Expand `DERIVATION` events (ADR 0060) and apply the scene transition; generated events carry j = -1. */
  private expandDerivations(s: SourceScene, sp: string): { e: SourceScene['events'][number]; j: number }[] {
    const list: { e: SourceScene['events'][number]; j: number }[] = [];
    let expandedAny = false;
    s.events.forEach((e, j) => {
      if (e.op !== 'DERIVATION') { list.push({ e, j }); return; }
      expandedAny = true;
      const expanded = expandDerivation(e);
      if ('message' in expanded) { this.err('SCHEMA_INVALID', `${sp}/events/${j}`, expanded.message); return; }
      // Row 1 keeps the authored index for diagnostics; the later steps are generated.
      expanded.events.forEach((g, k) => list.push({ e: g, j: k === 0 ? j : -1 }));
    });
    // Stable by tick, so a derivation step lands among the authored events of the same moment in author order.
    // Only when a derivation was expanded: otherwise authored order is kept so ordering errors still surface.
    if (expandedAny) list.sort((a, b) => a.e.tick - b.e.tick);
    return transitionEvents(s, list);
  }

  /** A layer is an integer, or a name from the lesson's `layers` map. */
  private layer(v: unknown, path: string): number {
    if (v === undefined || v === null) return 0;
    if (typeof v === 'number') return v;
    const value = typeof v === 'string' && Object.hasOwn(this.src.layers ?? {}, v) ? this.src.layers![v] : undefined;
    if (value === undefined) { this.err('SCHEMA_INVALID', path, `unknown layer name ${JSON.stringify(v)}; declare it in the lesson's layers map`); return 0; }
    return value;
  }

  private event(e: SourceScene['events'][number], ep: string, scene: SceneObjects, sceneIndex: number): IrEvent {
    const opcode = AUTHORING_OPS[e.op]!; // the schema admits only known ops
    let styleFlags: number | undefined;
    const fields = OP_FIELD_KEYS[opcode]!.map((key): CborValue => {
      const path = `${ep}/${key}`;
      const v = e[key];
      switch (key) {
        case 'id':
          if (opcode === Op.ADD) return this.define(scene, v as string, String(e['kind']), path);
          // A spatial object takes the next id from the same counter as board objects, so a later INTERACT can name it.
          if (opcode === Op.SPATIAL_OBJECT) return this.define(scene, v as string, 'spatial', path);
          if ((opcode === Op.FOCUS || opcode === Op.SPATIAL_TRACK) && v === null) return 0; // FOCUS reset; the camera
          return this.objRef(scene, v, path);
        case 'kind': return KIND_NAMES.indexOf(v as (typeof KIND_NAMES)[number]) + 1;
        case 'generator': return SPATIAL_GENERATOR_NAMES.indexOf(v as (typeof SPATIAL_GENERATOR_NAMES)[number]) + 1;
        case 'track': return SPATIAL_TRACK_NAMES.indexOf(v as (typeof SPATIAL_TRACK_NAMES)[number]) + 1;
        case 'preset': return SPATIAL_MATERIAL_PRESETS.indexOf(v as (typeof SPATIAL_MATERIAL_PRESETS)[number]) + 1;
        case 'projection': return SPATIAL_PROJECTION_NAMES.indexOf(v as (typeof SPATIAL_PROJECTION_NAMES)[number]);
        case 'object': return this.objRef(scene, v, path);
        case 'environment': return SPATIAL_ENVIRONMENT_NAMES.indexOf(v as (typeof SPATIAL_ENVIRONMENT_NAMES)[number]) + 1;
        case 'effect': return ['DUST', 'SMOKE', 'BUBBLES', 'RAIN', 'SPEED_LINES'].indexOf(v as string) + 1;
        case 'particle': return SPATIAL_PARTICLE_NAMES.indexOf(v as (typeof SPATIAL_PARTICLE_NAMES)[number]) + 1;
        case 'follow': return v === null || v === undefined ? 0 : this.objRef(scene, v, path);
        case 'sky': {
          if (v === null || v === undefined) return 0;
          const wire = this.assetIds.get(v as string);
          if (wire === undefined) this.err('REFERENCE_INVALID', path, `unknown asset ${String(v)}`);
          return wire ?? 0;
        }
        case 'path': return this.objRef(scene, v, path); // PATH_FOLLOW's followed path object
        // A number here is PICK_FACE's one-based face index, not an object (ADR 0035); the
        // protocol validator checks it against the subject solid's own face list.
        case 'target':
          if (v === null || v === undefined) return 0;
          // DRAG_PARAM (B02) names a simulation here, not an object or a face index.
          if (e['mode'] === 8) return this.ref(this.simIds, v, path, 'simulation');
          return typeof v === 'number' ? v : this.objRef(scene, v, path);
        case 'parent': return v === null || v === undefined ? 0 : this.objRef(scene, v, path);
        case 'layer': return this.layer(v, path);
        case 'geom': {
          const kind = opcode === Op.ADD ? String(e['kind']) : scene.bySlug.get(String(e['id']))?.kind;
          return this.geom(kind, v as CborValue[], path);
        }
        case 'style': {
          const wire = this.style(v as SourceStyle | undefined, opcode === Op.PATCH_STYLE, path, scene);
          styleFlags = wire.flags;
          return wire.values;
        }
        case 'anchor': {
          if (v === null) return null;
          const [slug, ...rest] = v as [string, number, number, number, number];
          return [this.objRef(scene, slug, `${path}/0`), ...rest];
        }
        case 'color': return this.color(v as string);
        case 'text':
        case 'prompt':
        case 'success':
        case 'retry':
        case 'concept': return this.str(v, path);
        case 'sim':
          if (opcode === Op.SIM_START && typeof v === 'string' && !this.simScene.has(v)) this.simScene.set(v, sceneIndex);
          return this.ref(this.simIds, v, path, 'simulation');
        case 'question': return this.ref(this.questionIds, v, path, 'question');
        case 'wrongScene': return this.ref(this.sceneIds, v, path, 'scene');
        case 'scene': return this.ref(this.sceneIds, v, path, 'scene');
        case 'cue': return this.ref(this.cueIds, v, path, 'narration cue');
        case 'params': {
          if (opcode !== Op.SPATIAL_OBJECT || e['generator'] !== 'MODEL' || !Array.isArray(v) || typeof v[0] !== 'number') return v as CborValue;
          const named = this.src.assets?.[v[0] - 1];
          const wire = named ? this.assetIds.get(named.id) : undefined;
          if (wire === undefined) { this.err('REFERENCE_INVALID', path, `MODEL names asset position ${v[0]}, which the lesson does not declare`); return v as CborValue; }
          return [wire, ...(v.slice(1) as number[])];
        }
        default: return v as CborValue; // integers and booleans carry over unchanged
      }
    });
    return styleFlags === undefined ? { tick: e.tick, opcode, fields } : { tick: e.tick, opcode, styleFlags, fields };
  }

  /** Assign the next object id. A reused slug is an error but still consumes an id, so later events stay aligned. */
  private define(scene: SceneObjects, slug: string, kind: string, path: string): number {
    const id = scene.nextId++;
    if (scene.bySlug.has(slug)) this.err('SEMANTIC_INVALID', path, `object id "${slug}" is already used in this scene`);
    else scene.bySlug.set(slug, { id, kind });
    return id;
  }

  /** Replace readable text and asset positions with dictionary and asset ids (spec 03). */
  private geom(kind: string | undefined, g: CborValue[], path: string): CborValue {
    if (kind === undefined) return g; // unknown object: reported at its id, and the validator skips the geometry
    const out = [...g];
    const text = (i: number) => { out[i] = this.str(out[i], `${path}/${i}`); };
    const asset = (value: unknown, at: string): number => {
      if (typeof value !== 'string') { this.err('SCHEMA_INVALID', at, 'asset id expected'); return 0; }
      return this.ref(this.assetIds, value, at, 'asset');
    };
    switch (kind) {
      case 'diagramText': text(2); break;
      case 'reflowText':
      case 'formula': text(2); break;
      case 'numericLabel': text(4); text(5); break;
      case 'image': out[0] = asset(out[0], `${path}/0`); break;
      case 'primitive3d':
        if (out[4] === 6 && Array.isArray(out[5])) out[5] = [asset(out[5][0], `${path}/5/0`)];
        break;
    }
    return out;
  }

  private style(s: SourceStyle | undefined, allowNull: boolean, path: string, scene: SceneObjects): { flags: number; values: CborValue[] } {
    if (s === undefined) return { flags: 0, values: [] };
    const style: Style = {};
    if (s.color !== undefined) style.color = s.color === null ? null : this.color(s.color);
    if (s.fill !== undefined) style.fill = s.fill === null ? null : this.color(s.fill);
    if (s.width !== undefined) style.width = s.width;
    if (s.opacity !== undefined) style.opacity = s.opacity;
    if (s.rotation !== undefined) style.rotation = s.rotation;
    if (s.dash !== undefined) style.dash = s.dash;
    if (s.fontSize !== undefined) style.fontSize = s.fontSize;
    if (s.extended !== undefined) style.extended = s.extended === null ? null : this.extended(s.extended, `${path}/extended`, scene);
    try {
      return styleToWire(style, allowNull);
    } catch (x) {
      const sub = x instanceof VessionError ? x.path.replace(/^\/style/, '') : '';
      this.err('SCHEMA_INVALID', `${path}${sub}`, (x as Error).message);
      return { flags: 0, values: [] };
    }
  }

  private extended(ext: SourceExtendedStyle, path: string, scene: SceneObjects): Map<number, number> {
    const out = new Map<number, number>();
    if (ext.fontWeight !== undefined) out.set(EXTENDED_KEYS.fontWeight, ext.fontWeight);
    if (ext.fontRole !== undefined) out.set(EXTENDED_KEYS.fontRole, ext.fontRole);
    if (ext.alt !== undefined) out.set(EXTENDED_KEYS.alt, this.str(ext.alt, `${path}/alt`));
    if (ext.lineCap !== undefined) out.set(EXTENDED_KEYS.lineCap, ext.lineCap);
    if (ext.lineJoin !== undefined) out.set(EXTENDED_KEYS.lineJoin, ext.lineJoin);
    if (ext.strokeOpacity !== undefined) out.set(EXTENDED_KEYS.strokeOpacity, ext.strokeOpacity);
    if (ext.fillOpacity !== undefined) out.set(EXTENDED_KEYS.fillOpacity, ext.fillOpacity);
    if (ext.fillRule !== undefined) out.set(EXTENDED_KEYS.fillRule, ext.fillRule);
    if (ext.gradient !== undefined) out.set(EXTENDED_KEYS.gradient, ext.gradient);
    if (ext.gradientColor !== undefined) out.set(EXTENDED_KEYS.gradientColor, ext.gradientColor);
    if (ext.gradientAngle !== undefined) out.set(EXTENDED_KEYS.gradientAngle, ext.gradientAngle);
    if (ext.clipInset !== undefined) out.set(EXTENDED_KEYS.clipInset, ext.clipInset);
    if (ext.maskOpacity !== undefined) out.set(EXTENDED_KEYS.maskOpacity, ext.maskOpacity);
    if (ext.pivotX !== undefined) out.set(EXTENDED_KEYS.pivotX, ext.pivotX);
    if (ext.pivotY !== undefined) out.set(EXTENDED_KEYS.pivotY, ext.pivotY);
    if (ext.clipShape !== undefined) out.set(EXTENDED_KEYS.clipShape, this.objRef(scene, ext.clipShape, `${path}/clipShape`));
    return out;
  }

  /* -------------------------------------------------------------- records */

  private question(i: number, q: NonNullable<SourceLesson['questions']>[number]): IrQuestion {
    const p = `/questions/${i}`;
    return {
      id: i + 1, kind: q.kind,
      promptStringId: this.str(q.prompt, `${p}/prompt`),
      optionStringIds: q.options.map((o, j) => this.str(o, `${p}/options/${j}`)),
      correct: q.correct,
      explanationStringId: this.str(q.explanation, `${p}/explanation`),
      conceptStringId: this.str(q.concept, `${p}/concept`),
    };
  }

  private simulation(i: number, s: NonNullable<SourceLesson['simulations']>[number]): IrSimulation {
    const p = `/simulations/${i}`;
    const variables = s.variables.map(([varId, name, minMilli, maxMilli, stepMilli, initialMilli], j) => ({
      varId, nameStringId: this.str(name, `${p}/variables/${j}/1`), minMilli, maxMilli, stepMilli, initialMilli,
    }));
    const descriptionStringId = this.str(s.description, `${p}/description`);
    // Binding slugs name objects in the scene that activates the simulation (ADR 0005).
    const sceneIndex = this.simScene.get(s.id);
    const objects = sceneIndex === undefined ? undefined : this.sceneObjects[sceneIndex];
    const bindings = s.bindings.map(([slug, propertyId, expr], j) => ({
      // With no activating scene the validator reports the activation; don't add a second error.
      objectId: objects ? this.objRef(objects, slug, `${p}/bindings/${j}/0`) : 0,
      propertyId,
      expr: expr as CborValue,
    }));
    return { id: i + 1, templateId: s.templateId, variables, bindings, descriptionStringId };
  }

  private narration(i: number, n: NonNullable<SourceLesson['narration']>[number]): IrNarration {
    const p = `/narration/${i}`;
    return {
      cueId: i + 1,
      sceneId: this.ref(this.sceneIds, n.scene, `${p}/scene`, 'scene'),
      startTick: n.startTick,
      durationTicks: n.durationTicks,
      textStringId: this.str(n.text, `${p}/text`),
      audioAssetId: n.audio === null ? null : this.ref(this.assetIds, n.audio, `${p}/audio`, 'asset'),
      offsetTicks: n.offsetTicks,
    };
  }
}
