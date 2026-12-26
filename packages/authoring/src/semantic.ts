import {
  hasErrors, InteractionMode, LIMITS, SPATIAL_DEFAULT_CAMERA, SPATIAL_LIMITS, SPATIAL_UNITS, SpatialGenerator, spatialGenerator,
  type Diagnostic, type ErrorCode, type IrLesson,
} from '@vession/protocol';
import { compile, type CompileOptions, type CompileStats } from './compile.js';
import { SPATIAL_MATERIAL_PRESETS } from './fields.js';
import { parseStrictJson, utf8Length } from './json.js';
import { slugify } from './proposal.js';
import type { SourceEvent, SourceLesson, SourceScene } from './source.js';

/**
 * VSI/1 import adapter (docs/external-authoring/vsi1-reference.md).
 *
 * A short line-based text format for Pure 3D lessons. It is not a second authoring format: this module only
 * **rewrites** a VSI/1 document into `schemaVersion: 1` source, in wire units, exactly once. The result then goes
 * through the unchanged schema check, protocol validator and compiler (`compileSemantic` runs the whole chain), so
 * nothing here can make an invalid lesson valid. The parser never evaluates anything, never fetches anything, and
 * does bounded work: the source is size-capped before it is read, every record is capped, and every collection is
 * counted against its limit before it grows.
 *
 * Range rules (sizes, segment counts, rpm, camera angles, budgets...) belong to the protocol validator and are not
 * repeated here. This module checks shape, names, references and units; it reports problems with line numbers.
 */

export const VSI_VERSION = 'VSI/1';
export const VSI_AUDIENCES = ['CHILD_U8', 'CHILD_8_12', 'TEEN_13_17', 'UNDERGRADUATE', 'GRADUATE', 'WORKING_PROFESSIONAL', 'GENERAL_ADULT', 'EXPERT'] as const;
export const VSI_THEMES = ['AUTO', 'WHITEBOARD', 'TECHNICAL_CUTAWAY', 'CLASSROOM', 'SCIENTIFIC', 'MINIMAL_MONOCHROME', 'STORY_EXPLAINER'] as const;
export const VSI_VIEWS = ['PERSPECTIVE_3D', 'ORTHOGRAPHIC_25D'] as const;

export const VSI_LIMITS = {
  sourceBytes: 262_144,
  lineBytes: 16_384,
  jsonDepth: 12,
  scenes: Math.min(64, LIMITS.maxScenes),
  /** The contract allows 1200 s in 100 ms ticks; the wire's main timeline holds more (ADR 0153). */
  lessonTicks: Math.min(12_000, LIMITS.maxMainTicks),
  titleChars: 200,
  /** Model assets one document may declare (the format allows 128; a lesson rarely needs more than a few). */
  assets: 16,
  /** The most points one EXTRUDE or TUBE may list (the protocol validator allows no more). */
  points: 128,
  /** Diagnostics reported before the rest are summarised. */
  diagnostics: 60,
} as const;

export type SemanticAudience = (typeof VSI_AUDIENCES)[number];
export type SemanticTheme = (typeof VSI_THEMES)[number];
export type SemanticView = (typeof VSI_VIEWS)[number];

/** What the L record declared. None of it reaches the wire; it describes the target viewer and tone. */
export interface SemanticDocument {
  title: string;
  mode: 'PURE_3D';
  audience: SemanticAudience;
  theme: SemanticTheme;
  lang: string;
  view: SemanticView;
}

export interface SemanticCounts {
  scenes: number;
  objects: number;
  tracks: number;
  labels: number;
  interactions: number;
  /** Mesh instances in the busiest scene (the limit applies per scene). */
  instances: number;
  /** Estimated triangles in the busiest scene; an estimate from the generator registry, not a measurement. */
  triangles: number;
  durationSeconds: number;
}

export interface SemanticParse {
  /** `schemaVersion: 1` source, present only when parsing found no error. The validator may still reject it. */
  source: SourceLesson | null;
  document: SemanticDocument | null;
  /** Errors and warnings; `path` is `line N` or `line N, column M`. */
  diagnostics: Diagnostic[];
  /** Plain-words list of what the adapter decided on the author's behalf. */
  notes: string[];
  /** Set when the whole reply was `UNSUPPORTED: <reason>`; a diagnostic is present too. */
  unsupported?: string;
  counts: SemanticCounts;
  /** UTF-8 bytes of the text that was read. */
  sourceBytes: number;
  /** Document line of the L record, of each scene's S record, and of the record behind each generated event. */
  metadataLine: number;
  sceneLines: number[];
  eventLines: number[][];
}

export interface SemanticCompile extends SemanticParse {
  /** True only with no error diagnostic and real canonical bytes. */
  ok: boolean;
  bytes?: Uint8Array;
  lesson?: IrLesson;
  stats?: CompileStats;
}

type Obj = Record<string, unknown>;

const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const LANG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** True for a control character or a Unicode line/paragraph separator: none belongs in a title or label. */
function hasControl(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return true;
  }
  return false;
}
const stripControl = (s: string): string => Array.from(s, (ch) => (hasControl(ch) ? ' ' : ch)).join('');
/**
 * Index of the first character that has no place on a record line (a control character other than the tab that may
 * separate a tag from its JSON, or a line/paragraph separator), or -1. Such a character usually means a stray carriage
 * return or a pasted artefact, so it is reported at its column instead of surfacing as a confusing syntax error.
 */
function firstStrayCharacter(s: string): number {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c < 0x20 && c !== 0x09) || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return i;
  }
  return -1;
}
const TAGS = new Set(['L', 'A', 'S', 'C', 'O', 'T', 'B', 'I', 'E', 'END']);
const CAMERA_ID = 'camera';
const UM = SPATIAL_UNITS.LENGTH;

