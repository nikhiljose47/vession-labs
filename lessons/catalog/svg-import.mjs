/** Offline, deliberately narrow SVG subset. Never pass SVG markup to the player. */
export function svgToNativePaths(source) {
  if (typeof source !== 'string' || source.length > 1_000_000 || /[&!]|<\?/.test(source)) throw new Error('SVG declarations, entities and oversized input are forbidden');
  const tags = source.match(/<[^>]*>/g) ?? [];
  if (source.replace(/<[^>]*>/g, '').trim()) throw new Error('SVG text is unsupported');
  const stack = [], parts = [];
  const allowed = new Set(['svg', 'g', 'path']);
  for (const tag of tags) {
    const match = /^<\s*(\/)?([A-Za-z]+)([\s\S]*?)\s*(\/)?\s*>$/.exec(tag);
    if (!match || !allowed.has(match[2])) throw new Error('Only svg, untransformed g and path elements are supported');
    const [, closing, name, body, self] = match;
    if (closing) { if (body.trim() || self || stack.pop() !== name) throw new Error('Unbalanced SVG'); continue; }
    if (name === 'svg' ? stack.length !== 0 || parts.length !== 0 : stack.length === 0) throw new Error('Expected one SVG root');
    const attrs = {};
    const residue = body.replace(/\s+([A-Za-z-]+)\s*=\s*(["'])(.*?)\2/g, (_, key, quote, value) => {
      if (key in attrs) throw new Error('Duplicate SVG attribute'); attrs[key] = value; return '';
    });
    if (residue.trim()) throw new Error('Malformed SVG attributes');
    const keys = name === 'svg' ? ['xmlns', 'viewBox', 'width', 'height'] : name === 'path'
      ? ['id', 'd', 'fill', 'stroke', 'stroke-width', 'fill-rule', 'opacity', 'fill-opacity', 'stroke-opacity'] : ['id'];
    if (Object.keys(attrs).some(k => !keys.includes(k))) throw new Error('Unsupported SVG attribute (transforms, URLs and CSS are forbidden)');
    if (attrs.xmlns && attrs.xmlns !== 'http://www.w3.org/2000/svg') throw new Error('Invalid namespace');
    if (name === 'path') {
      if (parts.length >= 256 || typeof attrs.d !== 'string') throw new Error('Missing path or more than 256 paths');
      const tokens = attrs.d.match(/[MLQCZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g) ?? [];
      if (attrs.d.replace(/[MLQCZ]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?|[\s,]/g, '')) throw new Error('Only absolute M L Q C Z paths are supported');
      const commands = [], arity = { M: 2, L: 2, Q: 4, C: 6, Z: 0 }, op = { M: 0, L: 1, Q: 2, C: 3, Z: 4 };
      for (let i = 0; i < tokens.length;) {
        const command = tokens[i++], n = arity[command];
        if (n === undefined || commands.length >= 4096) throw new Error('Explicit bounded path commands required');
        const values = tokens.slice(i, i + n).map(Number); i += n;
        if (values.length !== n || values.some(v => !Number.isFinite(v) || Math.abs(v) > 32768)) throw new Error('Path coordinate outside bounds');
        commands.push([op[command], ...values.map(Math.round)]);
      }
      if (commands[0]?.[0] !== 0) throw new Error('Path must start with M');
      const color = (value, fallback) => { const v = value ?? fallback; if (!/^(?:none|black|white|#[0-9a-fA-F]{6})$/.test(v)) throw new Error('Unsupported color'); return v === 'none' ? null : v; };
      const alpha = value => { const n = Number(value); if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error('Invalid opacity'); return Math.round(n * 1000); };
      const width = Number(attrs['stroke-width'] ?? 1);
      if (!Number.isInteger(width) || width < 1 || width > 1000) throw new Error('Stroke width must be 1..1000');
      const stroke = color(attrs.stroke, 'none');
      const extended = { strokeOpacity: stroke === null ? 0 : alpha(attrs['stroke-opacity'] ?? 1), fillOpacity: alpha(attrs['fill-opacity'] ?? 1) };
      if (attrs['fill-rule'] && !['evenodd', 'nonzero'].includes(attrs['fill-rule'])) throw new Error('Invalid fill rule');
      extended.fillRule = attrs['fill-rule'] === 'evenodd' ? 1 : 0;
      parts.push({ id: `svg-path-${parts.length}`, region: 'illustration', kind: 'path', layer: parts.length,
        geom: [commands], style: { color: stroke ?? 'black', fill: color(attrs.fill, 'black'), width, opacity: alpha(attrs.opacity ?? 1), extended } });
    }
    if (!self) stack.push(name);
    if (stack.length > 16) throw new Error('SVG nesting exceeds 16');
  }
  if (stack.length || !parts.length) throw new Error('Incomplete or empty SVG');
  return parts;
}
