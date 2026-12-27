// Teacher Studio, Layout (experimental): move and resize things on a lesson's board. Pure functions over the ordinary lesson source: a move changes whole-number
// geometry and nothing else, so the result goes through the same preparation, checks, compiler and revision step as an edit of the words.
import { boundsOf, markGeom } from '../site/teacher.mjs';

export const MOVE_LIMITS = Object.freeze({ min: 25, max: 400, moves: 300 });
const KIND = { diagramText: 'Text', numericLabel: 'Number', circle: 'Circle', ellipse: 'Ellipse', rect: 'Box', line: 'Line', arrow: 'Arrow', path: 'Drawing', polygon: 'Shape', arc: 'Arc', graph: 'Graph', image: 'Picture', group: 'Group', primitive3d: '3D solid' };
const FREE = new Set(['ADD', 'SET_GEOM', 'PATCH_STYLE', 'SET_VISIBLE', 'DELETE', 'SET_LAYER', 'ANIMATE', 'REVEAL', 'MORPH', 'FOCUS', 'HIGHLIGHT', 'SET_TEXT', 'EXPLAIN', 'CAMERA_FOLLOW', 'INTERACT']);
const fontOf = (style) => { const f = style?.fontSize; return f === undefined || f === null ? 24 : Array.isArray(f) && f[0] === 1 ? f[1] : null; };
const isWhole = (g) => g[0] === 0 && g[1] === 0 && g[2] === g[5] && g[3] === g[6]; // a group that keeps the board's own coordinates

/** Why an object must stay where it is, or null. Moving these would break what the lesson checks or computes. */
function pinned(lesson, scene, add, adds) {
  if (!KIND[add.kind]) return 'its place is chosen by the page layout';
  for (const e of scene.events) {
    if (e.id === add.id && !FREE.has(e.op)) return 'it follows something else';
    if (e.op === 'INTERACT' && (e.object === add.id || e.target === add.id) && e.bounds?.length) return 'students move it within fixed limits';
  }
  if ((lesson.simulations ?? []).some((s) => JSON.stringify(s).includes(`"${add.id}"`))) return 'a simulation draws it';
  for (let p = add.parent, n = 0; p && n < 20; p = adds.get(p)?.parent, n++) if (!adds.has(p) || !isWhole(adds.get(p).geom)) return 'it is part of a group; move the group';
  return null;
}
const addsOf = (scene) => new Map(scene.events.filter((e) => e.op === 'ADD' && typeof e.id === 'string').map((e) => [e.id, e]));
const own = (id) => !id.startsWith('vc-'); // vc- objects are the tutor, banner and cards that Vession draws itself

/** The objects of each teaching scene that a person may move, and those that are held with the reason. */
export function layoutOf(lesson) {
  return lesson.scenes.filter((s) => own(s.id)).map((scene) => {
    const adds = addsOf(scene), objects = [...adds.values()].filter((a) => own(a.id)).map((a) => {
      const words = a.kind === 'diagramText' ? String(a.geom[2]).trim().slice(0, 60) : '', why = pinned(lesson, scene, a, adds);
      return { id: a.id, kind: KIND[a.kind] ?? 'Text', label: words || a.id.replace(/[-_]+/g, ' '), fixed: why, size: a.kind !== 'diagramText' && a.kind !== 'numericLabel' ? true : fontOf(a.style) !== null };
    });
    return { id: scene.id, title: scene.title ?? '', view: scene.view, objects };
  });
}

