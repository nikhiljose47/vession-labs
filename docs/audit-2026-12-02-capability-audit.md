# Vession — system capability, power and experience audit

Written 2026-12-02 against `HEAD` `b0be3ca`. **Audit only: no implementation code was changed. No test suite, benchmark or browser was run in this audit.**

## Evidence labels

- **CODE** — read from source (file cited). Not executed.
- **DOC** — stated by a repository document; not independently re-run.
- **MEASURED** — a file or number that exists on disk (a compiled `.ves`, a manifest). Measured by someone earlier, only re-read now.
- **ESTIMATE** — my reasoning; never a measurement.
- **NOT RUN** — nobody has checked it.
- Scores are **my judgement** from CODE and DOC evidence. They are not measurements and not a quality sign-off.

Source reading was split across three read-only sub-agents. I re-checked the two claims that change conclusions (section 2, items 1 and 2) myself.

## 1. Verdict

Vession is a real, disciplined **interactive vector explainer engine**. It has a deterministic compile pipeline, a binary format, one authored clock, bounded simulations, eight interaction modes, looping and path motion, a tick-pure particle layer, shaded projected 3D solids, and KaTeX maths.

It is not yet a visually immersive "replace the video" system. Four things hold it back.

1. **The visual ceiling is flat vector.** There are gradients, a rectangular clip and a fade mask, but no shape clip, shadows, textures or transparent 3D.
2. **Illustration is the bottleneck.** There are 14 catalog entries, none expert-reviewed, and the SVG converter is outside `npm run check`. Objects look like simple compositions of shapes unless a human or tool draws them.
3. **Some "implemented" motion is not verified end to end.** Looping, path-follow and DRAG_PARAM have no unit test. One confirmed player bug (section 2, item 1) drops time-driven bindings on geometry.
4. **Nothing is verified on a real device.** Touch, stylus, phone, screen reader and live playback of the newest features are NOT RUN.

`docs/immersive-capability-audit.md` (2026-12-01, `e467bb4`) is **stale**. ADRs 0036–0042 (loops, path-follow, particles, 3D camera, typography roles, SVG converter) closed several gaps it lists as missing. Use this file instead.

## 2. Defects and inconsistencies found

1. **Time-driven simulation bindings are dropped on geometry in the real player.** CODE — confirmed by me.
   - `plan.ts:244-249` derives the simulation output and gives the default `base` geometry access to it.
   - `player/src/player.ts:676-680` overrides `geometryOf` with a call to `sampleObject` that passes no derived simulation map.
   - So the player never sees the output for x, y, radius and similar properties. Only rotation survives, because it travels through the motion channel.
   - The only test, `b01-scene-time.test.ts`, never goes through the player, so it cannot catch this.
   - The registry marks time-driven bindings IMPLEMENTED. This affects every "engine cycle / orbit / wave from one expression" claim.
2. **Groups ignore opacity.** CODE — confirmed. `plan.ts:152-159` returns for `GROUP` before any opacity is applied. The agent also reports that HIGHLIGHT on a group is not drawn (`svg.ts:64-70`) and that FOCUS dims a group's children (`motion.ts:119`). I did not re-check those two.
3. **Looping and path-follow have no tests.** CODE — grep over `packages/*/test` for `repeatCount` and `ANIMATE_REPEAT` finds nothing. The registry says "NOT TESTED". DRAG_PARAM is in the same state.
4. **`knowledge/capabilities.json` is stale.** Its `authoringOps` omits `ANIMATE_REPEAT`, `PATH_FOLLOW` and `EMIT`, and its capability list omits `solids2`, `interaction2`, `motion2`, `vector2`, `assemblies` and `environment`. The file says it is generated.
5. **`knowledge/interaction-capabilities.json` contradicts itself.** The agent reports six conflicts. Examples: looping is "no" at line ~334 but IMPLEMENTED at ~291; face picking is "not implemented" at ~352 but PICK_FACE is IMPLEMENTED; IMPLEMENTED items are filed under `notAvailable`. AGENTS.md says the registry must equal the code, and this is the registry the Caretaker reads.
6. **The model3d shape (shape 6) draws only through the player.** The validator wants an asset id, and the renderer wants an edge list. `player.ts:679-682` resolves it from `this.models`. I did not verify an end-to-end model load.
7. **Per-frame cost looks high.** CODE — agent-reported, not profiled by me:
   - `playback.ts:370` copies and reverses the event list on each playing frame.
   - `sampleObject` does a `structuredClone` per call and is called several times per object per frame.
   - There is no dirty check on DOM attributes.
   - The recent "performance" commits (038f383, 94f7baf, 3d892a5) are feature and docs commits, not throughput work.
   - See section 3 for what has actually been measured.
