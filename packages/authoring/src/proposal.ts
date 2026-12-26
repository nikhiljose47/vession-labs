import { LIMITS } from '@vession/protocol';
import type { SourceEvent, SourceLesson, SourceStyle } from './source.js';

/**
 * Import adapter for the "proposal dialect" (ADR 0028).
 *
 * An integration proposal sketched an external source shape (`board`, `objects`, and events such as
 * `[tick,"S",[ids]]`). It is not a second authoring format: this module only **rewrites** such a file
 * into the one real format (`schemaVersion: 1`). The result then goes through the normal schema check,
 * semantic validator and compiler, so nothing here can make an invalid lesson valid.
 *
 * The converter is strict. It supports exactly what the proposal describes and reports anything else
 * as an error instead of guessing or silently dropping it.
 */
export const PROPOSAL_FORMAT = 'vession.external-source.proposal';

export interface ProposalConversion {
  /** The converted lesson source, or null when there are errors. */
  source: SourceLesson | null;
  /** What the converter decided on the author's behalf, in plain words. */
  notes: string[];
  errors: string[];
}

/** Source units are multiplied by this so rounding to whole units loses no visible precision. */
const SCALE = 10;
/** Diagram labels below this size (in source units) are raised to it so they stay readable on small screens. */
const MIN_LABEL_SIZE = 16;
const BOTTOM_PAD = 8;
const MAX_OBJECTS = 1000;
const MAX_EVENTS = 20_000;
const MAX_TEXT = 2000;
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const FLOW_TITLE = 'flow_title';
const FLOW_EXPLANATION = 'flow_explanation';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const point = (v: unknown): [number, number] | null =>
  Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) ? [v[0], v[1]] : null;
const rect = (v: unknown): [number, number, number, number] | null =>
  Array.isArray(v) && v.length === 4 && v.every(isNum) ? [v[0] as number, v[1] as number, v[2] as number, v[3] as number] : null;

export function isProposal(value: unknown): boolean {
  return isObj(value) && value['format'] === PROPOSAL_FORMAT;
}

type Kind = 'circle' | 'line' | 'point' | 'label' | 'flow';
interface Shape {
  id: string;
  kind: Kind;
  order: number;
  geom: unknown[];
  style: SourceStyle;
  /** For a label: its current text. For flow text: the text it contributes. */
  text: string;
  flow?: typeof FLOW_TITLE | typeof FLOW_EXPLANATION;
  sortY: number;
}

export const slugify = (title: string): string => {
  const slug = title.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/g, '');
  return slug === '' ? 'imported-lesson' : slug;
};

