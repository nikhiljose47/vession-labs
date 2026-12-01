# 0042 — Offline SVG converter for the catalog: security design and supported subset

- Status: accepted (authoring-time tooling only)
- Date: 2026-12-02
- Scope: `lessons/catalog/svg-to-catalog.mjs` (new), its test file, and the A02 row of
  `lessons/catalog/README.md`. Supersedes the stop-gap `lessons/catalog/svg-import.mjs`.
- Touches no wire format, no opcode, no schema, no renderer. Nothing here ships.

## Context

A02 in `lessons/catalog/README.md` asks for an offline way to turn a drawing into a catalog entry,
so that illustrations need not all be written by hand with `geometry.mjs`. The existing
`lessons/catalog/svg-import.mjs` is a 50-line stop-gap: absolute `M L Q C Z` only, no `transform`,
no shape elements, no inheritance, a regex over raw markup that accepts text nodes it then rejects
wholesale, and no stated limits. It is too narrow to convert a real drawing and too implicit about
what it refuses.

An SVG file is the classic injection surface: DTDs and entity expansion (billion laughs, external
entity reads), `<script>`, `<foreignObject>` with embedded HTML, `on*` event attributes, CSS via
`<style>` or `style=`, and URL references (`href`, `xlink:href`, `url(#…)`, `data:` images, web
fonts). `AGENTS.md` makes lesson data untrusted at every stage, and the player rejects SVG assets
outright. So the converter must be a *parser that refuses*, not a renderer that sanitises.

## Decision

Write a new offline converter, `lessons/catalog/svg-to-catalog.mjs`, that reads a local SVG file
and emits **only** existing `schemaVersion: 1` catalog `parts` (the same descriptors `instantiate.mjs`
expands) plus the sidecar entry metadata. No new opcode, no new dialect, no second compiler, no
parser dependency. The output goes through the unchanged `vession validate` and `vession compile`.

The converter is a *whitelist* design. Anything not named below is a refusal: a thrown
`SvgRefusal` carrying a reason and, where known, the element and attribute. **A refusal produces no
output at all** — never a partial entry, never a "best effort" shape. The CLI writes its output file
only after the whole document has converted.

### 1. Lexical refusals (before any structure is considered)

| Refused | Why |
|---|---|
| `<!…` in any form — `<!DOCTYPE`, `<!ENTITY`, `<!ATTLIST`, `<![CDATA[`, `<!--` comments | no DTD, no internal or external subset, no entity declarations, no CDATA smuggling. Comments are refused too rather than skipped, so there is no comment-parsing state machine to get wrong. Strip comments before converting. |
| `<?…` processing instructions, including `<?xml …?>` | no PI handling, no `xml-stylesheet` |
| any `&` anywhere in the document | no entity *references* either — not `&amp;`, not `&#38;`, not `&xxe;`. The supported subset has no text content, so `&` has no legitimate use. This makes entity expansion structurally impossible rather than bounded. |
| any non-whitespace text between tags | the subset carries no text; `<title>`/`<desc>`/`<text>` are not supported elements anyway |
| a byte that is not valid UTF-8, or a NUL | |

There is no XML parser in the loop and no DOM. The converter tokenises `<…>` runs itself with an
explicit scanner and never evaluates anything it reads.

### 2. Elements

Allowed: `svg` (exactly one, the root), `g`, `path`, `rect`, `circle`, `ellipse`, `line`,
`polyline`, `polygon`. Namespace prefixes (`svg:rect`) are refused — one namespace, no prefixes.

Everything else is refused by name, explicitly including `script`, `foreignObject`, `style`,
`image`, `use`, `text`, `tspan`, `defs`, `symbol`, `marker`, `pattern`, `linearGradient`,
`radialGradient`, `filter`, `clipPath`, `mask`, `animate`, `set`, `switch`, `a`, `font`, `font-face`.
`defs`/`symbol`/`use` are refused rather than inlined: instancing is exactly where a converter
starts doing work on the author's behalf, and the authoring format has no instancing either.

### 3. Attributes

Allowed per element, and nothing else. An unknown attribute is a refusal naming it.

- `svg`: `xmlns` (must be `http://www.w3.org/2000/svg`), `viewBox`, `width`, `height`, `version`,
  plus the presentation attributes below.
- `g`: `id`, `transform`, plus presentation attributes.
- `path`: `id`, `d`, `transform`, presentation attributes.
- `rect`: `id`, `x`, `y`, `width`, `height`, `rx`, `ry`, `transform`, presentation attributes.
- `circle`: `id`, `cx`, `cy`, `r`, `transform`, presentation attributes.
- `ellipse`: `id`, `cx`, `cy`, `rx`, `ry`, `transform`, presentation attributes.
- `line`: `id`, `x1`, `y1`, `x2`, `y2`, `transform`, presentation attributes.
- `polyline`, `polygon`: `id`, `points`, `transform`, presentation attributes.