8. **The SVG converter's tests are not in `npm run check`.** `lessons/catalog/svg-to-catalog.test.mjs` is not in `vitest.config.ts` (ADR 0042 says so).
9. **Particles:** DUST and SMOKE render identically (`render/particles.ts`). The low-tier budget of 40 is never passed by the player.
10. **DRAG_PARAM does nothing if the simulation's policy is 0, and validation does not check this.**
11. **Working tree:** the git status shows many top-level `VESSION_*.md` report files as deleted. I did not touch them, and they were not deleted in this audit.

## 3. Performance and size — separated

| Item | Value | Label |
|---|---|---|
| 15-minute fixture `bench-15min` (9000 ticks, simple synthetic) | 16,641 B raw, 4,547 B gzip, 3,493 B brotli | MEASURED (local manifest). Payload only. The fixture is synthetic and its own generator says ratios are optimistic. |
| Immersive example `.ves` files: crystal, heart, DNA, aircraft | 6,701 / 5,445 / 6,177 / 4,977 B raw | MEASURED (`ls` of `local/immersive`; the earlier audit reported gzip of about 2.5–3 KB for three of them). |
| Showcase `.ves` (anatomy, aviation, biotech, crystallography, mechanical) | 1,284–2,507 B raw | MEASURED (`ls`). The lessons are short. |
| Playback of ~60 FPS, 0 of 12,721 frames over 33 ms, seek p95 ≤ 18.1 ms | | DOC (`docs/performance.md`): headless Chromium on Windows, software rendering, **before** the newest features. Not re-run. |
| Phone or low-end performance | | NOT RUN |
| A full 15-minute playback | | NOT RUN (only 240 s of a simple fixture) |
| Heavy scenes (particles, 3D orbit, many objects) | | NOT RUN |
| Memory and long-session behaviour | | NOT RUN |

Size is not the constraint. Expressiveness, the 2,000-object cap and per-frame cost are.

## 4. Architecture audit

