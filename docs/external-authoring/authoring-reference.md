# Vession external authoring reference — `schemaVersion: 1`

**Status:** published contract for lesson sources written outside this repository (by a person, by
ChatGPT, Codex, Claude or any other agent). It describes the **existing** Vession authoring format
exactly as the compiler in `packages/authoring/` accepts it. It is a description, not a second
dialect: there is one authoring format and one compiler.

- Machine-readable schema: [`packages/authoring/schema/lesson.schema.json`](../../packages/authoring/schema/lesson.schema.json)
  (JSON Schema draft 2020-12, `$id: urn:vession:authoring:lesson:1`). Validate against it before delivery.
- Normative specifications: [`docs/spec/03-authoring-codec.md`](../spec/03-authoring-codec.md) §1 and
  [`docs/spec/02-wire-protocol.md`](../spec/02-wire-protocol.md) §2–§8. Where this page and the schema
  disagree, **the schema wins**; where the schema and the specifications disagree, that is a bug — report it.
- Compile decisions (ID numbering, string order, defaults): [ADR 0005](../decisions/0005-authoring-format-and-compiler.md).

This file is self-contained on purpose, so an agent with no access to the repository can author from
it alone. It is safe to paste whole into a prompt.

---

## 1. Hard rules

1. **Do not invent operations, object kinds, enum values or fields.** Only what is listed here exists.
   `additionalProperties: false` applies everywhere; an unknown key is a compile error, not a warning.
2. **No executable content.** A lesson carries data only: no scripts, no expressions beyond the bounded
   AST in §9, no URLs, no HTML, no `eval`. Lesson data is treated as untrusted at playback.
3. **No capability you were not told exists.** If a teaching idea needs something unsupported, author a
   passive (non-interactive) version that still teaches it, and report the gap in writing. Never imply a
   feature nearly works.
4. **Mathematics must be correct in every visible state**, including part-way through an animation and at
   the end of an interaction. A diagram that misrepresents a definition is a defect, not a simplification.
5. **Output exactly one JSON document.** UTF-8, no comments, no trailing commas, no duplicate keys,
   at most 10 MB.

---

## 2. Units, coordinates, identifiers

| Thing | Rule |
|---|---|
| Time | 1 tick = 100 ms. Ticks are integers. Authoring ticks are **absolute within their scene** (scene tick 0 = scene start). The encoder converts them to delta times. |
| Lesson duration | Sum of the `durationTicks` of the scenes named in `main`. Maximum 15000 ticks (25 min). A lesson over 9000 ticks (15 min) needs a player with `longlesson1` (added by the compiler). A branch scene is capped at 1800 ticks. |
| Event time | `0 <= tick < durationTicks` of its scene. Events must be listed in non-decreasing tick order; events sharing a tick run in listed order. |
| Coordinates | Integer logical units inside the scene's `view` box, origin top-left, **y increases downward**. Range ±32768. |
| Angles | Tenths of a degree (900 = 90°), positive clockwise on screen. |
| Opacity | Permille, 0–1000. |
| Fixed point | Simulation values and numeric labels are "milli" integers: 1000 = 1.0. |
| Identifiers | Slugs matching `^[A-Za-z0-9][A-Za-z0-9_-]*$`, at most 64 characters. Object ids are unique **within a scene** and are never reused after `DELETE`. Scene, question, asset, simulation and narration ids are unique lesson-wide. |

The compiler assigns the numeric wire ids; you never write them.

---

## 3. Document shape

```json
{
  "$schema": "../../packages/authoring/schema/lesson.schema.json",
  "schemaVersion": 1,
  "metadata": { },
  "main": ["scene-id", "..."],
  "scenes": [ ],
  "questions": [ ],
  "assets": [ ],
  "simulations": [ ],
  "narration": [ ]
}
```

`schemaVersion`, `metadata`, `main` and `scenes` are required. `questions`, `assets`, `simulations`
and `narration` are optional and may be empty arrays. `$schema` is optional and ignored by the compiler.

### metadata (all fields required)

| Field | Type | Notes |
|---|---|---|
| `lessonId` | slug | Stable. A review tool keeps it unchanged; do not rename it. |
| `revision` | integer ≥ 1 | |
| `title` | string | |
| `locale` | string | BCP-47, e.g. `en-IN`. Do not change the one you were given. |
| `classLevel` | integer ≥ 1 | School class 1–12. Required unless `audience` is given; with an audience, omit it (it is derived). |
| `audience` | object, optional | ADR 0145. `{"audienceVersion": 1, "stage": "school"\|"undergraduate"\|"postgraduate"\|"research"\|"professional", ...}`. School: `class` 1–12. Degrees: optional `year` 1–6 or `semester` 1–12. Professional: `proficiency` beginner/intermediate/advanced (required). Optional for all: `discipline`, `specialisation` (≤ 60 chars), `proficiency` (`unknown` allowed), `prerequisites` (≤ 12 × 80 chars). Engineering = a degree stage with an engineering `discipline`. Compiled to the classLevel audience code plus one `vession:audience/1` source reference; never write that reference yourself. |
| `teachingIds` | object, optional | ADR 0145 (amended). `{"topicId"?, "problemId"?, "conceptId"?}`, each 1 to 64 ASCII characters `A-Za-z0-9._:-` starting with a letter or digit. Use only ids your catalogue really has; never invent one. Lets a player's hint, practice and related-lesson actions know which problem or topic this is. Compiled to one `vession:ids/1` source reference; never write it yourself. |
| `subject`, `chapter`, `division` | string | |
| `objectives` | string[] | What the learner should be able to do afterwards. |
| `sourceRefs` | string[] | Attribution for every source used. Keep every entry you were given. |
| `layout` | `0` | The only layout profile in v1 (adaptive). |

### scenes[]

| Field | Type | Notes |
|---|---|---|
| `id` | slug | Unique. Scenes not listed in `main` are remediation/branch scenes. |
| `title` | string | Rendered in the title region; also produces the scene's `SCENE_INIT`. |
| `durationTicks` | integer ≥ 1 | |
| `view` | `[width, height]` | Optional, each 1–8192; default `[1000, 750]`. The diagram's local coordinate box. |
| `events` | event[] | See §4. Never write `SCENE_INIT` yourself — the compiler emits it. |

A scene change resets the board, the camera and all object ids. Nothing survives a scene boundary.
Every animation a scene starts must finish before the scene ends.

---

## 4. Events

Every event is `{"tick": <int>, "op": "<NAME>", ...fields}`. The fields are **named**, and every field
listed below is required for that op unless stated otherwise.

