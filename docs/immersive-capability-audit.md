# Vession — immersive teaching and motion-graphics capability audit

Written 2026-12-01. **Audit only: nothing was implemented, no test, ADR or infrastructure was added.**
Evidence is the repository at `e467bb4` (code, ADRs 0025–0035, `knowledge/interaction-capabilities.json`,
`docs/external-authoring/authoring-reference.md`, the status reports) plus three read-only compiles of
`lessons/examples/immersive-*.json` into a scratch folder. Everything below is "read from code/docs" unless it
says "measured". **NOT RUN:** any rendering of the proposed items, touch/stylus/device/screen-reader checks,
any 15-minute lesson, any video export, any model-quality evaluation of the Caretaker.

## 1. Verdict

Vession is already a credible **interactive vector explainer engine**: an 8-colour/RGB vector scene graph,
smooth fractional-tick sampling on one clock, bounded simulations, six interaction modes plus face picking,
shaded projected teaching solids, and a deterministic authoring → compile → review pipeline. It is **not yet**
a universal motion-graphics system. The gaps are narrow and mostly *absent primitives*, not architectural:

1. **Motion is finite, per-object and absolute.** No loop/repeat/ping-pong, no motion along a path, no
   stagger, no autonomous time-driven parameter. Authors fake continuous motion with hundreds of hand-stepped
   `SET_GEOM` events (measured: `immersive-05` has 156 of 220 events, `immersive-07` 165 of 226).
2. **The look is flat.** No gradient, clip, mask, even-odd fill, or independent fill/stroke opacity (opacity is
   per object). This blocks cutaways, transparent layers, tubes, shading of organic shapes.
3. **No reuse.** No instancing, no import of existing art (SVG is rejected), no procedural helpers. An AI must
   write every coordinate; the only reuse is the authoring-time catalog (3 entries, unreviewed by experts).
4. **3D is a teaching-solid painter, not a mesh engine** (right call, see §4). Missing: part-based assemblies,
   labels tied to projected points, transparency, cutaway/explode, ball-and-stick molecules.
5. **Typography/maths:** `FORMULA` is a text fallback, not typeset. One text block per region.
6. **Interaction** is object-first and honest, but resize / 2D rotate / pan-zoom are DEFERRED purely for want
   of a "result-write path" — and the simulation layer already is one (§6).
7. **Caretaker** can draft, validate, screenshot and heuristically score, but has **no model that looks at
   the rendered result**, no representation-planning step and no component library to draw from.

The heavy-engine question has a clear answer: **no WebGL/three.js is justified** by anything in the 50-subject
brief that cannot be done by a projected mesh with part ids (§4).

## 2. Measured size and performance facts

| Fact | Value | Source |
|---|---|---|
| Compiled `.ves` of `immersive-02` (heart), `-03` (DNA), `-05` (robot arm) | 5,445 / 6,177 / 7,467 B raw; 2,487 / 2,774 / 3,069 B gzip | measured, `vession compile` |
| Authoring JSON of the same family | 18–42 KB (text, not shipped) | measured |
| Events per lesson | 77–226 over 3 scenes | counted |
| Hard cap, main timeline | 9000 ticks = **exactly 15 min**; 50,000 events; 2,000 objects/scene; 4,096 path cmds | `limits.ts` |
| 15-minute lesson | **not measured** (these lessons are a few minutes, three scenes) | NOT RUN |
| Per-frame data | none; ticks are 100 ms, sampled at fractional ticks each frame | `motion.ts` |

Reading: today's lessons are ~3 KB compressed, far under the 100 KB target, so **size is not the constraint**.
The constraints are expressiveness and the 2,000-object cap. Every proposal below is costed in bytes; none
adds frames, none adds a runtime dependency except the optional KaTeX decision (P1, lazily loaded, outside
lesson bytes). Hand-stepped `SET_GEOM` motion costs roughly 15–25 raw bytes per step; a time-driven binding
costs one expression per object — about 10× smaller for a continuous motion, and seek-safe.

## 3. Findings per section of the brief