| Component | State | Where |
|---|---|---|
| Source format and authoring | WORKING. `schemaVersion: 1` JSON with a strict bounded parser, Ajv schema, lowering, the same protocol validator the runtime uses, and an encode, decode, re-encode check. | `packages/authoring/src` (about 2,050 lines) |
| Validator | WORKING, shared with the runtime. It enforces many caps (section 5). | `packages/protocol/src/validate` |
| Optimizer | WORKING but modest. It drops explicit defaults, supersedes same-tick assignments, compacts strings and **proves** the timeline is identical. It is not a compression scheme. | `authoring/src/optimize.ts` |
| Binary encoder, format | WORKING. CBOR events with delta-coded ticks; `.ves` has 7 required sections, and ids 128 and up are ignorable extensions. Golden fixtures exist. | `packages/codec`, `protocol` |
| Compression | WORKING, transport-level only: gzip, brotli and none, offline at level 9 and quality 11. There is no dictionary codec beyond the string table. | `codec/src/compression.ts`, `tools/build/src/zlib.ts` |
| Decompressor | WORKING. Bounded streaming read with an output cap. | `codec/src/compression.ts` |
| Rendering engine | WORKING. Pure render plan, then SVG; reflow text as HTML. No canvas or WebGL path. | `packages/runtime/src/render` |
| Scene, object, timeline | WORKING. Deterministic reducer, seek snapshots (every 300 ticks or 100 events, 16 MB LRU). | `reducer.ts`, `seek.ts` |
| Animation | WORKING, with the gaps below. 5 `ANIMATE` properties, 4 easings, repeat and ping-pong, path-follow, same-topology morph, 3 reveal modes. | `motion.ts`, `path-motion.ts` |
| Maths and simulation | PARTIAL. Closed-form expressions only: 14 ops, depth 16, 128 nodes, 13 bindable properties, 5 templates. There is **no physics integrator and no collision**. Time-driven geometry is broken in the player (section 2, item 1). | `expr.ts`, `simulation.ts` |
| Responsive layout | WORKING. Regions, anchors, role-aware fluid typography (375–1280 px), 7 text roles. | `runtime/src/layout` |
| Interaction and assessment | WORKING, mouse and keyboard only. 8 modes, MCQ, multi-select and numeric questions, branching. | `player/src/interaction.ts`, `playback.ts` |
| Audio and sync | WORKING as an authoring tool. Sarvam TTS and voice cloning, loudness normalisation by ffmpeg. Sync is **per cue** only, with no drift correction after the cue starts. Audio is outside lesson bytes. | `tools/build/src/narration` |
| Asset library | PARTIAL. 14 catalog entries, 13 with parts; all marked "not reviewed". Helpers: `geometry.mjs`, `instantiate.mjs`, `motion.mjs`, `cue.mjs`. **No stagger or sequence helper.** | `lessons/catalog` |
| Player | WORKING. Full controls, captions, transcript, reduced motion, hash-verified assets, pinch and zoom. | `packages/player` |
| Studio and Console | WORKING as local tools, loopback only. Console: lesson list, prompt kit, draft and adopt, VQA, review, narration studio. Studio: compile, play, feedback. | `apps/*` |
| Content Factory | WORKING. Plan, run, export and package; **approval is human**. It has no AI of its own. | `tools/build/src/factory` |
| Caretaker AI | WORKING for text drafting and heuristics. It runs an owner-configured external command (text only). The vision critique runs only if that provider declares image analysis; otherwise NOT RUN. VQA and ofi-check are deterministic. VQI needs a human. | `tools/caretaker` |
| Angular integration | MINIMAL. A 77-line framework-agnostic controller plus a component template. No Angular dependency, no module, no typed events. Not touched by recent work, and not tested. | `packages/angular-adapter` |

**Independence.** The packages form a layered graph (protocol → codec → authoring/runtime → player → adapter) and no shipped package imports the Caretaker. `npm run audit` enforces this; I did not re-run it. The player, authoring and Caretaker can each change without touching the others. The weak points are coupling through the shared validator and the hand-maintained registry (section 2, items 4 and 5).

**Future expansion.** Additive wire changes with capability gating have worked for ADRs 0025 and 0034–0040, so the format has room to grow. Three cautions:
- Every new opcode has fixed arity, so an optional field needs an optional geometry slot or a new opcode.
- The scene renders as a hard cut with no transition.
- There is only one renderer, and ADR 0039 explicitly rejects WebGL. A change to that decision would be a real redesign.

## 5. Visual rendering power