export function convertProposal(value: unknown): ProposalConversion {
  const errors: string[] = [];
  const notes: string[] = [];
  const fail = (message: string): void => { if (errors.length < 40) errors.push(message); };
  const done = (source: SourceLesson | null): ProposalConversion => ({ source: errors.length === 0 ? source : null, notes, errors });

  if (!isObj(value) || value['format'] !== PROPOSAL_FORMAT) { fail(`format must be "${PROPOSAL_FORMAT}"`); return done(null); }
  if (value['version'] !== 1) fail('version must be 1');

  // --- meta -----------------------------------------------------------------------------------
  const meta = isObj(value['meta']) ? value['meta'] : null;
  if (!meta) { fail('meta is missing'); return done(null); }
  const title = typeof meta['title'] === 'string' && meta['title'].trim() !== '' ? meta['title'].trim().slice(0, 200) : '';
  if (title === '') fail('meta.title is required');
  const grade = meta['grade'];
  if (!(Number.isInteger(grade) && (grade as number) >= 1 && (grade as number) <= 12)) fail('meta.grade must be a whole number from 1 to 12');
  const subject = typeof meta['subject'] === 'string' && meta['subject'].trim() !== '' ? meta['subject'].trim().slice(0, 100) : '';
  if (subject === '') fail('meta.subject is required');
  const durationTicks = meta['durationTicks'];
  if (!(Number.isInteger(durationTicks) && (durationTicks as number) >= 1 && (durationTicks as number) <= LIMITS.maxMainTicks)) fail(`meta.durationTicks must be a whole number of ticks from 1 to ${LIMITS.maxMainTicks}`);
  if (meta['tickMs'] !== undefined && meta['tickMs'] !== 100) fail('meta.tickMs must be 100 (one tick is 0.1 second)');
  const objectives = Array.isArray(meta['objectives']) && meta['objectives'].every((o) => typeof o === 'string' && o.trim() !== '')
    ? (meta['objectives'] as string[]).map((o) => o.trim().slice(0, 300)) : null;
  if (!objectives || objectives.length === 0) fail('meta.objectives must be a non-empty list of text');
  const language = typeof meta['language'] === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(meta['language']) ? meta['language'] : 'en';
  if (meta['language'] !== undefined && language !== meta['language']) notes.push(`meta.language "${String(meta['language'])}" is not a valid language tag, so "en" was used.`);

  // --- board ----------------------------------------------------------------------------------
  const board = isObj(value['board']) ? value['board'] : null;
  if (!board) { fail('board is missing'); return done(null); }
  const regions = isObj(board['regions']) ? board['regions'] : null;
  const diagram = rect(regions?.['diagram']);
  if (!diagram) { fail('board.regions.diagram must be [x, y, width, height]'); return done(null); }
  const explanationRegion = regions?.['explanation'] === undefined ? null : rect(regions['explanation']);
  if (regions?.['explanation'] !== undefined && !explanationRegion) fail('board.regions.explanation must be [x, y, width, height]');
  const [dx, dy, dw, dh] = diagram;
  if (dw <= 0 || dh <= 0) fail('board.regions.diagram must have a positive width and height');
  const explanationTop = explanationRegion ? explanationRegion[1] : dy + dh;
  const defaultStroke = isNum(board['strokeWidth']) && board['strokeWidth'] > 0 ? board['strokeWidth'] : 2;
  const defaultFont = isNum(board['fontSize']) && board['fontSize'] > 0 ? board['fontSize'] : 17;
  if (board['background'] !== undefined && String(board['background']).toUpperCase() !== '#FFFFFF') notes.push('board.background is ignored: Vession boards are white.');
  if (board['stroke'] !== undefined && String(board['stroke']).toUpperCase() !== '#000000') notes.push('board.stroke is ignored: drawings are black unless an object sets its own colour.');
  if (errors.length > 0) return done(null);

  const X = (x: number): number => Math.round((x - dx) * SCALE);
  const Y = (y: number): number => Math.round((y - dy) * SCALE);
  const U = (n: number): number => Math.max(1, Math.round(n * SCALE));

  // --- objects --------------------------------------------------------------------------------
  const rawObjects = value['objects'];
  if (!Array.isArray(rawObjects)) { fail('objects must be a list'); return done(null); }
  if (rawObjects.length > MAX_OBJECTS) { fail(`objects has more than ${MAX_OBJECTS} entries`); return done(null); }
  const shapes = new Map<string, Shape>();
  let enlarged = 0;
  rawObjects.forEach((raw, index) => {
    const at = `objects[${index}]`;
    if (!isObj(raw)) { fail(`${at} must be an object`); return; }
    const id = raw['id'];
    if (typeof id !== 'string' || !SLUG_RE.test(id)) { fail(`${at}.id must be a short slug (letters, digits, - and _)`); return; }
    if (id === FLOW_TITLE || id === FLOW_EXPLANATION) { fail(`${at}.id "${id}" is reserved by the converter`); return; }
    if (shapes.has(id)) { fail(`${at}.id "${id}" is used twice`); return; }
    const style: SourceStyle = {};
    const stroke = raw['stroke'] ?? raw['color'];
    if (stroke !== undefined) { if (typeof stroke === 'string' && HEX_RE.test(stroke)) style.color = stroke; else fail(`${at}.stroke must be a #RRGGBB colour`); }
    const fill = raw['fill'];
    if (fill !== undefined && fill !== 'none') { if (typeof fill === 'string' && HEX_RE.test(fill)) style.fill = fill; else fail(`${at}.fill must be "none" or a #RRGGBB colour`); }
    const sw = raw['strokeWidth'];
    if (sw !== undefined && !(isNum(sw) && sw > 0)) fail(`${at}.strokeWidth must be a positive number`);
    const width = U(isNum(sw) && sw > 0 ? sw : defaultStroke);

    const base = { id, order: index, style, text: '', sortY: 0 };
    switch (raw['type']) {
      case 'circle': {
        const c = point(raw['center']);
        if (!c || !isNum(raw['r']) || raw['r'] <= 0) { fail(`${at} (circle) needs center [x, y] and a positive r`); return; }
        shapes.set(id, { ...base, kind: 'circle', geom: [X(c[0]), Y(c[1]), U(raw['r'])], style: { ...style, width } });
        return;
      }
      case 'line': {
        const a = point(raw['from']);
        const b = point(raw['to']);
        if (!a || !b) { fail(`${at} (line) needs from [x, y] and to [x, y]`); return; }
        shapes.set(id, { ...base, kind: 'line', geom: [X(a[0]), Y(a[1]), X(b[0]), Y(b[1])], style: { ...style, width } });
        return;
      }
      case 'point': {
        const p = point(raw['at']);
        const r = raw['r'] === undefined ? 3 : raw['r'];
        if (!p || !isNum(r) || r <= 0) { fail(`${at} (point) needs at [x, y] and a positive r`); return; }
        shapes.set(id, { ...base, kind: 'point', geom: [X(p[0]), Y(p[1]), U(r)], style: { fill: '#000000', ...style } });
        return;
      }
      case 'text': {
        const p = point(raw['at']);
        const text = raw['text'];
        if (!p || typeof text !== 'string' || text === '' || text.length > MAX_TEXT) { fail(`${at} (text) needs at [x, y] and non-empty text of at most ${MAX_TEXT} characters`); return; }
        const size = isNum(raw['size']) && raw['size'] > 0 ? raw['size'] : defaultFont;
        const align = raw['align'] === undefined || raw['align'] === 'center' ? 1 : raw['align'] === 'left' ? 0 : raw['align'] === 'right' ? 2 : null;
        if (align === null) { fail(`${at}.align must be "left", "center" or "right"`); return; }
        const [x, y] = p;
        if (y < dy) { shapes.set(id, { ...base, kind: 'flow', flow: FLOW_TITLE, geom: [], text, sortY: y }); return; }
        if (y >= explanationTop) {
          if (!explanationRegion) { fail(`${at} (text at y=${y}) lies below the diagram and board.regions.explanation is not defined`); return; }
          shapes.set(id, { ...base, kind: 'flow', flow: FLOW_EXPLANATION, geom: [], text, sortY: y });
          return;
        }
        const shown = Math.max(size, MIN_LABEL_SIZE);
        if (shown !== size) enlarged += 1;
        // `at` is treated as the middle of the text; SVG places text by its baseline, so drop it a little.
        shapes.set(id, { ...base, kind: 'label', geom: [X(x), Y(y + shown * 0.35), text, align], text, style: { ...style, fontSize: [1, Math.round(shown * SCALE)] } });
        return;
      }
      default:
        fail(`${at}.type "${String(raw['type'])}" is not supported by the converter (supported: text, circle, point, line)`);
    }
  });
  if (errors.length > 0) return done(null);

  // --- events ---------------------------------------------------------------------------------
  const rawEvents = value['events'];
  if (!Array.isArray(rawEvents)) { fail('events must be a list'); return done(null); }
  if (rawEvents.length > MAX_EVENTS) { fail(`events has more than ${MAX_EVENTS} entries`); return done(null); }
  interface Step { tick: number; op: 'S' | 'H' | 'D' | 'T'; ids: string[]; duration: number; text: string; at: string }
  const steps: Step[] = [];
  const idList = (v: unknown, at: string): string[] | null => {
    const ids = typeof v === 'string' ? [v] : Array.isArray(v) ? v : null;
    if (!ids || ids.length === 0 || ids.some((i) => typeof i !== 'string')) { fail(`${at} needs an object id or a list of ids`); return null; }
    const unknown = (ids as string[]).filter((i) => !shapes.has(i));
    if (unknown.length > 0) { fail(`${at} refers to unknown object(s): ${unknown.slice(0, 4).join(', ')}`); return null; }
    return ids as string[];
  };
  rawEvents.forEach((raw, index) => {
    const at = `events[${index}]`;
    if (!Array.isArray(raw) || raw.length < 3 || !Number.isInteger(raw[0]) || (raw[0] as number) < 0 || typeof raw[1] !== 'string') {
      fail(`${at} must look like [tick, "S"|"H"|"D"|"T", ...]`); return;
    }
    const tick = raw[0] as number;
    const op = raw[1];
    if (op === 'S' || op === 'H') {
      const ids = idList(raw[2], at);
      if (ids && raw.length === 3) steps.push({ tick, op, ids, duration: 0, text: '', at }); else if (ids) fail(`${at} has extra values`);
    } else if (op === 'D') {
      const ids = idList(raw[2], at);
      const duration = raw[3];
      if (!(Number.isInteger(duration) && (duration as number) > 0 && (duration as number) <= LIMITS.maxMainTicks) || raw.length !== 4) { fail(`${at} must be [tick, "D", id, durationTicks]`); return; }
      if (ids?.length === 1) steps.push({ tick, op, ids, duration: duration as number, text: '', at }); else if (ids) fail(`${at} draws one object at a time`);
    } else if (op === 'T') {
      const ids = idList(raw[2], at);
      const text = raw[3];
      if (typeof text !== 'string' || text === '' || text.length > MAX_TEXT || raw.length !== 4) { fail(`${at} must be [tick, "T", id, text]`); return; }
      if (ids?.length === 1) steps.push({ tick, op, ids, duration: 0, text, at }); else if (ids) fail(`${at} sets one object's text at a time`);
    } else fail(`${at} uses the unknown alias "${op}" (supported: S show, H hide, D draw, T set text)`);
  });
  if (errors.length > 0) return done(null);

  // Equal ticks keep their listed order; unsorted input is put in tick order without reordering ties.
  const ordered = steps.map((s, i) => ({ s, i })).sort((a, b) => a.s.tick - b.s.tick || a.i - b.i).map(({ s }) => s);
  if (ordered.some((s, i) => s !== steps[i])) notes.push('The events were not in time order, so they were sorted by tick (events at the same tick keep their listed order).');

  const exists = new Set<string>();
  const visible = new Set<string>();
  const flowShown = new Map<string, Set<string>>([[FLOW_TITLE, new Set()], [FLOW_EXPLANATION, new Set()]]);
  const flowState = new Map<string, { exists: boolean; visible: boolean; text: string }>([
    [FLOW_TITLE, { exists: false, visible: false, text: '' }], [FLOW_EXPLANATION, { exists: false, visible: false, text: '' }],
  ]);
  const flowRegion = { [FLOW_TITLE]: 1, [FLOW_EXPLANATION]: 2 } as const;
  const events: SourceEvent[] = [];
  const ignoredHides = new Set<string>();
  let lastTick = 0;
  let lastEnd = 0;

  const add = (tick: number, s: Shape): void => {
    const kind = s.kind === 'point' ? 'circle' : s.kind === 'label' ? 'diagramText' : s.kind;
    events.push({ tick, op: 'ADD', id: s.id, kind, geom: s.kind === 'label' ? [...s.geom.slice(0, 2), s.text, s.geom[3]] : s.geom, layer: s.order, style: s.style } as SourceEvent);
    exists.add(s.id);
    visible.add(s.id);
  };
  const show = (tick: number, s: Shape): void => {
    if (!exists.has(s.id)) add(tick, s);
    else if (!visible.has(s.id)) { events.push({ tick, op: 'SET_VISIBLE', id: s.id, visible: true }); visible.add(s.id); }
  };
  const syncFlow = (tick: number, name: typeof FLOW_TITLE | typeof FLOW_EXPLANATION): void => {
    const state = flowState.get(name)!;
    const lines = [...(flowShown.get(name) ?? [])].map((id) => shapes.get(id)!).sort((a, b) => a.sortY - b.sortY || a.order - b.order);
    if (lines.length === 0) {
      if (state.exists && state.visible) { events.push({ tick, op: 'SET_VISIBLE', id: name, visible: false }); state.visible = false; }
      return;
    }
    const text = lines.map((l) => l.text).join(' ');
    if (!state.exists) { events.push({ tick, op: 'ADD', id: name, kind: 'reflowText', geom: [flowRegion[name], 0, text] }); state.exists = true; state.visible = true; state.text = text; return; }
    if (text !== state.text) { events.push({ tick, op: 'SET_TEXT', id: name, text }); state.text = text; }
    if (!state.visible) { events.push({ tick, op: 'SET_VISIBLE', id: name, visible: true }); state.visible = true; }
  };

  for (let i = 0; i < ordered.length;) {
    const tick = ordered[i]!.tick;
    for (; i < ordered.length && ordered[i]!.tick === tick; i++) {
      const step = ordered[i]!;
      for (const id of step.ids) {
        const s = shapes.get(id)!;
        if (step.op === 'S') {
          if (s.flow) flowShown.get(s.flow)!.add(id); else show(tick, s);
        } else if (step.op === 'H') {
          if (s.flow) { if (!flowShown.get(s.flow)!.delete(id)) ignoredHides.add(id); }
          else if (exists.has(id) && visible.has(id)) { events.push({ tick, op: 'SET_VISIBLE', id, visible: false }); visible.delete(id); }
          else ignoredHides.add(id);
        } else if (step.op === 'D') {
          if (s.flow) { fail(`${step.at}: "D" draws shapes; "${id}" is text`); continue; }
          show(tick, s);
          events.push({ tick, op: 'REVEAL', id, duration: step.duration, mode: s.kind === 'circle' || s.kind === 'line' ? 0 : 2 });
          lastEnd = Math.max(lastEnd, tick + step.duration);
        } else if (s.kind === 'label') {
          s.text = step.text;
          if (exists.has(id)) events.push({ tick, op: 'SET_TEXT', id, text: step.text });
        } else if (s.flow) s.text = step.text;
        else fail(`${step.at}: "T" sets the text of a text object; "${id}" is a ${s.kind}`);
      }
    }
    syncFlow(tick, FLOW_TITLE);
    syncFlow(tick, FLOW_EXPLANATION);
    lastTick = tick;
  }
  if (errors.length > 0) return done(null);
  if (ignoredHides.size > 0) notes.push(`${ignoredHides.size} hide instruction(s) named an object that was not on the board and were skipped.`);

  const end = durationTicks as number;
  if (lastTick >= end) fail(`an event happens at tick ${lastTick}, but meta.durationTicks is ${end}; the timeline must be longer than its last event`);
  if (lastEnd > end) fail(`a drawing runs until tick ${lastEnd}, after meta.durationTicks (${end})`);
  if (errors.length > 0) return done(null);

  // --- the lesson -----------------------------------------------------------------------------
  const lessonId = slugify(title);
  const unsupported: string[] = [];
  const nonEmpty = (v: unknown): boolean => (Array.isArray(v) ? v.length > 0 : isObj(v) ? Object.keys(v).length > 0 : v !== undefined && v !== null);
  if (nonEmpty(value['questions'])) unsupported.push('questions');
  if (nonEmpty(value['interactions'])) unsupported.push('interactions');
  if (nonEmpty(value['demos'])) unsupported.push('demos');
  const narration = value['narration'];
  if (isObj(narration) ? narration['mode'] !== undefined && narration['mode'] !== 'none' : nonEmpty(narration)) unsupported.push('narration');
  if (unsupported.length > 0) {
    fail(`this file has ${unsupported.join(', ')}, which the converter cannot read because the proposal does not define their shape. Remove them, or write those parts in the Vession format (see docs/external-authoring/authoring-reference.md).`);
    return done(null);
  }

  const w = Math.round(dw * SCALE);
  // A little room under the diagram so a label sitting on its bottom edge is not clipped.
  const h = Math.round((dh + BOTTOM_PAD) * SCALE);
  const source: SourceLesson = {
    schemaVersion: 1,
    metadata: {
      lessonId, revision: 1, title, locale: language, classLevel: grade as number, subject,
      chapter: typeof meta['chapter'] === 'string' && meta['chapter'].trim() !== '' ? meta['chapter'].trim().slice(0, 100) : title.slice(0, 100),
      division: 'A', objectives: objectives!,
      sourceRefs: ['Imported from a vession.external-source.proposal file; no syllabus alignment has been verified'], layout: 0,
    },
    main: ['lesson'],
    scenes: [{ id: 'lesson', title, durationTicks: end, view: [w, h], events }],
    questions: [], assets: [], simulations: [], narration: [],
  };

  const counts = { shapes: [...shapes.values()].filter((s) => s.kind !== 'flow').length, text: [...shapes.values()].filter((s) => s.flow).length };
  notes.unshift(`Converted ${rawObjects.length} objects and ${rawEvents.length} events into one ${(end / 10).toFixed(1)}-second scene (lesson id "${lessonId}").`);
  notes.push(`Coordinates are scaled by ${SCALE} (the diagram view is ${w}×${h}) so rounding to whole units loses no visible precision.`);
  notes.push(`${counts.text} text object(s) above or below the diagram became the lesson's title and explanation blocks. The explanation lines that are on the board together are joined, in order, into one block, because the player shows one text block per region. Their size, alignment and wrapWidth are set by the player layout, not the source.`);
  if (enlarged > 0) notes.push(`${enlarged} diagram label(s) smaller than ${MIN_LABEL_SIZE} were raised to ${MIN_LABEL_SIZE} so they stay readable on small screens.`);
  notes.push('The file defines no narration, questions or interactions, so the lesson is a passive drawing with text. Add them in the Vession format if you want them.');
  notes.push('Class division defaults to "A" and the source reference is generic; edit them in the saved lesson if needed.');
  return done(source);
}