### 3.1 Motion graphics
| Asked | Today |
|---|---|
| X/Y move, rotate, scale | YES: `ANIMATE` props 1–3, easing 0–3, sampled per frame; pivots fixed in ADR 0033 (line/arrow about tail, path/polygon about bbox centre, group about rect centre). |
| Sequential / simultaneous | YES by tick placement; no sequencing primitive, no stagger. Two ANIMATEs may not overlap on one property. |
| Curved path motion | NO. Only offsets from base geometry. |
| Repeat / loop / reverse | NO ("finite segments only", status doc). |
| Parent-child | PARTIAL: groups move/rotate/scale children; **an anchored label does not follow** a transform (documented). |
| Joints / linkages | NO primitive. Robot arm and piston lessons compute joint positions at authoring time and emit `SET_GEOM` per step; with a simulation they use bindings (sin/cos, 13 bindable properties). |
| Morph | PARTIAL: same type and topology (same command list shape for paths); numeric leaves interpolate. |
| Progressive draw / erase | DRAW only: `REVEAL` stroke/text/fade. No erase-out. |
| Animated fill/outline/highlight | `HIGHLIGHT`, `FOCUS` (dim) and opacity; no colour tween. |
| Particles / flow | NO. |
| Timeline, camera, transitions | Timeline YES (scene event streams). Camera: zoom 1–8×, pan by centre, **only** on diagram/compare regions, no rotation, no follow. **No scene transition** (none found in runtime/player). |
| Layers | YES (signed layer + creation order). |
| Reusable templates | Authoring-time only (`lessons/templates`, `lessons/catalog`). |

### 3.2 2.5D / 3D
Real today (ADR 0031/0034/0035): cube, cuboid, sphere, cylinder, cone, square pyramid; orthographic or a
bounded perspective option; depth-sorted flat shading from one fixed light in six steps; dashed hidden edges;
`ROTATE_SOLID`; `PICK_FACE` on convex polyhedra. Molecules and approved models are **wireframe only**.
Missing: arbitrary meshes, concave occlusion, transparency, cutaway/explode, part hierarchies, vertex-anchored
labels, curved-surface picking. Depth sort is exact **only** for convex solids (stated in the code).

Where each approach is enough:

| Need | Enough |
|---|---|
| Anatomy layers, aircraft side/top views and control surfaces, engine/piston/gear sections, exploded assemblies, crystal planes | **2.5D**: layered 2D parts + group pivots + ANIMATE translate (explode) + transparency. No 3D engine. |
| Rotating cubes/prisms/cylinders, unit cells, molecules, Bloch sphere, simple assemblies | **Projected geometry** (extend `solids.ts` to a part-based mesh descriptor). |
| Free orbit of a concave organ, protein surface, terrain relief with true occlusion | Only here would real 3D add value. **Not demonstrated necessary**: defer (P3); if ever needed, a lazily loaded software rasteriser, never a general engine. |

### 3.3 Scientific visualizations — what is reusable
Every example in the brief decomposes into the same five primitives, so **nothing subject-specific belongs in
the core**: (a) path-following motion with loop and stagger (blood, air, packets, electrons, orbits, belts);
(b) clock-driven parametric variables (heartbeat, valves, pistons, cranks, waves, orbits, pendulum, fields);
(c) hierarchical pivots/joints (aircraft surfaces, arms, muscles, linkages); (d) layered transparency, clip and
gradients (organs, cutaways, fluids); (e) part-based projected assemblies with labels (molecules, lattices,
exploded views). Domain forms (heart, wing, lattice, DNA) live in the authoring catalog and generators, as the
catalog README already requires.

Not covered by any of them and honestly out of reach for now: typeset mathematics (§3.5), musical notation,
geographic maps/terrain data (needs an approved-asset pipeline, P3), real fluid/field solving (author the
visual from a closed-form expression instead; label it a model, never a simulation of the physical system).

### 3.4 Interaction
IMPLEMENTED (registry, with `tested` field): TAP_SELECT, TAP_REVEAL, DRAG_MOVE, DRAG_DROP, CHORD_DRAG
(+FREE_ANGLE), ROTATE_SOLID, PICK_FACE; blocking pause/resume exactly once; skip; keyboard route; 44 px halo;
simulation variables with sliders and two template handles. DEFERRED: resize, 2D rotate, pinch/pan.
UNSUPPORTED: freehand answers, dragging equation terms. Evidence level: unit tests + one Chromium pass with a
real mouse and keyboard; **touch, stylus, physical devices, screen readers NOT verified** (status docs).
Equation manipulation has a supported fallback today: tokens as `diagramText` + `DRAG_DROP` to slots.

