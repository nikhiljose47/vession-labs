# Rapid 3D and semantic authoring — local progress

Status recorded 2026-12-03. This is an uncommitted development batch, not a release or approval.
Chapter text, outside replies and review feedback are data. No external AI is contacted by the
spatial Console panel. A person must review teaching, mathematics and rendered lessons.

| Phase | Status | Evidence and remaining work |
|---|---|---|
| P0 baseline | PARTIAL | Repository uses npm workspaces, the existing authoring compiler, protocol validator, SVG renderer, PlaybackController and InteractionController. The full check passed after the spatial validator change; see the final execution report for the latest test count. The architecture and wire decisions are local candidate ADRs 0061–0064; independent review is pending. |
| P1 player | PARTIAL | Spatial projection, transient camera sliders and drag pad, labels in the reading panel, bounded scene cache and non-blocking TAP_SELECT are wired. Mouse selection and orbit, a keyboard slider and a default 2D lesson were exercised in one local browser; touch, stylus, devices and screen readers NOT RUN. Full player and seek tests remain. |
| P2 geometry | PARTIAL | Eleven procedural generators and deterministic evaluation exist. `node local/scratch/spatial-verify.mjs` reported ALL PASS including sampled gear meshing and seek equivalence. Repository tests cover samples, budget, cache, gear phase and seek; broader edge cases, real device performance and independent mathematical review remain. |
| P3 VSI/1 | PARTIAL | The owner approved a second one-way import adapter on 2026-12-03. It lowers into the canonical schema and compiler. Focused parser, malformed-input, selection-order, wire round-trip and old-runtime-refusal tests pass; a scratch verification reports 104 checks passed. Broader hostile-input and independent review remain; ADR 0062 is a local candidate. |
| P4 Console | PARTIAL | A shared brief uses the existing Normal prompt and a 3D prompt/import path. The 3D example validated, compiled and opened in the player in a local browser. The optional Kai review controls were removed at the owner's request. Expanded security and browser coverage remain; ADR 0064 is a local candidate. |
| P5 demos | PARTIAL | Local, unapproved gear, stylised turbine and orthographic helix/node demos compile. Browser screenshots at selected instants were inspected; a helix label overlap was corrected locally. Full playback, all viewport sizes, human educational and mathematical review remain NOT RUN. |
| P6 delivery | NOT DONE | Candidate ADRs 0061–0064 and focused tests exist; broader tests, final acceptance, human/Kai review and owner release decision remain. Nothing is approved for production, committed, pushed or deployed by this work. |

## Decisions and limits

- Existing SVG renderer, not WebGL: whole-object and triangle depth sorting has no depth buffer;
  interpenetrating geometry can render incorrectly. The 12,000 triangle scene budget is a cap,
  not a measured browser or device performance guarantee.
- Wire capability `spatial3d`, four additive spatial operations and the wire-version choice are
  implemented locally but their ADR and complete compatibility tests are outstanding.
- VSI/1 source is limited to 256 KiB and lessons to 900 seconds. It does not carry narration,
  questions, authored colours, textures or arbitrary models. It is an import adapter, not a
  second schema, compiler, runtime or clock.
- Demo sources are under `local/lessons/`; the generated `.ves` files under `local/` are drafts.
  Gear: 861 source / 738 canonical / 540 gzip bytes; turbine: 439 / 579 / 460; revised helix and
  linked nodes: 640 / 609 / 483. These measurements do not establish a 15-minute target.

## Owed before this batch can be called complete

1. Extend Console security and browser coverage, including real file input, clipboard,
   and viewports; exercise the remaining player lifecycle cases.
2. Extend the wire, validator, parser, geometry, evaluator and projection edge-case tests. Regenerate
   capability evidence and run the full repository check.
3. Review candidate ADRs 0061–0064 against the finished implementation and record what remains NOT RUN.
4. Complete human review, any requested Kai reviews or explicit waiver, and the final delivery report.

## Kai review requests — all pending

These are copyable prompts for the owner to send; no agent contacts or impersonates Kai. Do not
include keys, private chapter text or local private paths. Record a real reply and its disposition;
do not mark a gate reviewed without one or an explicit owner waiver.

For any gate, prefix the question below with: “Kai, independently review Vession Rapid 3D using the
attached actual context. Return DECISION: APPROVE / MODIFY / DEFER, three concrete actions, risks,
asset source and licence or none, observable quality criteria, and optional later work. Distinguish
evidence from suggestions and do not invent benchmarks.”