| Capability | Status | Notes |
|---|---|---|
| Primitives | YES | circle, line, rect (with radius), ellipse, polygon, arc and sector, arrow, group, image |
| Paths and Béziers | YES | M, L, Q, C, Z; max 4,096 commands. **No arc command in a path.** |
| Compound shapes | PARTIAL | groups up to 16 deep; even-odd fill gives holes |
| Clipping | PARTIAL | rectangular inset only (`plan.ts:192`). No shape clip. |
| Mask | PARTIAL | uniform-opacity rect, so effectively a fade |
| Stroke, fill, opacity | YES | 8 fixed palette colours or RGB; separate stroke and fill opacity extended keys; dash; caps (no joins) |
| Gradients | PARTIAL | two-stop linear or radial. Skipped during a reveal. |
| Shadows, textures, filters, blend modes | **NOT FOUND** | |
| Equations | YES for single formulas. KaTeX 0.16.22 → MathML, lazy, with a text fallback. Browser rendering NOT RUN. **Aligned multi-line derivations are not supported** (ADR 0041 is a plan only). |
| Diagrams and graphs | PARTIAL | GRAPH: up to 8 series, expression or sampled, 1,024 points each. **No bar, pie, histogram or scatter type found.** |
| Handwriting / progressive draw | PARTIAL | `REVEAL` stroke, text, fade. It is a draw-on effect, not handwriting. There is no reverse reveal. |
| Embedded images | YES | verified asset URL, `contain` fit; a placeholder shows if unavailable |
| Reusable real-world objects | PARTIAL | 14 unreviewed catalog entries; offline SVG converter (whitelist, no arcs, no skew) outside the default check |
| Silhouettes and views | PARTIAL | catalog gives side or top views as vector parts. There is no authoring concept of "view" beyond that. |
| Cross-section and exploded | PARTIAL | `solids` support an axis-plane section with hatching and explode, **but** the section and explode controls are not on the wire. They are host-supplied (`camera3d.ts:16-28`), and NOT RUN in a browser. 2D cutaways must be hand-drawn. |
| Layering and depth | YES | signed layer plus creation order |
| Lighting | PARTIAL | one fixed light, six shade steps, solids only |
| 2D / 2.5D / 3D | 2D yes. 2.5D by hand-layering. 3D: six shaded solids (cube, cuboid, sphere, cylinder, cone, square pyramid), wireframe molecules and models, assemblies of cube or pyramid parts with a parent hierarchy. Orbit about two axes. **No transparency, no concave occlusion, no arbitrary mesh.** |

**Can it produce convincing real-world objects?** Not without help. A hand-authored or SVG-converted detailed outline can look good in flat vector. Through the authoring path an AI will mostly emit circles, rectangles and text, as the earlier audit counted. The catalog is the real lever; it is tiny and unreviewed.

The white background and black linework default is not an engine limit: the palette is 8 colours plus RGB, so selective colour works.

## 6. Animation and connected motion

| Capability | Status |
|---|---|
| Translate, rotate, scale | YES. 4 fixed easings (linear, in, out, in-out); no spring, bounce or custom curve. |
| Progressive draw | YES (draw-on only) |
| Erase | NO. Erasing is instant, or an opacity animation. |
| Morph | PARTIAL. Same type and topology only. |
| Parent-child | YES via groups and `REPARENT`. Group opacity is ignored (section 2, item 2). |
| Anchors, labels following | YES. Anchors resolve the source's motion (`plan.ts:252`). |
| Pivots and hinges | **PARTIAL.** Fixed pivots only: a line about its first endpoint, a group about its rect centre, a path or polygon about its bounding-box centre. There is no author-set hinge point. |
| Joints, chains, IK | **NO.** Assemblies have a parent index and static angles (forward kinematics). Chains are baked by hand or by bindings. |
| Path-following | YES. 0..1000 permille by arc length, tangent option, reverse, ping-pong, repeat. First subpath only. The path is snapshotted. Conflicts with an `ANIMATE` translate. |
| Repeat / procedural | YES for `ANIMATE_REPEAT` (1..1024, restart or ping-pong, analytic, seek-exact). Cycles from expressions are **broken in the player** (section 2, item 1). |
| Camera | PARTIAL. Zoom 1× to 8× and pan on diagram and compare regions. **No follow, no rotation, no zoom out.** The student can pinch (NOT RUN on touch). |
| Scene transitions | **NO.** Hard cut. |
| Parallax, moving backgrounds, trails | **NO** |
| Speed lines | YES as an emitter kind |
| Particles | YES, 5 kinds: dust, smoke, bubbles, rain, speed lines. 4 emitters, 80 particles each. Pure function of tick, seeded, no state. DUST equals SMOKE visually. Decorative only; reduced motion draws none. |
| Fluid or material flow | NO engine. Imitated with path-following dots or bubble emitters. |
| Mechanical and biological movement | PARTIAL. Authored by loops and paths, not by a solver. |
| Colour tween | **NO** |

