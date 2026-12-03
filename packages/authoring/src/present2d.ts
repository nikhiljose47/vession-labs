/**
 * Presentation helpers for 2D text around animations (owner direction, 2026-12-03). They lower to ordinary
 * schemaVersion 1 events (ADD rect/diagramText, REVEAL, SET_VISIBLE, CAMERA_MOVE) and encode four layout rules:
 *
 *  1. No caption strip at the bottom: explanatory text sits at the top or in a side column, and is large.
 *  2. One kind of text on screen at a time: part labels, or a panel/screen of explanation, never both together.
 *  3. Theory after an animation goes on its own plain screen, revealed line by line from the top, with a short title
 *     screen ("Next: ...") before going back to the animation.
 *  4. Or the animation slows to a stop, the camera pans so the object fills the left half, and the right half shows a
 *     contrasting panel whose lines appear one by one (a worked step or a small problem), before the animation resumes.
 *
 * The helpers check the layout (wrapping, line budget) and throw rather than let text run off the board.
 */

import { wrapText } from './draw2d.js';
import type { Recipe3dEvent, Vec3m } from './recipes3d.js';

const um = (m: number): number => Math.round(m * 1_000_000);

/** Text sizes for a 1280 x 720 board; larger than diagram text, so it reads on a phone. */
export const PRESENT_TEXT = { title: 52, subtitle: 32, heading: 42, line: 34, small: 24 } as const;

export interface PresentScene { id: string; title: string; durationTicks: number; view: [number, number]; events: Recipe3dEvent[] }

type Colour = 'black' | 'white' | 'blue' | 'red' | 'green' | 'orange' | 'purple' | 'teal';

function bounded(name: string, v: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new RangeError(`${name} must be ${lo}..${hi}, got ${String(v)}`);
  return v;
}

const text = (id: string, tick: number, x: number, y: number, words: string, size: number, align: 0 | 1 | 2, colour: Colour = 'black'): Recipe3dEvent =>
  ({ tick, op: 'ADD', id, kind: 'diagramText', layer: 6, geom: [Math.round(x), Math.round(y), words, align], style: { fontSize: [1, size], color: colour } });
const reveal = (id: string, tick: number, duration: number): Recipe3dEvent => ({ tick, op: 'REVEAL', id, mode: 2, duration });

/**
 * A short title screen between parts, like a presentation slide: "Next: the gear stage". Plain white, centred,
 * revealed; about 2.5 s by default.
 */
export function titleScene(id: string, title: string, subtitle = '', o: { durationTicks?: number; view?: [number, number] } = {}): PresentScene {
  const view = o.view ?? [1280, 720];
  const d = Math.round(bounded('durationTicks', o.durationTicks ?? 25, 10, 100));
  const width = view[0] - 160;
  const lines = wrapText(title, PRESENT_TEXT.title, width, 2);
  const top = view[1] / 2 - (lines.length * PRESENT_TEXT.title * 1.25) / 2 - (subtitle ? 24 : 0) + PRESENT_TEXT.title * 0.8;
  const events: Recipe3dEvent[] = [];
  lines.forEach((line, i) => events.push(text(`${id}-t${i}`, 0, view[0] / 2, top + i * PRESENT_TEXT.title * 1.25, line, PRESENT_TEXT.title, 1), reveal(`${id}-t${i}`, 0, 6)));
  if (subtitle) {
    const y = top + lines.length * PRESENT_TEXT.title * 1.25 + 20;
    events.push(text(`${id}-s`, 5, view[0] / 2, y, wrapText(subtitle, PRESENT_TEXT.subtitle, width, 1)[0]!, PRESENT_TEXT.subtitle, 1, 'blue'), reveal(`${id}-s`, 5, 6));
  }
  return { id, title, durationTicks: d, view, events };
}

export interface TheoryLine {
  text: string;
  /** Smaller grey-free note (for assumptions); default false. */
  small?: boolean;
  /** Extra ticks to wait before this line (a pause before an answer). */
  pause?: number;
  colour?: Colour;
}

/**
 * A plain screen of theory: a heading at the top, then lines revealed one after another, top to bottom. The scene lasts
 * until every line has shown and been held for `holdTicks`.
 */
