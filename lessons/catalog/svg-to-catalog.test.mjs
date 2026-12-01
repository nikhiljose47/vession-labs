// Tests for the offline SVG converter (ADR 0042). Authoring-time tooling; nothing here ships.
//   node --test lessons/catalog/svg-to-catalog.test.mjs
// NOTE: vitest.config.ts includes only packages/**, tools/** and apps/**, so this suite is not part
// of `npm run check` today (ADR 0042, Consequences). Run it explicitly with the line above.
import test from 'node:test';
import assert from 'node:assert/strict';
import { convertSvg, svgToEntry, SvgRefusal, LIMITS } from './svg-to-catalog.mjs';

const svg = (inner, attrs = 'viewBox="0 0 100 100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;
const refusal = (source, match) => {
  let error = null;
  try { convertSvg(source); } catch (caught) { error = caught; }
  assert.ok(error instanceof SvgRefusal, `expected a refusal, got ${error === null ? 'no error' : String(error)}`);
  if (match) assert.match(error.message, match);
  return error;
};

// ------------------------------------------------------------------ malicious / hostile input
test('refuses a DTD and an entity bomb', () => {
  const bomb = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]>` +
    `<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 L&c; 1"/></svg>`;
  refusal(bomb, /&|<\?/);
  refusal(`<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L1 1"/></svg>`, /DOCTYPE|<!/);
});

test('refuses an external entity reference and any & at all', () => {
  refusal(`<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>${svg('<path d="M0 0L1 1"/>')}`, /<!/);
  refusal(svg('<path id="&amp;" d="M0 0L1 1"/>'), /&/);
  refusal(svg('<path id="&#38;" d="M0 0L1 1"/>'), /&/);
});

test('refuses <script>, <foreignObject>, <style>, <image>, <use> and <text>', () => {
  refusal(svg('<script/><path d="M0 0L1 1"/>'), /script/);
  refusal(svg('<foreignObject/>'), /foreignObject/);
  refusal(svg('<style/><path d="M0 0L1 1"/>'), /style/i);
  refusal(svg('<image x="0" y="0" width="1" height="1"/>'), /image/);
  refusal(svg('<use/>'), /use/);
  refusal(svg('<text/>'), /text/);
  // markup with text content is refused for carrying text, before the element name is even reached
  refusal(svg('<script>alert(1)</script>'), /text between tags/);
});

test('refuses event attributes, style=, class and href', () => {
  refusal(svg('<path d="M0 0L1 1" onload="alert(1)"/>'), /onload/);
  refusal(svg('<path d="M0 0L1 1" onclick="x()"/>'), /onclick/);
  refusal(svg('<path d="M0 0L1 1" style="fill:red"/>'), /CSS/);
  refusal(svg('<path d="M0 0L1 1" class="danger"/>'), /class/);
  refusal(svg('<path d="M0 0L1 1" href="https://example.com/x.svg"/>'), /URL|href/);
  refusal(svg('<path d="M0 0L1 1" xlink:href="#other"/>'), /xlink|URL/);
});

test('refuses every kind of URL in a value', () => {
  refusal(svg('<path d="M0 0L1 1" fill="url(#grad)"/>'), /URL/);
  refusal(svg('<path d="M0 0L1 1" fill="#abc" stroke="url(http://x/y)"/>'), /URL/);
  refusal(svg('<path d="M0 0L1 1" id="javascript:alert(1)"/>'), /URL/);
  refusal(svg('<path d="M0 0L1 1" id="data:text/html,x"/>'), /URL/);
  refusal(svg('<path d="M0 0L1 1" fill="#ff0000" id="a#b"/>'), /hex colour/);
});

test('refuses nesting deeper than the limit', () => {
  const deep = `${'<g>'.repeat(LIMITS.depth + 2)}<path d="M0 0L1 1"/>${'</g>'.repeat(LIMITS.depth + 2)}`;
  refusal(svg(deep), /nesting deeper/);
  const ok = `${'<g>'.repeat(LIMITS.depth - 2)}<path d="M0 0L1 1"/>${'</g>'.repeat(LIMITS.depth - 2)}`;
  assert.equal(convertSvg(svg(ok)).parts.length, 1);
});