Presentation attributes (the complete allowlist, all converted deliberately): `fill`, `stroke`,
`stroke-width`, `opacity`, `fill-opacity`, `stroke-opacity`, `fill-rule`, `stroke-dasharray`,
`stroke-linecap`.

Explicitly refused, by name, with their own message: `style` (no CSS of any kind — there is no CSS
parser here, and `style=` is not an abbreviation for the allowlist), `class`, any `on*` event
attribute, `href`, `xlink:href`, any `xlink:*` or `xml:*`, `xmlns:*` other than the plain `xmlns`,
`data-*`, `filter`, `clip-path`, `mask`, `marker-start`/`-mid`/`-end`, `font-*`, `transform-origin`,
`pathLength`, `preserveAspectRatio`, `requiredFeatures`/`systemLanguage`.

### 4. No URLs, anywhere

No attribute in the allowlist may contain `url(`, `://`, `data:`, `javascript:`, `#` as a reference
(a `#` is accepted only as the first character of a 3- or 6-digit hex colour), or a backslash. This
is checked on the raw attribute value *before* it is interpreted, so a value that would reach a
paint server, a filter, an `<image>` or a font is refused by its text alone. Combined with §2 and §3
there is no element or attribute left that could carry one.

### 5. Numeric limits (all explicit; exceeding any is a refusal)