const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const has = (o: Obj, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const short = (s: string, n = 40): string => (s.length > n ? `${s.slice(0, n)}...` : s);
const prettify = (id: string): string => {
  const spaced = id.replace(/[-_]+/g, ' ').trim();
  return spaced === '' ? id : spaced[0]!.toUpperCase() + spaced.slice(1);
};

/** Deepest nesting of arrays and objects, without recursion, so a hostile payload cannot overflow the stack. */
function jsonDepth(value: unknown): number {
  let max = 0;
  const stack: [unknown, number][] = [[value, 1]];
  while (stack.length > 0) {
    const [v, d] = stack.pop()!;
    if (v === null || typeof v !== 'object') continue;
    if (d > max) max = d;
    for (const child of Array.isArray(v) ? v : Object.values(v)) stack.push([child, d + 1]);
  }
  return max;
}

interface Queued { event: SourceEvent; line: number }

interface SceneCtx {
  id: string;
  line: number;
  durTicks: number;
  objects: Set<string>;
  groups: Set<string>;
  objectEvents: Queued[];
  camera: Queued | null;
  interactions: Queued[];
  timed: (Queued & { seq: number })[];
  selected: Set<string>;
  tracks: number;
  labels: number;
  instances: number;
  triangles: number;
}

/** Default roughness, metalness and opacity (permille) of each material preset. */
const PRESET_DEFAULTS: Record<(typeof SPATIAL_MATERIAL_PRESETS)[number], readonly number[]> = {
  MATTE: [900, 0, 1000], PLASTIC: [450, 0, 1000], METAL: [300, 1000, 1000], PAINT: [250, 300, 1000], GLASS: [80, 0, 350], EMISSIVE: [500, 0, 1000],
};
const GENERATOR_NAMES = new Set<string>(Object.keys(SpatialGenerator).filter((n) => n !== 'INSTANCE')); // instances are canonical-only

class Parser {
  readonly diagnostics: Diagnostic[] = [];
  readonly notes: string[] = [];
  errors = 0;
  document: SemanticDocument | null = null;
  documentLine = 0;
  readonly scenes: SourceScene[] = [];
  readonly sceneLines: number[] = [];
  readonly eventLines: number[][] = [];
  readonly counts: SemanticCounts = { scenes: 0, objects: 0, tracks: 0, labels: 0, interactions: 0, instances: 0, triangles: 0, durationSeconds: 0 };

  private overflow = 0;
  private readonly roundings: string[] = [];
  private roundingCount = 0;
  private readonly sceneIds = new Set<string>();
  private cur: SceneCtx | null = null;
  private totalTicks = 0;
  private interactionNumber = 0;
  private readonly defaultCameraScenes: string[] = [];
  private tooMany = new Set<string>();
  /** Declared by `A` records, in order: a MODEL names one of these, and the wire id follows the order. */
  private readonly modelAssets: { id: string; sha256: string; bytes: number }[] = [];

  constructor(private readonly text: string) {}

  /* ------------------------------------------------------------------ reporting */

  private add(severity: 'error' | 'warning', code: ErrorCode, line: number, message: string, column?: number): void {
    if (severity === 'error') this.errors++;
    if (this.diagnostics.length >= VSI_LIMITS.diagnostics) { this.overflow++; return; }
    const path = line > 0 ? (column !== undefined ? `line ${line}, column ${column}` : `line ${line}`) : '';
    this.diagnostics.push({ code, severity, path, message });
  }
  private err(code: ErrorCode, line: number, message: string, column?: number): void { this.add('error', code, line, message, column); }

  /* ------------------------------------------------------------------ conversions */

  /** Convert to a whole wire unit, rounding half up (toward +infinity), and remember anything that was not exact. */
  private wire(value: number, scale: number, line: number, what: string, unit: string, max = 1e12): number | null {
    const x = value * scale;
    if (!Number.isFinite(x) || Math.abs(x) > max) { this.err('LIMIT_EXCEEDED', line, `${what} is out of range`); return null; }
    const r = Math.floor(x + 0.5 + 1e-9); // the epsilon only protects exact halves from representation error
    if (Math.abs(x - r) > 1e-6) {
      this.roundingCount++;
      if (this.roundings.length < 12) this.roundings.push(`line ${line}: ${what} ${value} ${unit} was rounded to ${r / scale} ${unit}`);
    }
    return r === 0 ? 0 : r;
  }
  private metres(v: number, line: number, what: string): number | null { return this.wire(v, UM, line, what, 'm'); }
  private ticks(seconds: number, line: number, what: string): number | null { return this.wire(seconds, 10, line, what, 's', 36_000 * 10); }

  private vec(v: unknown, line: number, what: string): [number, number, number] | null {
    if (Array.isArray(v) && v.length === 3 && v.every(isNum)) return [v[0]!, v[1]!, v[2]!];
    this.err('SCHEMA_INVALID', line, `${what} must be three numbers [x, y, z]`);
    return null;
  }
  private metreVec(v: unknown, line: number, what: string): number[] | null {
    const a = this.vec(v, line, what);
    if (!a) return null;
    const out = a.map((c) => this.metres(c, line, what));
    return out.every((c): c is number => c !== null) ? out : null;
  }
  /** A direction only: scaled so its largest component is +/-1000, which keeps ratios exact for ordinary inputs. */
  private axis(v: unknown, line: number, what: string): number[] | null {
    const a = this.vec(v, line, what);
    if (!a) return null;
    const m = Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2]));
    if (!(m > 0)) { this.err('SEMANTIC_INVALID', line, `${what} must not be the zero vector`); return null; }
    return a.map((c) => { const r = Math.round((c / m) * SPATIAL_UNITS.AXIS); return r === 0 ? 0 : r; });
  }
  private whole(v: unknown, line: number, what: string): number | null {
    if (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 1e9) return v;
    this.err('SCHEMA_INVALID', line, `${what} must be a whole number`);
    return null;
  }
  private num(v: unknown, line: number, what: string): number | null {
    if (isNum(v)) return v;
    this.err('SCHEMA_INVALID', line, `${what} must be a number`);
    return null;
  }
  private plainText(v: unknown, line: number, what: string, min: number, max: number): string | null {
    if (typeof v !== 'string') { this.err('SCHEMA_INVALID', line, `${what} must be text`); return null; }
    if (v.length < min || v.length > max) { this.err('SCHEMA_INVALID', line, `${what} must be ${min === max ? min : `${min}-${max}`} characters`); return null; }
    if (hasControl(v)) { this.err('SCHEMA_INVALID', line, `${what} must not contain control characters`); return null; }
    return v;
  }
  private id(v: unknown, line: number, what: string): string | null {
    if (typeof v === 'string' && ID_RE.test(v)) return v;
    this.err('SCHEMA_INVALID', line, `${what} must be an id: a letter, then letters, digits, - or _ (at most 64 characters)`);
    return null;
  }
  private oneOf<T extends string>(v: unknown, allowed: readonly T[], line: number, what: string): T | null {
    if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
    this.err('SCHEMA_INVALID', line, `${what} must be one of ${allowed.join(', ')}`);
    return null;
  }
  /** Reject keys that are not listed and keys that are missing. `what` names the record for the message. */
  private keys(o: Obj, line: number, what: string, required: readonly string[], optional: readonly string[] = []): boolean {
    let ok = true;
    const allowed = new Set([...required, ...optional]);
    for (const k of Object.keys(o)) {
      if (!allowed.has(k)) { this.err('SCHEMA_INVALID', line, `${what} has an unknown key "${short(k)}"${allowed.size > 0 ? `; allowed keys: ${[...allowed].join(', ')}` : '; it takes no keys'}`); ok = false; }
    }
    for (const k of required) if (!has(o, k)) { this.err('SCHEMA_INVALID', line, `${what} is missing "${k}"`); ok = false; }
    return ok;
  }

  /* ------------------------------------------------------------------ records */

  /** Split one line into its tag and its parsed JSON object, or report why not. */
  private record(raw: string, line: number): { tag: string; body: Obj | null } | null {
    if (/^\s/.test(raw)) { this.err('SCHEMA_INVALID', line, 'a record must start in column 1 (no leading spaces)', 1); return null; }
    if (raw.startsWith('```')) { this.err('SCHEMA_INVALID', line, 'this is a Markdown code fence; return only the VSI/1 document, with no fences', 1); return null; }
    if (raw.startsWith('#') || raw.startsWith('//') || raw.startsWith('--')) { this.err('SCHEMA_INVALID', line, 'comments are not allowed in VSI/1', 1); return null; }
    const m = /^([A-Za-z]+)(?:[ \t]+(.*))?$/.exec(raw);
    if (!m || !TAGS.has(m[1]!)) {
      const tag = /^[^ \t{]*/.exec(raw)?.[0] ?? '';
      const glued = /^([A-Za-z]+)\{/.exec(raw);
      if (glued && TAGS.has(glued[1]!)) this.err('SCHEMA_INVALID', line, `put exactly one space between ${glued[1]} and its JSON object`, glued[1]!.length + 1);
      else this.err('SCHEMA_INVALID', line, `unknown record "${short(tag, 20)}"; records are L, S, C, O, T, B, I, E and END (capital letters)`, 1);
      return null;
    }
    const tag = m[1]!;
    const rest = (m[2] ?? '').trim();
    if (tag === 'E' || tag === 'END') {
      if (rest !== '') { this.err('SCHEMA_INVALID', line, `${tag} takes no payload`, tag.length + 2); return null; }
      return { tag, body: null };
    }
    if (rest === '' || rest[0] !== '{') { this.err('SCHEMA_INVALID', line, `${tag} must be followed by one JSON object, for example ${tag} {...}`, tag.length + 1); return null; }
    const payloadColumn = raw.length - rest.length + 1; // `rest` is the tail of the (already right-trimmed) line
    const parsed = parseStrictJson(rest);
    if (parsed.diagnostics.length > 0) {
      for (const d of parsed.diagnostics.slice(0, 3)) {
        const clean = d.message.replace(/ \(line \d+, column \d+\)$/, '');
        const offset = /^@(\d+)$/.exec(d.path);
        this.err('SCHEMA_INVALID', line, d.path.startsWith('/') && d.path.length > 1 ? `${clean} (field ${short(d.path.slice(1), 40)})` : clean, offset ? payloadColumn + Number(offset[1]) : undefined);
      }
      return null;
    }
    if (!isObj(parsed.value)) { this.err('SCHEMA_INVALID', line, `${tag} must carry a JSON object`, payloadColumn); return null; }
    if (jsonDepth(parsed.value) > VSI_LIMITS.jsonDepth) { this.err('LIMIT_EXCEEDED', line, `the JSON is nested more than ${VSI_LIMITS.jsonDepth} levels deep`, payloadColumn); return null; }
    return { tag, body: parsed.value };
  }

  private recordL(o: Obj, line: number): void {
    if (this.document) { this.err('SCHEMA_INVALID', line, 'L may appear only once'); return; }
    this.documentLine = line;
    if (!this.keys(o, line, 'L', ['title', 'mode', 'audience', 'theme', 'lang', 'view'])) return;
    const title = this.plainText(o['title'], line, 'title', 1, VSI_LIMITS.titleChars);
    if (o['mode'] !== 'PURE_3D') this.err('SCHEMA_INVALID', line, 'mode must be "PURE_3D"; VSI/1 describes Pure 3D lessons, and normal lessons use the native format');
    const audience = this.oneOf(o['audience'], VSI_AUDIENCES, line, 'audience');
    const theme = this.oneOf(o['theme'], VSI_THEMES, line, 'theme');
    const lang = typeof o['lang'] === 'string' && LANG_RE.test(o['lang']) ? o['lang'] : null;
    if (!lang) this.err('SCHEMA_INVALID', line, 'lang must be a language tag such as "en-IN"');
    const view = this.oneOf(o['view'], VSI_VIEWS, line, 'view');
    if (title && o['mode'] === 'PURE_3D' && audience && theme && lang && view) this.document = { title, mode: 'PURE_3D', audience, theme, lang, view };
  }

  /** `A {"id","sha256","bytes"}`: a bounded GLB model the lesson may place with a MODEL object. Bytes travel in the asset bundle. */
  private recordA(o: Obj, line: number): void {
    if (!this.keys(o, line, 'A', ['id', 'sha256', 'bytes'])) return;
    const id = this.id(o['id'], line, 'the asset id');
    const sha = typeof o['sha256'] === 'string' && /^[0-9a-f]{64}$/.test(o['sha256']) ? o['sha256'] : null;
    if (!sha) this.err('SCHEMA_INVALID', line, 'sha256 must be 64 lowercase hex digits (the SHA-256 of the GLB file)');
    const bytes = this.whole(o['bytes'], line, 'bytes');
    if (bytes !== null && (bytes < 1 || bytes > 5_000_000 /* MODEL version 1 */)) this.err('LIMIT_EXCEEDED', line, `bytes must be 1 to ${5_000_000 /* MODEL version 1 */}`);
    if (id && this.modelAssets.some((a) => a.id === id)) this.err('SCHEMA_INVALID', line, `the asset id "${id}" is used twice`);
    if (this.modelAssets.length >= VSI_LIMITS.assets) { this.err('LIMIT_EXCEEDED', line, `more than ${VSI_LIMITS.assets} assets`); return; }
    if (id && sha && bytes !== null && bytes >= 1 && bytes <= 5_000_000 /* MODEL version 1 */) this.modelAssets.push({ id, sha256: sha, bytes });
  }

  private recordS(o: Obj, line: number): void {
    this.keys(o, line, 'S', ['id', 'dur']);
    const id = this.id(o['id'], line, 'the scene id');
    const seconds = this.num(o['dur'], line, 'dur');
    let durTicks: number | null = null;
    if (seconds !== null) {
      if (seconds <= 0) this.err('SCHEMA_INVALID', line, 'dur must be more than 0 seconds');
      else {
        durTicks = this.ticks(seconds, line, 'the scene length');
        if (durTicks !== null && durTicks < 1) { this.err('SCHEMA_INVALID', line, 'a scene must last at least 0.1 seconds'); durTicks = null; }
      }
    }
    if (id && this.sceneIds.has(id)) this.err('SCHEMA_INVALID', line, `the scene id "${id}" is used twice`);
    if (this.sceneIds.size >= VSI_LIMITS.scenes) this.err('LIMIT_EXCEEDED', line, `more than ${VSI_LIMITS.scenes} scenes`);
    if (id) this.sceneIds.add(id);
    if (durTicks !== null) {
      this.totalTicks += durTicks;
      if (this.totalTicks > VSI_LIMITS.lessonTicks) this.err('LIMIT_EXCEEDED', line, `the lesson would last more than ${VSI_LIMITS.lessonTicks / 10} seconds, the most the format's timeline holds`);
    }
    this.cur = {
      id: id ?? `scene${this.sceneLines.length + 1}`, line, durTicks: durTicks ?? 1, objects: new Set(), groups: new Set(), objectEvents: [], camera: null,
      interactions: [], timed: [], selected: new Set(), tracks: 0, labels: 0, instances: 0, triangles: 0,
    };
  }

  private recordC(o: Obj, line: number, scene: SceneCtx): void {
    if (scene.camera) { this.err('SCHEMA_INVALID', line, 'a scene has at most one camera (C)'); return; }
    const ortho = this.document?.view === 'ORTHOGRAPHIC_25D';
    this.keys(o, line, 'C', ['eye', 'target'], ['fov', 'span']);
    if (has(o, 'fov') && ortho) this.err('SCHEMA_INVALID', line, 'fov applies to PERSPECTIVE_3D; an orthographic view uses span');
    if (has(o, 'span') && !ortho) this.err('SCHEMA_INVALID', line, 'span applies to ORTHOGRAPHIC_25D; a perspective view uses fov');
    const eye = this.metreVec(o['eye'], line, 'eye');
    const lookAt = this.metreVec(o['target'], line, 'target');
    let lens: number | null = ortho ? SPATIAL_DEFAULT_CAMERA.spanUm : SPATIAL_DEFAULT_CAMERA.fovTenths;
    if (ortho && has(o, 'span')) { const s = this.num(o['span'], line, 'span'); lens = s === null ? null : this.metres(s, line, 'span'); }
    if (!ortho && has(o, 'fov')) { const f = this.num(o['fov'], line, 'fov'); lens = f === null ? null : this.wire(f, SPATIAL_UNITS.ANGLE, line, 'fov', 'degrees'); }
    if (eye && lookAt && lens !== null) {
      scene.camera = { line, event: { tick: 0, op: 'SPATIAL_CAMERA', projection: ortho ? 'ORTHOGRAPHIC' : 'PERSPECTIVE', eye, lookAt, lens } };
    }
  }

  /** The positional wire parameters of one generator from its VSI/1 keys, or null after reporting why not. */
  private generatorParams(kind: string, p: Obj, line: number): number[] | null {
    const R = (v: unknown, what: string): number | null => { const n = this.num(v, line, what); return n === null ? null : this.metres(n, line, what); };
    const all = (...values: (number | null)[]): number[] | null => (values.every((v): v is number => v !== null) ? (values as number[]) : null);
    const points = (v: unknown, dims: 2 | 3, what: string): number[] | null => {
      if (!Array.isArray(v)) { this.err('SCHEMA_INVALID', line, `${what} must be a list of ${dims === 2 ? '[x, y]' : '[x, y, z]'} points`); return null; }
      if (v.length > VSI_LIMITS.points) { this.err('LIMIT_EXCEEDED', line, `${what} has more than ${VSI_LIMITS.points} points`); return null; }
      const flat: number[] = [];
      for (const point of v) {
        if (!Array.isArray(point) || point.length !== dims || !point.every(isNum)) { this.err('SCHEMA_INVALID', line, `${what} must be a list of ${dims === 2 ? '[x, y]' : '[x, y, z]'} points`); return null; }
        for (const c of point as number[]) { const w = this.metres(c, line, what); if (w === null) return null; flat.push(w); }
      }
      return flat;
    };
    switch (kind) {
      case 'GROUP': return this.keys(p, line, 'p of a GROUP', []) ? [] : null;
      case 'BOX': {
        if (!this.keys(p, line, 'p of a BOX', ['size'])) return null;
        return this.metreVec(p['size'], line, 'size');
      }
      case 'SPHERE': {
        if (!this.keys(p, line, 'p of a SPHERE', ['r', 'segments'])) return null;
        return all(R(p['r'], 'r'), this.whole(p['segments'], line, 'segments'));
      }
      case 'CYLINDER': {
        if (!this.keys(p, line, 'p of a CYLINDER', ['r', 'h', 'segments'])) return null;
        return all(R(p['r'], 'r'), R(p['h'], 'h'), this.whole(p['segments'], line, 'segments'));
      }
      case 'EXTRUDE': {
        if (!this.keys(p, line, 'p of an EXTRUDE', ['points', 'depth'])) return null;
        const depth = R(p['depth'], 'depth');
        const flat = points(p['points'], 2, 'points');
        return depth === null || flat === null ? null : [depth, flat.length / 2, ...flat];
      }
      case 'TUBE': {
        if (!this.keys(p, line, 'p of a TUBE', ['points', 'r', 'segments'])) return null;
        const r = R(p['r'], 'r');
        const segments = this.whole(p['segments'], line, 'segments');
        const flat = points(p['points'], 3, 'points');
        return r === null || segments === null || flat === null ? null : [r, segments, flat.length / 3, ...flat];
      }
      case 'HELIX': {
        if (!this.keys(p, line, 'p of a HELIX', ['r', 'pitch', 'turns', 'tube', 'segments'])) return null;
        const turns = this.num(p['turns'], line, 'turns');
        return all(R(p['r'], 'r'), R(p['pitch'], 'pitch'), turns === null ? null : this.wire(turns, 1000, line, 'turns', 'turns'), R(p['tube'], 'tube'), this.whole(p['segments'], line, 'segments'));
      }
      case 'GEAR': {
        if (!this.keys(p, line, 'p of a GEAR', ['teeth', 'module', 'depth'])) return null;
        return all(this.whole(p['teeth'], line, 'teeth'), R(p['module'], 'module'), R(p['depth'], 'depth'));
      }
      case 'MODEL': {
        if (!this.keys(p, line, 'p of a MODEL', ['asset', 'fit', 'tris'])) return null;
        const at = typeof p['asset'] === 'string' ? this.modelAssets.findIndex((a) => a.id === p['asset']) : -1;
        if (at < 0) this.err('REFERENCE_INVALID', line, `asset "${short(String(p['asset']))}" is not declared by an A record before the scenes`);
        const fit = R(p['fit'], 'fit');
        const tris = this.whole(p['tris'], line, 'tris');
        return at < 0 || fit === null || tris === null ? null : [at + 1, fit, tris];
      }
      case 'TURBINE': {
        if (!this.keys(p, line, 'p of a TURBINE', ['blades', 'r', 'depth'])) return null;
        return all(this.whole(p['blades'], line, 'blades'), R(p['r'], 'r'), R(p['depth'], 'depth'));
      }
      case 'BALL_STICK': {
        if (!this.keys(p, line, 'p of a BALL_STICK', ['atoms', 'bonds'])) return null;
        const atoms = p['atoms'], bonds = p['bonds'];
        if (!Array.isArray(atoms) || !Array.isArray(bonds)) { this.err('SCHEMA_INVALID', line, 'atoms and bonds must be lists'); return null; }
        if (atoms.length > SPATIAL_LIMITS.maxObjectsPerScene || bonds.length > SPATIAL_LIMITS.maxObjectsPerScene) { this.err('LIMIT_EXCEEDED', line, 'too many atoms or bonds'); return null; }
        const out: number[] = [atoms.length, bonds.length];
        for (const [n, atom] of atoms.entries()) {
          if (!isObj(atom) || !this.keys(atom, line, `atom ${n}`, ['pos', 'r'])) return null;
          const pos = this.metreVec(atom['pos'], line, `atom ${n} pos`);
          const r = R(atom['r'], `atom ${n} r`);
          if (!pos || r === null) return null;
          out.push(...pos, r);
        }
        for (const [n, bond] of bonds.entries()) {
          if (!Array.isArray(bond) || bond.length !== 2 || !bond.every((i) => typeof i === 'number' && Number.isInteger(i))) { this.err('SCHEMA_INVALID', line, `bond ${n} must be [i, j], two atom numbers counting from 0`); return null; }
          out.push(bond[0] as number, bond[1] as number);
        }
        return out;
      }
      case 'RADIAL': {
        if (!this.keys(p, line, 'p of a RADIAL', ['kind', 'p', 'count', 'r', 'axis'])) return null;
        const inner = this.oneOf(p['kind'], ['BOX', 'SPHERE', 'CYLINDER'] as const, line, 'kind');
        const innerParams = isObj(p['p']) ? p['p'] : null;
        if (!innerParams) this.err('SCHEMA_INVALID', line, 'p of a RADIAL must contain "p", the parameters of the repeated kind');
        const axis = this.oneOf(p['axis'], ['x', 'y', 'z'] as const, line, 'axis');
        const count = this.whole(p['count'], line, 'count');
        const r = R(p['r'], 'r');
        if (!inner || !innerParams || !axis || count === null || r === null) return null;
        const repeated = this.generatorParams(inner, innerParams, line);
        return repeated ? [SpatialGenerator[inner], count, r, ['x', 'y', 'z'].indexOf(axis), ...repeated] : null;
      }
      default: return null;
    }
  }

  private recordO(o: Obj, line: number, scene: SceneCtx): void {
    let ok = this.keys(o, line, 'O', ['id', 'kind', 'p'], ['pos', 'rot', 'scale', 'parent', 'mat']);
    const id = this.id(o['id'], line, 'the object id');
    if (id !== null && id.toLowerCase() === CAMERA_ID) { this.err('SCHEMA_INVALID', line, `"${CAMERA_ID}" is reserved for the camera and cannot name an object`); ok = false; }
    if (id !== null && scene.objects.has(id)) { this.err('SCHEMA_INVALID', line, `the object id "${id}" is used twice in this scene`); ok = false; }
    const kind = typeof o['kind'] === 'string' && GENERATOR_NAMES.has(o['kind']) ? o['kind'] : null;
    if (!kind) { this.err('SCHEMA_INVALID', line, `kind must be one of ${[...GENERATOR_NAMES].join(', ')}`); ok = false; }
    const params = kind && isObj(o['p']) ? this.generatorParams(kind, o['p'], line) : null;
    if (kind && !isObj(o['p'])) { this.err('SCHEMA_INVALID', line, 'p must be a JSON object'); ok = false; }
    const pos = has(o, 'pos') ? this.metreVec(o['pos'], line, 'pos') : [0, 0, 0];
    const rotDegrees = has(o, 'rot') ? this.vec(o['rot'], line, 'rot') : [0, 0, 0];
    const rot = rotDegrees ? rotDegrees.map((d) => this.wire(d, SPATIAL_UNITS.ANGLE, line, 'rot', 'degrees')) : null;
    const scaleVec = has(o, 'scale') ? this.vec(o['scale'], line, 'scale') : [1, 1, 1];
    const scale = scaleVec ? scaleVec.map((s) => this.wire(s, SPATIAL_UNITS.SCALE, line, 'scale', '')) : null;
    let parent: string | null = null;
    if (has(o, 'parent')) {
      if (typeof o['parent'] === 'string' && scene.objects.has(o['parent'])) parent = o['parent'];
      else { this.err('REFERENCE_INVALID', line, `parent "${short(String(o['parent']))}" is not an object defined earlier in this scene`); ok = false; }
    }
    if (scene.objects.size >= SPATIAL_LIMITS.maxObjectsPerScene || this.counts.objects >= SPATIAL_LIMITS.maxObjectsTotal) {
      if (!this.tooMany.has('objects')) { this.tooMany.add('objects'); this.err('LIMIT_EXCEEDED', line, `more than ${SPATIAL_LIMITS.maxObjectsPerScene} objects in a scene or ${SPATIAL_LIMITS.maxObjectsTotal} in the lesson`); }
      return;
    }
    // Keep later references resolving, so one bad record does not hide the rest (the reserved id never names an object).
    if (id !== null && id.toLowerCase() !== CAMERA_ID) scene.objects.add(id);
    if (id !== null && kind === 'GROUP') scene.groups.add(id);
    if (!ok || id === null || !kind || !params || !pos || !rot || !scale || rot.includes(null) || scale.includes(null)) return;

    const spec = spatialGenerator(SpatialGenerator[kind as keyof typeof SpatialGenerator], 1);
    if (spec && spec.check(params) === null) {
      const cost = spec.cost(params);
      scene.instances += cost.instances;
      scene.triangles += cost.triangles;
    }
    this.counts.objects++;
    const material = has(o, 'mat') ? this.material(o['mat'], line) : null;
    scene.objectEvents.push({
      line,
      event: {
        tick: 0, op: 'SPATIAL_OBJECT', id, generator: kind, version: 1, params, parent,
        transform: [...pos, ...(rot as number[]), ...(scale as number[])],
      },
    });
    if (material) scene.objectEvents.push({ line, event: { tick: 0, op: 'SPATIAL_MATERIAL', id, ...material } });
  }

  /** The `mat` key of an O record: a preset, a #rrggbb colour and optional roughness, metalness and opacity (0..1). */
  private material(v: unknown, line: number): { preset: string; rgb: number; finish: [number, number, number] } | null {
    if (!isObj(v)) { this.err('SCHEMA_INVALID', line, 'mat must be a JSON object such as {"preset":"METAL","color":"#b0b7c3"}'); return null; }
    if (!this.keys(v, line, 'mat', ['preset', 'color'], ['rough', 'metal', 'opacity'])) return null;
    const preset = this.oneOf(v['preset'], SPATIAL_MATERIAL_PRESETS, line, 'preset');
    const hex = typeof v['color'] === 'string' ? /^#([0-9A-Fa-f]{6})$/.exec(v['color']) : null;
    if (!hex) this.err('SCHEMA_INVALID', line, 'color must be text like "#b0b7c3" (six hex digits)');
    const unit = (k: string, fallback: number, min: number): number | null => {
      if (!has(v, k)) return fallback;
      const n = this.num(v[k], line, k);
      if (n === null) return null;
      if (n < min || n > 1) { this.err('SCHEMA_INVALID', line, `${k} must be from ${min} to 1`); return null; }
      return Math.round(n * 1000);
    };
    const d = preset ? PRESET_DEFAULTS[preset] : [0, 0, 1000];
    const rough = unit('rough', d[0]!, 0), metal = unit('metal', d[1]!, 0), opacity = unit('opacity', d[2]!, 0.05);
    if (!preset || !hex || rough === null || metal === null || opacity === null) return null;
    return { preset, rgb: parseInt(hex[1]!, 16), finish: [rough, metal, opacity] };
  }

  /** The lens of a camera track, in the scene camera's projection: `fov` degrees or `span` metres. */
  private trackLens(p: Obj, line: number, scene: SceneCtx): number | null {
    const ortho = scene.camera ? scene.camera.event['projection'] === 'ORTHOGRAPHIC' : this.document?.view === 'ORTHOGRAPHIC_25D';
    if (has(p, ortho ? 'fov' : 'span')) this.err('SCHEMA_INVALID', line, ortho ? 'an orthographic view uses span' : 'a perspective view uses fov');
    const key = ortho ? 'span' : 'fov';
    if (!has(p, key)) return ortho ? SPATIAL_DEFAULT_CAMERA.spanUm : SPATIAL_DEFAULT_CAMERA.fovTenths;
    const v = this.num(p[key], line, key);
    return v === null ? null : ortho ? this.metres(v, line, key) : this.wire(v, SPATIAL_UNITS.ANGLE, line, key, 'degrees');
  }

  private recordT(o: Obj, line: number, scene: SceneCtx): void {
    let ok = this.keys(o, line, 'T', ['id', 'op', 'start', 'dur', 'p']);
    const op = this.oneOf(o['op'], ['spin', 'move', 'orbit', 'show', 'hide', 'frame', 'focus'] as const, line, 'op');
    const target = typeof o['id'] === 'string' ? o['id'] : null;
    if (target === null) { this.err('SCHEMA_INVALID', line, 'id must be an object id, or "camera" for an orbit'); ok = false; }
    else if (op === 'orbit' || op === 'frame') { if (target !== CAMERA_ID) { this.err('SEMANTIC_INVALID', line, `${op} moves the camera, so its id must be "camera"`); ok = false; } }
    else if (target === CAMERA_ID) { this.err('SEMANTIC_INVALID', line, 'the camera can only orbit or frame'); ok = false; }
    else if (!scene.objects.has(target)) { this.err('REFERENCE_INVALID', line, `"${short(target)}" is not an object defined earlier in this scene`); ok = false; }
    const startSeconds = this.num(o['start'], line, 'start');
    const durSeconds = this.num(o['dur'], line, 'dur');
    if (startSeconds !== null && startSeconds < 0) { this.err('SCHEMA_INVALID', line, 'start must not be negative'); ok = false; }
    const start = startSeconds === null || startSeconds < 0 ? null : this.ticks(startSeconds, line, 'start');
    let dur: number | null = null;
    if (durSeconds !== null) {
      if (op === 'show' || op === 'hide') {
        if (durSeconds !== 0) { this.err('SCHEMA_INVALID', line, `${op} is instant: dur must be 0`); ok = false; } else dur = 0;
      } else if (durSeconds <= 0) { this.err('SCHEMA_INVALID', line, 'dur must be more than 0 seconds'); ok = false; }
      else {
        dur = this.ticks(durSeconds, line, 'dur');
        if (dur !== null && dur < 1) { this.err('SCHEMA_INVALID', line, 'dur must be at least 0.1 seconds'); dur = null; }
      }
    }
    const p = isObj(o['p']) ? o['p'] : null;
    if (!p) { this.err('SCHEMA_INVALID', line, 'p must be a JSON object'); ok = false; }
    let params: number[] | null = null;
    if (p && op) {
      switch (op) {
        case 'spin': {
          if (!this.keys(p, line, 'p of a spin', ['axis', 'rpm'])) break;
          const axis = this.axis(p['axis'], line, 'axis');
          const rpm = this.num(p['rpm'], line, 'rpm');
          const milli = rpm === null ? null : this.wire(rpm, SPATIAL_UNITS.RPM, line, 'rpm', 'RPM');
          params = axis && milli !== null ? [...axis, milli] : null;
          break;
        }
        case 'move': {
          if (!this.keys(p, line, 'p of a move', ['to'])) break;
          params = this.metreVec(p['to'], line, 'to');
          break;
        }
        case 'orbit': {
          if (!this.keys(p, line, 'p of an orbit', ['axis', 'deg'])) break;
          const axis = this.axis(p['axis'], line, 'axis');
          const deg = this.num(p['deg'], line, 'deg');
          const tenths = deg === null ? null : this.wire(deg, SPATIAL_UNITS.ANGLE, line, 'deg', 'degrees');
          params = axis && tenths !== null ? [...axis, tenths] : null;
          break;
        }
        case 'frame': {
          if (!this.keys(p, line, 'p of a frame', ['eye', 'target'], ['fov', 'span'])) break;
          const eye = this.metreVec(p['eye'], line, 'eye'), at = this.metreVec(p['target'], line, 'target');
          const lens = this.trackLens(p, line, scene);
          params = eye && at && lens !== null ? [...eye, ...at, lens] : null;
          break;
        }
        case 'focus': {
          if (!this.keys(p, line, 'p of a focus', ['dir', 'distance'], ['fov', 'span', 'follow'])) break;
          const dir = this.axis(p['dir'], line, 'dir');
          const d = this.num(p['distance'], line, 'distance');
          const distance = d === null ? null : this.metres(d, line, 'distance');
          const lens = this.trackLens(p, line, scene);
          if (has(p, 'follow') && typeof p['follow'] !== 'boolean') { this.err('SCHEMA_INVALID', line, 'follow must be true or false'); break; }
          params = dir && distance !== null && lens !== null ? [0, 0, 0, ...dir, distance, lens, p['follow'] === true ? 1 : 0] : null;
          break;
        }
        default: params = this.keys(p, line, `p of a ${op}`, []) ? [] : null;
      }
    }
    if (scene.tracks >= SPATIAL_LIMITS.maxTracksPerScene) {
      if (!this.tooMany.has('tracks')) { this.tooMany.add('tracks'); this.err('LIMIT_EXCEEDED', line, `more than ${SPATIAL_LIMITS.maxTracksPerScene} tracks in a scene`); }
      return;
    }
    scene.tracks++;
    if (!ok || !op || target === null || start === null || dur === null || !params) return;
    this.counts.tracks++;
    scene.timed.push({
      line, seq: scene.timed.length,
      event: { tick: start, op: 'SPATIAL_TRACK', id: op === 'orbit' || op === 'frame' ? null : target, track: op === 'frame' ? 'CAMERA_MOVE' : op === 'focus' ? 'CAMERA_FOCUS' : op.toUpperCase(), duration: dur, params },
    });
  }

  private recordB(o: Obj, line: number, scene: SceneCtx): void {
    let ok = this.keys(o, line, 'B', ['id', 'text', 'start', 'dur']);
    const target = typeof o['id'] === 'string' ? o['id'] : null;
    if (target === null || !scene.objects.has(target)) { this.err('REFERENCE_INVALID', line, `"${short(String(o['id']))}" is not an object defined earlier in this scene`); ok = false; }
    const text = this.plainText(o['text'], line, 'text', 1, SPATIAL_LIMITS.maxLabelChars);
    const startSeconds = this.num(o['start'], line, 'start');
    const durSeconds = this.num(o['dur'], line, 'dur');
    if (startSeconds !== null && startSeconds < 0) { this.err('SCHEMA_INVALID', line, 'start must not be negative'); ok = false; }
    if (durSeconds !== null && durSeconds <= 0) { this.err('SCHEMA_INVALID', line, 'dur must be more than 0 seconds'); ok = false; }
    const start = startSeconds === null || startSeconds < 0 ? null : this.ticks(startSeconds, line, 'start');
    let dur = durSeconds === null || durSeconds <= 0 ? null : this.ticks(durSeconds, line, 'dur');
    if (dur !== null && dur < 1) { this.err('SCHEMA_INVALID', line, 'dur must be at least 0.1 seconds'); dur = null; }
    if (scene.labels >= SPATIAL_LIMITS.maxLabelsPerScene) {
      if (!this.tooMany.has('labels')) { this.tooMany.add('labels'); this.err('LIMIT_EXCEEDED', line, `more than ${SPATIAL_LIMITS.maxLabelsPerScene} labels in a scene`); }
      return;
    }
    scene.labels++;
    if (!ok || target === null || text === null || start === null || dur === null) return;
    this.counts.labels++;
    scene.timed.push({ line, seq: scene.timed.length, event: { tick: start, op: 'SPATIAL_LABEL', id: target, text, duration: dur } });
  }

  private recordI(o: Obj, line: number, scene: SceneCtx): void {
    let ok = this.keys(o, line, 'I', ['id', 'op']);
    if (o['op'] !== 'SELECT') { this.err('SCHEMA_INVALID', line, 'op must be "SELECT"; selection is the only interaction VSI/1 supports'); ok = false; }
    const target = typeof o['id'] === 'string' ? o['id'] : null;
    if (target === null || !scene.objects.has(target)) { this.err('REFERENCE_INVALID', line, `"${short(String(o['id']))}" is not an object defined earlier in this scene`); ok = false; }
    else if (scene.groups.has(target)) { this.err('SEMANTIC_INVALID', line, 'a group has no surface to select; select one of its parts'); ok = false; }
    else if (scene.selected.has(target)) { this.err('SEMANTIC_INVALID', line, `"${target}" already has a SELECT interaction`); ok = false; }
    if (!ok || target === null) return;
    scene.selected.add(target);
    const name = target.replace(/[-_]+/g, ' ');
    this.counts.interactions++;
    scene.interactions.push({
      line,
      event: {
        tick: 0, op: 'INTERACT', interaction: ++this.interactionNumber, mode: InteractionMode.TAP_SELECT, object: target, target: null,
        prompt: `Select the ${name}.`, flags: 0, snap: 0, bounds: [], success: `You selected the ${name}.`, retry: `Select the ${name}.`,
      },
    });
  }

  /** Turn one finished scene into its source scene: camera, objects, interactions, then timed events by tick. */
  private closeScene(scene: SceneCtx): void {
    const view = this.document?.view ?? 'PERSPECTIVE_3D';
    let camera = scene.camera;
    if (!camera) {
      const ortho = view === 'ORTHOGRAPHIC_25D';
      this.defaultCameraScenes.push(scene.id);
      camera = {
        line: scene.line,
        event: {
          tick: 0, op: 'SPATIAL_CAMERA', projection: ortho ? 'ORTHOGRAPHIC' : 'PERSPECTIVE', eye: [...SPATIAL_DEFAULT_CAMERA.eye],
          lookAt: [...SPATIAL_DEFAULT_CAMERA.target], lens: ortho ? SPATIAL_DEFAULT_CAMERA.spanUm : SPATIAL_DEFAULT_CAMERA.fovTenths,
        },
      };
    }
    // Events must be in tick order; equal ticks keep their record order. Objects come first at tick 0 so later events find them.
    const timed = [...scene.timed].sort((a, b) => a.event.tick - b.event.tick || a.seq - b.seq);
    // The controller activates the last pending non-blocking interaction first.
    const ordered: Queued[] = [camera, ...scene.objectEvents, ...[...scene.interactions].reverse(), ...timed];
    this.scenes.push({ id: scene.id, title: prettify(scene.id), durationTicks: scene.durTicks, events: ordered.map((q) => q.event) });
    this.sceneLines.push(scene.line);
    this.eventLines.push(ordered.map((q) => q.line));
    this.counts.scenes++;
    this.counts.instances = Math.max(this.counts.instances, scene.instances);
    this.counts.triangles = Math.max(this.counts.triangles, scene.triangles);
  }

  /* ------------------------------------------------------------------ the document */

  run(): void {
    const lines = this.text.split('\n');
    if (lines.length > 0 && lines[0]!.charCodeAt(0) === 0xfeff) lines[0] = lines[0]!.slice(1); // a BOM is not content
    const clean = (raw: string): string => (raw.endsWith('\r') ? raw.slice(0, -1) : raw).trimEnd();

    const first = clean(lines[0] ?? '');
    if (first !== VSI_VERSION) {
      if (first === '') this.err('SCHEMA_INVALID', 1, `the first line must be exactly ${VSI_VERSION}`);
      else if (first.startsWith('```')) this.err('SCHEMA_INVALID', 1, `this is a Markdown code fence; the first line must be exactly ${VSI_VERSION}, with no fences`);
      else if (/^VSI\/\S+/.test(first)) this.err('UNSUPPORTED_VERSION', 1, `this is ${short(first, 20)}, but this reader understands ${VSI_VERSION} only`);
      else this.err('SCHEMA_INVALID', 1, `the first line must be exactly ${VSI_VERSION}`);
      return;
    }

    type Stage = 'header' | 'between' | 'scene' | 'done';
    let stage: Stage = 'header';
    for (let i = 1; i < lines.length; i++) {
      const raw = clean(lines[i]!);
      const line = i + 1;
      if (raw === '') continue;
      if (raw.length > VSI_LIMITS.lineBytes || (raw.length * 3 > VSI_LIMITS.lineBytes && utf8Length(raw) > VSI_LIMITS.lineBytes)) {
        this.err('LIMIT_EXCEEDED', line, `a line may be at most ${VSI_LIMITS.lineBytes} bytes`);
        continue;
      }
      if (stage === 'done') {
        this.err('SCHEMA_INVALID', line, raw.startsWith('```') ? 'this is a Markdown code fence after END; return only the VSI/1 document, with no fences' : 'nothing may follow END', 1);
        continue;
      }
      const stray = firstStrayCharacter(raw);
      if (stray >= 0) {
        this.err('SCHEMA_INVALID', line, `this line contains a control character (U+${raw.charCodeAt(stray).toString(16).toUpperCase().padStart(4, '0')}); use ordinary line breaks and plain text`, stray + 1);
        continue;
      }
      const rec = this.record(raw, line);
      if (!rec) continue;
      const { tag, body } = rec;

      if (stage === 'header' && tag !== 'L') { this.err('SCHEMA_INVALID', line, 'the first record must be L (title, mode, audience, theme, lang, view)'); stage = 'between'; }
      if (tag === 'L') {
        if (stage === 'scene') this.err('SCHEMA_INVALID', line, 'L belongs before the first scene');
        else this.recordL(body!, line);
        if (stage === 'header') stage = 'between';
        continue;
      }
      if (tag === 'A') {
        if (stage === 'scene' || this.sceneIds.size > 0) this.err('SCHEMA_INVALID', line, 'A declares a model asset and belongs after L and before the first scene');
        else this.recordA(body!, line);
        continue;
      }
      if (tag === 'S') {
        if (this.cur) { this.err('SCHEMA_INVALID', line, `scene "${this.cur.id}" is not closed: it needs an E record before the next S`); this.closeScene(this.cur); }
        this.recordS(body!, line);
        stage = 'scene';
        continue;
      }
      if (tag === 'END') {
        if (this.cur) { this.err('SCHEMA_INVALID', line, `scene "${this.cur.id}" is not closed: it needs an E record before END`); this.closeScene(this.cur); this.cur = null; }
        stage = 'done';
        continue;
      }
      if (stage !== 'scene' || !this.cur) { this.err('SCHEMA_INVALID', line, `${tag} must be inside a scene: start one with S, and end it with E`); continue; }
      const scene = this.cur;
      switch (tag) {
        case 'E': this.closeScene(scene); this.cur = null; stage = 'between'; break;
        case 'C': this.recordC(body!, line, scene); break;
        case 'O': this.recordO(body!, line, scene); break;
        case 'T': this.recordT(body!, line, scene); break;
        case 'B': this.recordB(body!, line, scene); break;
        case 'I': this.recordI(body!, line, scene); break;
      }
    }
    if (stage !== 'done') {
      const where = this.cur ? `scene "${this.cur.id}" has no E and the document` : 'the document';
      this.err('SCHEMA_INVALID', Math.max(1, lines.length), `${where} must end with the line END`);
      if (this.cur) this.closeScene(this.cur);
    }
    if (!this.document && this.errors === 0) this.err('SCHEMA_INVALID', 1, 'there is no L record');
    if (this.counts.scenes === 0 && this.errors === 0) this.err('SCHEMA_INVALID', 1, 'a document needs at least one scene (S ... E)');
    this.counts.durationSeconds = this.totalTicks / 10;
  }

  /** Warnings and notes that need the whole document, then the source when nothing is wrong. */
  finish(): SourceLesson | null {
    for (const r of this.roundings) this.add('warning', 'SCHEMA_INVALID', Number(/^line (\d+)/.exec(r)?.[1] ?? 0), r.replace(/^line \d+: /, ''));
    if (this.roundingCount > this.roundings.length) this.add('warning', 'SCHEMA_INVALID', 0, `${this.roundingCount - this.roundings.length} more value(s) were rounded to the wire's whole units`);
    // The summary goes in directly: `add` would drop it, because the list is full exactly when there is an overflow.
    if (this.overflow > 0) this.diagnostics.push({ code: 'LIMIT_EXCEEDED', severity: 'warning', path: '', message: `${this.overflow} more problem(s) were not listed; fix the ones above first` });
    if (this.errors > 0 || !this.document) return null;

    const doc = this.document;
    const lessonId = slugify(doc.title);
    this.notes.push(`Converted ${this.counts.scenes} scene(s) with ${this.counts.objects} object(s), ${this.counts.tracks} track(s), ${this.counts.labels} label(s) and ${this.counts.interactions} selection(s) into one schemaVersion 1 lesson of ${this.counts.durationSeconds} seconds (lesson id "${lessonId}").`);
    this.notes.push('Placeholders for fields VSI/1 does not carry: classLevel 1 (no meaning for Pure 3D), subject "Pure 3D lesson", chapter = the title, division "A", no objectives, and one generic source reference.');
    if (this.defaultCameraScenes.length > 0) this.notes.push(`No camera was given for scene(s) ${this.defaultCameraScenes.join(', ')}, so the default camera was used (eye 5, 4, 8; target 0, 0, 0).`);
    if (this.roundingCount > 0) this.notes.push('Times are on a 0.1 second grid; lengths, angles, spin rates and scales are stored as whole micrometres, tenths of a degree, milli-RPM and permille. Values that did not convert exactly are listed as warnings.');
    this.notes.push(`Audience ${doc.audience} and theme ${doc.theme} are recorded for the prompt and the reviewer; they do not change the picture.`);
    return {
      schemaVersion: 1,
      metadata: {
        lessonId, revision: 1, title: doc.title, locale: doc.lang, classLevel: 1, subject: 'Pure 3D lesson', chapter: doc.title.slice(0, 100),
        division: 'A', objectives: [], sourceRefs: ['Imported from a VSI/1 document; no syllabus alignment has been verified'], layout: 0,
      },
      main: this.scenes.map((s) => s.id),
      scenes: this.scenes,
      questions: [], simulations: [], narration: [],
      assets: this.modelAssets.map((a) => ({ id: a.id, kind: 3, sha256: a.sha256, sizeBytes: a.bytes, mime: 'model/gltf-binary', width: 0, height: 0, durationTicks: 0, alt: null })),
    };
  }
}

const emptyCounts = (): SemanticCounts => ({ scenes: 0, objects: 0, tracks: 0, labels: 0, interactions: 0, instances: 0, triangles: 0, durationSeconds: 0 });

/**
 * Read a VSI/1 document. Never throws, never writes, and does bounded work: text over 256 KiB is refused before it is
 * read. Success returns `schemaVersion: 1` source; failure returns line-numbered diagnostics and no source.
 */
export function parseSemantic(text: string): SemanticParse {
  const sourceBytes = typeof text === 'string' ? utf8Length(text) : 0;
  const refuse = (code: ErrorCode, message: string, extra: Partial<SemanticParse> = {}): SemanticParse => ({
    source: null, document: null, diagnostics: [{ code, severity: 'error', path: '', message }], notes: [], counts: emptyCounts(),
    sourceBytes, metadataLine: 0, sceneLines: [], eventLines: [], ...extra,
  });
  if (typeof text !== 'string') return refuse('SCHEMA_INVALID', 'the document must be text');
  if (sourceBytes > VSI_LIMITS.sourceBytes) return refuse('LIMIT_EXCEEDED', `the document is ${sourceBytes} bytes; VSI/1 allows at most ${VSI_LIMITS.sourceBytes} (256 KiB)`);

  // A reply that says it cannot do the brief is a message, not source. Show the reason as text and nothing else.
  const trimmed = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).trim();
  if (trimmed.startsWith('UNSUPPORTED:')) {
    const reason = stripControl(trimmed.slice('UNSUPPORTED:'.length)).trim().slice(0, 500);
    return refuse('UNSUPPORTED_CAPABILITY', `The author could not meet the brief with VSI/1: ${reason === '' ? '(no reason given)' : reason}`, { unsupported: reason });
  }

  const parser = new Parser(text);
  parser.run();
  const source = parser.finish();
  return {
    source, document: parser.document, diagnostics: parser.diagnostics, notes: parser.notes, counts: parser.counts, sourceBytes,
    metadataLine: parser.documentLine, sceneLines: parser.sceneLines, eventLines: parser.eventLines,
  };
}