### 3.5 Assets and typography
Closed cubic/quadratic paths are first class (4,096 commands). No instancing: every copy is its own object
and `ADD` (gzip will absorb some repetition — **not measured**). SVG assets are rejected by design. Images have
`contain` fit only. `FORMULA` renders readable text, KaTeX is planned and unbuilt (backlog item 1). One text
block per region (`reflowText`); diagram labels scale with the diagram and fall under 12 px on a phone unless
authored large.

### 3.6 Motion-picture comparison and video export
Native interactive playback is the right target and is closer to "whiteboard + guided explainer" than to a
motion-graphics film. **No video export exists** (no MediaRecorder/captureStream/ffmpeg path in apps, packages
or tools; the audio tooling is narration only). Do not conflate that with generating equivalent motion
procedurally: procedural generation is the strategy, video is an optional derivative (P3: deterministic
frame-stepping capture in Studio, needs the fractional-tick sampler to be callable at any tick — it is).
Gaps against professional output: no scene transitions, no camera rotation/follow, no per-letter or per-item
stagger, no typography beyond four font roles/three weights, no choreography helper (each beat is hand-timed in
ticks), narration sync is cue-level only (documented), no pacing check beyond the VQA heuristics.

### 3.7 AI authoring and Caretaker
Exists: brief intake, `create` with schema/validator/compiler gate, `ofi-check`, `review` (5-size screenshots,
layout, contrast, VQI scaffold — human-scored), VQA (deterministic, capability-aware, scored 0–5 heuristics,
never "ready"), feedback → triage → improve → human apply, approved-knowledge store, `knowledge/*-rules.md`,
Content Factory, 9 immersive examples and 10+10 templates. Cannot today:
- **Choose representations**: there is no planning step mapping a concept to a visual form/component; the
  model improvises geometry (the lessons are mostly circles, rects, text, arrows — see event mix: e.g.
  `immersive-03` has 50 text, 30 rect, 9 line).
- **Draw complex illustrations reliably**: only 3 catalog entries; no generators; no SVG route.
- **See the render**: screenshots are captured but nothing interprets them; VQA states it cannot judge
  rendering, label overlap, facts or learning quality.
- **Detect missing science**: no fact checklist per domain; "missing scientific detail" would need an
  approved per-subject checklist supplied by a person.
- **Learn from feedback** beyond human-approved rule text; this is by design and should stay human-gated.
- **Report engine limits as data**: VQA lists gaps; there is no aggregate of "what lessons asked for that the
  engine refused", which is the cheapest way to prioritise engine work.

Conclusion: better prompts alone will not close this. The sequence that does is **procedural authoring helpers
→ component catalog → capability-aware planner → render critique**, with a small number of engine primitives
(§5) removing the need for coordinate-level fakery.

## 4. Where a bigger renderer is and is not needed
Do **not** adopt WebGL/three.js. Reuse `solids.ts` (painter's algorithm, view-space light, six-step quantisation,
no textures) and add a **part-based projected mesh descriptor**: parts = `{id, vertices, faces, colour index,
opacity}`, assembled by a parent pose; depth sort per face with an authored per-part order override for concave
cases. This covers lattices, molecules, engines, exploded views, aircraft, simple organs. It stays vector,
runs on low-end phones, and adds bytes only for vertices (~6 B/vertex). Revisit real 3D only if a reviewed
lesson needs concave self-occlusion that part ordering cannot express.

## 5. Capability gap matrix
Priority: **P0** essential, **P1** high-value, **P2** advanced, **P3** optional. Complexity: S ≤ 1 day,
M a few days, L a week+. "Wire" = needs an ADR and a version decision (AGENTS.md); "none" = additive in
authoring/tools/player only. Components: Protocol, Codec, Renderer, Animation engine (runtime motion /
simulation), Interaction engine, Layout engine, Player, Asset library (catalog/assets), Authoring tools,
Caretaker AI.