| Limit | Value |
|---|---|
| source bytes | 1,000,000 |
| elements (total, any kind) | 2,000 |
| nesting depth (`svg` = 1) | 16 |
| attributes per element | 32 |
| attribute value length | 20,000 characters |
| path commands per `path` | 4,096 (the format's own path limit) |
| emitted commands over the whole document | 40,000 |
| emitted parts | 512 |
| `points` pairs per polyline/polygon | 4,096 |
| coordinate magnitude, after transform | 32,768 (the format's coordinate range) |
| stroke width, after transform | 1 … 1,000 |
| numeric token: finite, at most 40 characters, no exponent beyond ±38 | |

Every number is parsed with a strict regex (`[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?`) and checked
with `Number.isFinite`. Units (`px`, `%`, `em`, …) are refused rather than assumed, with the one
exception of `px` on the root `width`/`height`, which are ignored for geometry anyway (the `viewBox`
decides the local frame).

### 6. Path data

Supported commands: `M m L l H h V v C c S s Q q T t Z z`. Relative forms are resolved against the
current point; `H`/`V` become line commands; `S`/`T` become full cubic/quadratic commands by
reflecting the previous control point (the SVG rule: when the previous command was not of the
matching type, the reflection point is the current point). Repeated coordinate sets after one
command letter are expanded, including the SVG rule that extra pairs after `M`/`m` are implicit
line commands. The first command must be a move.

**`A`/`a` elliptical arcs are refused**, with a message naming them. The authoring format's `path`
has no arc command, and the alternatives — flattening an arc into cubics, or substituting the
`arc` object kind — are both approximations of something the source said precisely. Converting
arcs is recorded as a known gap (§9) rather than guessed at.

### 7. Transforms

`transform` is parsed into a 2×3 affine matrix `[a b c d e f]` and composed down the tree
(`parent × child`), then flattened into the emitted coordinates. There is no transform in the
output: the catalog frame is flat.

Supported functions, and only these: `translate(tx[, ty])`, `scale(sx[, sy])`, `rotate(a[, cx, cy])`,
`matrix(a, b, c, d, e, f)`. **Refused:** `skewX`, `skewY`, any unknown function name, and any
transform list with more than 16 functions. A matrix whose determinant is 0 (a degenerate
projection) is refused.

How each kind survives flattening — stated here rather than left to the reader:

| Source element | Flattened to | Condition; otherwise refused |
|---|---|---|
| `path`, `polyline`, `polygon`, `line` | every point and control point multiplied by the matrix | always works: affine maps map Béziers to Béziers of the same degree |
| `rect` without `rx`/`ry` | native `rect` if the matrix is axis-aligned (`b = c = 0`, `a > 0`, `d > 0`); otherwise a closed 4-point `path` | a rotated rect is a path, not a rect |
| `rect` with `rx`/`ry` | native `rect` with `cornerRadius` | only under an axis-aligned *uniform* matrix (`\|a\| = \|d\|`); the format has one corner radius, so a non-uniform scale would change it into something the source did not say. Refused. `rx ≠ ry` is refused for the same reason. |
| `circle` | native `circle` under a conformal matrix (`a = d`, `b = -c`, i.e. rotation × uniform scale); native `ellipse` under an axis-aligned matrix (`b = c = 0`) | any other matrix turns a circle into a tilted ellipse, which the format cannot express (`ellipse` has no axis angle). Refused. |
| `ellipse` | native `ellipse` under an axis-aligned matrix | a rotated ellipse is refused, same reason |

"Axis-aligned" and "conformal" are tested with a tolerance of 1e-9 on the normalised matrix.

**Stroke width under a transform** is scaled by `sqrt(|det|)`, the geometric mean of the two scale
factors — which is exactly right under a uniform scale and an approximation otherwise. So: if the
matrix is not uniform (the two singular values differ by more than 1%) *and* the element has a
visible stroke, the element is refused. A non-uniform scale on a fill-only shape is fine.

### 8. Inherited presentation attributes

SVG inheritance is implemented explicitly, for the nine allowlisted properties only, with the SVG
initial values: `fill: black`, `stroke: none`, `stroke-width: 1`, `opacity: 1`, `fill-opacity: 1`,
`stroke-opacity: 1`, `fill-rule: nonzero`, `stroke-dasharray: none`, `stroke-linecap: butt`.

- `svg` and `g` push a style frame; a shape resolves each property by walking up the stack.
- `inherit` is supported (take the parent's resolved value). `initial`, `unset`, `revert`,
  `currentColor` and `context-fill`/`context-stroke` are refused — there is no cascade and no
  `color` property here to resolve against.
- `opacity` on a `g` **is not group opacity** in the SVG sense (which composites the group as one
  layer). The format has no group compositing. It is multiplied into each descendant's own
  `opacity` instead. That is a different result wherever shapes in the group overlap, so it is
  applied only when the group's `opacity` is 1 (no-op) — otherwise the element is refused, naming
  group opacity. Non-opaque groups are a known gap (§9).
- Colours: the eight palette names of the format, plus `#RGB` and `#RRGGBB` (normalised to
  `#RRGGBB`), plus `none`. `rgb()`, `hsl()`, CSS named colours outside the palette, `url(#…)` and
  `currentColor` are refused.
- Mapping to the format's style: `stroke` → `color` (with `extended.strokeOpacity`); `fill` → `fill`
  (`none` → `null`, with `extended.fillOpacity`); `stroke-width` → `width`, rounded, minimum 1;
  `opacity` → `opacity` in permille; `fill-rule` → `extended.fillRule` (0 nonzero, 1 even-odd);
  `stroke-linecap` → `extended.lineCap` (0 butt, 1 round, 2 square); `stroke-dasharray` → `dash`
  (positive integers only, at most 8 entries). An element with `fill: none` **and** `stroke: none`
  is dropped silently — it draws nothing in SVG either, and dropping it is not an approximation.

### 9. Known gaps (recorded, not worked around)

Each of these is a refusal with its own message, and belongs in the generated entry's
`simplifications` only if the author removes the feature from the source by hand:

- elliptical arcs (`A`/`a`) — the format has no arc path command
- gradients, patterns, filters, clip paths, masks — no paint servers in the format
- group opacity other than 1 — no group compositing
- skew, and any matrix that tilts a circle or an ellipse — no axis angle on `ellipse`
- `text`/`tspan` — text is authored, not imported, so that the author owns the wording and the font
- `use`/`defs`/`symbol` — no instancing in the format
- CSS of any kind, animation elements, markers, non-uniform scaling of a stroked shape

### 10. Output and review

The converter emits catalog `parts` (`{id, region, kind, geom, layer, style}`) and, on request, a
whole `entry.json` with the sidecar fields the README lists. Ids come from the source `id` attribute
when it is already a valid slug (`^[A-Za-z0-9][A-Za-z0-9_-]*$`, ≤ 64 characters) and is unique;
otherwise a generated `svg-<kind>-<n>`. A source `id` is never trusted as a slug without that check.
`layer` is the document order of the emitted part, so painter's order is preserved.

Every generated entry carries `reviewStatus: "not reviewed"` and a `provenance` block naming the
source file, its SHA-256 and its byte length. **Converting is not reviewing.** A converted figure is
untrusted until a person has watched it render; the README row and the generated entry both say so.

## Consequences

- Real drawings will be refused often, and that is the intent: the author fixes the SVG (flatten
  transforms, remove arcs, drop CSS) or draws the shape with `geometry.mjs`. The refusal message
  names the element, the attribute and the limit, so a fix is mechanical.
- `lessons/catalog/svg-import.mjs` is superseded. It stays for now because it is tracked and
  nothing imports it; removing it is a separate change for the owner.
- The test file lives beside the converter (`lessons/catalog/svg-to-catalog.test.mjs`) and runs
  under `node --test`. `vitest.config.ts` includes only `packages/**`, `tools/**` and `apps/**`, so
  this suite is **not** part of `npm run check` today. Adding `lessons/**/*.test.mjs` to that
  `include` is a one-line shared-file change left to the owner; until then the suite must be run
  explicitly. This is a gap, recorded here rather than hidden.
