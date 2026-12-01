# 0042 — Offline SVG converter for the catalog: security design and supported subset

- Status: accepted (authoring-time tooling only)
- Date: 2026-12-02
- Scope: `lessons/catalog/svg-to-catalog.mjs` (new), its test file, and the A02 row of `lessons/catalog/README.md`. Supersedes the stop-gap `lessons/catalog/svg-import.mjs`.
- Touches no wire format, no opcode, no schema, no renderer. Nothing here ships.

## Context

A02 in `lessons/catalog/README.md` asks for an offline way to turn a drawing into a catalog entry. The existing `svg-import.mjs` is a stop-gap: absolute commands only, no `transform`, no shapes, and no stated limits.

An SVG file is a classic injection surface (DTDs, entities, scripts, event attributes, CSS, URLs). The converter must be a **parser that refuses**, not a renderer that sanitises.

## Decision

The converter reads a local SVG and emits **only** existing `schemaVersion: 1` catalog `parts` (the descriptors `instantiate.mjs` expands), plus sidecar entry metadata. There is no new opcode, dialect, second compiler or parser dependency. Output goes through the unchanged `vession validate` and `vession compile`.

It is a **whitelist**. Anything not named below is refused by throwing `SvgRefusal`, which carries a reason and, where known, the element and attribute. **A refusal produces no output at all**: no partial entry and no best-effort shape. The CLI writes its output only after the whole document converts.

### 1. Lexical refusals

| Refused | Why |
|---|---|
| `<!` in any form: `<!DOCTYPE`, `<!ENTITY`, `<!ATTLIST`, `<![CDATA[`, `<!--` | No DTD, subset, entity declarations or CDATA. Comments are refused rather than skipped, so no comment-parsing state machine is needed. |
| `<?` processing instructions, including `<?xml ...?>` | No PI handling, no `xml-stylesheet`. |
| any `&` anywhere | No entity references of any kind. The subset has no text, so `&` has no legitimate use, and entity expansion is structurally impossible. |
| any non-whitespace text between tags | The subset carries no text. |
| a byte that is not valid UTF-8, or a NUL | |

There is no XML parser and no DOM. The converter tokenises `<…>` runs with its own scanner and never evaluates what it reads.

### 2. Elements

Allowed: `svg` (exactly one, the root), `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`. Namespace prefixes are refused.

Everything else is refused by name, explicitly including `script`, `foreignObject`, `style`, `image`, `use`, `text`, `tspan`, `defs`, `symbol`, `marker`, `pattern`, `linearGradient`, `radialGradient`, `filter`, `clipPath`, `mask`, `animate`, `set`, `switch`, `a`, `font` and `font-face`. `defs`, `symbol` and `use` are refused rather than inlined, because the authoring format has no instancing.

### 3. Attributes

Only the attributes listed per element are allowed. An unknown attribute is a refusal naming it.

- `svg`: `xmlns` (must be `http://www.w3.org/2000/svg`), `viewBox`, `width`, `height`, `version`, plus presentation attributes.
- `g`: `id`, `transform`, plus presentation attributes.
- `path`: `id`, `d`, `transform`, plus presentation attributes.
- `rect`: `id`, `x`, `y`, `width`, `height`, `rx`, `ry`, `transform`, plus presentation attributes.
- `circle`: `id`, `cx`, `cy`, `r`, `transform`, plus presentation attributes.
- `ellipse`: `id`, `cx`, `cy`, `rx`, `ry`, `transform`, plus presentation attributes.
- `line`: `id`, `x1`, `y1`, `x2`, `y2`, `transform`, plus presentation attributes.
- `polyline`, `polygon`: `id`, `points`, `transform`, plus presentation attributes.

The presentation allowlist is complete: `fill`, `stroke`, `stroke-width`, `opacity`, `fill-opacity`, `stroke-opacity`, `fill-rule`, `stroke-dasharray`, `stroke-linecap`.

Refused by name, with their own message: `style` (no CSS of any kind), `class`, any `on*` attribute, `href`, `xlink:href`, any `xlink:*` or `xml:*`, `xmlns:*` other than plain `xmlns`, `data-*`, `filter`, `clip-path`, `mask`, `marker-start`, `marker-mid`, `marker-end`, `font-*`, `transform-origin`, `pathLength`, `preserveAspectRatio`, `requiredFeatures` and `systemLanguage`.

### 4. No URLs, anywhere

No allowlisted attribute value may contain `url(`, `://`, `data:`, `javascript:`, or a backslash. A `#` is accepted only as the first character of a 3- or 6-digit hex colour. This is checked on the raw value **before** interpretation, so a value that would reach a paint server, filter, image or font is refused by its text alone.

### 5. Numeric limits

Exceeding any limit is a refusal.

| Limit | Value |
|---|---|
| source bytes | 1,000,000 |
| elements (total, any kind) | 2,000 |
| nesting depth (`svg` = 1) | 16 |
| attributes per element | 32 |
| attribute value length | 20,000 characters |
| path commands per `path` | 4,096 |
| emitted commands over the whole document | 40,000 |
| emitted parts | 512 |
| `points` pairs per polyline or polygon | 4,096 |
| coordinate magnitude, after transform | 32,768 |
| stroke width, after transform | 1 … 1,000 |
| numeric token | finite, at most 40 characters, no exponent beyond ±38 |

Every number is parsed with the strict regex `[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?` and checked with `Number.isFinite`. Units (`px`, `%`, `em`, …) are refused rather than assumed, except `px` on the root `width` and `height`, which are ignored for geometry because the `viewBox` sets the frame.

### 6. Path data

