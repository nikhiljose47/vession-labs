// Authoring-time helper. Expands a catalog entry into native `ADD` descriptors in scene
// coordinates: new id prefix, uniform scale, offset. It emits plain schemaVersion 1 data and
// nothing else; the existing validator and compiler are the only checks. Never shipped.
//   import { instantiate } from '../../lessons/catalog/instantiate.mjs';
//   const { parts, ports } = instantiate(entry, { prefix: 'h-', scale: 0.6, ox: 150, oy: 170 });
//   // each part: { id, kind, geom, layer, style, region }; add it with { tick, op: 'ADD', ...part }
const num = (v) => Math.round(v);
function mapCmd(cmd, f) {
  const [op, ...r] = cmd;
  if (op === 4) return [4];
  return [op, ...r.map((v, i) => num(i % 2 === 0 ? f.x(v) : f.y(v)))];
}
export function instantiate(entry, { prefix = '', scale = 1, ox = 0, oy = 0, only } = {}) {
  const f = { x: (v) => v * scale + ox, y: (v) => v * scale + oy };
  const parts = [];
  for (const p of entry.parts) {
    if (only && !only.includes(p.id)) continue;
    let geom = p.geom;
    if (p.kind === 'path') geom = [p.geom[0].map((c) => mapCmd(c, f))];
    else if (p.kind === 'ellipse') geom = [f.x(p.geom[0]), f.y(p.geom[1]), p.geom[2] * scale, p.geom[3] * scale].map(num);
    else if (p.kind === 'circle') geom = [f.x(p.geom[0]), f.y(p.geom[1]), p.geom[2] * scale].map(num);
    else if (p.kind === 'line' || p.kind === 'arrow') geom = p.geom.map((v, i) => (i > 3 ? v : num(i % 2 === 0 ? f.x(v) : f.y(v))));
    else if (p.kind === 'diagramText') geom = [num(f.x(p.geom[0])), num(f.y(p.geom[1])), p.geom[2], p.geom[3]]; // text and anchor unchanged
    else if (p.kind === 'rect') geom = [num(f.x(p.geom[0])), num(f.y(p.geom[1])), num(p.geom[2] * scale), num(p.geom[3] * scale), num(p.geom[4] * scale)];
    const style = { ...p.style };
    if (typeof style.width === 'number') style.width = Math.max(1, num(style.width * Math.max(scale, 0.5)));
    parts.push({ id: prefix + p.id, kind: p.kind, geom, layer: p.layer, style, region: p.region });
  }
  const ports = Object.fromEntries(Object.entries(entry.ports ?? {}).map(([k, v]) => [k, [num(f.x(v[0])), num(f.y(v[1]))]]));
  const anchors = Object.fromEntries(Object.entries(entry.labelAnchors ?? {}).map(([k, v]) => [k, [num(f.x(v[0])), num(f.y(v[1]))]]));
  return { parts, ports, anchors };
}
