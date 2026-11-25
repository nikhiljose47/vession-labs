import { lessonToJson } from '@vession/codec';
import {
  CLEAR_SCOPE_REGIONS, Op, rootRegion, styleFromWire,
  type CborValue, type IrEvent, type IrLesson, type Style,
} from '@vession/protocol';
import { EXTENDED_KEYS } from './fields.js';
import { GEOM_STRING_POSITIONS } from './strings.js';

/**
 * The full style an ADD starts from (spec 02 sections 2 and 5): black stroke and text,
 * transparent fill, width 2, opaque, unrotated, solid, body font, regular weight.
 */
export const DEFAULT_STYLE: Readonly<Required<Omit<Style, 'extended'>>> & { extended: ReadonlyMap<number, number> } = {
  color: Uint8Array.of(0, 0, 0),
  fill: null,
  width: 2,
  opacity: 1000,
  rotation: 0,
  dash: [],
  fontSize: [0, 0],
  extended: new Map([[EXTENDED_KEYS.fontWeight, 400]]),
};

const PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0x00, 0x00, 0x00], [0xff, 0xff, 0xff], [0x00, 0x57, 0xb8], [0xc6, 0x28, 0x28],
  [0x00, 0x7a, 0x42], [0xb8, 0x4d, 0x00], [0x6a, 0x1b, 0x9a], [0x00, 0x7c, 0x83],
];

/** A colour as its RGB value, so palette 0 and custom #000000 compare equal (they render identically). */
function rgb(c: unknown): string {
  if (typeof c === 'number') return (PALETTE_RGB[c] ?? [0, 0, 0]).join(',');
  if (c instanceof Uint8Array) return [...c].join(',');
  return String(c);
}

interface ObjState {
  type: number;
  parent: number;
  layer: number;
  visible: boolean;
  order: number;
  geom: unknown;
  style: Record<string, unknown>;
}

type ResolvedStyle = Record<string, unknown>;

/** Resolve a style against a base, with string ids in extended alt text replaced by the text. */
function applyStyle(base: ResolvedStyle, flags: number, values: CborValue[], allowNull: boolean, strings: readonly string[]): ResolvedStyle {
  const patch = styleFromWire(flags, values, allowNull);
  const out: ResolvedStyle = { ...base };
  for (const [key, value] of Object.entries(patch) as [keyof Style, unknown][]) {
    const v = value === null ? (DEFAULT_STYLE as Record<string, unknown>)[key] : value;
    if (key === 'color' || key === 'fill') out[key] = v === null ? null : rgb(v);
    else if (key === 'extended') {
      // Each extended key is optional on its own; a missing key means its default (e.g. weight 400).
      const resolved = new Map<number, unknown>(DEFAULT_STYLE.extended);
      for (const [k, x] of (v as Map<number, number>).entries()) resolved.set(k, k === EXTENDED_KEYS.alt ? strings[x] : x);
      out[key] = [...resolved.entries()].sort((a, b) => a[0] - b[0]);
    } else out[key] = v;
  }
  return out;
}

const BASE_STYLE: ResolvedStyle = applyStyle({}, 0xff, [0, null, 2, 1000, 0, [], [0, 0], new Map([[1, 400]])], false, []);

/** Geometry with string ids replaced by their text, so renumbering strings is invisible. */
function resolveGeom(type: number, g: CborValue, strings: readonly string[]): unknown {
  if (!Array.isArray(g)) return g;
  const out: unknown[] = [...g];
  for (const p of GEOM_STRING_POSITIONS[type] ?? []) if (typeof out[p] === 'number') out[p] = { text: strings[out[p] as number] };
  return out;
}

/** A colour's RGB identity: true when two wire colours render identically. */
export const sameRgb = (a: unknown, b: unknown): boolean => rgb(a) === rgb(b);

/** Non-state event fields that hold string ids, resolved to text before comparison. */
const ACTION_TEXT_FIELDS: Readonly<Record<number, number>> = { [Op.SCENE_INIT]: 0, [Op.CHECKPOINT]: 0, [Op.EXPLAIN]: 1 };

