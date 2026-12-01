// Offline SVG -> catalog converter (authoring time only; nothing here ships).
// Security design and the exact supported subset: docs/decisions/0042-offline-svg-converter-security.md
//
// It emits ONLY existing schemaVersion 1 catalog parts ({id, region, kind, geom, layer, style}),
// the same descriptors `instantiate.mjs` expands. No new opcode, no second dialect, no parser
// dependency, no DOM. An input SVG is untrusted data: every element, attribute, value and number is
// checked against a whitelist and a numeric limit, and anything not understood is REFUSED with no
// partial output.
//
//   import { convertSvg, svgToEntry, SvgRefusal } from './svg-to-catalog.mjs';
//   node lessons/catalog/svg-to-catalog.mjs drawing.svg --key my-figure --domain physics --out lessons/catalog/my-figure/entry.json
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

/** Thrown for every refusal. `where` names the element/attribute when known. */
export class SvgRefusal extends Error {
  constructor(message, where) {
    super(where ? `${message} (${where})` : message);
    this.name = 'SvgRefusal';
    this.where = where ?? null;
  }
}
const refuse = (message, where) => {
  throw new SvgRefusal(message, where);
};

// ---------------------------------------------------------------- limits (ADR 0042 §5)
export const LIMITS = Object.freeze({
  bytes: 1_000_000,
  elements: 2000,
  depth: 16,
  attrsPerElement: 32,
  attrValueLength: 20_000,
  pathCommands: 4096,
  totalCommands: 40_000,
  parts: 512,
  points: 4096,
  coordinate: 32_768,
  strokeWidth: 1000,
  transformFunctions: 16,
  dashEntries: 8,
  numberLength: 40,
  exponent: 38,
});