export function theoryScene(id: string, heading: string, lines: readonly (string | TheoryLine)[], o: { lineGap?: number; holdTicks?: number; view?: [number, number] } = {}): PresentScene {
  const view = o.view ?? [1280, 720];
  const gap = Math.round(bounded('lineGap', o.lineGap ?? 14, 4, 60));
  const left = 80, width = view[0] - 2 * left;
  const events: Recipe3dEvent[] = [text(`${id}-h`, 0, left, 96, heading, PRESENT_TEXT.heading + 6, 0), reveal(`${id}-h`, 0, 6)];
  let y = 96 + 72, tick = 8, n = 0;
  for (const item of lines) {
    const line: TheoryLine = typeof item === 'string' ? { text: item } : item;
    const size = line.small ? PRESENT_TEXT.small : PRESENT_TEXT.line;
    tick += line.pause ?? 0;
    for (const row of wrapText(line.text, size, width, 3)) {
      const rid = `${id}-l${++n}`;
      events.push(text(rid, tick, left, y, row, size, 0, line.colour ?? 'black'), reveal(rid, tick, 6));
      y += size * 1.45;
      if (y > view[1] - 30) throw new RangeError(`theoryScene "${id}": the lines do not fit on one screen; split them over two`);
    }
    y += size * 0.45;
    tick += gap;
  }
  return { id, title: heading, durationTicks: tick + Math.round(bounded('holdTicks', o.holdTicks ?? 30, 0, 300)), view, events };
}

export interface SidePanel { events: Recipe3dEvent[]; /** Tick after the last line appears. */ endTick: number }

/**
 * A contrasting text column over one half of the board (default: the right half, white text on blue). Lines appear one by
 * one; `hideTick` removes the panel again so the animation can take the whole board back.
 */
export function sidePanel(id: string, tick: number, heading: string, lines: readonly (string | TheoryLine)[], o: {
  /** `top` (C02) is for portrait boards: the panel takes the top part and the picture the rest, never the bottom. */
  side?: 'left' | 'right' | 'top'; fill?: Colour; colour?: Colour; lineGap?: number; hideTick?: number; view?: [number, number];
  /** Share of the board's height a `top` panel takes (0.3..0.6, default 0.5). */
  ratio?: number;
  /**
   * How far the panel reaches past the board's outer edges, in board units (default 120). A wide or tall screen shows
   * strips beside a letterboxed board; a larger bleed lets the panel fill its whole side of the screen there too.
   */
  bleed?: number;
} = {}): SidePanel {
  const view = o.view ?? [1280, 720];
  const top = o.side === 'top';
  const half = view[0] / 2, x0 = top || o.side === 'left' ? 0 : half;
  const panelH = top ? Math.round(view[1] * bounded('ratio', o.ratio ?? 0.5, 0.3, 0.6)) : view[1];
  const pad = 44, width = (top ? view[0] : half) - 2 * pad;
  const ink = o.colour ?? 'white';
  const gap = Math.round(bounded('lineGap', o.lineGap ?? 16, 4, 80));
  const b = Math.round(bounded('bleed', o.bleed ?? 120, 0, 4000)), bv = b === 120 ? 60 : b;
  const geom = top ? [-b, -bv, view[0] + 2 * b, panelH + bv, 0] : o.side !== 'left' ? [x0, -bv, half + b, view[1] + 2 * bv, 0] : [-b, -bv, half + b, view[1] + 2 * bv, 0];
  const events: Recipe3dEvent[] = [
    { tick, op: 'ADD', id: `${id}-bg`, kind: 'rect', geom, layer: 5, style: { fill: o.fill ?? 'blue', color: o.fill ?? 'blue', width: 1 } },
    { tick, op: 'REVEAL', id: `${id}-bg`, mode: 1, duration: 4 },
  ];
  const ids = [`${id}-bg`];
  const headRows = wrapText(heading, PRESENT_TEXT.heading, width, 2);
  let y = 84, at = tick + 4, n = 0;
  for (const row of headRows) {
    const rid = `${id}-h${++n}`;
    events.push(text(rid, at, x0 + pad, y, row, PRESENT_TEXT.heading, 0, ink), reveal(rid, at, 5));
    ids.push(rid);
    y += PRESENT_TEXT.heading * 1.3;
  }
  y += 22; at += 8;
  for (const item of lines) {
    const line: TheoryLine = typeof item === 'string' ? { text: item } : item;
    const size = line.small ? PRESENT_TEXT.small : PRESENT_TEXT.line;
    at += line.pause ?? 0;
    for (const row of wrapText(line.text, size, width, 4)) {
      const rid = `${id}-l${++n}`;
      events.push(text(rid, at, x0 + pad, y, row, size, 0, line.colour ?? ink), reveal(rid, at, 6));
      ids.push(rid);
      y += size * 1.42;
      if (y > panelH - 24) throw new RangeError(`sidePanel "${id}": the lines do not fit in the column; use fewer or shorter lines`);
    }
    y += size * 0.4;
    at += gap;
  }
  if (o.hideTick !== undefined) {
    if (o.hideTick < at) throw new RangeError(`sidePanel "${id}": hideTick ${o.hideTick} is before the last line appears (${at})`);
    for (const rid of ids) events.push({ tick: o.hideTick, op: 'SET_VISIBLE', id: rid, visible: false });
  }
  return { events, endTick: at };
}