| # | Capability | Current support | Limitation | Proposed solution | Educational impact | Data impact | Cx | Pri | Component(s) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Clock-driven parametric variable (`t`) in simulations/bindings | Bindings + expression AST (sin, cos, sqrt, min, max, abs) but variables are student-driven only | Continuous motion (heartbeat, piston, orbit, wave, arm sweep) is faked by 150+ `SET_GEOM` | Allow an auto variable: value = f(ticks since `SIM_START`), optional period/loop. Pure function of the tick, so seek-safe | Very high: unlocks engines, cycles, orbits, waves, oscillation across most subjects | −90% vs stepped SET_GEOM; +~8 B per auto var | M | **P0** | Protocol (sim variable kind), Animation engine, Authoring, Codec |
| 2 | Loop / repeat / ping-pong on `ANIMATE` | Finite only | Cyclic motion needs duplicated events | Optional repeat count + yoyo (new opcode or extended arity; arity is exact today) | High: breathing, rotation, flow, blinking cues | +~6 B per loop vs N copies | M | **P0** | Protocol, Codec, Animation engine, Authoring |
| 3 | Motion along an authored path | None | Blood, airflow, electrons, packets, orbits, belts impossible without stepping | `ANIMATE` property "path progress" referencing a `path` object; tangent-follow option | Very high, cross-subject | ~8 B per animation | M | **P0** | Protocol, Animation engine, Renderer |
| 4 | Procedural authoring helpers (arcs→cubics, polylines, lattices, atoms, gears, springs, waves, grids, axes, ticks, labels) | `catalog/instantiate.mjs` only | AI hand-writes thousands of coordinates; errors in geometry | Library of deterministic generators emitting plain `schemaVersion:1` events; each with a unit-checked output | Very high: accuracy and consistency; the main fix for "no coordinates by hand" | none (authoring) | M | **P0** | Authoring tools, Asset library, Caretaker AI |
| 5 | Offline SVG → path converter | SVG assets rejected | Cannot reuse licensed art; hand drawing only | CLI that flattens transforms, converts arcs/shapes to M/L/Q/C/Z, caps commands, strips everything else, records provenance + licence | High: real illustrations | none (becomes plain paths) | M | **P0** | Authoring tools, Asset library |
| 6 | Independent fill/stroke opacity + even-odd fill | Single object opacity; nonzero only | Transparent layers, holes, cutaways unavailable | Add `ExtendedStyle` keys (map already exists): fill-opacity, stroke-opacity, fill-rule | High: cutaways, anatomy layers, glass/fluid | +2–4 B per styled object | S | **P0** | Protocol (extended style), Renderer, Authoring |
| 7 | Render-aware critique loop | Screenshots at 5 sizes; heuristic VQA | Nothing interprets pixels; overlap, clutter and wrong shapes unseen | Dev-only step: send review screenshots + brief + registry to a vision model with a fixed checklist; findings are advisory, human approves | Very high: catches what no heuristic can | none (dev tool) | M | **P0** | Caretaker AI |
| 8 | Representation planner + component library | Templates, 3 catalog entries, prompts | Model improvises each visual | Planning step: concept → visual form → component/generator ids → motion/interaction plan, recorded in the run report; grow catalog by approved entries | Very high | none | M | **P0** | Caretaker AI, Authoring, Asset library |
| 9 | Aggregated "engine refusals" report | VQA lists gaps per lesson | No view of which missing capability is demanded most | Count `unsupported` requests across runs (reports/) to order engine work | Medium (steering) | none | S | **P0** | Caretaker AI |
| 10 | Interaction on touch/stylus/devices/screen reader | Mouse + keyboard Chromium only | Unverified claims block any "interactive" promise | Human device pass before any new interaction work; keep registry `tested` honest | High (trust) | none | M | **P0** (gate) | Interaction engine, Player |
| 11 | Param-drag interaction: drag/rotate/resize an object drives a sim variable | Drag handles only for templates 1 and 4 | Resize/2D rotate DEFERRED for lack of a result-write path | `INTERACT` mode that maps pointer movement on any object to a simulation variable; geometry changes through bindings, lesson state untouched | Very high: "change parameters directly", resize, rotate, sliders as objects | ~10 B per interaction | M | **P1** | Interaction engine, Protocol, Authoring |
| 12 | Gradients (linear/radial) | None | Flat look; no depth cues on organic shapes | Small gradient table referenced by id from extended style | Medium-high visual quality | ~12 B per gradient | M | **P1** | Protocol, Codec, Renderer |
| 13 | Clip / mask | None | Cutaways, progress fills, tube interiors | Extended style key referencing another object as clip shape (SVG `clipPath`) | High for sections/cutaways | ~3 B per use | M | **P1** | Protocol, Renderer |
| 14 | Instancing / component reuse | None; each copy a full object | Object cap 2,000; many repeated atoms/cells/cells | First: authoring-time expansion (item 4). Wire `INSTANCE` only if measured gzip savings justify it | Medium | measure first | L | **P1** | Authoring; Protocol/Codec only if measured |
| 15 | Flow / particle streams | None | Fluids, signals, traffic by hand | One `FLOW` descriptor (path ref, count, speed, spacing, style) expanded deterministically at render from tick; reuses items 2–3, no particle engine | High, cross-subject | ~15 B per stream | M | **P1** | Protocol, Animation engine, Renderer |
| 16 | Stagger / choreography helper | Hand-placed ticks | Tedious, error-prone pacing | Authoring-only: `stagger(items, gap, easing)` and `sequence()` emitting ticks; reflects narration cue windows | Medium-high polish | none | S | **P1** | Authoring tools, Caretaker AI |
| 17 | Scene transitions | None | Abrupt `CLEAR` between scenes | Scene-boundary flag: crossfade/slide done in the player | Medium-high professional feel | +1 B per scene | S | **P1** | Protocol, Player, Layout engine |
| 18 | Camera follow, pan to object, rotate | Region zoom/pan only | Cannot track moving object; no rotation | `CAMERA` target = object id; optional rotation | Medium | +2 B | M | **P1** | Protocol, Animation engine, Layout engine |
| 19 | Labels that follow transforms | Anchors solved before transforms | Labels lag moving/rotating parts | Solve anchors after the node's motion, or authoring rule: place label in the same group | Medium (visible polish) | none | M | **P1** | Renderer, Authoring |
| 20 | Part-based projected mesh descriptor | Teaching solids only; molecule/model wireframe | No assemblies, parts, transparency, explode | Parts with ids/vertices/faces/colour/opacity, reuse `solids.ts` painter; explode via part translate | High: lattices, molecules, engines, aircraft | ~6 B/vertex | L | **P1** | Protocol, Codec, Renderer, Interaction engine |
| 21 | Vertex/part-anchored spatial labels | No anchor to projected points | Labels cannot ride a rotating solid | Label anchor type "projected vertex/part id" | High for 3D-like lessons | ~3 B/label | M | **P1** | Protocol, Renderer, Layout engine |
| 22 | Ball-and-stick molecules and lattice view | Shape 5 wireframe only | Chemistry/materials look like wire | Draw atoms as depth-sorted discs, bonds as strokes; lattice generator (item 4) | High for chemistry/biotech/materials | none beyond existing atoms | M | **P1** | Renderer, Authoring |
| 23 | Typeset mathematics | `FORMULA` text fallback | Maths/physics/chem notation unreadable | ADR choosing KaTeX (lazy, trust off, ~280 KB outside lesson bytes) **or** a small in-house layout for fractions/powers/roots; compile-time parse check | High for maths/physics/chem; the biggest typographic gap | lesson bytes unchanged | L | **P1** | Renderer, Player, Protocol (validator) |
| 24 | Multiple text blocks per region / stacking | One block per region | Rich explanations cannot coexist | Stacked layout in the region | Medium | none | M | **P1** | Layout engine |
| 25 | Per-subject science checklist | None | No detection of missing scientific detail | Human-approved checklists per subject in `knowledge/`, applied by VQA and the critique loop | High (accuracy) | none | M | **P1** | Caretaker AI |
| 26 | Safe asset provenance gate | Catalog sidecars record licence; not enforced | Bad assets could slip in | Compile/review check: every asset has provenance + licence recorded | Medium (trust/legal) | small manifest field | S | **P2** | Authoring tools, Codec |
| 27 | Pan/zoom gesture | Authored CAMERA only | No student pan/pinch | Single-pointer pan, then two-pointer pinch after device verification | Medium | none | M | **P2** | Interaction engine |
| 28 | Plot-a-point / construct on graph | DRAG_DROP to targets | No free construction | Mode snapping a dragged point to a grid/graph with authored check | Medium-high for maths/physics | ~10 B | M | **P2** | Interaction engine, Protocol |
| 29 | Erase / reverse reveal | REVEAL draws only | No erase | `REVEAL` direction or hide-by-draw-back | Low-medium | ~1 B | S | **P2** | Protocol, Animation engine |
| 30 | Colour tween / animated fill | None | Heat, concentration, state changes | Animate palette/RGB between two colours | Medium | ~6 B | S | **P2** | Protocol, Animation engine |
| 31 | Hierarchical joints | Group pivots only | Per-child pivot and chains | Optional pivot point on group/part; chain via parent pose (reuse mesh parts) | Medium (robotics, mechanisms) | ~4 B | M | **P2** | Protocol, Animation engine |
| 32 | Topology-changing morph | Same topology only | Cell division, shape transformation | Authored dissolve/hide-show helpers; resample to equal-point paths at compile time | Medium | none/some | M | **P2** | Authoring tools, Renderer |
| 33 | Curved-surface picking | Convex faces only | Cannot select organ parts on a curved solid | Authored hotspot parts on the mesh (item 20), not geometric inference | Medium | none | M | **P2** | Interaction engine |
| 34 | Music notation, maps, terrain | None | Whole domains missing | Generators emitting paths (staff/notes) and approved offline map-to-path conversion, as authoring tools | Medium (specialised) | path bytes | L | **P3** | Authoring tools, Asset library |
| 35 | Deterministic video export | None | No shareable video | Studio frame-stepper capture at fixed ticks; optional, never needed for playback | Medium (distribution) | n/a | L | **P3** | Player, Authoring tools |
| 36 | Real 3D renderer | None | Concave self-occlusion, free orbit | Only if a reviewed lesson needs it after items 20–22; lazily loaded software rasteriser | Low until proven | high | L | **P3** | Renderer |
| 37 | Freehand/handwriting answers, equation-term dragging | UNSUPPORTED | No recognition at playback (forbidden); no term structure | Keep unsupported. Token drag-drop fallback; revisit if a symbolic layer is ever approved | — | — | L | **P3** | — |

