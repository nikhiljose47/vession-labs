import type { CborValue } from './cbor.js';
import { VessionError } from './errors.js';

/** Fixed palette per major version (spec 02 section 5). */
export const PALETTE = ['000000', 'FFFFFF', '0057B8', 'C62828', '007A42', 'B84D00', '6A1B9A', '007C83'] as const;
export const PALETTE_NAMES = ['black', 'white', 'blue', 'red', 'green', 'orange', 'purple', 'teal'] as const;

export type Color = number | Uint8Array; // palette index 0..7, or 3-byte RGB

export interface Style {
  color?: Color | null;
  fill?: Color | null;
  width?: number | null;
  opacity?: number | null;
  rotation?: number | null;
  dash?: number[] | null;
  fontSize?: [number, number] | null;
  extended?: Map<number, number> | null;
}

export const STYLE_BITS = ['color', 'fill', 'width', 'opacity', 'rotation', 'dash', 'fontSize', 'extended'] as const;

function bad(path: string, msg: string): never {
  throw new VessionError('SCHEMA_INVALID', path, msg);
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** True for a valid wire colour: a palette index 0..7 or exactly three RGB bytes. */
export function isWireColor(c: unknown): c is Color {
  return (typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 7)
    || (c instanceof Uint8Array && c.length === 3);
}

function checkColor(c: CborValue, path: string): Color {
  if (isInt(c)) {
    if (c < 0 || c > 7) bad(path, 'palette index out of range');
    return c;
  }
  if (c instanceof Uint8Array) {
    if (c.length !== 3) bad(path, 'custom colour must be exactly 3 bytes');
    return c;
  }
  return bad(path, 'invalid colour encoding');
}

/** Extended style keys (spec 02 section 5). Key 3 is a string id; its range is checked by the validator. */
export const ExtendedStyle = { FONT_WEIGHT: 1, FONT_ROLE: 2, ALT_STRING_ID: 3, LINE_CAP: 4 } as const;

// A Map, not an object literal: a key such as "toString" must never resolve to a prototype member.
const EXT_RULES: ReadonlyMap<number, (v: number) => boolean> = new Map([
  [ExtendedStyle.FONT_WEIGHT, (v: number) => v === 400 || v === 600 || v === 700],
  [ExtendedStyle.FONT_ROLE, (v: number) => v >= 0 && v <= 3],
  [ExtendedStyle.ALT_STRING_ID, (v: number) => v >= 0],
  [ExtendedStyle.LINE_CAP, (v: number) => v >= 0 && v <= 2],
]);

const extRule = (k: unknown) => (typeof k === 'number' ? EXT_RULES.get(k) : undefined);

/** Convert a Style to (flags, styleValues). Null is permitted only when allowNull (PATCH). */
export function styleToWire(style: Style, allowNull: boolean): { flags: number; values: CborValue[] } {
  let flags = 0;
  const values: CborValue[] = [];
  STYLE_BITS.forEach((key, bit) => {
    const v = style[key];
    if (v === undefined) return;
    const path = `/style/${key}`;
    if (v === null) {
      if (!allowNull && key !== 'fill') bad(path, 'null only allowed in PATCH_STYLE (or fill)');
      flags |= 1 << bit;
      values.push(null);
      return;
    }
    flags |= 1 << bit;
    switch (key) {
      case 'color': case 'fill': values.push(checkColor(v as Color, path)); break;
      case 'width': if (!isInt(v) || v <= 0) bad(path, 'width must be positive integer'); values.push(v); break;
      case 'opacity': if (!isInt(v) || v < 0 || v > 1000) bad(path, 'opacity 0..1000'); values.push(v); break;
      case 'rotation': if (!isInt(v)) bad(path, 'rotation must be integer tenths'); values.push(v); break;
      case 'dash': {
        const d = v as number[];
        if (!Array.isArray(d) || d.some((x) => !isInt(x) || x <= 0)) bad(path, 'dash lengths must be positive integers');
        values.push(d);
        break;
      }
      case 'fontSize': {
        const [kind, val] = v as [number, number];
        if (kind === 0 ? !(isInt(val) && val >= 0 && val <= 7) : !(kind === 1 && isInt(val) && val > 0)) {
          bad(path, 'invalid fontSize');
        }
        values.push([kind, val]);
        break;
      }
      case 'extended': {
        const m = new Map<number, CborValue>();
        for (const [k, x] of (v as Map<number, number>).entries()) {
          const rule = extRule(k);
          if (!rule || !isInt(x) || !rule(x)) bad(path, `invalid extended style key/value ${k}`);
          m.set(k, x);
        }
        values.push(m);
        break;
      }
    }
  });
  return { flags, values };
}

/** Parse (flags, styleValues) back into a Style, enforcing popcount and ranges. */
export function styleFromWire(flags: number, values: CborValue[], allowNull: boolean): Style {
  if (!Number.isInteger(flags) || flags < 0 || flags > 0xff) bad('', 'invalid style flags');
  let pop = 0;
  for (let i = 0; i < 8; i++) if (flags & (1 << i)) pop++;
  if (pop !== values.length) bad('/styleValues', 'style value count does not match flags');
  const style: Style = {};
  let idx = 0;
  STYLE_BITS.forEach((key, bit) => {
    if (!(flags & (1 << bit))) return;
    const v = values[idx++]!;
    const path = `/style/${key}`;
    if (v === null) {
      if (!allowNull && key !== 'fill') bad(path, 'null not allowed here');
      (style as Record<string, unknown>)[key] = null;
      return;
    }
    switch (key) {
      case 'color': case 'fill': style[key] = checkColor(v, path); break;
      case 'width': if (!isInt(v) || v <= 0) bad(path, 'width must be positive'); style.width = v; break;
      case 'opacity': if (!isInt(v) || v < 0 || v > 1000) bad(path, 'opacity 0..1000'); style.opacity = v; break;
      case 'rotation': if (!isInt(v)) bad(path, 'rotation must be integer'); style.rotation = v; break;
      case 'dash':
        if (!Array.isArray(v) || v.some((x) => !isInt(x) || x <= 0)) bad(path, 'invalid dash');
        style.dash = v as number[];
        break;
      case 'fontSize': {
        if (!Array.isArray(v) || v.length !== 2 || !isInt(v[0]) || !isInt(v[1])) bad(path, 'invalid fontSize');
        const [kind, val] = v as [number, number];
        if (kind === 0 ? !(val >= 0 && val <= 7) : !(kind === 1 && val > 0)) bad(path, 'invalid fontSize');
        style.fontSize = [kind, val];
        break;
      }
      case 'extended': {
        if (!(v instanceof Map)) bad(path, 'extended must be a map');
        const m = new Map<number, number>();
        for (const [k, x] of v.entries()) {
          const rule = extRule(k);
          if (!rule || !isInt(x) || !rule(x)) bad(path, `invalid extended style key/value ${String(k)}`);
          m.set(k as number, x);
        }
        style.extended = m;
        break;
      }
    }
  });
  return style;
}
