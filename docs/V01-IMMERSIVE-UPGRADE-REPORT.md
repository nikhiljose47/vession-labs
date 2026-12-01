# Vession v0.1 immersive capability upgrade: implementation report

Date: 2026-12-01. Nothing is committed. Scope: briefs 00–06 (A01–A03 by one agent, B01/B02 by another, then a demo and
verification pass). Brief 07 (showcases, export) was never attached and is not started.

## 1. Completed

**A01 Authoring delivery**
- `tools/caretaker/src/authoring-bundle.ts`: one builder reading a fixed allowlist (authoring reference, capability manifest, two valid
  examples, schema, catalog guide) plus catalog entries chosen by id or subject/topic overlap (max 3). Emits a manifest of ids and hashes.
- `caretaker create` and `improve` append the bundle (without the 74 KB schema) to the prompt; `create` records manifest id and selected
  entries in its report. `create-v2.md` no longer tells a tool-less provider to read repository files.
- `caretaker bundle` (CLI, `--out` only under `local/`) and `GET /api/authoring-bundle` (console, token required, full bundle with schema).
- Registry fixed: flag 16 (free chord angle) was missing. Prompt-kit output contract now makes native mode mandatory when a bundle is present.
- Checked: heart brief selected `heart-cross-section`, airfoil brief `airfoil-profile`, projectile brief none; reference, §5a organic-path guidance and
  capability manifest present in each; console export 147 KB contained schema, reference and heart entry.
- Overlay inventory: 50 subject overlay files exist; 8 mention organic paths, 3 the catalog.

**A02 Geometry and catalog**
- `lessons/catalog/geometry.mjs`: bounded pure helpers (`sampleCurve`, `smoothPath`, `ellipsePath`, `gearPath`, `latticePoints`, `bondLine`, `moleculeParts`).
- New entries: `water-molecule` (0.96 Å, 104.5°), `gear-pair` (18:12 teeth, exact 3:2), `aircraft-top-view`, `animal-cell`. All carry provenance,
  simplifications, ports/anchors and "NOT reviewed by an expert".

**A03 Caretaker quality**
- Create prompt now requires a structured plan (representation type, catalog ids, essential regions, interaction, capability gaps).
- `caretaker review` writes `evidence/critique-request.md` (frame list, source hash, rubric) and records "Vision critique NOT RUN".

**B01/B02 (other agent, ADR 0037)**: `ANIMATE_REPEAT` (0x1f), `PATH_FOLLOW` (0x20), `INTERACT` mode 8 `DRAG_PARAM`. Authoring reference now documents
the two ops and mode 8 (§8b, §10).

## 2. Native playback evidence (real browser, `caretaker review`, 5 viewports, no console errors, no overflow)

| Lesson (in `local/`, untracked) | Raw bytes | gzip | Result |
|---|---|---|---|
| water-molecule-demo | 872 | 628 | renders; tap interaction shown; labels fixed after a layer bug |
| catalog-demo (gear, aircraft, cell) | 2,884 | 1,687 | gears, aircraft, cell render; a malformed cell caused by my `ellipsePath` bug was found and fixed |
| crank-piston-demo (`PATH_FOLLOW` + `ANIMATE_REPEAT`) | 950 | 720 | pin travels the circle (quarter-turn and half-turn frames), piston slides back; ping-pong ends at start |

These are short samples. Nothing here measures a 15-minute lesson; the <100,000-byte target is not demonstrated.

## 3. Findings from the render

1. `PATH_FOLLOW` and `ANIMATE_REPEAT` work for a real scene at frames captured at ticks 17 and 27 (jsdom was not used).
2. **Gap:** an `ANCHOR`ed line does not follow an object moved by `ANIMATE`/`PATH_FOLLOW`. A connecting rod stays frozen. The demo omits the rod;
   a true linkage needs derived geometry (simulation bindings with scene time, ADR 0036) or `MORPH` steps. Documented in reference §8b.
3. Piston motion uses ease-in-out ping-pong, which approximates but is not exact crank kinematics (connecting-rod effect ignored).
4. Reproducible authoring traps now recorded: text defaults to a lower layer; events must be tick-ordered; a path turns about its bounding-box centre.

## 4. Skipped, deferred or NOT RUN

- A02: SVG converter (needs a security design by a stronger model), heart two-state entry.
- A03: vision critique and repair pass (configured provider is text-only), live provider run of `create`.
- B02/B01 follow-ups: linked kinematics, `FLOW` particles, pinch/zoom, seek behaviour of a dragged simulation variable (undecided, untested).
- C01 vector effects, C02 typeset maths (needs the owner's dependency decision), C03 projected assemblies: none implemented.
- Brief 07 not seen. No pointer test of `DRAG_PARAM`; touch, stylus and screen readers unverified.
- `npm run check` was not run on the combined tree; earlier baseline failures (console `sample-showcase`, ffmpeg loudness timeout) remain unverified.
- Registry was reformatted to 2-space indent by the other agent (large diff, content change is flag 16 plus new modes).

## 5. Remaining risk

Catalog art and all demos are original, schematic and not subject-expert reviewed. A model has not looked at any frame; only I read the screenshots.
