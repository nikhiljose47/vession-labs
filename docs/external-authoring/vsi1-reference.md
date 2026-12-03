# VSI/1: compact Pure 3D authoring (reference)

VSI/1 is a short, line-based text format for **Pure 3D** lessons. It exists so an outside author (a person or an AI)
can describe a 3D scene in a few hundred bytes instead of writing the full `schemaVersion: 1` JSON in wire units.

It is **not a second authoring format**. It is a one-way import adapter in the same family as the proposal dialect
([ADR 0028](../decisions/0028-proposal-dialect-import-adapter.md)): `parseSemantic` in
`packages/authoring/src/semantic.ts` rewrites a VSI/1 document into `schemaVersion: 1` source, and that source goes
through the unchanged schema check, protocol validator and compiler (`compileSemantic` runs the whole chain). Nothing in
the text reaches the runtime except as validated, typed records; there is no code, URL, expression or model file in it.
Normal (2D) lessons are written in the [native format](authoring-reference.md), not in VSI/1.

Hand-written prose about generated truth: if you change the generator table in `packages/protocol/src/spatial.ts`, the
spatial opcodes or `packages/authoring/src/semantic.ts`, update this file, the example, the capability registry and the
Console prompt in the same change. The text between the two `contract` markers below is what the Console copies into the
prompt it builds for an outside AI, so keep it self-contained.

<!-- contract:begin -->

## The document

A VSI/1 document is UTF-8 text, one record per line. It is exactly this shape:

```text
VSI/1
L {...}          once, first record after the version line
A {...}          optional, declares a model file (a GLB) the scenes may place; before the first S
S {...}          starts a scene (one or more scenes)
C {...}          optional camera, at most one per scene
O {...}          an object (zero or more)
T {...}          a track: spin, move, orbit, show, hide, frame or focus
B {...}          a timed text label on an object
I {...}          a selection interaction on an object
E                ends the scene (no payload)
END              ends the document (no payload)
```

Rules:

- Line 1 is exactly `VSI/1`. After the last `E`, the line `END` closes the document.
- Each record is its tag, one space, then **one strict JSON object on the same line**. `E` and `END` have nothing after them.
- Records start in column 1. Blank lines are allowed. **No comments, no Markdown fences, no text outside records.**
- JSON must be strict: double quotes, no trailing commas, no duplicate keys, no keys other than those listed below.
  Unknown keys are errors, not ignored.
- Ids match `[A-Za-z][A-Za-z0-9_-]{0,63}`. The id `camera` in any capitalisation is reserved for the camera track target and cannot name an object.
  Object ids are unique within a scene. A scene id is unique in the document.