test('refuses a huge path, too many elements and an oversized source', () => {
  const long = `M0 0${'L1 1'.repeat(LIMITS.pathCommands + 10)}`;
  refusal(svg(`<path d="${long}"/>`), /commands in one path/);
  const many = '<path d="M0 0L1 1"/>'.repeat(LIMITS.elements + 2);
  refusal(svg(many), /more than \d+ (elements|parts)/);
  refusal(svg(`<path d="M0 0L1 1" id="${'a'.repeat(LIMITS.bytes)}"/>`), /larger than|too long/);
});

test('refuses coordinates outside the format range', () => {
  refusal(svg('<path d="M0 0L40000 1"/>'), /coordinate outside/);
  refusal(svg('<path d="M0 0L1 1" transform="scale(100000)"/>'), /coordinate outside/);
  refusal(svg('<path d="M0 0L1e40 1"/>'), /exponent|coordinate/);
});

test('refuses unbalanced, empty and multi-root documents', () => {
  refusal(svg('<g><path d="M0 0L1 1"/>'), /unclosed|unbalanced/);
  refusal('<svg xmlns="http://www.w3.org/2000/svg"></svg>', /no drawable parts/);
  refusal(`${svg('<path d="M0 0L1 1"/>')}${svg('<path d="M0 0L1 1"/>')}`, /one <svg> root/);
  refusal(svg('<path d="M0 0L1 1"/>oops'), /text between tags/);
});

// ------------------------------------------------------------------ the supported subset
test('converts a path with relative, shorthand and close commands', () => {
  const { parts } = convertSvg(svg('<path id="shape" d="M 10 10 h 20 v 20 L 10 30 Z" fill="#ff0000" stroke="black" stroke-width="2"/>'));
  assert.equal(parts.length, 1);
  assert.equal(parts[0].id, 'shape');
  assert.equal(parts[0].kind, 'path');
  assert.deepEqual(parts[0].geom[0], [[0, 10, 10], [1, 30, 10], [1, 30, 30], [1, 10, 30], [4]]);
  assert.deepEqual(parts[0].style, { color: '#000000', fill: '#FF0000', width: 2 });
});

test('resolves S and T against the previous control point', () => {
  const { parts } = convertSvg(svg('<path d="M0 0 C 10 0 20 10 20 20 S 40 40 50 40" stroke="black"/>'));
  const [, cubic, smooth] = parts[0].geom[0];
  assert.deepEqual(cubic, [3, 10, 0, 20, 10, 20, 20]);
  assert.deepEqual(smooth.slice(0, 3), [3, 20, 30]); // reflection of (20,10) about (20,20)
  const quad = convertSvg(svg('<path d="M0 0 Q 10 0 20 0 T 40 0" stroke="black"/>')).parts[0].geom[0];
  assert.deepEqual(quad[2], [2, 30, 0, 40, 0]);
});

test('an implicit lineto after M is a line, not a second move', () => {
  const { parts } = convertSvg(svg('<path d="M0 0 10 10 20 0" stroke="black"/>'));
  assert.deepEqual(parts[0].geom[0], [[0, 0, 0], [1, 10, 10], [1, 20, 0]]);
});

test('refuses elliptical arcs and names them', () => {
  refusal(svg('<path d="M0 0 A 10 10 0 0 1 20 0" stroke="black"/>'), /elliptical arc/);
});

test('refuses path data it does not understand', () => {
  refusal(svg('<path d="M0 0 L1" stroke="black"/>'), /missing arguments/);
  refusal(svg('<path d="L10 10" stroke="black"/>'), /start with a move/);
  refusal(svg('<path d="M0 0 X 1 1" stroke="black"/>'), /unexpected character/);
});