**Compact high-level description of complex motion:** partly. A loop, a path ride or a particle emitter is one event. A linkage, a fluid or a multi-part machine still needs per-part events, or expressions that the player currently drops.

## 7. Real-world scenarios

Data sizes below are **ESTIMATE** only, except where an existing file is named. "Effort" means authoring effort with today's tools.

| # | Scenario | Possible now? | Visual / animation / accuracy | Interaction | Effort | Missing general capability | Data |
|---|---|---|---|---|---|---|---|
| 1 | Racing car with wheels, acceleration, braking, dust | YES, schematic | Flat side view (`car-side`, 12 parts); wheel rotation by repeat; dust and speed-lines emitters; acceleration by easing. A static frame strip was watched, but live player playback is NOT RUN. | Sliders possible | Medium | Wheel spin tied to speed; trails; transitions | Small; a few KB ESTIMATE |
| 2 | Aircraft with moving surfaces | PARTIAL | Top view and airfoil exist; `immersive-04` exists. Surface hinges are limited to fixed pivots. | Angle of attack drag | Medium | Author-set pivot or hinge | A few KB |
| 3 | Engine: pistons, gears, crank | PARTIAL | `gearPath` and `crankSliderBindings` helpers exist; `immersive-07` uses hand-stepped `SET_GEOM`. Expression-driven cycles are broken in the player. | Sliders | High | Fix section 2 item 1; joints; pivots | Stepped: large. Expression: small. |
| 4 | Human heart with pumping and flow | PARTIAL | `heart-two-state` and `heart-cross-section` (27 parts each), `immersive-02`, an anatomy sample. Not expert-reviewed. Flow by path dots. | Tap parts | High | Shape clip; masks for layers; reviewed art | A few KB |
| 5 | Respiratory system | POSSIBLE, none built | Same primitives as the heart (scale animation plus paths); no catalog entry. Accuracy depends on the author. | Tap parts | High | A reviewed organ library | A few KB |
| 6 | Circuits with current flow | YES | `series-circuit` entry; dots along a path; slider for voltage via expression | Slider, drag | Low–medium | Auto symbol library | Small |
| 7 | Planetary orbits | YES | Ellipse path with path-follow, or a rotating group; `immersive-06` (moon phases) exists. | Slider, drag | Low–medium | Real scale or physics (none) | Small |
| 8 | Projectile motion, collisions | PARTIAL | A parabola is closed-form, driven by a student variable (works) or by time (broken in player). **No collision or integrator.** | Predict-and-observe via sliders | Medium | A bounded integrator (a general capability) | Small |
| 9 | Water flow, waves, fluids | PARTIAL | `immersive-09` (continuity pipe) exists. Waves via a graph or same-topology morph; flow via dots or bubbles. Not a fluid solve. | Slider | Medium–high | A wave helper; field flow | Small–medium |
| 10 | Molecules, reactions | PARTIAL | Wireframe molecules (≤256 atoms) with orbit; `water-molecule` entry; unit-cell lattice generator. **No reaction animation**, since morph needs equal topology. | Orbit, tap | Medium | Ball-and-stick shading; topology-changing morph | A few KB |
| 11 | Robotic arm | PARTIAL | `immersive-05` bakes about 156 of 220 events as stepped `SET_GEOM`. Assemblies are forward kinematics with static angles. | Drag angle | High | Joint chains with per-child pivots | Stepped: large. |
| 12 | Bridges and structures under force | PARTIAL, static | Drawn structure with arrows. No stress or deflection solver. | Slider (closed-form only) | High | Closed-form helpers; colour tween for stress | Small |
| 13 | Networks, packets | POSSIBLE, none built | Nodes, lines and path-following packets | Tap, drag | Medium | Graph layout helper | Small |
| 14 | Maths transformations, dynamic geometry | **YES, strongest area** | Geometry explorers, a 9000-tick matrices sample, graph, DRAG_PARAM, chord and solid modes | Rich | Low–medium | Aligned derivations; more graph types | Small |
| 15 | Volcano, weather, geography | PARTIAL | Smoke and rain emitters over hand-drawn layers. **No maps or terrain data.** | Limited | High | An approved offline map-to-path pipeline | Medium |