Supported commands: `M m L l H h V v C c S s Q q T t Z z`. Relative forms resolve against the current point. `H` and `V` become lines. `S` and `T` are reflected to full cubic and quadratic commands, following the SVG rule. Repeated coordinate sets are expanded, including the rule that extra pairs after `M` or `m` are implicit lines. The first command must be a move.

**`A` and `a` elliptical arcs are refused.** The format's `path` has no arc command, and both alternatives, flattening or substituting an `arc` object, approximate what the source states exactly. Arcs are a recorded gap (section 9).

### 7. Transforms

`transform` is parsed into a 2×3 affine matrix and composed down the tree (`parent × child`), then flattened into the emitted coordinates. The output has no transform.

Supported functions, and only these: `translate(tx[, ty])`, `scale(sx[, sy])`, `rotate(a[, cx, cy])`, `matrix(a, b, c, d, e, f)`. **Refused:** `skewX`, `skewY`, any unknown function, and any transform list with more than 16 functions. A matrix with determinant 0 is refused.

How each element survives flattening:

| Source | Output | Condition; otherwise refused |
|---|---|---|
| `path`, `polyline`, `polygon`, `line` | every point and control point multiplied by the matrix | always works: affine maps preserve Béziers |
| `rect` without `rx`/`ry` | native `rect` if axis-aligned (`b = c = 0`, `a > 0`, `d > 0`); otherwise a closed four-point `path` | |
| `rect` with `rx`/`ry` | native `rect` with `cornerRadius` | only under an axis-aligned **uniform** matrix (abs(a) = abs(d)) and with `rx = ry`; otherwise refused |
| `circle` | native `circle` under a conformal matrix (`a = d`, `b = -c`); native `ellipse` under an axis-aligned matrix | any other matrix is refused, since the format cannot express a tilted ellipse |
| `ellipse` | native `ellipse` under an axis-aligned matrix | a rotated ellipse is refused |

"Axis-aligned" and "conformal" are tested with a tolerance of 1e-9 on the normalised matrix.

**Stroke width under a transform** scales by `sqrt(|det|)`. If the matrix is not uniform (singular values differing by more than 1%) **and** the element has a visible stroke, the element is refused. A non-uniform scale on a fill-only shape is fine.

### 8. Inherited presentation attributes

Inheritance is implemented explicitly, for the nine allowlisted properties only, with SVG initial values: `fill: black`, `stroke: none`, `stroke-width: 1`, `opacity: 1`, `fill-opacity: 1`, `stroke-opacity: 1`, `fill-rule: nonzero`, `stroke-dasharray: none`, `stroke-linecap: butt`.

- `svg` and `g` push a style frame. A shape resolves each property by walking up the stack.
- `inherit` is supported. `initial`, `unset`, `revert`, `currentColor` and `context-fill` or `context-stroke` are refused, because there is no cascade and no `color` property.
- **Group opacity other than 1 is refused.** The format has no group compositing, and multiplying opacity into each child differs wherever children overlap. Opacity 1 is a no-op and is allowed.
- **Colours:** the eight palette names, `#RGB` and `#RRGGBB` (normalised to `#RRGGBB`), and `none`. `rgb()`, `hsl()`, other CSS names, `url(#…)` and `currentColor` are refused.
- **Mapping:** `stroke` → `color` (with `extended.strokeOpacity`). `fill` → `fill` (`none` → `null`, with `extended.fillOpacity`). `stroke-width` → `width`, rounded, minimum 1. `opacity` → `opacity` in permille. `fill-rule` → `extended.fillRule` (0 nonzero, 1 even-odd). `stroke-linecap` → `extended.lineCap` (0 butt, 1 round, 2 square). `stroke-dasharray` → `dash` (positive integers only, at most 8 entries).
- An element with `fill: none` **and** `stroke: none` is dropped silently. It draws nothing in SVG either.

### 9. Known gaps (refused, recorded, not worked around)

- elliptical arcs (`A`, `a`): the format has no arc path command
- gradients, patterns, filters, clip paths and masks: no paint servers
- group opacity other than 1: no group compositing
- skew, and any matrix that tilts a circle or ellipse: no axis angle on `ellipse`
- `text` and `tspan`: text is authored, not imported, so the author owns the wording and font
- `use`, `defs` and `symbol`: no instancing
- CSS of any kind, animation elements, markers, and non-uniform scaling of a stroked shape

### 10. Output and review

The converter emits catalog `parts` (`{id, region, kind, geom, layer, style}`) and, on request, a whole `entry.json`. A source `id` is used only if it matches `^[A-Za-z0-9][A-Za-z0-9_-]*$`, is at most 64 characters, and is unique. Otherwise an id `svg-<kind>-<n>` is generated. A source `id` is never trusted without that check. `layer` is the document order, so painter's order is preserved.

Every generated entry carries `reviewStatus: "not reviewed"` and a `provenance` block naming the source file, its SHA-256 and its byte length. **Converting is not reviewing.** A converted figure is untrusted until a person has watched it render.

## Consequences

- Real drawings will often be refused. That is intended: the author flattens transforms, removes arcs or drops CSS, or draws the shape with `geometry.mjs`. Each refusal names the element, attribute or limit, so the fix is mechanical.
- `lessons/catalog/svg-import.mjs` is superseded. It stays because it is tracked and nothing imports it; removing it is a separate change for the owner.
- The test file `lessons/catalog/svg-to-catalog.test.mjs` runs under `node --test`. `vitest.config.ts` does not include `lessons/`, so this suite is **not** part of `npm run check`. Adding it is a one-line shared-file change left to the owner. Until then the suite must be run explicitly. This gap is recorded here.