/** Point a compiler diagnostic, which names a source path such as `/scenes/0/events/3`, at the VSI/1 line behind it. */
function toLine(d: Diagnostic, parse: SemanticParse): Diagnostic {
  const m = /^\/scenes\/(\d+)(?:\/events\/(\d+))?/.exec(d.path);
  let line: number | undefined;
  if (m) {
    const scene = Number(m[1]);
    line = m[2] !== undefined ? parse.eventLines[scene]?.[Number(m[2])] ?? parse.sceneLines[scene] : parse.sceneLines[scene];
  } else if (d.path.startsWith('/metadata')) line = parse.metadataLine || undefined;
  return line === undefined ? d : { ...d, path: `line ${line}`, message: `${d.message} [${d.path}]` };
}

/**
 * Read a VSI/1 document, then run the normal schema check, protocol validator and compiler on what it becomes.
 * `ok` is true only with no error and real canonical bytes. The compiler's own diagnostics are mapped back to lines.
 */
export function compileSemantic(text: string, options: CompileOptions = {}): SemanticCompile {
  const parsed = parseSemantic(text);
  if (!parsed.source) return { ...parsed, ok: false };
  const result = compile(parsed.source, options);
  const diagnostics = [...parsed.diagnostics, ...result.diagnostics.map((d) => toLine(d, parsed))];
  const ok = result.bytes !== undefined && !hasErrors(diagnostics);
  return {
    ...parsed, diagnostics, ok, stats: result.stats,
    ...(result.bytes && result.lesson ? { bytes: result.bytes, lesson: result.lesson } : {}),
  };
}