## 6. The three highest-leverage changes
- **Items 1+2+3 (time variable, loop, path motion):** one small animation-engine family replaces hundreds of
  stepped events and covers heart, engines, aircraft airflow, orbits, waves, robots, packets, DNA replication.
- **Item 11 (param-drag):** reuses the existing simulation as the result-write path, which is exactly what
  blocked resize/rotate. Needs an ADR confirming that simulation state reconciles on seek (the `reset` flag and
  `startTick` suggest it does, but this was **not verified**).
- **Items 4+5+8 (generators, SVG converter, planner):** answers "how can an external AI generate complex
  illustrations without writing thousands of coordinates". No wire change at all.

## 7. Phased roadmap (small tasks, one per change, ADR where marked)
Rules for every task: one roadmap task per change, `npm run check` before and after, additive wire changes
only with an ADR and version decision, update the capability registry and authoring reference in the same
commit, never regenerate a golden, no AI in shipped packages. **Model flag**: tasks marked HIGH touch the
clock, seek, or wire format and warrant a stronger model; MED is fine for a mid-tier model; LOW for a small one.

### Phase A — no wire change (safe to start now, low risk)
| ID | Task | Component | Model |
|---|---|---|---|
| A1 | Generator library: arc→cubic, circle/ellipse paths, polyline smoothing, grid/axes/ticks, regular polygons | Authoring tools | LOW |
| A2 | Generators for gears, springs, sine waves, arrows with heads, brackets | Authoring tools | LOW |
| A3 | Lattice generator (SC/BCC/FCC) and atom/bond layouts producing existing objects | Authoring tools, Asset library | MED |
| A4 | `stagger()` / `sequence()` tick helpers using narration cue windows | Authoring tools | LOW |
| A5 | Offline SVG → path converter with command cap, transform flattening, provenance sidecar | Authoring tools | MED |
| A6 | Catalog growth rules: required sidecar fields, review status, 5 new entries drawn by A1–A5 | Asset library | LOW |
| A7 | Engine-refusal aggregator over `reports/*/vqa-report.json` | Caretaker AI | LOW |
| A8 | Representation-planner prompt step and report section; catalog-aware | Caretaker AI | MED |
| A9 | Render-critique step: screenshots + fixed checklist to a configured vision provider, advisory only | Caretaker AI | MED |
| A10 | Per-subject science checklist format and 3 owner-supplied examples | Caretaker AI | LOW |
| A11 | Human device pass for interaction (touch, stylus, phone, screen reader); fix findings | Interaction engine, Player | HUMAN + MED |