/**
 * A semantic timeline of a lesson: for every scene, after every batch of same-tick events,
 * the complete resolved state of every live object plus the exact list of non-state events
 * in that batch. Two lessons with equal timelines are indistinguishable to any renderer that
 * follows spec 02, because frames are drawn only between batches. String ids are resolved to
 * text and colours to RGB, so purely representational changes do not register.
 */
export function semanticTimeline(lesson: IrLesson): string[] {
  const strings = lesson.strings;
  const lines: string[] = [];
  for (const scene of lesson.scenes) {
    lines.push(`scene ${scene.id} ${scene.durationTicks}`);
    const objs = new Map<number, ObjState>();
    let order = 0;
    const remove = (id: number) => {
      const stack = [id];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        objs.delete(cur);
        for (const [k, o] of objs) if (o.parent === cur) stack.push(k);
      }
    };

    /** Record an event exactly, with string ids resolved to text. */
    const action = (e: IrEvent, actions: string[]) => {
      const shown = e.fields.map((v, i) => (ACTION_TEXT_FIELDS[e.opcode] === i && typeof v === 'number' ? { text: strings[v] } : v));
      actions.push(JSON.stringify(lessonToJson([e.opcode, shown, e.styleFlags ?? null])));
    };

    const apply = (e: IrEvent, actions: string[]) => {
      const x = e.fields;
      const o = typeof x[0] === 'number' ? objs.get(x[0]) : undefined;
      switch (e.opcode) {
        case Op.MORPH:
          // A morph ends at its target geometry (spec 02 section 6: "after duration retain final
          // value"), so that is the object's state; its timing is compared as an action too.
          if (o) o.geom = resolveGeom(o.type, x[1]!, strings);
          action(e, actions);
          break;
        case Op.ADD: {
          const type = x[1] as number;
          objs.set(x[0] as number, {
            type, parent: x[2] as number, layer: x[3] as number, visible: true, order: order++,
            geom: resolveGeom(type, x[4]!, strings), style: applyStyle(BASE_STYLE, e.styleFlags ?? 0, x[5] as CborValue[], false, strings),
          });
          break;
        }
        case Op.SET_GEOM: if (o) o.geom = resolveGeom(o.type, x[1]!, strings); break;
        case Op.PATCH_STYLE: if (o) o.style = applyStyle(o.style, e.styleFlags ?? 0, x[1] as CborValue[], true, strings); break;
        case Op.SET_VISIBLE: if (o) o.visible = x[1] as boolean; break;
        case Op.SET_LAYER: if (o) o.layer = x[1] as number; break;
        case Op.REPARENT: if (o) { o.parent = x[1] as number; o.layer = x[2] as number; } break;
        case Op.SET_TEXT: if (o && Array.isArray(o.geom)) o.geom = Object.assign([...o.geom], { 2: { text: strings[x[1] as number] } }); break;
        case Op.DELETE: remove(x[0] as number); break;
        case Op.CLEAR: {
          const regions = CLEAR_SCOPE_REGIONS[x[0] as number];
          for (const [id, ob] of [...objs]) {
            if (ob.parent !== 0 || !objs.has(id)) continue;
            const region = rootRegion(ob.type, ob.geom as CborValue);
            if (regions === 'all' || regions?.includes(region)) remove(id);
          }
          break;
        }
        default:
          action(e, actions); // every other event is compared exactly
      }
    };

    let i = 0;
    const events = scene.events;
    while (i < events.length) {
      const tick = events[i]!.tick;
      const actions: string[] = [];
      while (i < events.length && events[i]!.tick === tick) apply(events[i++]!, actions);
      const state = [...objs.entries()].sort((a, b) => a[0] - b[0]);
      lines.push(`t${tick} ${JSON.stringify(lessonToJson(state))} | ${actions.join(' ; ')}`);
    }
  }
  return lines;
}

/** Index of the first differing timeline line, or -1 when the lessons are equivalent. */
export function firstDifference(a: readonly string[], b: readonly string[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}
