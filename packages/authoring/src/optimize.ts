import {
  deriveCapabilities, Op, styleFromWire, styleToWire, VessionError,
  type CborValue, type IrEvent, type IrLesson, type Style,
} from '@vession/protocol';
import { firstDifference, sameRgb, semanticTimeline } from './equivalence.js';
import { EXTENDED_KEYS } from './fields.js';
import { compactStrings } from './strings.js';

export interface OptimizeReport {
  /** Explicit default style properties removed from ADD events. */
  styleValuesDropped: number;
  /** Assignments removed because a later same-tick assignment replaces them unobserved. */
  eventsRemoved: number;
  /** PATCH_STYLE pairs folded into one. */
  patchesMerged: number;
  /** Dictionary entries no longer referenced after the above. */
  stringsRemoved: number;
}

/** Assignments a later one of the same kind on the same object fully replaces. */
const SUPERSEDABLE = new Set<number>([Op.SET_GEOM, Op.SET_VISIBLE, Op.SET_LAYER, Op.SET_TEXT, Op.PATCH_STYLE]);

/**
 * Events that, when they do not name the object, cannot observe its intermediate state within
 * a tick: they neither sample current values (unlike ANIMATE, MORPH, REVEAL) nor depend on
 * other objects (unlike ANCHOR, SIM_START), nor pause or branch. Anything else is a barrier.
 */
const TRANSPARENT = new Set<number>([
  Op.ADD, Op.SET_GEOM, Op.SET_VISIBLE, Op.SET_LAYER, Op.SET_TEXT, Op.PATCH_STYLE, Op.NARRATE, Op.STOP_NARRATION, Op.CHECKPOINT,
]);

const popcount = (n: number): number => { let c = 0; for (let x = n; x; x >>= 1) c += x & 1; return c; };

/**
 * Rule 1 — an explicit default on ADD is the same as no value (spec 02 section 5: "ADD missing
 * properties use defaults"; "explicit default flags eliminated by optimizer on ADD only").
 */
function dropAddDefaults(e: IrEvent): number {
  const flags = e.styleFlags ?? 0;
  if (flags === 0) return 0;
  const style = styleFromWire(flags, e.fields[5] as CborValue[], false);
  let extDropped = 0;
  if (style.color !== undefined && style.color !== null && sameRgb(style.color, 0)) delete style.color;
  if (style.fill === null) delete style.fill;
  if (style.width === 2) delete style.width;
  if (style.opacity === 1000) delete style.opacity;
  if (style.rotation === 0) delete style.rotation;
  if (style.dash?.length === 0) delete style.dash;
  if (style.fontSize?.[0] === 0 && style.fontSize[1] === 0) delete style.fontSize;
  if (style.extended) {
    const ext = new Map(style.extended);
    if (ext.get(EXTENDED_KEYS.fontWeight) === 400) { ext.delete(EXTENDED_KEYS.fontWeight); extDropped++; }
    if (ext.size === 0) { delete style.extended; extDropped--; } else style.extended = ext;
  }
  const wire = styleToWire(style, false);
  e.styleFlags = wire.flags;
  e.fields[5] = wire.values;
  return popcount(flags) - popcount(wire.flags) + Math.max(0, extDropped);
}

/**
 * Fold two PATCH_STYLE events into one: the later value wins per property, and an explicit
 * null (reset) is kept. Not attempted when both set `extended`, because spec 02 does not say
 * whether a patch replaces the extended map or merges into it (ADR 0006).
 */
function mergePatches(earlier: IrEvent, later: IrEvent): { flags: number; values: CborValue[] } | null {
  const a = styleFromWire(earlier.styleFlags ?? 0, earlier.fields[1] as CborValue[], true);
  const b = styleFromWire(later.styleFlags ?? 0, later.fields[1] as CborValue[], true);
  if ('extended' in a && 'extended' in b) return null;
  return styleToWire({ ...a, ...b } as Style, true);
}

/**
 * Rule 2 — within one tick, an assignment followed (with nothing in between able to observe
 * the object) by another of the same kind on the same object is never seen: frames are drawn
 * only between tick batches (spec 02 section 2), so only the final value is visible.
 */
function removeSuperseded(events: IrEvent[], report: OptimizeReport): IrEvent[] {
  const removed = new Set<number>();
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (!SUPERSEDABLE.has(e.opcode)) continue;
    const target = e.fields[0];
    for (let j = i + 1; j < events.length && events[j]!.tick === e.tick; j++) {
      const next = events[j]!;
      if (next.opcode === e.opcode && next.fields[0] === target) {
        if (e.opcode === Op.PATCH_STYLE) {
          const merged = mergePatches(e, next);
          if (!merged) break;
          next.styleFlags = merged.flags;
          next.fields[1] = merged.values;
          report.patchesMerged++;
        }
        removed.add(i);
        break;
      }
      const touches = next.fields[0] === target || (next.opcode === Op.ADD && next.fields[2] === target);
      if (!TRANSPARENT.has(next.opcode) || touches) break;
    }
  }
  report.eventsRemoved += removed.size;
  return events.filter((_, i) => !removed.has(i));
}

/**
 * Exact, opt-in optimisation of a validated lesson (spec 03 section 2 step 4). It never changes
 * timing, order of surviving events, annotations, text or geometry precision, and it proves
 * its own output: the semantic timeline (resolved object state after every tick batch, plus
 * every non-state event) must be identical before and after, or it throws instead of returning.
 */
export function optimize(input: IrLesson): { lesson: IrLesson; report: OptimizeReport } {
  const lesson = structuredClone(input);
  const report: OptimizeReport = { styleValuesDropped: 0, eventsRemoved: 0, patchesMerged: 0, stringsRemoved: 0 };

  for (const scene of lesson.scenes) {
    for (const e of scene.events) if (e.opcode === Op.ADD) report.styleValuesDropped += dropAddDefaults(e);
    scene.events = removeSuperseded(scene.events, report);
  }
  report.stringsRemoved = compactStrings(lesson);
  lesson.metadata.requiredCapabilities = deriveCapabilities(lesson);

  const at = firstDifference(semanticTimeline(input), semanticTimeline(lesson));
  if (at >= 0) {
    throw new VessionError('SEMANTIC_INVALID', '', `optimizer could not prove equivalence (semantic timeline differs at entry ${at}); compile without optimization`);
  }
  return { lesson, report };
}