// ---------------------------------------------------------------- element and attribute allowlists (§2, §3)
const PRESENTATION = ['fill', 'stroke', 'stroke-width', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'stroke-dasharray', 'stroke-linecap'];
const ELEMENTS = {
  svg: ['xmlns', 'viewBox', 'width', 'height', 'version', 'id'],
  g: ['id', 'transform'],
  path: ['id', 'transform', 'd'],
  rect: ['id', 'transform', 'x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['id', 'transform', 'cx', 'cy', 'r'],
  ellipse: ['id', 'transform', 'cx', 'cy', 'rx', 'ry'],
  line: ['id', 'transform', 'x1', 'y1', 'x2', 'y2'],
  polyline: ['id', 'transform', 'points'],
  polygon: ['id', 'transform', 'points'],
};
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const CONTAINERS = new Set(['svg', 'g']);
/** Attributes refused by name, so the message says why rather than "unknown attribute". */
const NAMED_ATTR_REFUSALS = [
  [/^style$/i, 'inline CSS is refused: there is no CSS in this converter, only the presentation-attribute allowlist'],
  [/^class$/i, 'CSS classes are refused: there is no stylesheet to resolve them against'],
  [/^on/i, 'event handler attributes are refused'],
  [/^(xlink:)?href$/i, 'URL references are refused'],
  [/^xlink:/i, 'xlink attributes are refused'],
  [/^xml:/i, 'xml:* attributes are refused'],
  [/^xmlns:/i, 'namespace prefixes are refused: use one unprefixed SVG namespace'],
  [/^data-/i, 'data-* attributes are refused'],
  [/^(filter|clip-path|mask|marker-start|marker-mid|marker-end)$/i, 'paint servers, clips, masks and markers have no equivalent in the authoring format'],
  [/^font-/i, 'fonts are refused: text is authored, not imported'],
  [/^(transform-origin|pathLength|preserveAspectRatio|requiredFeatures|systemLanguage)$/i, 'unsupported SVG attribute'],
];
const NAMED_ELEMENT_REFUSALS = {
  script: 'executable content', foreignObject: 'embedded HTML', style: 'CSS', image: 'embedded images',
  use: 'instancing', defs: 'instancing', symbol: 'instancing', text: 'imported text', tspan: 'imported text',
  marker: 'markers', pattern: 'paint servers', linearGradient: 'paint servers', radialGradient: 'paint servers',
  filter: 'filters', clipPath: 'clip paths', mask: 'masks', animate: 'animation', animateTransform: 'animation',
  set: 'animation', switch: 'conditional rendering', a: 'links', title: 'imported text', desc: 'imported text',
};

const PALETTE = { black: '#000000', white: '#FFFFFF', blue: '#0057B8', red: '#C62828', green: '#007A42', orange: '#B84D00', purple: '#6A1B9A', teal: '#007C83' };
const INITIAL_STYLE = Object.freeze({
  fill: 'black', stroke: 'none', 'stroke-width': 1, opacity: 1, 'fill-opacity': 1, 'stroke-opacity': 1,
  'fill-rule': 'nonzero', 'stroke-dasharray': 'none', 'stroke-linecap': 'butt',
});

// ---------------------------------------------------------------- numbers (§5)
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
function toNumber(text, where) {
  const s = String(text).trim();
  if (s.length > LIMITS.numberLength || !NUMBER.test(s)) refuse(`not a plain number: ${JSON.stringify(s.slice(0, 32))}`, where);
  const exponent = /[eE]([-+]?\d+)/.exec(s);
  if (exponent && Math.abs(Number(exponent[1])) > LIMITS.exponent) refuse('number exponent out of range', where);
  const value = Number(s);
  if (!Number.isFinite(value)) refuse('number is not finite', where);
  return value;
}
function coordinate(value, where) {
  if (!Number.isFinite(value) || Math.abs(value) > LIMITS.coordinate) refuse(`coordinate outside +-${LIMITS.coordinate}`, where);
  return Math.round(value);
}

// ---------------------------------------------------------------- matrices (§7)
const IDENTITY = [1, 0, 0, 1, 0, 0]; // x' = a*x + c*y + e ; y' = b*x + d*y + f
const compose = (p, c) => [
  p[0] * c[0] + p[2] * c[1], p[1] * c[0] + p[3] * c[1],
  p[0] * c[2] + p[2] * c[3], p[1] * c[2] + p[3] * c[3],
  p[0] * c[4] + p[2] * c[5] + p[4], p[1] * c[4] + p[3] * c[5] + p[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const determinant = (m) => m[0] * m[3] - m[1] * m[2];
/** Singular values of the linear part: the two scale factors of the map. */
function scaleFactors(m) {
  const [a, b, c, d] = m;
  const j = a * a + b * b, k = c * c + d * d, l = a * c + b * d;
  const mid = (j + k) / 2, half = Math.sqrt(Math.max(0, ((j - k) / 2) ** 2 + l * l));
  return [Math.sqrt(Math.max(0, mid + half)), Math.sqrt(Math.max(0, mid - half))];
}
const TOL = 1e-9;
const near = (x, y, scale) => Math.abs(x - y) <= TOL * Math.max(1, scale);
function matrixKind(m) {
  const scale = Math.max(...scaleFactors(m), 1);
  const axisAligned = near(m[1], 0, scale) && near(m[2], 0, scale);
  const conformal = near(m[0], m[3], scale) && near(m[1], -m[2], scale);
  const [s1, s2] = scaleFactors(m);
  const uniform = s2 > 0 && s1 / s2 <= 1.01;
  return { axisAligned, conformal, uniform, s1, s2 };
}
function parseTransform(text, where) {
  const functions = [];
  let rest = text.trim();
  const re = /([A-Za-z]+)\s*\(([^()]*)\)\s*,?\s*/g;
  let consumed = 0, m;
  while ((m = re.exec(rest))) {
    if (m.index !== consumed) refuse('malformed transform list', where);
    consumed = re.lastIndex;
    functions.push([m[1], m[2].trim() === '' ? [] : m[2].trim().split(/[\s,]+/).map((t) => toNumber(t, where))]);
    if (functions.length > LIMITS.transformFunctions) refuse(`more than ${LIMITS.transformFunctions} transform functions`, where);
  }
  if (consumed !== rest.length) refuse('malformed transform list', where);
  let matrix = IDENTITY;
  for (const [name, args] of functions) {
    let next;
    if (name === 'translate' && (args.length === 1 || args.length === 2)) next = [1, 0, 0, 1, args[0], args[1] ?? 0];
    else if (name === 'scale' && (args.length === 1 || args.length === 2)) next = [args[0], 0, 0, args[1] ?? args[0], 0, 0];
    else if (name === 'rotate' && (args.length === 1 || args.length === 3)) {
      const r = (args[0] * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
      const rot = [cos, sin, -sin, cos, 0, 0];
      next = args.length === 1 ? rot : compose(compose([1, 0, 0, 1, args[1], args[2]], rot), [1, 0, 0, 1, -args[1], -args[2]]);
    } else if (name === 'matrix' && args.length === 6) next = args.slice();
    else if (name === 'skewX' || name === 'skewY') refuse('skew transforms have no equivalent in the authoring format', where);
    else refuse(`unsupported transform function ${JSON.stringify(name)}`, where);
    matrix = compose(matrix, next);
  }
  if (Math.abs(determinant(matrix)) < 1e-12) refuse('degenerate transform (zero determinant)', where);
  return matrix;
}

// ---------------------------------------------------------------- attribute values (§4)
function checkValue(name, value, where) {
  if (value.length > LIMITS.attrValueLength) refuse('attribute value too long', where);
  // `xmlns` is the one value allowed to look like a URL, and only as the exact SVG namespace.
  if (name === 'xmlns') {
    if (value !== 'http://www.w3.org/2000/svg') refuse('the only allowed xmlns is the SVG namespace', where);
    return value;
  }
  const lowered = value.toLowerCase();
  for (const needle of ['url(', '://', 'data:', 'javascript:', '\\', '\u0000']) {
    if (lowered.includes(needle)) refuse(`URL or escape in an attribute value (${needle})`, where);
  }
  if (value.includes('#') && !/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim())) {
    refuse('"#" in an attribute value is only allowed as a hex colour', where);
  }
  return value;
}
function parseColor(value, where) {
  const v = value.trim();
  if (v === 'none') return null;
  if (Object.prototype.hasOwnProperty.call(PALETTE, v)) return PALETTE[v];
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return `#${v.slice(1).toUpperCase()}`;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return `#${v.slice(1).split('').map((c) => c + c).join('').toUpperCase()}`;
  refuse(`unsupported colour ${JSON.stringify(v.slice(0, 32))}: use none, a palette name or #RRGGBB`, where);
}
function parseAlpha(value, where) {
  const n = toNumber(value, where);
  if (n < 0 || n > 1) refuse('opacity must be between 0 and 1', where);
  return n;
}

// ---------------------------------------------------------------- style resolution (§8)
function resolveStyle(parent, attrs, element) {
  const out = { ...parent };
  for (const key of PRESENTATION) {
    if (!(key in attrs)) continue;
    const raw = attrs[key].trim();
    const where = `${element}/@${key}`;
    if (raw === 'inherit') { out[key] = parent[key]; continue; }
    if (['initial', 'unset', 'revert', 'currentColor', 'context-fill', 'context-stroke'].includes(raw)) {
      refuse(`${JSON.stringify(raw)} needs a CSS cascade, which this converter does not have`, where);
    }
    if (key === 'fill' || key === 'stroke') { parseColor(raw, where); out[key] = raw; }
    else if (key === 'stroke-width') {
      const n = toNumber(raw, where);
      if (!(n >= 0)) refuse('stroke-width must be >= 0', where);
      out[key] = n;
    } else if (key === 'fill-opacity' || key === 'stroke-opacity') out[key] = parseAlpha(raw, where);
    else if (key === 'fill-rule') {
      if (raw !== 'nonzero' && raw !== 'evenodd') refuse('fill-rule must be nonzero or evenodd', where);
      out[key] = raw;
    } else if (key === 'stroke-linecap') {
      if (!['butt', 'round', 'square'].includes(raw)) refuse('stroke-linecap must be butt, round or square', where);
      out[key] = raw;
    } else if (key === 'stroke-dasharray') {
      if (raw !== 'none') {
        const parts = raw.split(/[\s,]+/).filter(Boolean);
        if (parts.length === 0 || parts.length > LIMITS.dashEntries) refuse(`stroke-dasharray must have 1..${LIMITS.dashEntries} entries`, where);
        for (const p of parts) if (!(toNumber(p, where) > 0)) refuse('stroke-dasharray entries must be positive', where);
      }
      out[key] = raw;
    } else if (key === 'opacity') out[key] = parseAlpha(raw, where); // not inherited; handled by the caller
  }
  return out;
}

/** Map the resolved SVG style of one shape onto the authoring format's `style` object. */
function toNativeStyle(resolved, ownOpacity, matrix, element) {
  const where = `<${element}>`;
  const stroke = parseColor(resolved.stroke, where);
  const fill = parseColor(resolved.fill, where);
  const factor = Math.sqrt(Math.abs(determinant(matrix)));
  let width = Math.round(resolved['stroke-width'] * factor);
  if (stroke !== null) {
    if (width < 1) width = 1;
    if (width > LIMITS.strokeWidth) refuse(`stroke width above ${LIMITS.strokeWidth} after the transform`, where);
  } else width = 1;
  const style = { color: stroke ?? 'black', fill, width };
  const opacity = Math.round(ownOpacity * 1000);
  if (opacity !== 1000) style.opacity = opacity;
  const extended = {};
  const strokeOpacity = stroke === null ? 0 : Math.round(resolved['stroke-opacity'] * 1000);
  if (strokeOpacity !== 1000) extended.strokeOpacity = strokeOpacity;
  const fillOpacity = Math.round(resolved['fill-opacity'] * 1000);
  if (fill !== null && fillOpacity !== 1000) extended.fillOpacity = fillOpacity;
  if (resolved['fill-rule'] === 'evenodd') extended.fillRule = 1;
  const cap = { butt: 0, round: 1, square: 2 }[resolved['stroke-linecap']];
  if (cap !== 0) extended.lineCap = cap;
  if (Object.keys(extended).length > 0) style.extended = extended;
  if (resolved['stroke-dasharray'] !== 'none' && stroke !== null) {
    const dash = resolved['stroke-dasharray'].split(/[\s,]+/).filter(Boolean)
      .map((p) => Math.max(1, Math.round(toNumber(p, where) * factor)));
    style.dash = dash;
  }
  return { style, visible: stroke !== null || fill !== null };
}

// ---------------------------------------------------------------- path data (§6)
const ARITY = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2 };
function parsePathData(d, where) {
  const tokens = [];
  const re = /([MmLlHhVvCcSsQqTtZzAa])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|([\s,]+)|([^])/g;
  let m;
  while ((m = re.exec(d)) !== null) {
    if (m[3] !== undefined) continue;
    if (m[4] !== undefined) refuse(`unexpected character ${JSON.stringify(m[4])} in path data`, where);
    if (m[1] !== undefined) {
      if (m[1] === 'A' || m[1] === 'a') refuse('elliptical arc commands (A/a) have no equivalent in the authoring format; redraw the arc as cubics', where);
      tokens.push({ command: m[1] });
    } else tokens.push({ number: toNumber(m[2], where) });
  }
  const out = [];
  let x = 0, y = 0, startX = 0, startY = 0, prev = '', lastCubic = null, lastQuad = null;
  let i = 0;
  const push = (cmd) => {
    if (out.length >= LIMITS.pathCommands) refuse(`more than ${LIMITS.pathCommands} commands in one path`, where);
    out.push(cmd);
  };
  while (i < tokens.length) {
    if (tokens[i].command === undefined) refuse('path data must begin with a command letter', where);
    let c = tokens[i++].command;
    if (c === 'Z' || c === 'z') { push([4]); x = startX; y = startY; prev = 'Z'; continue; }
    do {
      const n = ARITY[c.toUpperCase()];
      const args = [];
      for (let k = 0; k < n; k += 1) {
        if (!tokens[i] || tokens[i].number === undefined) refuse(`path command ${c} is missing arguments`, where);
        args.push(tokens[i++].number);
      }
      const rel = c === c.toLowerCase();
      const ax = (k) => (rel ? x + args[k] : args[k]);
      const ay = (k) => (rel ? y + args[k] : args[k]);
      const upper = c.toUpperCase();
      if (upper === 'M') { x = ax(0); y = ay(1); startX = x; startY = y; push([0, x, y]); }
      else if (upper === 'L') { x = ax(0); y = ay(1); push([1, x, y]); }
      else if (upper === 'H') { x = rel ? x + args[0] : args[0]; push([1, x, y]); }
      else if (upper === 'V') { y = rel ? y + args[0] : args[0]; push([1, x, y]); }
      else if (upper === 'C') {
        const c1 = [ax(0), ay(1)], c2 = [ax(2), ay(3)];
        x = ax(4); y = ay(5); lastCubic = c2; push([3, c1[0], c1[1], c2[0], c2[1], x, y]);
      } else if (upper === 'S') {
        const c1 = ['C', 'S'].includes(prev) && lastCubic ? [2 * x - lastCubic[0], 2 * y - lastCubic[1]] : [x, y];
        const c2 = [ax(0), ay(1)];
        x = ax(2); y = ay(3); lastCubic = c2; push([3, c1[0], c1[1], c2[0], c2[1], x, y]);
      } else if (upper === 'Q') {
        const c1 = [ax(0), ay(1)];
        x = ax(2); y = ay(3); lastQuad = c1; push([2, c1[0], c1[1], x, y]);
      } else if (upper === 'T') {
        const c1 = ['Q', 'T'].includes(prev) && lastQuad ? [2 * x - lastQuad[0], 2 * y - lastQuad[1]] : [x, y];
        x = ax(0); y = ay(1); lastQuad = c1; push([2, c1[0], c1[1], x, y]);
      }
      prev = upper;
      if (c === 'M') c = 'L'; else if (c === 'm') c = 'l';
    } while (tokens[i] && tokens[i].number !== undefined);
  }
  if (out.length === 0) refuse('empty path', where);
  if (out[0][0] !== 0) refuse('a path must start with a move command', where);
  return out;
}
function transformCommands(commands, matrix, where) {
  return commands.map((cmd) => {
    if (cmd[0] === 4) return [4];
    const mapped = [cmd[0]];
    for (let i = 1; i < cmd.length; i += 2) {
      const [px, py] = apply(matrix, cmd[i], cmd[i + 1]);
      mapped.push(coordinate(px, where), coordinate(py, where));
    }
    return mapped;
  });
}

// ---------------------------------------------------------------- shapes (§7 table)
function shapeGeometry(element, attrs, matrix, hasStroke, where) {
  const kind = matrixKind(matrix);
  const needUniform = () => {
    if (hasStroke && !kind.uniform) {
      refuse('a non-uniform scale on a stroked shape would change the stroke width unevenly; flatten it in the source', where);
    }
  };
  const number = (name, fallback) => (name in attrs ? toNumber(attrs[name], `${where}/@${name}`) : fallback);
  const pointsOf = (text) => {
    const raw = text.trim().split(/[\s,]+/).filter(Boolean);
    if (raw.length === 0 || raw.length % 2 !== 0) refuse('points must be an even, non-empty list of numbers', where);
    if (raw.length / 2 > LIMITS.points) refuse(`more than ${LIMITS.points} points`, where);
    const out = [];
    for (let i = 0; i < raw.length; i += 2) {
      const [px, py] = apply(matrix, toNumber(raw[i], where), toNumber(raw[i + 1], where));
      out.push([coordinate(px, where), coordinate(py, where)]);
    }
    return out;
  };

  if (element === 'path') {
    if (!('d' in attrs)) refuse('<path> without a d attribute', where);
    needUniform();
    const commands = transformCommands(parsePathData(attrs.d, where), matrix, where);
    return { kind: 'path', geom: [commands], commandCount: commands.length };
  }
  if (element === 'line') {
    needUniform();
    const [x1, y1] = apply(matrix, number('x1', 0), number('y1', 0));
    const [x2, y2] = apply(matrix, number('x2', 0), number('y2', 0));
    return { kind: 'line', geom: [coordinate(x1, where), coordinate(y1, where), coordinate(x2, where), coordinate(y2, where)], commandCount: 1 };
  }
  if (element === 'polyline' || element === 'polygon') {
    needUniform();
    const points = pointsOf(attrs.points ?? refuse(`<${element}> without a points attribute`, where));
    return { kind: 'polygon', geom: [points, element === 'polygon'], commandCount: points.length };
  }
  if (element === 'rect') {
    const w = number('width', 0), h = number('height', 0);
    if (!(w > 0) || !(h > 0)) refuse('<rect> needs a positive width and height', where);
    const x = number('x', 0), y = number('y', 0);
    const rx = number('rx', number('ry', 0)), ry = number('ry', number('rx', 0));
    if (rx > 0 || ry > 0) {
      if (!near(rx, ry, Math.max(rx, ry))) refuse('rx and ry must be equal: the authoring format has one corner radius', where);
      if (!kind.axisAligned || !kind.uniform || matrix[0] <= 0 || matrix[3] <= 0) {
        refuse('a rounded rect needs an axis-aligned uniform transform: the authoring format has one corner radius and no rotation here', where);
      }
      needUniform();
      const [px, py] = apply(matrix, x, y);
      return {
        kind: 'rect',
        geom: [coordinate(px, where), coordinate(py, where), coordinate(w * matrix[0], where), coordinate(h * matrix[3], where), coordinate(rx * matrix[0], where)],
        commandCount: 1,
      };
    }
    if (kind.axisAligned && matrix[0] > 0 && matrix[3] > 0) {
      needUniform();
      const [px, py] = apply(matrix, x, y);
      return { kind: 'rect', geom: [coordinate(px, where), coordinate(py, where), coordinate(w * matrix[0], where), coordinate(h * matrix[3], where), 0], commandCount: 1 };
    }
    needUniform();
    const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([cx, cy]) => apply(matrix, cx, cy));
    const commands = corners.map(([cx, cy], i) => [i === 0 ? 0 : 1, coordinate(cx, where), coordinate(cy, where)]);
    commands.push([4]);
    return { kind: 'path', geom: [commands], commandCount: commands.length };
  }
  if (element === 'circle' || element === 'ellipse') {
    needUniform();
    const cx = number('cx', 0), cy = number('cy', 0);
    const rx = element === 'circle' ? number('r', 0) : number('rx', 0);
    const ry = element === 'circle' ? number('r', 0) : number('ry', 0);
    if (!(rx > 0) || !(ry > 0)) refuse(`<${element}> needs a positive radius`, where);
    const [px, py] = apply(matrix, cx, cy);
    if (element === 'circle' && kind.conformal) {
      const r = rx * kind.s1;
      return { kind: 'circle', geom: [coordinate(px, where), coordinate(py, where), coordinate(r, where)], commandCount: 1 };
    }
    if (kind.axisAligned) {
      const w = rx * Math.abs(matrix[0]), h = ry * Math.abs(matrix[3]);
      if (element === 'circle' && near(w, h, Math.max(w, h))) {
        return { kind: 'circle', geom: [coordinate(px, where), coordinate(py, where), coordinate(w, where)], commandCount: 1 };
      }
      return { kind: 'ellipse', geom: [coordinate(px, where), coordinate(py, where), coordinate(w, where), coordinate(h, where)], commandCount: 1 };
    }
    refuse('this transform tilts the ellipse; the authoring format\'s ellipse has no axis angle', where);
  }
  refuse(`unsupported element <${element}>`, where);
}

// ---------------------------------------------------------------- tag scanner (§1)
function scanTags(source) {
  if (typeof source !== 'string') refuse('source must be a string');
  if (source.length > LIMITS.bytes) refuse(`source larger than ${LIMITS.bytes} bytes`);
  if (source.includes('\u0000')) refuse('NUL byte in the source');
  if (source.includes('�')) refuse('invalid UTF-8 in the source');
  if (source.includes('&')) refuse('"&" is refused outright: no entity declarations, no entity references, no character references');
  if (source.includes('<!')) refuse('"<!" is refused: no DOCTYPE, no internal or external subset, no ENTITY, no CDATA, no comments (strip comments before converting)');
  if (source.includes('<?')) refuse('"<?" is refused: no processing instructions, no xml declaration, no xml-stylesheet');

  const tags = [];
  let i = 0;
  while (i < source.length) {
    const open = source.indexOf('<', i);
    if (open === -1) {
      if (source.slice(i).trim()) refuse('text between tags is refused: the supported subset carries no text');
      break;
    }
    if (source.slice(i, open).trim()) refuse('text between tags is refused: the supported subset carries no text');
    let j = open + 1, quote = null;
    while (j < source.length) {
      const ch = source[j];
      if (quote) { if (ch === quote) quote = null; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') break;
      j += 1;
    }
    if (j >= source.length) refuse('unterminated tag');
    tags.push(source.slice(open + 1, j));
    i = j + 1;
  }
  return tags;
}
function parseTag(body) {
  const closing = body.startsWith('/');
  let rest = closing ? body.slice(1) : body;
  const selfClosing = !closing && /\/\s*$/.test(rest);
  if (selfClosing) rest = rest.replace(/\/\s*$/, '');
  const nameMatch = /^\s*([^\s/>]+)/.exec(rest);
  if (!nameMatch) refuse('malformed tag');
  const name = nameMatch[1];
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name)) refuse(`malformed or namespace-prefixed element name ${JSON.stringify(name.slice(0, 32))}`);
  rest = rest.slice(nameMatch[0].length);
  const attrs = {};
  if (closing) {
    if (rest.trim()) refuse(`closing tag </${name}> carries attributes`);
    return { closing, name, attrs, selfClosing: false };
  }
  const re = /\s+([^\s=/>"']+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let consumed = 0, m;
  while ((m = re.exec(rest))) {
    if (m.index !== consumed) break;
    consumed = re.lastIndex;
    const key = m[1];
    if (key in attrs) refuse(`duplicate attribute ${key} on <${name}>`);
    attrs[key] = m[3] !== undefined ? m[3] : m[4];
    if (Object.keys(attrs).length > LIMITS.attrsPerElement) refuse(`more than ${LIMITS.attrsPerElement} attributes on <${name}>`);
  }
  if (rest.slice(consumed).trim()) refuse(`malformed attributes on <${name}>: ${JSON.stringify(rest.slice(consumed).trim().slice(0, 40))}`);
  return { closing, name, attrs, selfClosing };
}

// ---------------------------------------------------------------- the walk
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Convert an SVG document into catalog parts.
 * @returns {{parts: Array, viewBox: number[]|null, size: {width:number,height:number}|null, dropped: string[]}}
 */
export function convertSvg(source, { region = 'illustration', idPrefix = '' } = {}) {
  const tags = scanTags(source);
  const stack = [];
  const parts = [];
  const dropped = [];
  const usedIds = new Set();
  let elements = 0, totalCommands = 0, rootSeen = false, viewBox = null, size = null;

  for (const body of tags) {
    const { closing, name, attrs, selfClosing } = parseTag(body);
    if (closing) {
      const top = stack.pop();
      if (!top || top.name !== name) refuse(`unbalanced tag </${name}>`);
      continue;
    }
    elements += 1;
    if (elements > LIMITS.elements) refuse(`more than ${LIMITS.elements} elements`);
    if (name in NAMED_ELEMENT_REFUSALS) refuse(`<${name}> is refused: ${NAMED_ELEMENT_REFUSALS[name]} has no place in a converted catalog entry`);
    if (!(name in ELEMENTS)) refuse(`unsupported element <${name}>`);
    if (name === 'svg') {
      if (rootSeen || stack.length !== 0) refuse('exactly one <svg> root is allowed, and it may not be nested');
      rootSeen = true;
    } else if (stack.length === 0) refuse(`<${name}> outside the <svg> root`);
    else if (SHAPES.has(stack[stack.length - 1].name)) refuse(`<${name}> inside a shape element`);

    const where = `<${name}>`;
    const allowed = new Set([...ELEMENTS[name], ...PRESENTATION]);
    for (const [key, value] of Object.entries(attrs)) {
      for (const [pattern, reason] of NAMED_ATTR_REFUSALS) if (pattern.test(key)) refuse(`${key}: ${reason}`, where);
      if (!allowed.has(key)) refuse(`unsupported attribute ${key} on <${name}>`, where);
      checkValue(key, value, `${where}/@${key}`);
    }

    const parent = stack[stack.length - 1] ?? { matrix: IDENTITY, style: INITIAL_STYLE };
    const local = 'transform' in attrs ? parseTransform(attrs.transform, `${where}/@transform`) : IDENTITY;
    const matrix = compose(parent.matrix, local);
    const style = resolveStyle(parent.style, attrs, name);
    const ownOpacity = 'opacity' in attrs ? parseAlpha(attrs.opacity, `${where}/@opacity`) : 1;

    if (name === 'svg') {
      if (attrs.xmlns !== undefined && attrs.xmlns !== 'http://www.w3.org/2000/svg') refuse('the only allowed xmlns is the SVG namespace', where);
      if (attrs.viewBox !== undefined) {
        const v = attrs.viewBox.trim().split(/[\s,]+/);
        if (v.length !== 4) refuse('viewBox must have four numbers', where);
        viewBox = v.map((t) => toNumber(t, `${where}/@viewBox`));
        if (!(viewBox[2] > 0) || !(viewBox[3] > 0)) refuse('viewBox width and height must be positive', where);
      }
      const dimension = (text, label) => {
        const t = text.trim().replace(/px$/, '');
        const n = toNumber(t, `${where}/@${label}`);
        if (!(n > 0)) refuse(`${label} must be positive`, where);
        return n;
      };
      if (attrs.width !== undefined && attrs.height !== undefined) size = { width: dimension(attrs.width, 'width'), height: dimension(attrs.height, 'height') };
    }

    if (CONTAINERS.has(name)) {
      if (ownOpacity !== 1) refuse('group opacity other than 1 is refused: the authoring format has no group compositing', where);
      if (!selfClosing) {
        stack.push({ name, matrix, style });
        if (stack.length > LIMITS.depth) refuse(`nesting deeper than ${LIMITS.depth}`);
      }
      continue;
    }

    // a shape
    const { style: nativeStyle, visible } = toNativeStyle(style, ownOpacity, matrix, name);
    if (!visible) {
      dropped.push(`<${name}> with neither fill nor stroke draws nothing and was dropped`);
    } else {
      const hasStroke = parseColor(style.stroke, where) !== null;
      const shape = shapeGeometry(name, attrs, matrix, hasStroke, where);
      totalCommands += shape.commandCount;
      if (totalCommands > LIMITS.totalCommands) refuse(`more than ${LIMITS.totalCommands} geometry commands in the document`);
      if (parts.length >= LIMITS.parts) refuse(`more than ${LIMITS.parts} parts`);
      let id = `${idPrefix}svg-${name}-${parts.length}`;
      if (typeof attrs.id === 'string' && SLUG.test(attrs.id) && attrs.id.length <= 64 && !usedIds.has(idPrefix + attrs.id)) id = idPrefix + attrs.id;
      if (usedIds.has(id)) refuse(`duplicate object id ${id}`, where);
      usedIds.add(id);
      parts.push({ id, region, kind: shape.kind, geom: shape.geom, layer: parts.length + 1, style: nativeStyle });
    }
    if (!selfClosing) {
      stack.push({ name, matrix, style });
      if (stack.length > LIMITS.depth) refuse(`nesting deeper than ${LIMITS.depth}`);
    }
  }
  if (stack.length) refuse(`unclosed <${stack[stack.length - 1].name}>`);
  if (!rootSeen) refuse('no <svg> root');
  if (parts.length === 0) refuse('the SVG produced no drawable parts');
  return { parts, viewBox, size, dropped };
}

/** Build a whole catalog entry (sidecar metadata + parts). `convertSvg` does the untrusted work. */
export function svgToEntry(source, meta = {}) {
  const { parts, viewBox, dropped } = convertSvg(source, { region: meta.region ?? 'illustration', idPrefix: meta.idPrefix ?? '' });
  const key = meta.key ?? 'converted-svg';
  if (!SLUG.test(key)) refuse(`entry key ${JSON.stringify(key)} is not a slug`);
  const box = viewBox ?? [0, 0, 0, 0];
  return {
    key,
    domain: meta.domain ?? 'unspecified',
    purpose: meta.purpose ?? 'Converted from an offline SVG drawing; purpose not yet written.',
    units: viewBox
      ? `logical units, y down; source viewBox ${box[0]} ${box[1]} ${box[2]} ${box[3]}`
      : 'logical units, y down; the source had no viewBox, so the local frame is the raw user space',
    views: ['as drawn'],
    regions: { [meta.region ?? 'illustration']: parts.map((p) => p.id) },
    idMap: parts.map((p) => `${p.id} (${p.kind})`).join(', '),
    ports: {},
    labelAnchors: {},
    pivot: 'Not rotated.',
    layers: 'document order, 1..n',
    colour: 'As converted from the source SVG presentation attributes.',
    simplifications: [
      'Converted from SVG by lessons/catalog/svg-to-catalog.mjs (ADR 0042); transforms are flattened and inherited presentation attributes resolved.',
      ...dropped,
      'Original schematic geometry, not reviewed by a subject expert.',
    ],
    reference: meta.reference ?? 'Source SVG supplied by the author.',
    license: meta.license ?? 'unknown: record the licence of the source drawing before use',
    provenance: {
      sourceFile: meta.sourceFile ?? null,
      sourceBytes: Buffer.byteLength(source, 'utf8'),
      sourceSha256: createHash('sha256').update(source, 'utf8').digest('hex'),
      convertedBy: 'lessons/catalog/svg-to-catalog.mjs',
    },
    reviewStatus: 'not reviewed',
    renderStatus: 'NOT RUN: converting is not reviewing. Watch it render before using it in a lesson.',
    parts,
  };
}

// ---------------------------------------------------------------- CLI
async function main(argv) {
  const { readFile, writeFile, mkdir } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) { options[argv[i].slice(2)] = argv[i + 1]; i += 1; } else positional.push(argv[i]);
  }
  if (positional.length !== 1) {
    process.stderr.write('usage: node lessons/catalog/svg-to-catalog.mjs <input.svg> [--key k] [--domain d] [--purpose p] [--region r] [--reference r] [--license l] [--out entry.json]\n');
    process.exitCode = 2;
    return;
  }
  const source = await readFile(positional[0], 'utf8');
  try {
    const entry = svgToEntry(source, { ...options, sourceFile: positional[0] });
    const json = `${JSON.stringify(entry, null, 1)}\n`;
    if (options.out) {
      await mkdir(dirname(options.out), { recursive: true });
      await writeFile(options.out, json, 'utf8');
      process.stdout.write(`wrote ${options.out}: ${entry.parts.length} parts. reviewStatus: not reviewed; rendering NOT RUN.\n`);
      for (const note of entry.simplifications.slice(1, -1)) process.stdout.write(`note: ${note}\n`);
    } else process.stdout.write(json);
  } catch (error) {
    if (error instanceof SvgRefusal) {
      process.stderr.write(`REFUSED: ${error.message}\nNothing was written. See docs/decisions/0042-offline-svg-converter-security.md.\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