| `op` | Fields | Meaning |
|---|---|---|
| `ADD` | `id`, `kind`, `geom`, optional `parent` (slug or null), `layer` (int, or a name from the lesson's top-level `layers` map, ADR 0054), `style`, `chrome` | Create an object. See §5, §6. `chrome: "coach"` (the only value) marks the object as part of a tutor layer (character, speech bubble, banner, pointer) so a student can switch to Working only; never put the working, a formula or a label the student needs on a marked object. Vession's Teacher marks its own coach layer for you. |
| `SET_GEOM` | `id`, `geom` | Replace the whole typed geometry. Cancels a running `MORPH`. |
| `PATCH_STYLE` | `id`, `style` | Change style properties; a `null` value resets that property to its default. |
| `SET_VISIBLE` | `id`, `visible` (bool) | Hide/show without deleting. |
| `DELETE` | `id` | Remove the object (and a group's descendants). Later references are errors. |
| `CLEAR` | `scope` 0–3 | 0 all board objects, 1 diagram region, 2 content/example/caption, 3 compare regions. |
| `SET_LAYER` | `id`, `layer` (int) | Draw order; ties broken by creation order. |
| `ANCHOR` | `id`, `property` 1–3, `anchor` | Keep a label attached to geometry. See §7. |
| `REPARENT` | `id`, `parent` (slug or null), `layer` | No cycles. |
| `ANIMATE` | `id`, `property` 1–5, `to`, `duration`, `easing` 0–3 | See §8. |
| `REVEAL` | `id`, `duration`, `mode` 0–2 | Progressive appearance: 0 stroke drawing, 1 text grapheme, 2 fade. |
| `MORPH` | `id`, `geom`, `duration`, `easing` | Interpolate to another geometry of the **same type and topology**. |
| `FOCUS` | `id` (slug or null to reset), `duration`, `dim` 0–1000 | Dim everything else. |
| `CAMERA` | `region` (0, 5 or 6), `cx`, `cy`, `zoom`, `duration`, `easing` | Zoom 1000–8000 permille. |
| `CAMERA_FOLLOW` | `region` (0, 5 or 6), `id` (a root object), `zoom`, `duration`, `easing` | Capability `camera2` (ADR 0056). Eases to the object, then keeps it centred while it moves. A later `CAMERA` or `RESET_CAMERA` ends it. |
| `RESET_CAMERA` | `region` (0, 5 or 6) | |
| `HIGHLIGHT` | `id`, `color`, `width` ≥ 1, `duration` ≥ 1 | Transient outline overlay; does not change the object's own style. |
| `LAYOUT` | `mode` 0–3 | 0 adaptive, 1 diagram only, 2 text only, 3 compare. |
| `SET_TEXT` | `id`, `text` | Replace the text of a `diagramText`, `reflowText` or `formula`. |
| `EXPLAIN` | `id`, `text` | A local explanation attached to an object. |
| `CHECKPOINT` | `concept` (string) | Records that a concept was taught. Not a seek marker. |
| `QUESTION_SHOW` | `question` (slug), `policy` 0–1 | 0 optional: opens over the board and can be closed, 1 blocking checkpoint (can be skipped). |
| `OFFER` | `offer` (int id), `scene` (slug of an off-playlist scene), `label` 1–4, `window` (ticks, within the scene), `maxVisits` 1–3 | Optional example: a button during the window opens the target scene in the same player; Close or Continue returns to the exact moment. Main scene only, windows must not overlap or contain a blocking question; the target must hold no BRANCH, OFFER or blocking question. Needs capability `branchoffer1` (ADR 0144). |
| `BRANCH` | `question` (slug), `wrongScene` (slug), `maxVisits` 1–3 | Must follow a blocking `QUESTION_SHOW` at the same tick. |
| `SIM_START` | `sim` (slug), `policy` 0–2 | 0 passive, 1 pause for an explicit Continue, 2 optional exploration (the first student change pauses the clock). |
| `SIM_END` | `sim` (slug), `reset` (bool) | Geometry keeps its last simulated value unless `reset` is true. |
| `SET_VAR` | `sim` (slug), `variable` (int varId), `valueMilli` (int) | Author-driven change to a simulation input. |
| `NARRATE` | `cue` (slug) | Starts a narration cue; must match a `narration` entry's scene and `startTick`. |
| `STOP_NARRATION` | — | |
| `INTERACT` | see §10 | Object-First Interaction. |
| `END` | — | Optional, last event of the lesson only. |

---

## 5. Object kinds and their `geom`

`kind` is one of the names below; `geom` is a positional array of exactly the listed items.

| `kind` | `geom` |
|---|---|
| `circle` | `[cx, cy, r]` |
| `line` | `[x1, y1, x2, y2]` |
| `rect` | `[x, y, w, h, cornerRadius]` |
| `ellipse` | `[cx, cy, rx, ry]` |
| `path` | `[commands]` — each command `[0,x,y]` move, `[1,x,y]` line, `[2,cx,cy,x,y]` quadratic, `[3,c1x,c1y,c2x,c2y,x,y]` cubic, `[4]` close, `[5,rx,ry,rot,large,sweep,x,y]` elliptical arc (capability `path2`, ADR 0059). The first must be a move. |
| `polygon` | `[[[x,y], ...], closed]` |
| `diagramText` | `[x, y, text, anchor]` — anchor 0 start, 1 middle, 2 end. `y` is the text **baseline**. |
| `reflowText` | `[region, order, text]` — flowing text outside the diagram. |
| `formula` | `[region, order, latex]` — restricted notation; see the limitation in §12. |
| `image` | `[assetSlug, x, y, w, h, fit]` — `fit` is 0 (contain) in v1. |
| `group` | `[x, y, w, h, region, viewW, viewH]` |
| `arc` | `[cx, cy, r, startTenths, sweepTenths, sector]` |
| `arrow` | `[x1, y1, x2, y2, headSize]` |
| `graph` | `[x, y, w, h, xMinMilli, xMaxMilli, yMinMilli, yMaxMilli, stepXMilli, stepYMilli, series]` — series is a list of `[kind, data]`, kind 1 sampled points `[[xMilli,yMilli], ...]`, kind 2 an expression AST (§9) using variable id 0 as x. |
| `primitive3d` | `[x, y, w, h, shape, params]` or `[x, y, w, h, shape, params, options]` — shape 1 cube `[edge]` or cuboid `[width,height,depth]`, 2 sphere `[r]`, 3 cylinder `[r,h]`, 4 cone `[r,h]`, 5 molecule `[atoms,bonds]` (atoms and bonds as a wireframe), 6 approved model asset `[assetSlug]` (an edge-only descriptor, **not** a shaded mesh), 7 square pyramid `[base,height]`. The solid is centred in the box and scaled to fit; see §8a. The optional seventh value `options` is an integer 0–511, default 0 (omit it): bit 0 (value 1) wireframe, bit 1 (value 2) hide the dashed hidden edges, bit 2 (value 4) reserved and must be 0, bits 3–8 (`distance << 3`, distance 1–63) a perspective camera that many half-extents away (0 keeps the parallel projection). Curved solids ignore the camera. Cube, cuboid, pyramid, sphere, cylinder and cone draw neutral grey faces under the edges; there is no mesh shading, texture or lighting model. |
| `numericLabel` | `[x, y, valueMilli, decimals, prefix, suffix]` |

### 5a. Organic illustrations with `path` (use this first for any real object)

A `path` draws anything that is not a circle, line or box: an organ, an aerofoil, a vessel, a leaf, a bracket. Verified against the live schema, validator and renderer:

- Commands: `[0,x,y]` move, `[1,x,y]` line, `[2,cx,cy,x,y]` quadratic, `[3,c1x,c1y,c2x,c2y,x,y]` cubic, `[4]` close, `[5,rx,ry,rot,large,sweep,x,y]` elliptical arc to `x,y` (radii whole numbers >= 1, `rot` -360..360 degrees, `large` and `sweep` 0 or 1; `sweep` 1 turns clockwise on screen; radii too small are scaled up as in SVG). Several move commands make a compound path; give a hole the extended style `fillRule: 1` (even-odd). The first command must be a move; at most 4096 commands per path.
- Coordinates are in the scene's `view` box. To reuse a shape, author it in one local frame and expand it (scale, offset) while writing the JSON. The format has no instancing, so every copy is its own object with its own `id`.
- A **closed** path with a `fill` is a selectable region: the whole filled shape receives a tap. An open path is hit only on its stroke. Give every region a distinct `id`.
- Fill defaults to the browser's **nonzero** rule. Under Extended style (§12a below; capabilities `vector2`/`vector3`), `fillRule: 1` enables even-odd holes, `gradient` adds linear/radial fills, and `clipInset`/`maskOpacity`/`clipShape` clip objects cleanly. Arbitrary non-shape masks are still unsupported; for older compatibility or layered cut-aways, draw outer shapes first and inner shapes on higher layers.
- Colours may be palette names or any `#RRGGBB`; `opacity` applies to the whole object (stroke and fill together). Use `dash` for hidden or imaginary lines. A thick open path drawn twice (a wide black stroke under a narrower coloured one) gives an outlined tube such as a vessel or pipe.
- `MORPH` between two paths needs the same command list shape (same count and command types); otherwise swap versions with `SET_VISIBLE`.

Worked example, a closed cubic shape with a tap interaction (a complete cross-section is in `lessons/catalog/heart-cross-section/entry.json` and `samples/human-anatomy-college/lesson.json`):

```json
{"tick":10,"op":"ADD","id":"chamber-a","kind":"path","layer":3,
 "geom":[[[0,140,238],[3,140,196,175,176,218,178],[3,244,180,256,194,256,218],[1,256,292],[3,225,304,185,302,163,287],[3,145,274,140,258,140,238],[4]]],
 "style":{"color":"black","fill":"#C9DDF5","width":3,"extended":{"alt":"Upper chamber, receives blood"}}}
{"tick":10,"op":"REVEAL","id":"chamber-a","duration":12,"mode":2}
{"tick":60,"op":"INTERACT","interaction":1,"mode":1,"object":"chamber-a","target":null,
 "prompt":"Tap the upper chamber.","flags":1,"snap":0,"bounds":[],
 "success":"Correct: it receives the incoming blood.","retry":"Look for the upper blue chamber."}
```

Reveal filled shapes with `mode` 2 (fade); `mode` 0 draws only the outline progressively.

**Regions** (for `reflowText`, `formula` and `group`): 0 diagram, 1 title, 2 content, 3 example,
4 caption, 5 compare-left, 6 compare-right. `reflowText` and `formula` must be root objects (no `parent`).

Layout: title is a band across the top, caption a band across the bottom; the diagram and the
content/example regions share the middle — side by side at ≥ 768 CSS px (roughly 55/45), stacked with
the diagram on top below that.

> **Known limitation — one text object per region at a time.** Blocks in the same region are drawn at
> the same position and overlap. `order` sorts them but does not stack them. Use `title`, `content`,
> `example` and `caption` for at most four simultaneous text blocks, and `SET_TEXT` to update one in
> place. See `packages/runtime/src/render/svg.ts` (`renderText`).

---

## 6. Style

`style` is an object; every property is optional. On `ADD`, omitted properties take the defaults; on
`PATCH_STYLE`, omitted properties are left alone and `null` resets to the default.

| Property | Value | Default |
|---|---|---|
| `color` | palette name or `#RRGGBB` | `black` |
| `fill` | palette name, `#RRGGBB`, or `null` for transparent | transparent |
| `width` | integer ≥ 1 (logical units) | 2 |
| `opacity` | 0–1000 | 1000 |
| `rotation` | signed tenths of a degree | 0 |
| `dash` | array of positive integers; `[]` is solid | solid |
| `fontSize` | `[0, token 0..7]` or `[1, size]` | body / 24 logical units for diagram text |
| `extended` | `{ fontWeight: 400\|600\|700, fontRole: 0..3, alt: string, lineCap: 0..2, lineJoin: 0..2 (0 miter, 1 round, 2 bevel; capability `vector3`) }` | regular, sans |

Palette: `black` `#000000`, `white` `#FFFFFF`, `blue` `#0057B8`, `red` `#C62828`, `green` `#007A42`,
`orange` `#B84D00`, `purple` `#6A1B9A`, `teal` `#007C83`. Font tokens: 0 body, 1 small, 2 subtitle,
3 title, 4 large, 5 tiny diagram label, 6 equation, 7 emphasis. Font roles: 0 sans, 1 serif, 2 mono,
3 handwriting.

**Visual defaults to keep:** a white board, black strokes and text, colour used sparingly and never as
the only signal (always say it in words too).

---

## 7. Anchors

`ANCHOR` keeps one object attached to another: `{"op":"ANCHOR","id":"label","property":1,"anchor":["chord",4,0,0,-25]}`.

- `property`: 1 the object's position, 2 a line's start, 3 a line's end.
- `anchor`: `[sourceSlug, kind, param, offsetX, offsetY]`, or `null` to detach.
- `kind`: 1 centre, 2 start, 3 end, 4 midpoint, 5 point on a circle's edge at `param` tenths of a degree.
- The anchored object and its source must share the same parent. Anchors may not form a cycle.

### 7a. Teaching pointer recipe (existing operations only)

To tie an explanation to one part, add an `arrow`, pin its end to the part, reveal it, highlight the part, then hide the arrow when the
explanation moves on. The anchor is solved against animated geometry, so the arrow follows a part that moves:

```json
{"tick":10,"op":"ADD","id":"cue-1","kind":"arrow","geom":[470,345,470,345,14],"layer":20,"style":{"width":3}}
{"tick":10,"op":"ANCHOR","id":"cue-1","property":3,"anchor":["wheel-front-hub",1,0,0,0]}
{"tick":10,"op":"REVEAL","id":"cue-1","duration":6,"mode":2}
{"tick":16,"op":"HIGHLIGHT","id":"wheel-front-hub","color":"black","width":6,"duration":30}
{"tick":46,"op":"SET_VISIBLE","id":"cue-1","visible":false}
```
Reveal 3–8 ticks, hold 10–30 ticks, one active pointer by default. The arrow and the target must share a parent (both root). Name the
exact id; do not point by guessing. Authoring helper `lessons/catalog/cue.mjs` also offers a vector hand (`mode: 'hand'`, a closed `path` anchored with `property` 1, always pointing up) and an L-shaped leader (`route: 'elbow'`, two lines, for a **stationary** target only). Not supported: a hand that rotates, an elbow that follows a moving part, anchors that follow a rotating 3D solid.

---

## 8. Animation

`ANIMATE` properties: 1 translation (`to` is `[x, y]`, an offset from the base geometry, starting at
`[0,0]`), 2 rotation (tenths, clockwise), 3 scale (permille, positive), 4 opacity (permille), 5 3D orientation
(`[yawTenths, pitchTenths]`). Easing: 0 linear, 1 ease-in, 2 ease-out, 3 ease-in-out. `duration` is in ticks
(10 = 1 second); `duration` 0 sets the value at once. The player samples every animation at fractional ticks on each
frame, so motion is smooth although ticks are 100 ms; nothing is stored per frame.

Two animations may not overlap on the same property of the same object. An animation may not run past
the end of its scene. `MORPH` needs the same geometry type and the same topology (same point count);
otherwise hide and show instead.

---

## 8a. Motion and projected solids — copyable examples

Pace guidance: 0.3–0.8 s (3–8 ticks) for an ordinary reveal, 1–3 s (10–30 ticks) for a meaningful change, then hold.
All examples below illustrate the valid `schemaVersion: 1` motion and projected-solid grammar.

```json
{"tick":0,"op":"ADD","id":"rim","kind":"circle","geom":[300,180,100],"style":{"width":3}}
{"tick":0,"op":"REVEAL","id":"rim","duration":30,"mode":0}
```
Draw a circle progressively over 3 s (`mode` 0 is stroke drawing; 2 is a fade; 1 reveals text).

```json
{"tick":80,"op":"ANIMATE","id":"figure","property":1,"to":[70,0],"duration":20,"easing":3}
{"tick":101,"op":"ANIMATE","id":"figure","property":1,"to":[70,-30],"duration":20,"easing":3}
```
Move along x, then y. `to` is an offset from where the object was authored. Animate a `group` to move its children together.
A second animation on the same property must start after the first one ends (the example starts one tick later).

```json
{"tick":150,"op":"ANIMATE","id":"spoke","property":2,"to":3600,"duration":40,"easing":3}
```
A full clockwise turn (3600 tenths = 360°; use a negative value for anticlockwise). Every object turns and scales about a **pivot** (ADR 0032 and 0033; `rotationPivot` in `packages/runtime/src/render/elements.ts`):

| Object | Pivot |
|---|---|
| circle, ellipse, arc, text | its own centre or anchor point |
| rectangle | its middle |
| **line, arrow** | its **first endpoint** (the tail), so a radius or hand drawn from the centre outwards turns correctly |
| **path, polygon** | the centre of the bounding box of **all** its command points, control points and move commands included |
| group | the centre of its `[x,y,w,h]` rectangle; its children move with it |

To turn several parts about one point, give each path the same bounding box by appending two bare move commands at the same two corners (they draw nothing). `lessons/catalog/airfoil-profile/entry.json` does this so the profile, chord line and camber line all turn about mid-chord. A circle or text label cannot share such a pivot: move it with `ANIMATE` property 1 or hide it. Rotate only when the turn shows something; never spin a plain circle.

```json
{"tick":0,"op":"ADD","id":"cube","kind":"primitive3d","geom":[20,50,260,260,1,[130]]}
{"tick":0,"op":"ANIMATE","id":"cube","property":5,"to":[350,250],"duration":0,"easing":0}
{"tick":30,"op":"ANIMATE","id":"cube","property":5,"to":[3950,250],"duration":40,"easing":3}
```
A projected cube, set to the standard view (yaw 35°, pitch 25°) at once, then turned one full circle (+360° of yaw). Orientation
is `[yawTenths, pitchTenths]` and starts at `[0,0]`, a straight-on view, so set the pose at the tick the solid appears. Yaw turns
about the vertical axis, positive pitch tilts the top towards the viewer. The projection is orthographic: label dimensions with
text, never imply it is to scale. Visible edges are solid and hidden edges dashed. Shapes: 1 cube/cuboid, 2 sphere, 3 cylinder,
4 cone, 7 square pyramid (§5). The sphere carries an equator, latitudes, meridians and two marked points so a turn is visible.
Available through the `options` value (§5): wireframe, hidden-edge control and a perspective camera. Not available: labels attached to projected vertices, a free 3D camera, shaded mesh import (a model asset draws edges only).

```json
{"tick":215,"op":"INTERACT","interaction":1,"mode":5,"object":"chord","target":"rim",
 "prompt":"Drag the blue chord up or down to find the longest chord.","flags":9,"snap":6,"bounds":[],
 "success":"It passes through the centre, so it is a diameter, the longest chord.",
 "retry":"Not yet. Keep moving the chord towards the centre O."}
```
Direct chord drag (§10, mode 5): `object` is a horizontal `line`, `target` the `circle`, `snap` the tolerance in logical units
(here 6 of a radius of 100). Follow it with a `MORPH` of the chord to the diameter so a student who skips still sees the answer.

```json
{"tick":85,"op":"INTERACT","interaction":2,"mode":6,"object":"cube","target":null,
 "prompt":"Drag the cube to turn it and look at every face.","flags":9,"snap":90,"bounds":[],
 "success":"Every face is the same square.","retry":"Keep turning. Drag across the cube."}
```
Direct solid rotation (§10, mode 6): `snap` is the total degrees of turning that completes it; `0` makes it optional exploration
that ends on Enter or Skip.

---

## 8b. Looping motion and path following (ADR 0037; rendered once in a demo, not yet in a reviewed lesson)

- `ANIMATE_REPEAT`: `{"op":"ANIMATE_REPEAT","id":"head","property":1,"to":[-120,0],"duration":20,"easing":3,"repeat":8,"mode":1,"delay":0}`.
  `repeat` 1–1024 (no infinite loop; compute the count from the scene length), `mode` 0 restart, 1 ping-pong, `delay` in ticks.
  The whole motion `delay + duration × repeat` must fit inside the scene. An even ping-pong count ends where it began.
- `PATH_FOLLOW`: `{"op":"PATH_FOLLOW","id":"pin","path":"orbit","start":0,"end":1000,"duration":40,"easing":0,"flags":0,"repeat":4}`.
  `start`/`end` are 0–1000 by arc length; `flags` 1 face the tangent, 2 reverse, 4 ping-pong. The path is an ordinary `path` object,
  copied when the event runs (moving it later does not move the follower); only its **first subpath** is followed. The follower starts
  at its own position, so author it at the path's start point (for `ellipsePath`, the rightmost point).
- **Known limit (seen in a render):** an `ANCHOR`ed line does **not** follow an object that is being animated or path-followed; the
  anchor uses the base geometry. Do not draw a connecting rod this way; omit it or use `MORPH` steps and say so.
- Events must stay in tick order, and text needs a higher `layer` than the shapes under it.

## 9. Simulations

A simulation gives the student live, bounded control over named variables, which drive authored object
geometry through expressions. The runtime, not the lesson, does the arithmetic.

```json
{"id":"chord","templateId":1,"description":"Circle and chord",
 "variables":[[0,"Radius",10000,80000,1000,39000],[1,"Offset fraction",-1000,1000,10,500]],
 "bindings":[["chord-line",4,[3,[0,300000],[4,[0,160000],[6,[3,[0,1000],[4,[1,1],[1,1]]]]]]]]}
```

- `templateId`: 1 circle-chord, 2 coordinate graph, 3 number classification, 4 triangle angle,
  5 primitive-3D exploration, 6 bounded projectile playback, 7 braking, 8 harmonic spring,
  9 small-angle pendulum, 10 bouncing ball, 15 bounded DC resistor circuit, 18 bounded static beam (see playback sections below).
- `variables[]`: `[varId, name, minMilli, maxMilli, stepMilli, initialMilli]`. Values are milli
  (1000 = 1.0); the step must be positive and the initial value must be in range and on the grid.
  Templates 6 through 10 and 15 instead use the explicit fixed parameter scales listed below.
- `bindings[]`: `[objectSlug, propertyId, expression]`. Bindable property ids: 1 x, 2 y, 3 radius,
  4 x1, 5 y1, 6 x2, 7 y2, 8 width, 9 height, 10 rotationTenths, 11 angleStartTenths,
  12 angleSweepTenths, 13 numeric value (milli). The object must be in the scene that starts the
  simulation, and its type must accept that property.
- **Expression AST** (all operands milli): `[0,constant]`, `[1,varId]`, `[2,a,b]` add, `[3,a,b]`
  subtract, `[4,a,b]` multiply, `[5,a,b]` divide, `[6,a]` sqrt, `[7,a]` sin (degrees), `[8,a]` cos
  (degrees), `[9,a,b]` min, `[10,a,b]` max, `[11,a]` abs, `[12]` scene time, `[13,a,b]` remainder, `[14,a]` e^x, `[15,a]` natural log, `[16,a]` log10, `[17,a]` asin, `[18,a]` acos, `[19,a]` atan, `[20,a,b]` pow.
  Depth ≤ 16, nodes ≤ 128. Nothing else is
  allowed; there is no variable-to-variable reference and no cycles.
- **Scene time** (`[12]`, ADR 0036) is scene-local playback time in milli ticks — tick 3 is `3000` —
  clamped to the scene duration. It is valid **only inside a simulation binding**; in a graph plot
  expression it is rejected. `[13,a,b]` is a non-negative remainder and needs a positive `b`, so
  `[13,[12],[0,20000]]` is a 2-second sawtooth. A binding that reads scene time is re-evaluated every
  frame and never stored, so it drives continuous motion without a `SET_GEOM` keyframe staircase; an
  `ANIMATE` on the same property overrides it. Any lesson using `[12]` requires the `motion2`
  capability and will not play on an older runtime.
- **Scientific operators** (`[14,a]` exp, `[15,a]` ln, `[16,a]` log10; ADR 0048) take a milli operand
  and return milli, rounded to 0.001 at each node. `[14,x]` needs `x <= 20000` (20.0); `[15,x]` and `[16,x]`
  need `x >= 1` (0.001); a literal outside that is a compile error and a computed one fails the binding
  at runtime, keeping the last valid picture. They work in bindings and graph plots, take dimensionless
  operands only, and make the lesson require `expr2`. Sigmoid is `[5,[0,1000],[2,[0,1000],[14,[3,[0,0],x]]]]`;
  pH is `[3,[0,0],[16,c]]`; `b^y` for `b>0` is `[14,[4,y,[15,b]]]` (about 0.05% error). Not available:
  so tiny values such as exp(-8) collapse to 0 (inverse trig `[17..19]` and `pow` `[20]` from ADR 0052 are listed in the additions section below). Not available: hyperbolic functions, rounding functions and anything finer than milli.
- A simulation must be started in exactly one scene.

Templates 1 and 4 also render their own small diagram with a draggable handle **when the simulation
declares at least two variables** (first = radius or angle A, second = offset fraction or angle B).
With one variable only, the player shows sliders and the authored board objects alone.

---

## 10. Object-First Interaction (`INTERACT`)

A student acts on the real object on the board, not on a control beside it. All ten fields are required.

```json
{"tick":330,"op":"INTERACT","interaction":1,"mode":1,"object":"chord-centre","target":null,
 "prompt":"Tap the longest chord.","flags":1,"snap":0,"bounds":[],
 "success":"It passes through the centre, so it is a diameter — the longest chord.",
 "retry":"Compare the three chords: the longest passes through the centre."}
```

| Field | Value |
|---|---|
| `interaction` | integer ≥ 1, unique across the whole lesson |
| `mode` | 1 tap-select, 2 drag-move, 3 drag-drop, 4 tap-reveal, 5 chord-drag, 6 rotate-solid, 8 drag-param (drag the object to set a bounded simulation variable; see ADR 0037 §3 and the registry; not yet shown in a reviewed lesson), 7 pick-face (a convex `primitive3d` only: `target` is the **one-based** index into its face list, cube/cuboid `x+ x- y+ y- z+ z-`, square pyramid `base side0 side1 side2 side3`; only a visible face can be picked; a sphere, cylinder or cone is rejected) |
| `object` | the slug of an object already visible on the board |
| `target` | drag-drop and chord-drag (the circle); `null` otherwise |
| `prompt` | the on-board instruction (required, non-empty) |
| `flags` | bitmask 0–31: 1 blocking (pause the clock until done or skipped), 2 move on x only, 4 move on y only, 8 keep the outcome until the next redraw, 16 free angle (chord-drag only: the chord may be dragged to any angle instead of staying horizontal) |
| `snap` | drag-drop snap radius in logical units; chord-drag tolerance for the longest chord in logical units (above 0); rotate-solid total degrees of turning that completes it (0 = exploration); 0 otherwise |
| `bounds` | drag-move only: `[minX, minY, maxX, maxY]`; `[]` otherwise |
| `success` | what the student is told when it is done (for tap-reveal, the text revealed) |
| `retry` | what is said after a wrong action |

Rules the authoring review enforces:

- The object must be **visible before** the interaction starts (add it at an earlier tick).
- `prompt`, `success` and `retry` must all be present; `retry` must not simply repeat `prompt`.
- A **blocking** interaction may not be the only teaching in its scene: a student who skips it must
  still learn the idea from the drawing, text or narration.
- One interaction is active at a time. There is no arbitration between overlapping ones.

**Supported today:** tap-select, tap-reveal, bounded drag-move, drag-drop with snap, chord-drag on a
circle's chord, rotate-solid and pick-face on a `primitive3d`; automatic pause
and resume; keyboard routes (Enter/Space, arrow keys) and a Skip control; a 44-px touch pad added
automatically around small targets; transparent hotspot shapes over an image.

**Not available — never author these:** free 2D resize/rotate handles on an object
(deferred; a size or angle can be dragged only through a bound simulation variable with `DRAG_PARAM` mode `8`, ADR 0037 §3); pinch-zoom of an object (the player has a view-only zoom, 1x to 8x, that a lesson cannot author); picking an edge or vertex, picking on curved solids, or dragging a point in 3D (unsupported; face picking on convex solids is mode 7); freehand or handwritten answers and dragging terms in an equation (unsupported).
Student movement is a **transient visual offset**: it never changes the lesson's geometry or state, so
an interaction cannot make the drawing semantically different afterwards. If a concept needs that,
author the result as an authored step and say so.

---

## 11. Questions, assets, narration

**questions[]** — `{id, kind, prompt, options, correct, explanation, concept}`.
Kind 1 MCQ (2–6 options, `correct` is a zero-based index), 2 multi-select (2–6 options, `correct` is a
sorted array of indices), 3 numeric (`options` empty, `correct` is `[expectedMilli, toleranceMilli]`).
`explanation` is required, and should say *why*, not just "correct". These are practice questions
judged locally; they are not an examination.
Optional teaching details (ADR 0148; older players ignore them): `optionFeedback` (one entry per option: 1–400 characters naming the
misconception behind each wrong option, `null` for a right one; not for numeric), `hints` (1–3, each up to 300 characters, never the answer),
`difficulty` (`easy`, `medium`, `hard`), `questionId` and `conceptId` (ids the host app stores, same shape as `teachingIds`), and `reviewAt`
(`{scene, tick}` on the main playlist: where the lesson teaches this, used by *Explain again*). Never invent an id.

**assets[]** — `{id, kind, sha256, sizeBytes, mime, width, height, durationTicks, alt}`. Kind 1 image,
2 audio, 3 model, 4 cached deformation, 5 live cloth description (experimental, `cloth1`, `vession.cloth1` JSON of at most 64 KiB, ADR 0090; a cloth with no interactive inputs and no world coupling may set `fallback` to the SHA-256 of a kind-4 asset in the same list, shown when live cloth is unavailable; kinds 4 and 5 are named only by a Pure 3D `MODEL` version 4 object), 6 region declaration (experimental, `regions1`, `vession.regions1` JSON of at most 64 KiB, one per lesson, ADR 0100: `{format, version: 1, regions: [{id, centre, radius, neighbours, assets: [{role, variants: [{asset, triangles}]}]}]}` where `asset` is the number of a kind 3 asset in source order, most detailed first), 7 live particle declaration (experimental, `particles1`, `vession.particles1` JSON of at most 64 KiB, ADR 0102; placed by a Pure 3D `MODEL` version 4 anchor object, `params` `[asset number, size, triangles]`: `{format, emitters: [{id, effect: smoke|spray|dust|airflow, seed, offset?, direction?, bone?, opening?: {keys: [[tick, 0..1]]} | {valve: {objects, fullAngleDeg}}, interactive?}], fallback?}`; illustrations only, so say that in a label), 8 coupled world (experimental, `coupling1`, `vession.coupling1` JSON of at most 64 KiB, one per lesson, `durationTicks` 1..100, ADR 0104; placed by a Pure 3D `MODEL` version 4 anchor object: `{format, version: 1, rigid?, articulated?: {rig, arms: [{upper, lower, effector, pole, flex, keys? | follow?, offset?, onUnreachable?: stop|release, recoverTicks?}]}, inputs?: [{key, min, max}] (host controls: a hinge angle or a kinematic body position), events?: [{tick, values}], bind: [{object, id, rotate?}]}`. `bind.object` is the 0-based position of a root spatial object among that scene's `SPATIAL_OBJECT` events and `id` a rigid body id or `<rig id>.<bone or effector>`. A kind 5 cloth with `coupling: "world"` in the same scene joins it. Coupling is one way (rigid, then arms, then cloth). Give bound objects `MOVE` tracks as the recorded alternative for hosts without the module). 9 live physics (experimental, `physics1`, `vession.physics1` JSON of at most 64 KiB, at most four per lesson, `durationTicks` 1..600, ADR 0120; placed by a Pure 3D `MODEL` version 4 anchor object: `{format, version: 1, gravity?, bodies: [{id, mode: static|kinematic|dynamic, shape: {kind: box, half} | {kind: sphere, radius} | {kind: capsule, radius, halfHeight}, position, orientation?, mass?, friction?, restitution?}] (1..48), joints?: [{id, kind: fixed|hinge|slider, a, b, anchorA, anchorB, axis?, limits?}], vehicles?: [{id, start: {x, z, yawDeg?, speed?}, mass, wheelbase, trackWidth, wheelRadius, wheelWidth, comHeight, springRate, compressionDamping, reboundDamping, restLength, travel, friction, engineForce, brakeForce, maxSteerDeg, speedLimit}] (at most 2), events?: [{tick, set}], inputs?: [{key, min, max}], bind: [{object, id, rotate?}]}`. Input keys are `<vehicle>.throttle|brake|steer`, `<joint>.speed` or `<body>.<force, torque, impulse or position field>`. `bind.object` counts as for kind 8; `id` is a body, a vehicle (its ground point) or `<vehicle>.hub_fl|fr|rl|rr` and `<vehicle>.spin_fl|fr|rl|rr`. Give bound objects `MOVE`/`ROTATE` tracks as the recorded alternative). A kind 3 GLB compressed with `EXT_meshopt_compression` uses mime `model/gltf-binary+meshopt` (experimental, `meshopt1`, ADR 0113; hash the compressed file). With KTX2 textures use `model/gltf-binary+ktx2` or `model/gltf-binary+meshopt+ktx2` (experimental, `ktx2tex1`). `sha256` is 64 lowercase hex characters of the exact file. Unused dimensions are 0.
`alt` is required for anything meaningful. Image assets are PNG, JPEG, WebP or GIF (`image/png`, `image/jpeg`, `image/webp`, `image/gif`) and the player checks that the bytes match. **SVG is not accepted as an asset and is never rendered at runtime**: draw vector artwork as native `path` objects (§5a). For 2D `primitive3d` shape 6, a kind-3 model asset is an edge-only descriptor; for Pure 3D (`spatial3d` `SPATIAL_OBJECT` `MODEL`), a bounded GLB model asset is shaded by the optional GPU renderer while the vector fallback shows a fitted box. **A lesson never contains a URL**: the delivery manifest maps
assets to locations. Do not invent an asset you cannot hash; prefer drawing with vector primitives.

**narration[]** — `{id, scene, startTick, durationTicks, text, audio, offsetTicks}`. `audio` is an
asset slug or `null` for text/TTS only; `offsetTicks` is 0 unless a recording starts partway in. Cues
within a scene must not overlap, and `startTick + durationTicks <= durationTicks` of the scene. Each
cue needs a matching `NARRATE` event at its `startTick` in its scene. The same text is the caption, so
the lesson must still teach with the sound off.

---

## 12. Limits and known limitations

Hard caps (exceeding one is a compile error): main ≤ 15000 ticks, branch ≤ 1800; ≤ 100 scenes;
≤ 50 000 events; ≤ 2000 live objects per scene; ≤ 4096 path commands; ≤ 100 000 points;
nesting depth ≤ 16; ≤ 10 000 strings, each ≤ 16 384 bytes; ≤ 200 questions; ≤ 50 simulations with
≤ 32 variables and ≤ 128 bindings each; ≤ 128 assets; canonical lesson ≤ 2 MB.

Limitations worth planning around:

- **No arbitrary non-rectangular mask shapes or arbitrary-topology morph** (§5a / §12a). Use `clipInset`, `maskOpacity`, or `clipShape` for supported clipping/masks, and build arbitrary cut-aways from layered closed paths.
- **Verified vs unverified:** layered organic paths, a tap on a filled path, pause and resume, and rotation about a path's bounding-box centre were watched in a desktop browser. `FOCUS` dimming, touch and stylus input and screen readers are **not** verified; do not rely on dimming alone to show what matters.
- **One text block per region** (see §5).
- **Formula rendering uses lazy KaTeX MathML**, with a readable text fallback on load or parse failure. Browser verification remains pending.
- **Diagram label size scales with the diagram.** On a 320-px-wide phone a 24-unit label can fall below
  12 CSS px. Keep the `view` box tight around the drawing and set `fontSize` `[1, 30]` or larger on
  diagram labels.
- **A wrong tap in `TAP_SELECT` is silent**: only the named object responds, so `retry` is not shown in
  that mode. Phrase the `prompt` so the student knows what to look for.
- Touch, stylus, physical devices and screen readers are **not yet verified** for interactions.

---

## 13. Validate before you deliver

Validate against the JSON Schema with any draft 2020-12 validator. Inside this repository:

```powershell
npm run vession -- validate lessons/examples/<lessonId>.json
```

```powershell
npm run vession -- compile lessons/examples/<lessonId>.json --out local/<lessonId>.ves --manifest local/<lessonId>.manifest.json
```

```powershell
npm run caretaker -- review --lesson <lessonId>
```

Every diagnostic carries a JSON Pointer into your source, for example
`/scenes/0/events/3/geom/2`, so an error names the exact field. No bytes are produced when there is an
error. The same source always compiles to the same bytes.

See [`README.md`](README.md) in this folder for where to put the file and how it is reviewed.
# Vector paint extension

FORMULA now lazily loads KaTeX 0.16.22 and renders native MathML with trust disabled.
Inputs are limited to 4096 characters, 100 macro expansions and size 20; parse or load
failures retain the readable text fallback. No external font or CSS fetch is needed.
The shared engine module is separate from lesson bytes. Browser appearance remains unverified.

Projected assemblies use primitive3d shape 8 with parameters `[parts,explodePermille,extent]`.
Each part is `[name,parentIndex,shape,dimensions,positionXYZ,rotationYawPitchRollTenths,explodeXYZ]`.
Names are unique slugs; parents precede children (-1 for roots); at most 64 parts.
Shapes are cuboid 1 (three dimensions) or pyramid 7 (two dimensions). Explode is 0–1000.
MORPH preserves names, parents, shapes and dimension counts. PICK_FACE selects a one-based
part index. Capability `assemblies` is required. Depth sorting is approximate for intersecting parts.
Procedural motion helpers live in `lessons/catalog/motion.mjs`; generators write native sources
under `local/lessons/`. `heart-two-state` provides relaxed/contracted ventricular cavity geometry.
DRAG_PARAM can drive 2D rotation and size through existing simulation bindings. Learner edits
are discarded on seek/restart; authored values are reconstructed. Browser verification is pending.

Styles may include `extended.strokeOpacity` and `extended.fillOpacity` (0–1000),
and `extended.fillRule` (0 nonzero, 1 even-odd). These multiply the object's overall opacity.
`extended.gradient` selects 0 none, 1 linear, or 2 radial. The first stop uses `fill`;
`extended.gradientColor` is the second stop as a packed RGB integer (0–16777215).
`extended.gradientAngle` is the linear direction in tenths of a degree (-3600–3600).
Gradients use the object's bounding box. These fields require the `vector2` capability;
older lessons retain their existing encoding. `extended.clipInset` (0–499 permille)
clips to an inset rectangle in the object's bounding box. `extended.maskOpacity`
(0–1000) applies a uniform rectangular opacity mask. Arbitrary shape masks are not
implemented. These effects currently apply to drawable objects, not group containers;
degenerate zero-area bounds are unsuitable for them. Compilation has been checked.

**Clip shape (`extended.clipShape`, capability `vector3`, ADR 0044).** Set it to the id of
another object and the styled object is drawn only where that shape covers it. Rules, all
checked by `vession validate`: the shape is added **before** it is referenced; it is a
`circle`, `rect`, `ellipse`, `path` or `polygon`; it has the **same parent** as the clipped
object; it is not itself clipped, and a shape in use cannot be clipped later (no nesting);
an object cannot clip itself; a group can be clipped (capability `clip2`, ADR 0058) and is then shown through the window as one unit. Set it with
`ADD` or `PATCH_STYLE`. Because `extended` is replaced as a whole, a later `PATCH_STYLE`
whose `extended` omits `clipShape` removes the clip. The shape stays an ordinary object:
it is drawn as authored, so hide it (`SET_VISIBLE`) or give it no stroke if only the
window should show. The window is fixed in the parent's coordinates: animating the
**clipped object's** translate or scale slides it through the window. The window itself moves
when the shape's geometry changes (`SET_GEOM`, `MORPH`, a simulation binding) or when the
shape is animated (translate, scale, rotate). `clipShape` wins over `clipInset` on the same
object (the inset is dropped). Moving either object with `REPARENT` alone is an error (clear
the clip, move both, set it again). Deleting a shape that is still in use is an error: delete
the clipped object first (`CLEAR` simply unclips what survives). A player older than
`vector3` refuses the lesson. Verified: validator and mounted-player tests, and one real
Chromium run (pixels cut to the window, picking follows the clip, order preserved across seek);
touch, other browsers and screen readers NOT RUN.

# Projectile playback (ADR 0045)

Template 6 (`projectile1`) plays one root circle under constant downward gravity
and optional linear drag. Use SIM_START policy 0. No sliders or collision.
The existing simulation record and lowering are unchanged. Exactly eight fixed
variables `[id,name,value,value,1,value]`:

| ID | Value and integer range |
|---|---|
| 1,2 | vx,vy in m/s, -100..100 (upward vy negative) |
| 3 | g in m/s² times 1000, 0..20000; Earth 9810 |
| 4 | drag rate in 1/s, 0..10; zero means vacuum |
| 5 | duration in ms, 1..10000, must fit after SIM_START |
| 6 | scale in board units/mm times 1000, 1..1000 |
| 7,8 | board origin in milli board units, ±30000000 |

Bindings must be `["ball",1,[1,7]]` and `["ball",2,[1,8]]` to the same
root circle. Physical launch is (0,0) mm. At elapsed t milliseconds after
SIM_START, board position is origin/1000 + scale/1000 times physical mm.
Fractional scene ticks use 100 ms/tick; outputs round to integer board units.
No angle conversion. Only exactly representable integer inputs are accepted.
Whole-flight conservative envelope must fit ±30000 board units; reduce speed,
duration or scale if rejected. Author layout to fit the viewport separately.
At duration the endpoint holds; SIM_END reset=false freezes its position,
reset=true restores launch. One projectile per lesson. Other active simulations
cannot bind its object. No landing, rebound, adjustable drag or other solvers.
Reference draft: `local/lessons/projectile-playback.json` (unreviewed).

# Spring and small-angle pendulum playback (ADR 0046)

Template 8 derives `spring1`; template 9 derives `pendulum1`. Both use SIM_START
policy 0 and the unchanged simulation lowerer. At most one of each per lesson.
Do not declare `projectile1` as a substitute. Use exactly eight fixed variables
`[id,name,value,value,1,value]`, with the following template-specific scales:

| ID | Spring 8 | Pendulum 9 |
|---|---|---|
| 1 | amplitude mm, 0..10000 | length mm, 100..10000 |
| 2 | stiffness N/m ×1000, 1..1000000 | angle tenths of degree, -150..150 |
| 3 | mass grams, 100..100000 | gravity m/s² ×1000, 1..20000 (Earth 9810) |
| 4 | phase milliradians, -3142..3142 | reserved, must be 0 |
| 5 | duration ms, 1..60000; must fit after SIM_START | same |
| 6 | board units/mm ×1000, 1..1000 | same |
| 7,8 | equilibrium x,y in milli board units, ±30000000 | pivot x,y, same range |

Example spring values: `[500,4000,1000,0,8000,200,300000,180000]`;
1 kg mass, 4 N/m stiffness, amplitude 0.5 m, period pi seconds.
Example pendulum values: `[1000,150,9810,0,8000,150,300000,80000]`;
1 m length, released from rest at 15 degrees, period approximately 2.00607 s.
Bind exactly `["bob",1,[1,7]]` and `["bob",2,[1,8]]` to one root circle.
Parameter and binding order may be reversed. No other active simulation may
bind that object. Sliders and mutable physical inputs are not supported.

The spring moves horizontally about equilibrium: x=A cos(omega t+phase),
omega=sqrt(k/m). Pendulum angle theta=theta0 cos(sqrt(g/L)t), with bob
coordinates (L sin(theta), L cos(theta)) relative to the pivot; positive angle
points right of downward vertical. **This is a small-angle approximation, at
most 15 degrees, with zero initial angular velocity.** It is not an exact
nonlinear pendulum: the leading period correction at 15 degrees is about 0.43%.
State that limitation in the lesson; do not claim nonlinear energy conservation.
Spring damping, gravity sag, arbitrary initial velocity and coupling are absent.

The same fractional scene clock drives both: elapsed ms=100*(tick-startTick),
clamped to duration. Map physical mm using scale/1000 board units/mm, add origin,
then round once (at most 0.5 board unit per component). Whole-motion conservative
envelopes must fit ±30000 board units; viewport fit is a separate author duty.
Unsafe parameters/mapping are rejected; no automatic rescale or clipping.
SIM_END reset=false freezes its end-tick position; reset=true restores its
displaced time-zero position. Duration holds its endpoint; seek/restart and
DELETE/CLEAR use existing lifecycle behavior. Authored animation has existing
precedence. No connected dynamic rod or deforming spring is provided: omit that
connection during live motion and explain it passively, rather than drawing a
static connector which ceases to meet the bob. Reference unreviewed draft:
`local/lessons/spring-pendulum-playback.json`.



# Braking and bouncing-ball playback (ADR 0047)

Template 7 derives braking1; template 10 derives bounce1. Wire 1.0 and
schemaVersion 1 remain. At most one of each per lesson; SIM_START policy 0.
Exactly eight fixed variables [id,name,value,value,1,value], identified by ID:

| ID | Braking 7 | Bounce 10 |
|---|---|---|
| 1 | initial signed velocity m/s, -100..100 | initial height above center-contact floor mm, 0..10000 |
| 2 | deceleration magnitude m/s² times 1000, 1..20000 | initial signed downward velocity m/s, -100..100 |
| 3 | exactly 0 | downward gravity m/s² times 1000, 0..20000 |
| 4 | exactly 0 | restitution times 1000, 0..1000 |
| 5 | duration ms, 1..10000 | same |
| 6 | board units/mm times 1000, 1..1000 | same |
| 7,8 | origin x,y in milli board units, ±30000000 | x, center-contact floor y, same range |

Bindings must be [["target",1,[1,7]],["target",2,[1,8]]] on one root circle.
No active simulation may share that target. No mutable physics sliders.
Braking example values: [4,2000,0,0,5000,100,100000,300000]: 4 m/s right,
2 m/s² opposing acceleration, stopping in 2 s after 4 m, at x=500 board units.
Negative initial velocity mirrors this; zero velocity stays stopped.
Bounce example: [2000,0,10000,500,5000,100,500000,500000]: 2m drop,
g=10 m/s², e=.5, x=500, center-contact floor=500, initial center y=300.
For radius 12 draw the visible floor at y=512. Geometry does not supply collisions.

Both use the existing clock: elapsed ms=(fractional scene tick-SIM_START tick)*100.
Queries clamp to duration; SIM_END freezes its sample, reset=true restores
time-zero output (bounce above the floor); delete/CLEAR detach. Final geometry
is Math.round(origin/1000+scale*physicalMillimetres/1000), error at most .5 board
unit per component plus 1e-6 numerical allowance. No hidden rescaling.

Braking uses opposite constant acceleration until stopping, then holds; no
friction/engine model. Bounce is a vertical point-center model, y down, constant
gravity and an immovable floor: at impact vyAfter=-e*vyBefore, normal energy
ratio e². Initial downward floor contact reflects immediately, stationary contact
rests, e=0 sticks, e=1 repeats elastically, 0<e<1 rests at the geometric impact
accumulation time. Zero gravity gives straight/reflected flight. No air drag,
horizontal motion, spin, deformation, sound or geometry-based collision inference.

Whole-interval envelope: braking d=abs(v)*u-a*u²/2, u=min(T,abs(v)/a),
a=parameter2/1e6 in mm/ms². Require abs(originX)/1000+scale*d/1000<=30000
and abs(originY)/1000<=30000. Bounce H=height+abs(vy)*T+g*T²/2,
g=parameter3/1e6; require abs(originX)/1000<=30000 and
abs(originY)/1000+scale*H/1000<=30000. Conservative bounds may reject safe
individual trajectories; reduce duration/scale/speed. Duration must fit the scene.
Each query has constant-count arithmetic, including repeated impacts; no collision
loop, trajectory cache, authored executable expression or second clock.
Cross-engine bit identity and physical realism beyond these models are not promised.

Unreviewed native draft: local/lessons/braking-bounce-playback.json.
Compile/mounted tests passed; browser timed out connecting to the local demo.
Human teaching, touch, stylus, screen-reader, physical-device and performance
reviews remain NOT RUN. H-A remains partial; remaining integrations are separate.


# Bounded DC circuit playback (ADR 0048)

Template 15 derives `circuit1`. Wire 1.0 and schemaVersion 1 remain. One ideal DC
source (+ node 1, - node 0) and 1 to 6 resistors between nodes 0..4; nodes numbered
0..N without gaps; at most one circuit per lesson; SIM_START policy 0. Templates 11-14
and 16-17 are reserved and rejected. Not SPICE: no capacitors, inductors, switches,
diodes, current sources or time dependence. All variables are fixed `[id,name,v,v,1,v]`:

| ID | Meaning | Range |
|---|---|---|
| 1 | source voltage in millivolts | 1..100000 |
| 10k+1, 10k+2 | resistor k node A, node B (k=1..6, contiguous from 1) | 0..4, A != B |
| 10k+3 | resistor k ohms | 1..1000000 |
| 100+n | output slot: node n voltage in mV (n=1..4) | declare `[id,name,0,0,1,0]` |
| 110+k | output slot: slot k current A to B in microamperes, signed | same |
| 120 | output slot: current delivered by the source in microamperes | same |

Declare only the outputs you bind (an output must exist for the network: node <= highest
node, slot <= resistor count). Bindings are `["label", 13, [1, outputId]]`, one per label,
each on a root `numericLabel` (geometry `[x,y,0,3,prefix,suffix]`). With 3 decimals a
voltage label reads volts and a current label reads milliamperes. No other property or
expression is accepted. `SET_VAR` is rejected; there are no sliders; policy must be 0.

Rejected with a named node or slot: floating node (no path to ground), unused node number,
slot gap or partial slot, resistor with A = B, source with no resistor, values outside the
ranges, adjustable parameters, authored non-zero outputs, wrong binding.

Series example (10 V, 100 + 200 ohm; hand solution V2 = 6.667 V, I = 33.333 mA):
variables `[1,"V",10000,10000,1,10000]`, slot 1 `[11,..,1,1,1,1] [12,..,2,2,1,2] [13,..,100,100,1,100]`,
slot 2 `[21,..,2,..] [22,..,0,..] [23,..,200,..]`, outputs 102, 111, 120.

Outputs are solved once at SIM_START (rounded once; error at most half a unit) and persist
as ordinary label values. SIM_END reset=false freezes them; reset=true restores the
time-zero (solved) values. Seek and restart re-solve deterministically on the one clock.
Unreviewed native draft: `local/lessons/circuit-playback.json`. Browser, touch,
screen-reader, device and teaching review NOT RUN.

## Added in this batch (ADRs 0051-0060)

- **`ANIMATE` / `ANIMATE_REPEAT` property 6 and 7** (capability `tween2`, ADR 0053): `to` is a palette index 0-7 or `[r,g,b]`; 6 tweens the stroke/text colour, 7 the fill (a shape with no fill takes the target at once).
- **Named layers** (ADR 0054): `"layers": {"front": 5}` at the top level, then `"layer": "front"`. Authoring only; compiles to the integer.
- **Scene transition** (ADR 0057): `"transition": {"in": 20, "out": 20}` on a scene. A fade in/out of root objects (not caption text), lowered to `REVEAL` and `ANIMATE`. Not a crossfade.
- **Expression ops 17-20** (ADR 0052, capability `expr2`): asin, acos, atan (milli degrees) and pow.
- **Beam template 18** (ADR 0051, capability `statics1`).

- **Path arc command `[5,...]`** (capability `path2`, ADR 0059): elliptical arcs and compound paths (several `[0,x,y]` sub-paths, `fillRule: 1` for holes) for maps and scientific outlines. Arcs morph and move along like other commands.
- **`DERIVATION`** (authoring only, ADR 0060): `{"op":"DERIVATION","id":"d","tick":0,"rows":[["v","u + at"],["t","rel","..."]],"at":[10,20]}` shows 2-12 rows one at a time, aligned on the relation sign (`=`, `<`, `>`, `<=`, `>=`, `~`, `=>`, `<=>`; default `=`). `at` has one tick per row after the first. Sides are TeX without `&`, row breaks, `phantom` or macros. Lowers to a `formula` and `SET_TEXT`; no new opcode.

## Spatial events (local candidate; broader verification pending)

The `spatial3d` capability adds five events to canonical `schemaVersion: 1` sources. These bounded
integer records are checked by the protocol validator. The [VSI/1 reference](vsi1-reference.md)
describes the one-way adapter, which converts metres, degrees and seconds into these integer units.

| Event | Source fields |
|---|---|
| `SPATIAL_CAMERA` | `tick`, `projection` (`PERSPECTIVE` or `ORTHOGRAPHIC`), `eye`, `lookAt`, `lens` |
| `SPATIAL_OBJECT` | `tick`, `id`, `generator`, `version`, `params`, optional `parent`, `transform` |
| `SPATIAL_TRACK` | `tick`, `id` (`null` for `ORBIT` and `CAMERA_MOVE`), `track` (`SPIN`, `MOVE`, `ORBIT`, `SHOW`, `HIDE`, `CAMERA_MOVE`, `CAMERA_FOCUS`, `LABEL_PLACE`, `CUT`, `ROTATE`, `CRANK`), `duration`, `params` |
| `SPATIAL_LABEL` | `tick`, `id`, `text`, `duration` |
| `SPATIAL_MATERIAL` | `tick` (0), `id`, `preset` (`MATTE`, `PLASTIC`, `METAL`, `PAINT`, `GLASS`, `EMISSIVE`), `rgb` (0-16,777,215, 0xRRGGBB), `finish` (`[roughness, metalness, opacity]` in permille: 0-1000 each, opacity at least 50) |

Lengths use micrometres, angles tenths of a degree, spin milli-RPM, scales permille, and time
100 ms ticks. The nine-component `transform` is position, rotation, then scale, three integers
each. All generators below use `version: 1`. Parameters are positional integers; lengths are
micrometres, so 1 metre is 1,000,000. A positive size is 1–50,000,000.

| Generator | `params` and limits |
|---|---|
| `GROUP` | `[]`; no surface of its own. |
| `BOX` | `[width,height,depth]`; all positive sizes. |
| `SPHERE` | `[radius,segments]`; radius positive, segments 3–128. |
| `CYLINDER` | `[radius,height,segments]`; positive sizes, segments 3–128. |
| `EXTRUDE` | `[depth,n,x0,y0,...]`; positive depth, 3–128 points within ±50,000,000; the closed polygon must be simple, without repeated vertices or zero area. |
| `TUBE` | `[radius,segments,n,x0,y0,z0,...]`; positive radius, 3–128 radial segments, 2–128 points within ±50,000,000; neighbouring points differ and the path cannot double straight back. |
| `HELIX` | `[radius,pitch,turnsMilli,tubeRadius,segments]`; sizes positive, turns 1,000–20,000, segments 8–512. |
| `RADIAL` | `[kind,count,radius,axis,...kindParams]`; kind is 2 (`BOX`), 3 (`SPHERE`) or 4 (`CYLINDER`); count 1–64; radius 0–50,000,000; axis 0 x, 1 y or 2 z; remaining values are the chosen kind's parameters. No nesting. |
| `GEAR` | `[teeth,module,depth]`; teeth 6–80, module and depth positive, and `module*(teeth+2)/2` at most 50,000,000. The profile is illustrative, not an engineering design. |
| `TURBINE` | `[blades,radius,depth]`; blades 1–64, sizes positive. A stylised rotor, not an aerodynamic simulation. |
| `MODEL` | `[assetPosition,fit,triangles]`; `assetPosition` is the 1-based position of a kind-3 asset in the source `assets` list (it is mapped to the wire asset id), `fit` is the largest dimension in micrometres (positive size), `triangles` 1-12,000 is the declared count charged to the scene budget. The asset must be a bounded GLB (see the VSI/1 reference). Drawn by the GPU renderer; the vector fallback shows the fitted box. |
| `BALL_STICK` | `[atoms,bonds,x0,y0,z0,r0,...,i0,j0,...]`; 1–64 atoms, 0–128 bonds, coordinates within ±50,000,000 and positive radii. Bond indices are zero-based, distinct, unique pairs and cannot connect coincident points. |

For an object, `transform` contains position `[x,y,z]` within ±100,000,000, rotation `[x,y,z]`
within ±36,000 tenths of a degree, then scales `[x,y,z]` each 10–10,000 permille. Parents are
earlier spatial objects; hierarchy is at most eight deep. `SPATIAL_CAMERA` is at tick 0, at most once
per scene: `eye` and `lookAt` are distinct three-vectors within ±100,000,000. Perspective `lens` is
150–900 tenths of a degree; orthographic `lens` is a span of 100,000–100,000,000 micrometres.

Track `params` are `[axisX,axisY,axisZ,milliRpm]` for `SPIN`, `[x,y,z]` for `MOVE`,
`[axisX,axisY,axisZ,angleTenths]` for `ORBIT`, and `[]` for `SHOW` or `HIDE`. Axis components are
within ±1,000 and not all zero. Spin is within ±3,000,000 milli-RPM and orbit within ±36,000 tenths
of a degree. `SHOW` and `HIDE` have duration 0; other tracks have positive tick durations, fit in the
scene and do not overlap on the same target and channel. `ORBIT` and `CAMERA_MOVE` target the camera (`id: null`).

`CAMERA_MOVE` params are `[eyeX,eyeY,eyeZ,targetX,targetY,targetZ,lens]`. `CAMERA_FOCUS` names an object in `id`;
its params are `[offsetX,offsetY,offsetZ,dirX,dirY,dirZ,distance,lens,follow]`: the aim point in the object's frame,
the direction from it to the eye, the distance (1,000-100,000,000) and `follow` 0 or 1. `lens` uses the scene
camera's projection. Both ease smoothly, require capability `camera3d` (experimental, ADR 0066), and camera tracks
including `ORBIT` may not overlap.

`LABEL_PLACE` (duration 0, capability `label3d`) params are `[xPermille,yPermille,anchorX,anchorY,anchorZ]`: where
that object's labels sit on the board and where their leader ends, in the object's frame (it turns with the object).
A sixth `LABEL_PLACE` value (capability `anchor3d`) sets the anchor frame: 0 object, 1 world, 2 object without its own
spin; add 4 to let layout move a colliding pin.
Generator `INSTANCE` (capability `instance3d`), params `[index]`, parent a `RADIAL`, identity transform, names one copy
for labels, focus and highlight.
`CUT` (capability `cutaway3d`) params are `[nx,ny,nz,offsetFrom,offsetTo]`: points of that object with
normal . position beyond the offset (micrometres, world) are removed. Closed meshes show a filled section; not on a `GROUP` or `INSTANCE`. 2D objects in the same scene are drawn above 3D.
`CRANK` (capability `linkage3d`, ADR 0069) params are `[ax,ay,az,role,radius,rodLength,thetaFrom,thetaTo]`: an exact in-line
crank-slider driven by a crank angle (tenths of a degree, measured from the slide direction) that runs linearly from
`thetaFrom` to `thetaTo` over the track and is held afterwards. Role 0 (slider) moves the object along the axis by
`r cos t + sqrt(L^2 - r^2 sin^2 t) - (L + r)`, so its baseline is top dead centre; role 1 (rod) turns it about the axis by
`-asin(r sin t / L)` after its baseline rotation. Radius and rod length are micrometres, 1 um..50 m, and the rod must be
longer than the radius. Tracks on one object may not overlap. To keep a crank and its slider in step, give the crank
`ROTATE` segments ending on the same tenths. The authoring helper `mechanism()` in `@vession/authoring` writes all of this.
One spin per object and one orbit per scene are allowed. A label contains 1–256 characters and has
a positive duration that fits in the scene. Spatial selection supports non-blocking `TAP_SELECT`
on an object with a surface, using the ordinary `INTERACT` fields; it cannot target a `GROUP`.

Scene caps are 256 objects, 512 tracks, 128 labels, 2,048 generated instances and 12,000 estimated
triangles; the lesson cap is 2,048 spatial objects. The conservative transformed world extent is
at most 1,000 metres. The vector fallback has no depth buffer, so
intersecting objects can render incorrectly there; the optional GPU renderer (ADR 0065) has one. A `SPATIAL_MATERIAL` is declared at tick 0 after its object, once per object, never on a `GROUP`. Human lesson review and broader spatial tests remain
outstanding; the wire/version decision is recorded as a local candidate in ADR 0061.

## 2D drawing recipes (repository tooling, experimental)

A generator script inside this repository may use `draw2d(style)` from `@vession/authoring` (`packages/authoring/src/draw2d.ts`,
usage in its header) with styles `whiteboard`, `technical`, `illustrated` or `hybrid`. It only emits the `ADD` events described
above. The style name is **not** a lesson field: a hand-written or externally written lesson must not include it.

## Optional `actionPlan` (Intermediate I03, ADR 0087, experimental)

An optional top-level `actionPlan` object is a **compile gate only**: it is validated and never written into the `.ves` bytes, so a lesson
with or without a valid plan compiles to identical bytes. Shape: `{contract: 1, maxTick, entities: [{id, parts?, owners?}], actions: [...]}`.
Each action has `contract: 1`, `actionId`, `revision`, `participants` (role + `{entityId, partId?}`), `preconditions`, `params` (name, unit, min, max, value;
value inside bounds), `window` `[start, end]` ticks, `phases`, `writes` (`{ref, field, writer}`), `constraints`, `postconditions`, `fallback`, `capabilities`,
`evidence` (reviewed record ids, never private contents) and optional `approximation`. The compiler rejects an unknown contract version, an unknown entity or part,
a missing capability (`UNSUPPORTED_CAPABILITY`), out-of-bounds parameters, two actions writing the same entity field over overlapping ticks, a write by a
non-owner, an attachment cycle and an overconstrained entity. The plan's required capabilities are derived (dependency closure) and returned as
`planCapabilities` on the compile result; declared labels are never trusted. Entities are declared in the plan; they are not yet cross-checked against scene objects.