### Phase B — small additive wire changes (each needs an ADR)
| ID | Task | Component | Model |
|---|---|---|---|
| B1 | `ExtendedStyle` keys: fill-opacity, stroke-opacity, fill-rule; renderer + validator + schema | Protocol, Renderer | MED |
| B2 | Auto-time simulation variable; seek-safe pure function of tick | Protocol, Animation engine | **HIGH** |
| B3 | Loop/repeat/ping-pong for `ANIMATE`; decide opcode vs extended arity | Protocol, Codec, Animation engine | **HIGH** |
| B4 | Path-follow motion property with tangent option | Protocol, Animation engine | **HIGH** |
| B5 | Param-drag `INTERACT` mode bound to a simulation variable; seek reconciliation test | Interaction engine, Protocol | **HIGH** |
| B6 | Scene transition flag (crossfade/slide) in the player | Protocol, Player | MED |
| B7 | Labels follow transforms (anchors after motion) or documented group rule | Renderer | MED |

### Phase C — richer visuals (after B)
| ID | Task | Component | Model |
|---|---|---|---|
| C1 | `FLOW` stream descriptor using B3+B4 | Protocol, Animation engine, Renderer | HIGH |
| C2 | Gradients table + renderer | Protocol, Codec, Renderer | MED |
| C3 | Clip reference in extended style | Protocol, Renderer | MED |
| C4 | Camera follow object and rotation | Protocol, Animation engine, Layout engine | MED |
| C5 | Stacked multi-block text regions | Layout engine | MED |
| C6 | ADR: KaTeX vs in-house maths layout; then implement with compile-time parse check and text fallback | Renderer, Player, Protocol | HIGH |
| C7 | Ball-and-stick molecule rendering | Renderer | MED |