**General capabilities that benefit many rows (no per-object engines):**
1. Fix the player's derived-simulation geometry path, then add tests that go through the player.
2. Author-set pivot or hinge and joint chains.
3. A shape clip and a transparent layer; colour tween.
4. A bounded integrator template (gravity, drag, spring) as a simulation template.
5. Scene transitions and camera follow.
6. A reviewed, growing catalog plus a stagger and sequence helper.

## 8. Interactivity and immersive teaching

| Capability | Status | Notes |
|---|---|---|
| Clickable | YES | TAP_SELECT, TAP_REVEAL |
| Draggable | YES | DRAG_MOVE (axis and bounds), DRAG_DROP (snap), CHORD_DRAG |
| Variable-controlled simulation | YES | sliders and DRAG_PARAM (**no unit test**) |
| Interactive graphs | PARTIAL | graph template and expression plots |
| Real-time calculation | YES, bounded | 14-op integer-milli expression language |
| Object-to-object relations | YES | bindings between object properties |
| Student experiments | PARTIAL | sliders only; no free construction |
| Predict-and-observe | YES | questions plus a simulation |
| Questions | YES | MCQ, multi-select, numeric with tolerance |
| Blocking, skip | YES | pause and resume exactly once; skip button |
| Alternative sequences, branching | YES | wrong-answer branch scene, max 1–3 visits, no nesting |
| Immediate feedback | YES | authored text beside the object |
| Focus and zoom | PARTIAL | FOCUS dim; CAMERA 1–8× |
| Side-by-side | YES | compare regions |
| Object inspection | PARTIAL | solid rotation and face picking (cube, pyramid, assemblies only) |
| Multilingual | **PARTIAL** | The `locale` field and TTS voice selection exist. The player sets no `lang` or `dir`, the UI strings are hardcoded English, and there is no per-locale lesson text mechanism in the player. |
| Adaptive teaching | PARTIAL | only branching on a question answer; no learner model |

**Offline.** Everything above runs without an AI model and without a network: the only `fetch` is the lesson loader (`credentials: 'omit'`), and there is no `eval` or `innerHTML` in the runtime, player or adapter. A Cache Storage layer exists but I found no service worker, so offline use is a host responsibility. Recorded narration needs its audio files delivered with the lesson.

**Verified level.** Unit tests plus one Chromium pass with a real mouse and keyboard (2026-11-26). Touch, stylus, physical devices and screen readers are NOT RUN. The newest modes (DRAG_PARAM, looping, path-follow, particles, 3D section) have no browser evidence.

## 9. Engine capability versus AI authoring capability

- **Engine** (what can play): section 5–8 above.
- **AI authoring** (what a model can reliably produce): a different, lower ceiling.
  - The Caretaker drafts `schemaVersion: 1` text through an owner-configured command and gates the result through schema, validator and compiler.
  - It cannot see its own output unless the provider supports images, and that path is NOT RUN here.
  - VQA is heuristic. It cannot judge labels overlapping, facts or learning quality.
  - There is no representation planner and no science-fact checklist.
  - There is no aggregate of what lessons asked for that the engine refused.
