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
export const ExtendedStyle = { FONT_WEIGHT: 1, FONT_ROLE: 2, ALT_STRING_ID: 3, LINE_CAP: 4,
  STROKE_OPACITY: 5, FILL_OPACITY: 6, FILL_RULE: 7, GRADIENT: 8, GRADIENT_COLOR: 9, GRADIENT_ANGLE: 10,
  CLIP_INSET: 11, MASK_OPACITY: 12,
  /** R02 / ADR 0044: object id of a shape (same parent) that clips this object. Needs capability `vector3`. */
  CLIP_SHAPE: 13,
  /** R03: author-set rotation/scale pivot in the object's parent coordinates; both or neither. Needs `rig1`. */
  PIVOT_X: 14, PIVOT_Y: 15,
  /** Stroke corner join: 0 miter, 1 round, 2 bevel. Needs capability `vector3`; absent means the miter default. */
  LINE_JOIN: 16 } as const;

// A Map, not an object literal: a key such as "toString" must never resolve to a prototype member.
const EXT_RULES: ReadonlyMap<number, (v: number) => boolean> = new Map([
  [ExtendedStyle.FONT_WEIGHT, (v: number) => v === 400 || v === 600 || v === 700],
  [ExtendedStyle.FONT_ROLE, (v: number) => v >= 0 && v <= 3],
  [ExtendedStyle.ALT_STRING_ID, (v: number) => v >= 0],
  [ExtendedStyle.LINE_CAP, (v: number) => v >= 0 && v <= 2],
  [ExtendedStyle.STROKE_OPACITY, (v: number) => v >= 0 && v <= 1000],
  [ExtendedStyle.FILL_OPACITY, (v: number) => v >= 0 && v <= 1000],
  [ExtendedStyle.FILL_RULE, (v: number) => v === 0 || v === 1],
  [ExtendedStyle.GRADIENT, (v: number) => v >= 0 && v <= 2],
  [ExtendedStyle.GRADIENT_COLOR, (v: number) => v >= 0 && v <= 0xffffff],
  [ExtendedStyle.GRADIENT_ANGLE, (v: number) => v >= -3600 && v <= 3600],
  [ExtendedStyle.CLIP_INSET, (v: number) => v >= 0 && v <= 499],
  [ExtendedStyle.MASK_OPACITY, (v: number) => v >= 0 && v <= 1000],
  [ExtendedStyle.CLIP_SHAPE, (v: number) => v >= 1],
  [ExtendedStyle.PIVOT_X, (v: number) => v >= -32768 && v <= 32768],
  [ExtendedStyle.PIVOT_Y, (v: number) => v >= -32768 && v <= 32768],
  [ExtendedStyle.LINE_JOIN, (v: number) => v >= 0 && v <= 2],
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

/**
 * A fully resolved style: every property has a value, so a renderer never guesses.
 * Extended-style keys are flattened into named fields.
 */
export interface ResolvedStyle {
  color: Color;
  fill: Color | null;
  width: number;
  opacity: number;
  rotation: number;
  dash: number[];
  fontSize: [number, number];
  fontWeight: number;
  fontRole: number;
  altStringId: number | null;
  lineCap: number;
  lineJoin?: number;
  strokeOpacity?: number;
  fillOpacity?: number;
  fillRule?: number;
  gradient?: number;
  gradientColor?: number;
  gradientAngle?: number;
  clipInset?: number;
  maskOpacity?: number;
  /** Object id of the clip shape, 0 for none (ADR 0044). */
  clipShape?: number;
  /** Author-set pivot (parent coordinates), null when the type's own pivot applies (R03). */
  pivotX?: number | null;
  pivotY?: number | null;
}

/**
 * Defaults (spec 02 sections 2 and 5): black stroke and text, transparent fill, width 2,
 * opaque, unrotated, solid, body font token, regular weight. The spec names no default for
 * font role or line cap; sans (0) and butt (0) are chosen, matching SVG (ADR 0007).
 */
export const STYLE_DEFAULTS: Readonly<ResolvedStyle> = Object.freeze({
  color: 0,
  fill: null,
  width: 2,
  opacity: 1000,
  rotation: 0,
  dash: [],
  fontSize: [0, 0] as [number, number],
  fontWeight: 400,
  fontRole: 0,
  altStringId: null,
  lineCap: 0,
});

/**
 * Apply a decoded style (from `styleFromWire`) on top of `base`. Absent properties keep the
 * base value; a null property resets to its default. `extended` is one property: when
 * present it replaces all four extended fields, and keys it omits take their defaults
 * (ADR 0007). Never mutates `base`.
 */
export function resolveStyle(base: Readonly<ResolvedStyle>, style: Style): ResolvedStyle {
  const out: ResolvedStyle = { ...base, dash: [...base.dash], fontSize: [...base.fontSize] as [number, number] };
  if (style.color !== undefined) out.color = style.color ?? STYLE_DEFAULTS.color;
  if (style.fill !== undefined) out.fill = style.fill;
  if (style.width !== undefined) out.width = style.width ?? STYLE_DEFAULTS.width;
  if (style.opacity !== undefined) out.opacity = style.opacity ?? STYLE_DEFAULTS.opacity;
  if (style.rotation !== undefined) out.rotation = style.rotation ?? STYLE_DEFAULTS.rotation;
  if (style.dash !== undefined) out.dash = [...(style.dash ?? STYLE_DEFAULTS.dash)];
  if (style.fontSize !== undefined) out.fontSize = [...(style.fontSize ?? STYLE_DEFAULTS.fontSize)] as [number, number];
  if (style.extended !== undefined) {
    const ext = style.extended ?? new Map<number, number>();
    out.fontWeight = ext.get(ExtendedStyle.FONT_WEIGHT) ?? STYLE_DEFAULTS.fontWeight;
    out.fontRole = ext.get(ExtendedStyle.FONT_ROLE) ?? STYLE_DEFAULTS.fontRole;
    out.altStringId = ext.get(ExtendedStyle.ALT_STRING_ID) ?? STYLE_DEFAULTS.altStringId;
    out.lineCap = ext.get(ExtendedStyle.LINE_CAP) ?? STYLE_DEFAULTS.lineCap;
    out.lineJoin = ext.get(ExtendedStyle.LINE_JOIN) ?? 0;
    out.strokeOpacity = ext.get(ExtendedStyle.STROKE_OPACITY) ?? 1000;
    out.fillOpacity = ext.get(ExtendedStyle.FILL_OPACITY) ?? 1000;
    out.fillRule = ext.get(ExtendedStyle.FILL_RULE) ?? 0;
    out.gradient = ext.get(ExtendedStyle.GRADIENT) ?? 0;
    out.gradientColor = ext.get(ExtendedStyle.GRADIENT_COLOR) ?? 0;
    out.gradientAngle = ext.get(ExtendedStyle.GRADIENT_ANGLE) ?? 0;
    out.clipInset = ext.get(ExtendedStyle.CLIP_INSET) ?? 0;
    out.maskOpacity = ext.get(ExtendedStyle.MASK_OPACITY) ?? 1000;
    out.clipShape = ext.get(ExtendedStyle.CLIP_SHAPE) ?? 0;
    out.pivotX = ext.get(ExtendedStyle.PIVOT_X) ?? null;
    out.pivotY = ext.get(ExtendedStyle.PIVOT_Y) ?? null;
  }
  return out;
}