/**
 * Pan a perspective camera sideways (no turn) so whatever it was centred on sits in the middle of the left (or right)
 * half of the board, leaving the other half for a `sidePanel`. Returns a CAMERA_MOVE track.
 */
export function splitViewMove(tick: number, duration: number, eye: Vec3m, target: Vec3m, fovDeg: number, o: { side?: 'left' | 'right' | 'centre'; aspect?: number; zoom?: number } = {}): Recipe3dEvent {
  const aspect = o.aspect ?? 16 / 9;
  const zoom = bounded('zoom', o.zoom ?? 1, 0.3, 2);
  const view = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const dist = Math.hypot(view[0]!, view[1]!, view[2]!);
  const f = view.map((v) => v / dist);
  // Camera right = forward x world up.
  let right = [-f[2]!, 0, f[0]!];
  const rl = Math.hypot(right[0]!, right[2]!) || 1;
  right = right.map((v) => v / rl);
  // Move the object in closer (zoom), then pan by a quarter of the visible width at the object's distance ('centre' only
  // moves back to a full-board framing, ending the split).
  const d = dist * zoom;
  const halfWidth = d * Math.tan(((fovDeg * Math.PI) / 180) / 2) * aspect;
  const shift = o.side === 'centre' ? 0 : (o.side === 'right' ? -1 : 1) * halfWidth * 0.5;
  const newEye = target.map((t, i) => t - f[i]! * d + right[i]! * shift) as unknown as Vec3m;
  const newTarget = target.map((t, i) => t + right[i]! * shift) as unknown as Vec3m;
  return { tick, op: 'SPATIAL_TRACK', id: null, track: 'CAMERA_MOVE', duration, params: [...newEye.map(um), ...newTarget.map(um), Math.round(fovDeg * 10)] };
}

/** Speed stages that step a driver down to rest (or up from it) in `steps` even steps over `ticks`: a visible slow-down. */
export function easeStages(fromTick: number, ticks: number, fromRpm: number, toRpm: number, steps = 5): { fromTick: number; toTick: number; rpm: number }[] {
  const n = Math.round(bounded('steps', steps, 1, 12));
  const each = Math.max(1, Math.round(ticks / n));
  const out: { fromTick: number; toTick: number; rpm: number }[] = [];
  for (let i = 0; i < n; i++) {
    const rpm = fromRpm + ((toRpm - fromRpm) * (i + (toRpm === 0 ? 0 : 1))) / n;
    if (rpm !== 0) out.push({ fromTick: fromTick + i * each, toTick: fromTick + (i + 1) * each, rpm: Math.round(rpm * 1000) / 1000 });
  }
  return out;
}

/* ------------------------------------------------------------------ source check */

export interface PresentationIssue { scene: string; tick: number; kind: 'bottomText' | 'mixedText'; message: string }

type SourceEvent = Record<string, unknown> & { tick?: number; op?: string };

/**
 * C01 checks on a schemaVersion 1 source, for instructional content. It reports, by scene and tick: explanatory text or a
 * card along the bottom of the board, and 3D part labels on screen while 2D explanation text is also visible. It reads
 * declared visibility intervals only (ADD .. DELETE, SET_VISIBLE, CLEAR, label windows); it does not detect arbitrary
 * visual overlap, and 2D diagram labels cannot be told apart from explanation text, so 2D-only lessons are checked for
 * bottom text alone.
 */