### Phase D — 3D-like assemblies (after C)
| ID | Task | Component | Model |
|---|---|---|---|
| D1 | Part-based mesh descriptor reusing `solids.ts` (parts, faces, opacity, parent pose) | Protocol, Codec, Renderer | HIGH |
| D2 | Explode/transparent-layer authoring on D1 | Authoring tools, Renderer | MED |
| D3 | Vertex/part-anchored labels | Protocol, Renderer, Layout engine | MED |
| D4 | `PICK_FACE` extended to authored hotspot parts | Interaction engine | MED |
| D5 | Decision gate: does any reviewed lesson still need real 3D? Record the answer in an ADR | Documentation | HIGH |

### Phase E — optional
Plot-a-point mode, erase/colour tween, joints with pivots, provenance gate, video export, notation/map
generators. Order by the engine-refusal report (A7), not by this list.

## 8. Risks and constraints
- Every Phase B/C/D item changes the wire format additively; each needs the ADR, a capability name so older
  players refuse rather than misrender, and golden stability (lessons not using the feature must encode to the
  same bytes), as ADR 0034/0035 demonstrated.
- B2/B3/B4 must stay pure functions of the scene tick so seek, pause and replay remain deterministic; this is
  the main correctness risk and is why they are flagged HIGH.
- 15-minute payload, FPS on low-end phones and gradient/clip rendering cost are **NOT MEASURED**; each task
  should record a byte and a frame-time measurement before it is called done.
- Everything the Caretaker or a vision model produces remains untrusted data and advisory; approval,
  scientific accuracy and VQI scoring stay with a person.
- This audit did not review subject accuracy of any existing immersive lesson or catalog entry.