- Practical consequence: engine features that need coordinate-level authoring (hinges, organs) are limited by authoring effort more than by the engine. The helpers `geometry.mjs`, `motion.mjs` and the SVG converter are the right direction. A stagger helper is missing.

## 10. Subject capability scores (my judgement, 0–10)

Scores combine what the engine can show, what exists in the repository, and what has been verified. They are **not measured**.

| Subject | Score | Why |
|---|---|---|
| Mathematics and geometry | 8 | most lessons and templates; KaTeX; graphs; drag and chord modes. Missing aligned derivations. |
| Physics | 5 | closed-form motion and sliders; particles. No integrator or collision; time-driven bindings broken. |
| Chemistry | 3 | wireframe molecules, a beaker and a lattice. No reactions or ball-and-stick. No chemistry lesson exists. |
| Biology | 4 | cell and DNA lessons; flow dots. No reviewed art. |
| Human anatomy | 4 | heart entry and sample; layers are flat; no section clip; unreviewed. |
| Medicine | 3 | same limits, plus accuracy review needed |
| Astronomy | 5 | orbits by path or rotation; moon phases lesson |
| Geography | 2 | no maps or terrain; hand-drawn only |
| History | 2 | timeline template only |
| Economics and commerce | 4 | line graphs only; no bar or pie type found |
| Computer science | 4 | nodes, arrows and path packets possible; no lessons |
| Electrical engineering | 5 | circuit entry; current flow; sliders |
| Mechanical engineering | 4 | gears and crank helpers; baked or broken motion; no joints |
| Civil engineering | 2 | no structural response |
| Robotics | 4 | arm lesson baked by hand; no joint chain |
| Aerospace | 4 | airfoil and aircraft entries; limited hinges |
| Statistics and probability | 3 | no histogram, scatter or distribution types |
| Artificial intelligence | 3 | diagrams only; no network or data visualisation helpers |
| Advanced scientific and engineering | 3 | needs integrators, reviewed art, and aligned maths |

**Most important missing capabilities, in order of leverage:**
1. Fix and test the player's time-driven geometry path (section 2).
2. Author-set pivots and joint chains.
3. Shape clip, group opacity and colour tween.
4. A bounded integrator template (collisions, gravity, drag).
5. More chart kinds (bar, pie, histogram, scatter).
6. Reviewed illustration library and a stagger helper.
7. Scene transitions and camera follow.
8. Aligned derivations.
9. Locale-aware player UI.
10. A device pass: touch, stylus, screen reader, phone frame rate.

## 11. What was NOT run

- `npm run check`, `npm run audit`, `npm test`, `npm run bench` and `bench:browser` — not run in this audit.
- Any browser or device playback, including the newest features.
- Any measurement of FPS on a phone, memory, or a 15-minute playback.
- Expert review of any scientific content.
- Any model or vision call.

## 12. Source pointers

- Opcodes: `packages/protocol/src/opcodes.ts`; limits: `limits.ts`; objects: `objects.ts`; capabilities: `capabilities.ts`.
- Validator: `packages/protocol/src/validate/scene.ts`, `geometry.ts`.
- Motion: `packages/runtime/src/{motion,path-motion,reducer,particles,simulation,expr}.ts`.
- Rendering: `packages/runtime/src/render/{plan,svg,elements,solids,camera3d,primitive3d,assembly,math}.ts`.
- Player and interaction: `packages/player/src/{player,interaction,narration}.ts`; `packages/runtime/src/playback.ts`.
- Registry: `knowledge/{capabilities,interaction-capabilities}.json`.
- Tools: `tools/build/src` (compiler, factory, narration), `tools/caretaker/src`, `lessons/catalog`.