export function presentationIssues(source: unknown, o: { bottomFraction?: number } = {}): PresentationIssue[] {
  const issues: PresentationIssue[] = [];
  const scenes = (source as { scenes?: unknown })?.scenes;
  if (!Array.isArray(scenes)) return issues;
  const bottom = o.bottomFraction ?? 0.75;
  for (const raw of scenes.slice(0, 200)) {
    const scene = raw as { id?: unknown; durationTicks?: unknown; view?: unknown; events?: unknown };
    const id = String(scene.id ?? '?');
    const end = typeof scene.durationTicks === 'number' ? scene.durationTicks : 0;
    const view = Array.isArray(scene.view) && typeof scene.view[1] === 'number' ? (scene.view as number[]) : [1280, 720];
    const events = (Array.isArray(scene.events) ? scene.events : []).slice(0, 20_000) as SourceEvent[];
    const tickOf = (e: SourceEvent): number => (typeof e.tick === 'number' ? e.tick : 0);
    // Visibility windows of 2D text, from declared events only.
    const shown = new Map<string, { from: number; to: number; words: string }[]>();
    const open = new Map<string, number>();
    const words = new Map<string, string>();
    const close = (key: string, t: number): void => {
      const from = open.get(key);
      if (from === undefined) return;
      (shown.get(key) ?? shown.set(key, []).get(key)!).push({ from, to: t, words: words.get(key) ?? '' });
      open.delete(key);
    };
    const sorted = [...events].sort((a, b) => tickOf(a) - tickOf(b));
    for (const e of sorted) {
      const t = tickOf(e), key = String(e['id'] ?? '');
      if (e.op === 'ADD') {
        const geom = Array.isArray(e['geom']) ? (e['geom'] as unknown[]) : [];
        if (e['kind'] === 'diagramText' || e['kind'] === 'reflowText' || e['kind'] === 'text') {
          const y = typeof geom[1] === 'number' ? geom[1] : 0, text = String(geom[2] ?? '');
          if (y > view[1]! * bottom && text.length > 24) issues.push({ scene: id, tick: t, kind: 'bottomText', message: `scene "${id}" tick ${t}: text "${text.slice(0, 40)}" sits at the bottom of the board; move it to the top, a side column or a THEORY scene` });
          words.set(key, text);
          open.set(key, t);
        } else if (e['kind'] === 'rect') {
          const [, y, w] = geom as number[];
          if (typeof y === 'number' && typeof w === 'number' && y > view[1]! * (bottom - 0.05) && w > view[0]! * 0.5) issues.push({ scene: id, tick: t, kind: 'bottomText', message: `scene "${id}" tick ${t}: a wide card "${key}" along the bottom of the board; use the top, a side column or a THEORY scene` });
        }
      } else if (e.op === 'DELETE' || (e.op === 'SET_VISIBLE' && e['visible'] === false)) close(key, t);
      else if (e.op === 'SET_VISIBLE' && e['visible'] === true && words.has(key) && !open.has(key)) open.set(key, t);
      else if (e.op === 'CLEAR') for (const k of [...open.keys()]) close(k, t);
    }
    for (const k of [...open.keys()]) close(k, end);
    const labels = sorted.filter((e) => e.op === 'SPATIAL_LABEL').map((e) => ({ from: tickOf(e), to: tickOf(e) + (typeof e['duration'] === 'number' ? e['duration'] : 0), text: String(e['text'] ?? '') }));
    let reported = 0;
    for (const l of labels) {
      for (const [k, windows] of shown) {
        const hit = windows.find((w) => w.from < l.to && l.from < w.to);
        if (hit && reported < 5) {
          reported++;
          issues.push({ scene: id, tick: Math.max(hit.from, l.from), kind: 'mixedText', message: `scene "${id}" ticks ${Math.max(hit.from, l.from)}-${Math.min(hit.to, l.to)}: part label "${l.text.slice(0, 30)}" is shown together with explanation text "${k}"; show one text purpose at a time` });
          break;
        }
      }
    }
  }
  return issues;
}