| Gate | Question |
|---|---|
| K0 | Are the compiler, validator, renderer and capability seams and wire-version choice sound? |
| K1 | Review actual screenshots for depth, framing, labels, camera and accessible selection. |
| K2 | Review generator proportions and the gear-meshing and motion evidence. |
| K3 | Review the VSI/1 grammar, bounds, ambiguity, hostile-input handling and compatibility. |
| K4 | Review the brief, audience/theme choices, prompt and import workflow. |
| K5 | Review screenshots and local demos; identify visual and mathematical gaps. |
| K6 | Review the observed end-to-end results, measured sizes, unrun checks and readiness. |

## GPU adapter phase (ADR 0065), recorded 2026-12-03

Owner decision: visual quality now outranks file size. Local, unapproved, uncommitted.

| Item | Status | Evidence and remaining work |
|---|---|---|
| `@vession/gpu3d` (Three.js 0.180.0, MIT) | PARTIAL | Typechecks; boundary audit passes. Drew five VSI demos and one GLB in headless Chrome with software WebGL. Hardware GPU, frame rate, other browsers, mobile, touch, stylus, screen readers NOT RUN. |
| Alignment of GPU canvas and vector overlay | PARTIAL | Selection ring, label and canvas agree in screenshots (the first attempt did not; the lens is defined on `state.view`, fixed). Only sizes 1066x580 checked; five-size sweep NOT RUN. |
| `SPATIAL_MATERIAL` 0x27 and `MODEL` generator 12 | PARTIAL | Validator, reducer, evaluator, schema, lowering, VSI `mat` / `A` / `MODEL` done; focused tests pass. Wire minor kept 1.0 (ADR 0065). Old-player refusal of 0x27 specifically NOT RUN. |
| Bounded GLB loader and catalogue | PARTIAL | `inspectGlb` tested on hostile containers; one original CC0 model (`assets/models/piston-rod.glb`) loads through the verified-bundle path. No third-party model has been used, so no third-party licence has been verified. |
| Demos (local, `local/reference/`, `local/audio/export/rapid-model/`) | PARTIAL | gear train, turbofan cutaway, racing car, DNA, robot arm, GLB piston. Numbers computed in `local/scratch/make-rapid-demos.mjs`. A person has not reviewed teaching or mathematics. Fan blades remain stick-like (generator limit). |
| Clipping / section planes | NOT DONE | Needs a wire decision; `GLASS` is the available cutaway. |
| Per-triangle picking | NOT DONE | Selection is the vector silhouette; a MODEL's hit area is its fitted box. |
| `pack:client` | PRE-EXISTING FAILURE | `serializeAnchors` guard fails at HEAD; client graph listed separately and has no GPU code. |

### Kai requests, GPU phase (copyable; the owner sends them, no agent contacts Kai)

Prefix for each: "Kai, independently review Vession Rapid 3D using the attached actual context. Return DECISION: APPROVE /
MODIFY / DEFER, three concrete actions, risks, asset source and licence or none, observable quality criteria, and optional
later work. Distinguish evidence from suggestions and do not invent benchmarks." Attach: ADR 0065, the screenshots in
`local/scratch/out/gpu/`, and the named source files.

| Gate | Question |
|---|---|
| K7 architecture | Is a renderer-agnostic evaluator with an opt-in Three.js adapter, the vector overlay kept as hit area, labels and fallback, and `loadGpu` injection the right seam (attach `packages/gpu3d/src/renderer.ts`, `packages/player/src/player.ts` `drawGpu`)? Should hit-testing move to a GPU ray cast, and should the 12,000-triangle budget differ for the GPU path? What must be measured on real devices before either changes? |
| K8 assets | Name 6 to 10 specific, freely licensed GLB models (CC0 or CC-BY, each with its exact URL, author, licence text link, triangle count and size) for: a spur or helical gear, a turbofan or jet engine, a racing car, a DNA double helix, a six-axis robot arm and a piston with crank. Each must be under 5 MB, under 12,000 triangles, and use material colours only (no textures, animation, Draco or KTX2). Say which you have personally checked for licence and which you are only assuming. |
| K9 visual direction | For gears, turbofan, racing car, DNA and robot arm, give the minimum visual features that make each read as the real object to a general adult audience (proportions, colour, material, camera angle, lighting, what to label), as observable criteria. Attach the five screenshots and say what is wrong with each. |
| K10 clipping | Should cutaway and section views be a wire feature (a clip-plane record per object) or stay a material convention (`GLASS`)? Give the smallest wire shape you would accept and its failure modes under seek and reduced motion. |
| K11 media | Which short screen recordings or captures of the five demos would best demonstrate the quality jump to a non-technical owner, and at what resolution, duration and camera path? (Only a person can record them; this only specifies them.) |
