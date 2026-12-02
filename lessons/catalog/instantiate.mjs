// Authoring-time helper. Expands a catalog entry into native `ADD` descriptors in scene
// coordinates: new id prefix, uniform scale, offset. It emits plain schemaVersion 1 data and
// nothing else; the existing validator and compiler are the only checks. Never shipped.
//   import { instantiate } from '../../lessons/catalog/instantiate.mjs';
//   const { parts, ports } = instantiate(entry, { prefix: 'h-', scale: 0.6, ox: 150, oy: 170 });
//   // each part: { id, kind, geom, layer, style, region }; add it with { tick, op: 'ADD', ...part }
const num = (v) => Math.round(v);
const wrapTenths = (t) => ((Math.round(t) % 3600) + 3600) % 3600;

/**
 * Expand a catalog entry. Options: prefix, scale, ox/oy (offset), only (part ids), plus a placement
 * transform applied about `pivot` (entry coordinates, default [0, 0]) BEFORE scale and offset:
 *   flipX  mirror left-right, flipY  mirror top-bottom, rotate  degrees, clockwise on screen.
 * Mirror happens first, then rotation. Rectangles and ellipses keep their size and turn through
 * `style.rotation` about their own centre (tenths of a degree), so a flipped, rotated rect is exact.
 * With none of these options the output is identical to what it was before they existed.
 */
export function instantiate(entry, { prefix = '', scale = 1, ox = 0, oy = 0, only, flipX = false, flipY = false, rotate = 0, pivot = [0, 0] } = {}) {
  const placed = flipX || flipY || rotate !== 0;
  const [px, py] = pivot;
  const turn = rotate * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  // One point through mirror, rotation, then scale and offset (floats; callers round).
  const T = (x, y) => {
    if (placed) {
      if (flipX) x = 2 * px - x;
      if (flipY) y = 2 * py - y;
      if (rotate !== 0) { const dx = x - px, dy = y - py; x = px + dx * cos - dy * sin; y = py + dx * sin + dy * cos; }
    }
    return [x * scale + ox, y * scale + oy];
  };
  const f = { x: (v) => v * scale + ox, y: (v) => v * scale + oy };
  const pairs = (list) => { const out = []; for (let i = 0; i < list.length; i += 2) out.push(...T(list[i], list[i + 1]).map(num)); return out; };
  const flips = (flipX ? 1 : 0) + (flipY ? 1 : 0);
  const spinStyle = (style) => {
    if (!placed) return style;
    const base = typeof style.rotation === 'number' ? style.rotation : 0;
    const next = wrapTenths((flips % 2 === 1 ? -base : base) + rotate * 10);
    return next === 0 ? (({ rotation, ...rest }) => rest)(style) : { ...style, rotation: next };
  };
  const parts = [];
  for (const p of entry.parts) {
    if (only && !only.includes(p.id)) continue;
    let geom = p.geom;
    let style = { ...p.style };
    if (p.kind === 'path') geom = [p.geom[0].map((c) => (c[0] === 4 ? [4] : [c[0], ...pairs(c.slice(1))]))];
    else if (p.kind === 'ellipse') {
      if (placed) { const [cx, cy] = T(p.geom[0], p.geom[1]); geom = [cx, cy, p.geom[2] * scale, p.geom[3] * scale].map(num); style = spinStyle(style); }
      else geom = [f.x(p.geom[0]), f.y(p.geom[1]), p.geom[2] * scale, p.geom[3] * scale].map(num);
    } else if (p.kind === 'circle') geom = [...T(p.geom[0], p.geom[1]), p.geom[2] * scale].map(num);
    else if (p.kind === 'line' || p.kind === 'arrow') geom = [...pairs(p.geom.slice(0, 4)), ...p.geom.slice(4)];
    else if (p.kind === 'diagramText') geom = [...T(p.geom[0], p.geom[1]).map(num), p.geom[2], p.geom[3]]; // text and anchor unchanged
    else if (p.kind === 'rect') {
      if (placed) {
        const [x, y, w, h, r] = p.geom;
        const [cx, cy] = T(x + w / 2, y + h / 2), sw = w * scale, sh = h * scale;
        geom = [cx - sw / 2, cy - sh / 2, sw, sh, r * scale].map(num);
        style = spinStyle(style);
      } else geom = [num(f.x(p.geom[0])), num(f.y(p.geom[1])), num(p.geom[2] * scale), num(p.geom[3] * scale), num(p.geom[4] * scale)];
    }
    if (typeof style.width === 'number') style.width = Math.max(1, num(style.width * Math.max(scale, 0.5)));
    parts.push({ id: prefix + p.id, kind: p.kind, geom, layer: p.layer, style, region: p.region });
  }
  const ports = Object.fromEntries(Object.entries(entry.ports ?? {}).map(([k, v]) => [k, T(v[0], v[1]).map(num)]));
  const anchors = Object.fromEntries(Object.entries(entry.labelAnchors ?? {}).map(([k, v]) => [k, T(v[0], v[1]).map(num)]));
  return { parts, ports, anchors };
}