- **No forward references.** A `parent`, a track, a label or an interaction may only name an object defined earlier in the same scene.
- Times are in **seconds** on a **0.1 s grid** (the player's tick is 100 ms). A time that is not a multiple of 0.1 is rounded
  half-up to the grid and reported as a warning, so write multiples of 0.1.

## Units and conventions

Metres for every distance, degrees for angles, RPM for spin rate, seconds for time. The world is right-handed with **Y up**.
A new scene looks from `eye` (default `[5,4,8]`) at `target` (default `[0,0,0]`). Keep the camera
outside closed objects: back-face culling can make a mesh blank when the camera is inside it.

- `rot` is `[x, y, z]` degrees applied about the parent's fixed axes in the order x, then y, then z.
- A `spin` turns the object about its **own** axis, after its baseline `rot`, at a constant rate: angle = rpm x 2 pi / 60 x seconds
  elapsed since `start`. After `start + dur` the object holds the angle it reached.
- A `move` goes in a straight line, at constant speed, from where the object is to `to` (in the parent's frame) and then stays there.
- An `orbit` turns the camera's eye about the camera's `target` around the given axis (through the target) and keeps the distance.
- Everything is evaluated from the document alone, so seeking to a time always gives the same picture.

## Records

**L** (once): `{"title","mode","audience","theme","lang","view"}`, all required.
`title` is 1-200 characters. `mode` is `"PURE_3D"`. `audience` is one of `CHILD_U8`, `CHILD_8_12`, `TEEN_13_17`, `UNDERGRADUATE`,
`GRADUATE`, `WORKING_PROFESSIONAL`, `GENERAL_ADULT`, `EXPERT`. `theme` is one of `AUTO`, `WHITEBOARD`, `TECHNICAL_CUTAWAY`,
`CLASSROOM`, `SCIENTIFIC`, `MINIMAL_MONOCHROME`, `STORY_EXPLAINER`. `lang` is a language tag such as `en-IN`.
`view` is `"PERSPECTIVE_3D"` or `"ORTHOGRAPHIC_25D"`. Audience and theme describe the target viewer and tone; they do not change
the picture. Objects have a default satin tint; an object can set its own colour and material with `mat` (below).

**A**: `{"id","sha256","bytes"}`, only before the first `S`. Declares one binary glTF (GLB) model file by the SHA-256 of its bytes (64 lowercase hex digits) and its size in bytes (1-5,000,000). The file itself travels in the lesson's asset bundle, never in the text. At most 16. A `MODEL` object (below) places it. Only model files from the project's asset catalogue should be named.
**S**: `{"id","dur"}`. `dur` is the scene length in seconds, more than 0. Scene durations add up to the lesson length.

**C**: `{"eye":[x,y,z],"target":[x,y,z]}` plus `"fov"` (degrees, 15-90, default 45) when the view is `PERSPECTIVE_3D`,
or `"span"` (visible height in metres, 0.1-100, default 8) when it is `ORTHOGRAPHIC_25D`. `eye` and `target` must differ.
Giving `fov` in an orthographic document, or `span` in a perspective one, is an error. With no `C` the scene uses the defaults.

**O**: `{"id","kind","p"}` plus optional `"pos":[x,y,z]` (default `[0,0,0]`), `"rot":[x,y,z]` (default `[0,0,0]`),
`"scale":[x,y,z]` (default `[1,1,1]`, each 0.01-10), `"parent":"<earlier object id>"` and `"mat"` (colour and finish). `pos`, `rot` and `scale` are relative to
the parent. `mat` is `{"preset","color"}` plus optional `"rough"`, `"metal"` and `"opacity"`, each 0 to 1 (opacity 0.05 to 1). `preset` is `MATTE`, `PLASTIC`, `METAL`, `PAINT` (glossy clear-coated paint), `GLASS` (see-through: use it for a cutaway casing) or `EMISSIVE` (glows). `color` is `"#rrggbb"`. Omitted numbers take the preset's default. A `GROUP` cannot have `mat` (it has no surface). Colour and finish are drawn by the GPU renderer; the fallback renderer ignores them, so never let a lesson depend on a colour alone: say it in a label. `kind` and `p` are in the next section.

**T**: `{"id","op","start","dur","p"}`, all required. `id` is an earlier object, except for `orbit`, where it is `"camera"`.

| `op` | `p` | `dur` |
|---|---|---|
| `spin` | `{"axis":[x,y,z],"rpm":n}`. `axis` is any non-zero direction; `rpm` is -3000 to 3000 | more than 0 |
| `move` | `{"to":[x,y,z]}` | more than 0 |
| `orbit` | `{"axis":[x,y,z],"deg":n}`, camera only, `deg` within +/-3600 | more than 0 |
| `show`, `hide` | `{}` | exactly 0 |

**Camera movement (experimental).** `frame` (id `"camera"`) eases to `{"eye":[x,y,z],"target":[x,y,z]}`; `focus` (id an
object) eases onto it with `{"dir":[x,y,z],"distance":n,"follow":true|false}`, `dir` pointing from the object to the
eye. Both take an optional `fov` (perspective) or `span` (orthographic), need a positive `dur`, and camera tracks,
including `orbit`, may not overlap.

Every object starts visible. `hide` and `show` change that at `start` and stay changed. One `spin` per object, one `orbit` per
scene, and moves of one object must not overlap in time. A `show` and a `hide` of one object at the same instant, and any
interval that runs past the end of the scene, are errors. The track `start + dur` must not exceed the scene `dur`.

**B**: `{"id","text","start","dur"}`. A label shown next to an object for `dur` seconds (more than 0). `text` is plain text of at most
256 characters, no control characters, never HTML. Keep labels short; they are the only text in a Pure 3D scene.

**I**: `{"id","op":"SELECT"}`. The learner can select the object by pointer, touch or keyboard and gets a short text response.
It never blocks or pauses the lesson. `SELECT` is the only interaction. Prompts appear one at a time in record order. A `GROUP` has no selectable surface; select one of its parts.

## Objects (`kind` and `p`)

`p` has exactly the keys listed. Lengths are metres.

| `kind` | `p` | Notes |
|---|---|---|
| `GROUP` | `{}` | Draws nothing. A parent for moving or turning several objects together |
| `BOX` | `{"size":[w,h,d]}` | Centred on the object's origin. Each size more than 0 and at most 50 |
| `SPHERE` | `{"r","segments"}` | `segments` 3-128 |
| `CYLINDER` | `{"r","h","segments"}` | Axis along Y, centred. `segments` 3-128 |
| `EXTRUDE` | `{"points":[[x,y],...],"depth"}` | A simple closed polygon in the XY plane (3-128 points, closed for you, no crossing edges, no repeated point, non-zero area) pushed along Z, centred on z = 0 |
| `TUBE` | `{"points":[[x,y,z],...],"r","segments"}` | A round tube along a path of 2-128 points; `segments` (3-128) is the number of sides. No two equal neighbours, no doubling straight back |
| `HELIX` | `{"r","pitch","turns","tube","segments"}` | Axis along Y, centred. `turns` 1-20, `segments` 8-512 along its length, `tube` is the wire radius. Right-handed |
| `GEAR` | `{"teeth","module","depth"}` | `teeth` 6-80. Profile in the XY plane, thickness along Z, a tooth on +X. See the gear notes |
| `TURBINE` | `{"blades","r","depth"}` | A hub and `blades` (1-64) pitched blades, axis along Z. A stylised rotor, not aerodynamics |
| `BALL_STICK` | `{"atoms":[{"pos":[x,y,z],"r"},...],"bonds":[[i,j],...]}` | 1-64 atoms, 0-128 bonds, 0-based atom indices, no bond to itself, none repeated. Bond radius is 0.2 x the smaller atom radius |
| `MODEL` | `{"asset","fit","tris"}` | Places the GLB declared by an earlier `A` record (`asset` is that record's id). It is scaled so its largest dimension is `fit` metres (more than 0, at most 50) and centred on the object's origin. `tris` is the model's triangle count (1-12,000), declared by you and counted against the scene budget; a file with more is refused when played. A model keeps its own colours unless the object has `mat`. Models show as a plain box where the GPU renderer is not available |
| `RADIAL` | `{"kind","p","count","r","axis"}` | `count` (1-64) copies of one `BOX`, `SPHERE` or `CYLINDER` (`kind`, with that kind's own `p`) spaced evenly round `axis` (`"x"`, `"y"` or `"z"`) at distance `r` (0-50). Copy 0 sits on +Y for axis x and on +X for axes y and z. No nesting |

Every size, radius, depth and length must be more than 0 and at most 50 m. Positions, `eye` and `target` are within +/-100 m.
Parent chains are at most 8 deep. A scene has at most 2,048 generated instances and 12,000 estimated triangles, counting every copy (the vector fallback draws each visible
triangle as a polygon, so the budget keeps a frame light; an 80-tooth gear is 2,560 triangles and a 144-triangle sphere is one atom).

Gear notes. `module` is the tooth size in metres (0.05 is 50 mm), so the pitch radius is `module x teeth / 2` and two gears of the
same module mesh when their centres are `module x (teeth1 + teeth2) / 2` apart. The profile is a sampled 20 degree involute: a drawing
of a gear turning, not an engineering model. Because every gear is drawn with a tooth on +X, a gear that meshes along X with a gear of
an **even** tooth count must also be turned half a tooth: `"rot":[0,0,180/teeth]`, for example `7.5` for 24 teeth. Without that the
teeth collide. Turning speeds follow the tooth counts exactly: the driven gear turns at `-rpm x teeth1 / teeth2`.

## Limits

Source at most 256 KiB (262,144 bytes); a line at most 16 KiB; JSON nested at most 12 deep; at most 64 scenes; at most 256 objects
per scene and 2,048 in the lesson; at most 512 tracks and 128 labels per scene; a lesson at most **900 seconds** (the format's
timeline holds 9,000 ticks; this is tighter than the 1,200 s of the source contract). Numbers must be finite and are checked again
by the protocol validator after conversion; the diagnostics name the line.

## What VSI/1 cannot say

Say so in the reply instead of approximating: narration or audio, quiz questions and assessments, 2D board drawings, formulas, graphs
or text blocks (use a normal lesson for those), textures, images or lighting, model files other than a declared GLB, vertex lists, clipping or cutting planes (use a `GLASS` material for a see-through casing), model animation, resizing,
dragging or rotating by the learner, more than one camera or camera moves other than `orbit`, `frame` and `focus`, animation of scale or of rotation other
than `spin`, physics or simulations, expressions of any kind, and anything fetched from a network.

## Replying

Return **only** the VSI/1 document: no Markdown fence, no commentary, no leading or trailing text. If the brief cannot be done with
what is listed above, return one line `UNSUPPORTED: <reason>` and nothing else. Do not invent kinds, keys, tracks or capabilities.

<!-- contract:end -->

## A complete valid document

A 60 second gear demonstration. The centres are 0.05 x (12 + 24) / 2 = 0.9 m apart, the 24-tooth gear carries the half-tooth turn
(`rot` z = 180 / 24 = 7.5), and the speeds are exact: 30 RPM x 12 / 24 = 15 RPM, in the opposite direction.

```text
VSI/1
L {"title":"Gear speed ratio","mode":"PURE_3D","audience":"WORKING_PROFESSIONAL","theme":"TECHNICAL_CUTAWAY","lang":"en-IN","view":"PERSPECTIVE_3D"}
S {"id":"gears","dur":60}
C {"eye":[2,3,4],"target":[0.4,0,0],"fov":35}
O {"id":"driver","kind":"GEAR","p":{"teeth":12,"module":0.05,"depth":0.12},"pos":[0,0,0]}
O {"id":"driven","kind":"GEAR","p":{"teeth":24,"module":0.05,"depth":0.12},"pos":[0.9,0,0],"rot":[0,0,7.5]}
B {"id":"driver","text":"Driver: 12 teeth","start":0,"dur":12}
B {"id":"driven","text":"Driven: 24 teeth","start":0,"dur":12}
T {"id":"driver","op":"spin","start":12,"dur":42,"p":{"axis":[0,0,1],"rpm":30}}
T {"id":"driven","op":"spin","start":12,"dur":42,"p":{"axis":[0,0,1],"rpm":-15}}
T {"id":"camera","op":"orbit","start":24,"dur":12,"p":{"axis":[0,1,0],"deg":65}}
B {"id":"driven","text":"Opposite direction; half the speed","start":12,"dur":12}
B {"id":"driver","text":"Speed ratio = 12 / 24 = 1 / 2","start":36,"dur":18}
B {"id":"driven","text":"Recap: 30 RPM in, -15 RPM out","start":54,"dur":6}
I {"id":"driver","op":"SELECT"}
I {"id":"driven","op":"SELECT"}
E
END
```

## What the adapter decides for you

`schemaVersion: 1` needs fields VSI/1 does not carry, so `parseSemantic` fills them with plain placeholders and lists them in its
notes: the lesson id is the title as a slug, `revision` 1, `locale` is `lang`, `classLevel` 1 (meaningless for Pure 3D), `subject`
"Pure 3D lesson", `chapter` the title, `division` "A", no objectives, and one source reference saying the file was imported from VSI/1
with no syllabus alignment checked. A scene's title is its id. Every scene gets a camera event, from `C` or the default. `I` becomes
a non-blocking tap-select interaction numbered from 1 with generated text ("Select the driver.", "You selected the driver.").
Times are converted to ticks with round-half-up, lengths to micrometres, angles to tenths of a degree, spin to milli-RPM and scale to
permille, exactly once, and a value that did not convert exactly produces a warning naming its line.

## Checking it

```powershell
npm run console        # paste or choose the document, then Validate, Compile and play
```

Diagnostics name the **line** (and column when known) of the VSI/1 document. A document that parses is still validated by the same
protocol validator as any lesson; compiling is not reviewing. A person must still watch the lesson and check the mathematics.

The 100 KB per 15 minutes target is a goal for visual instructions, not something this file establishes: measure a real lesson.