/** One geometry, moved by dx, dy and scaled by k about c. Text keeps its anchor point; its letters are scaled through the style. */
function shift(kind, g, { dx, dy, k, c }) {
  const X = (v) => Math.round(c[0] + (v - c[0]) * k + dx), Y = (v) => Math.round(c[1] + (v - c[1]) * k + dy), S = (v) => (v === 0 ? 0 : Math.max(1, Math.round(v * k))), rest = (n) => g.slice(n);
  const box = (x, y, w, h) => { const W = S(w), H = S(h); return [Math.round(c[0] + (x + w / 2 - c[0]) * k + dx - W / 2), Math.round(c[1] + (y + h / 2 - c[1]) * k + dy - H / 2), W, H]; };
  switch (kind) {
    case 'diagramText': case 'numericLabel': return [Math.round(g[0] + dx), Math.round(g[1] + dy), ...rest(2)];
    case 'circle': case 'arc': return [X(g[0]), Y(g[1]), S(g[2]), ...rest(3)];
    case 'ellipse': return [X(g[0]), Y(g[1]), S(g[2]), S(g[3])];
    case 'line': return [X(g[0]), Y(g[1]), X(g[2]), Y(g[3])];
    case 'arrow': return [X(g[0]), Y(g[1]), X(g[2]), Y(g[3]), S(g[4])];
    case 'rect': return [...box(...g), S(g[4])];
    case 'group': case 'graph': case 'primitive3d': return [...box(...g), ...rest(4)];
    case 'image': return [g[0], ...box(...g.slice(1)), ...rest(5)];
    case 'polygon': return [g[0].map(([x, y]) => [X(x), Y(y)]), ...rest(1)];
    case 'path': return [g[0].map((p) => (p[0] === 4 ? p : p[0] === 5 ? [5, S(p[1]), S(p[2]), p[3], p[4], p[5], X(p[6]), Y(p[7])] : [p[0], ...p.slice(1).map((v, i) => (i % 2 ? Y(v) : X(v)))])), ...rest(1)];
    default: return g;
  }
}
/** The middle of a geometry; for a text, its anchor point. */
export function middleOf(kind, g) {
  const mid = (pts) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; };
  if (['rect', 'group', 'graph', 'primitive3d'].includes(kind)) return [g[0] + g[2] / 2, g[1] + g[3] / 2];
  if (kind === 'image') return [g[1] + g[3] / 2, g[2] + g[4] / 2];
  if (kind === 'line' || kind === 'arrow') return mid([[g[0], g[1]], [g[2], g[3]]]);
  if (kind === 'polygon') return mid(g[0]);
  if (kind === 'path') return mid(g[0].filter((p) => p[0] !== 4).flatMap((p) => { const v = p[0] === 5 ? p.slice(6) : p.slice(1), out = []; for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]); return out; }));
  return [g[0], g[1]];
}

/** Apply moves [{ scene, id, dx, dy, scale }] to a copy. `scale` is a percentage. Everything the browser sends is checked here. */
export function moveObjects(lesson, moves, no) {
  if (!Array.isArray(moves) || !moves.length) no('Nothing was moved.'); if (moves.length > MOVE_LIMITS.moves) no('Too many changes at once.');
  const next = JSON.parse(JSON.stringify(lesson)), info = new Map(layoutOf(lesson).map((s) => [s.id, s]));
  for (const m of moves) {
    const where = info.get(m?.scene), o = where?.objects.find((x) => x.id === m.id) ?? no('That object is not on this board.'), scene = next.scenes.find((s) => s.id === m.scene), [w, h] = where.view;
    const dx = Number(m.dx ?? 0), dy = Number(m.dy ?? 0), scale = Number(m.scale ?? 100);
    if (o.fixed) no(`“${o.label}” cannot be moved: ${o.fixed}.`);
    if (![dx, dy, scale].every(Number.isInteger) || Math.abs(dx) > w || Math.abs(dy) > h) no(`“${o.label}”: the move is not a whole number within the board.`);
    if (scale < MOVE_LIMITS.min || scale > MOVE_LIMITS.max) no(`“${o.label}”: choose a size from ${MOVE_LIMITS.min}% to ${MOVE_LIMITS.max}%.`); if (scale !== 100 && !o.size) no(`“${o.label}”: its size follows the page and cannot be changed.`);
    const add = scene.events.find((e) => e.op === 'ADD' && e.id === m.id), before = boundsOf(add), c = middleOf(add.kind, add.geom), at = [c[0] + dx, c[1] + dy];
    if (at[0] < 0 || at[1] < 0 || at[0] > w || at[1] > h) no(`“${o.label}” would leave the picture.`);
    const move = { dx, dy, k: scale / 100, c }, words = add.kind === 'diagramText' || add.kind === 'numericLabel';
    for (const e of scene.events) {
      if (e.id !== m.id) continue;
      if (e.geom) e.geom = shift(add.kind, e.geom, move);
      if (words && scale !== 100 && (e.op === 'ADD' || (e.op === 'PATCH_STYLE' && Array.isArray(e.style?.fontSize)))) { const f = fontOf(e.style); if (f !== null) e.style = { ...e.style, fontSize: [1, Math.max(8, Math.round(f * scale / 100))] }; }
    }
    // A finished lesson already holds the focus markers Vession drew behind this object; they go with it. (A lesson with its reply gets new ones.)
    const after = boundsOf(add); if (before && after) { const old = JSON.stringify(markGeom(before)); for (const e of scene.events) if (String(e.id ?? '').startsWith('vc-mark') && JSON.stringify(e.geom) === old) e.geom = markGeom(after); }
  }
  return next;
}