test('converts the shape elements', () => {
  const { parts } = convertSvg(svg(
    '<rect id="a" x="1" y="2" width="10" height="20" fill="blue"/>'
    + '<rect id="b" x="0" y="0" width="10" height="10" rx="3" fill="white" stroke="black"/>'
    + '<circle id="c" cx="50" cy="50" r="5" fill="none" stroke="red" stroke-width="3"/>'
    + '<ellipse id="d" cx="10" cy="10" rx="8" ry="4" fill="green"/>'
    + '<line id="e" x1="0" y1="0" x2="10" y2="10" stroke="black"/>'
    + '<polygon id="f" points="0,0 10,0 5,8" fill="teal"/>'
    + '<polyline id="g" points="0,0 10,0 5,8" fill="none" stroke="purple"/>',
  ));
  assert.deepEqual(parts.map((p) => p.kind), ['rect', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polygon']);
  assert.deepEqual(parts[0].geom, [1, 2, 10, 20, 0]);
  assert.deepEqual(parts[1].geom, [0, 0, 10, 10, 3]);
  assert.deepEqual(parts[2].geom, [50, 50, 5]);
  assert.equal(parts[2].style.fill, null);
  assert.equal(parts[2].style.color, '#C62828');
  assert.deepEqual(parts[3].geom, [10, 10, 8, 4]);
  assert.deepEqual(parts[4].geom, [0, 0, 10, 10]);
  assert.deepEqual(parts[5].geom, [[[0, 0], [10, 0], [5, 8]], true]);
  assert.deepEqual(parts[6].geom[1], false);
  assert.deepEqual(parts.map((p) => p.layer), [1, 2, 3, 4, 5, 6, 7]);
});

// ------------------------------------------------------------------ transforms (ADR 0042 §7)
test('composes and flattens translate, scale, rotate and matrix', () => {
  const t = convertSvg(svg('<g transform="translate(10,20)"><path d="M0 0L5 5" transform="translate(1,2)" stroke="black"/></g>'));
  assert.deepEqual(t.parts[0].geom[0], [[0, 11, 22], [1, 16, 27]]);
  const s = convertSvg(svg('<path d="M0 0L5 5" transform="scale(2)" stroke="black" stroke-width="3"/>'));
  assert.deepEqual(s.parts[0].geom[0], [[0, 0, 0], [1, 10, 10]]);
  assert.equal(s.parts[0].style.width, 6);
  const r = convertSvg(svg('<path d="M10 0L20 0" transform="rotate(90)" stroke="black"/>'));
  assert.deepEqual(r.parts[0].geom[0], [[0, 0, 10], [1, 0, 20]]);
  const m = convertSvg(svg('<path d="M1 1L2 2" transform="matrix(1 0 0 1 5 5)" stroke="black"/>'));
  assert.deepEqual(m.parts[0].geom[0], [[0, 6, 6], [1, 7, 7]]);
});

test('refuses skew, unknown transform functions and degenerate matrices', () => {
  refusal(svg('<path d="M0 0L1 1" transform="skewX(10)" stroke="black"/>'), /skew/);
  refusal(svg('<path d="M0 0L1 1" transform="perspective(10)" stroke="black"/>'), /unsupported transform/);
  refusal(svg('<path d="M0 0L1 1" transform="matrix(0 0 0 0 0 0)" stroke="black"/>'), /degenerate/);
  refusal(svg('<path d="M0 0L1 1" transform="translate(1,2) junk" stroke="black"/>'), /malformed transform/);
});

test('a rotated rect becomes a path; a rotated rounded rect or ellipse is refused', () => {
  const { parts } = convertSvg(svg('<rect x="0" y="0" width="10" height="10" transform="rotate(90)" fill="blue"/>'));
  assert.equal(parts[0].kind, 'path');
  assert.equal(parts[0].geom[0].length, 5);
  refusal(svg('<rect x="0" y="0" width="10" height="10" rx="2" transform="rotate(45)" fill="blue"/>'), /rounded rect/);
  refusal(svg('<ellipse cx="0" cy="0" rx="8" ry="4" transform="rotate(30)" fill="blue"/>'), /tilts the ellipse/);
  refusal(svg('<rect x="0" y="0" width="10" height="10" rx="2" ry="5" fill="blue"/>'), /rx and ry must be equal/);
});

test('a rotated circle stays a circle; a non-uniform scale on a stroked shape is refused', () => {
  const { parts } = convertSvg(svg('<circle cx="10" cy="0" r="4" transform="rotate(90) scale(2)" fill="blue"/>'));
  assert.deepEqual(parts[0].geom, [0, 20, 8]);
  refusal(svg('<path d="M0 0L1 1" transform="scale(2,5)" stroke="black"/>'), /non-uniform scale/);
  const filled = convertSvg(svg('<path d="M0 0L10 10L0 10Z" transform="scale(2,5)" fill="blue"/>'));
  assert.deepEqual(filled.parts[0].geom[0][1], [1, 20, 50]);
});

// ------------------------------------------------------------------ inheritance and style (ADR 0042 §8)
test('inherits presentation attributes down the tree and honours inherit', () => {
  const { parts } = convertSvg(svg('<g fill="blue" stroke="black" stroke-width="4"><path d="M0 0L1 1"/><path d="M0 0L2 2" fill="red"/><g fill="inherit"><path d="M0 0L3 3"/></g></g>'));
  assert.equal(parts[0].style.fill, '#0057B8');
  assert.equal(parts[0].style.width, 4);
  assert.equal(parts[1].style.fill, '#C62828');
  assert.equal(parts[2].style.fill, '#0057B8');
});

test('maps opacity, fill-rule, linecap and dash into the format', () => {
  const { parts } = convertSvg(svg('<path d="M0 0L1 1Z" fill="blue" fill-rule="evenodd" fill-opacity="0.5" stroke="black" stroke-opacity="0.25" stroke-linecap="round" stroke-dasharray="4 2" opacity="0.8"/>'));
  assert.equal(parts[0].style.opacity, 800);
  assert.deepEqual(parts[0].style.dash, [4, 2]);
  assert.deepEqual(parts[0].style.extended, { strokeOpacity: 250, fillOpacity: 500, fillRule: 1, lineCap: 1 });
});

test('a shape with neither fill nor stroke is dropped, not approximated', () => {
  const { parts, dropped } = convertSvg(svg('<path d="M0 0L1 1" fill="none"/><path d="M0 0L2 2" stroke="black"/>'));
  assert.equal(parts.length, 1);
  assert.equal(dropped.length, 1);
});

test('refuses colours and values outside the allowlist', () => {
  refusal(svg('<path d="M0 0L1 1" fill="rgb(1,2,3)"/>'), /unsupported colour/);
  refusal(svg('<path d="M0 0L1 1" fill="rebeccapurple"/>'), /unsupported colour/);
  refusal(svg('<path d="M0 0L1 1" stroke="currentColor"/>'), /cascade/);
  refusal(svg('<path d="M0 0L1 1" stroke="black" stroke-width="2em"/>'), /not a plain number/);
  refusal(svg('<path d="M0 0L1 1" stroke="black" stroke-opacity="2"/>'), /between 0 and 1/);
  refusal(svg('<path d="M0 0L1 1" fill="blue" fill-rule="wrong"/>'), /fill-rule/);
});

test('refuses group opacity other than 1', () => {
  refusal(svg('<g opacity="0.5"><path d="M0 0L1 1" stroke="black"/></g>'), /group opacity/);
  assert.equal(convertSvg(svg('<g opacity="1"><path d="M0 0L1 1" stroke="black"/></g>')).parts.length, 1);
});

test('refuses namespace prefixes, duplicate attributes and a foreign xmlns', () => {
  refusal('<svg:svg xmlns="http://www.w3.org/2000/svg"><svg:path d="M0 0L1 1"/></svg:svg>', /namespace-prefixed/);
  refusal(svg('<path d="M0 0L1 1" stroke="black" stroke="red"/>'), /duplicate attribute/);
  refusal('<svg xmlns="http://example.com/ns"><path d="M0 0L1 1" stroke="black"/></svg>', /xmlns/);
  refusal(svg('<path d="M0 0L1 1" unknownthing="1"/>'), /unsupported attribute/);
});

// ------------------------------------------------------------------ entry output
test('svgToEntry produces a catalog entry with honest provenance', () => {
  const source = svg('<path id="outline" d="M10 10 L90 10 L90 90 Z" fill="white" stroke="black" stroke-width="3"/>');
  const entry = svgToEntry(source, { key: 'test-figure', domain: 'geometry', sourceFile: 'drawing.svg' });
  assert.equal(entry.key, 'test-figure');
  assert.equal(entry.reviewStatus, 'not reviewed');
  assert.match(entry.renderStatus, /NOT RUN/);
  assert.equal(entry.provenance.sourceFile, 'drawing.svg');
  assert.match(entry.provenance.sourceSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(entry.regions, { illustration: ['outline'] });
  assert.equal(entry.parts[0].id, 'outline');
  assert.match(entry.units, /viewBox 0 0 100 100/);
});

test('a source id that is not a slug is replaced, and ids stay unique', () => {
  const { parts } = convertSvg(svg('<path id="not a slug" d="M0 0L1 1" stroke="black"/><path id="dup" d="M0 0L2 2" stroke="black"/><path id="dup" d="M0 0L3 3" stroke="black"/>'));
  assert.equal(parts[0].id, 'svg-path-0');
  assert.equal(parts[1].id, 'dup');
  assert.equal(parts[2].id, 'svg-path-2');
});
