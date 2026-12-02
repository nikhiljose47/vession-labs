# R02 — Universal visual objects and rich scene composition

Status: **PARTIAL (small slice).** One engine capability (arbitrary clip shape) and the catalog verification layer are done and tested. Most of R02's scope is **not started** (below). Written 2026-12-02. Nothing committed.

## Audit: what existed vs what R02 asks

| R02 item | State found | Done in this pass |
|---|---|---|
| Compound paths / holes | even-odd fill gives holes; no arc command in paths | nothing |
| Arbitrary vector clip | rectangular inset only | **clip shape (ADR 0044)** |
| Reusable symbols/instances | authoring-time `instantiate.mjs` (expands parts; no runtime symbol) | proven by test; no runtime symbol added |
| Named layers, joins | signed layer, caps only (no joins) | nothing |
| Shadow / hatch / gradient options | two-stop gradients only; no shadows | nothing |
| Versioned catalog + manifest (id, hash, viewBox, licence, anchors, bounds, complexity) | 14 sidecar entries, free-text review/licence, no manifest | **generated manifest + checker** |
| Sanitised SVG importer in verification | 27 tests existed outside `npm run check` | **wired into `check`** |
| Basic/normal/detail levels, views variants, hash-cached assets | none | nothing |
| Camera follow, crop windows, side-by-side, transitions, depth ordering | zoom/pan, compare regions; no follow, no transitions | nothing |
| Seeded, reviewed assets across domains | 14 unreviewed entries | **no new assets** |

## 1. Clip shape (ADR 0044)

`style.extended.clipShape` names an earlier circle/rect/ellipse/path/polygon (same parent, not itself clipped). Capability `vector3` (new, appended; derived from use). Wire change is additive: no opcode, section or golden changed; old decoders refuse the lesson via the capability.

Files: `packages/protocol/src/{style,capabilities}.ts`, `validate/{scene,capabilities}.ts`, `packages/runtime/src/render/plan.ts`, `packages/authoring/src/{source,schema,fields,lower}.ts`, regenerated `lesson.schema.json`, `docs/external-authoring/authoring-reference.md`, `docs/decisions/0044-clip-shape-extended-style.md`, `knowledge/interaction-capabilities.json` (`clipShape`), `knowledge/capabilities.json` (regenerated).

Evidence:
- **Tests** (`packages/player/test/r02-clip-shape.test.ts`, 5): compiles; lesson declares `vector3` and a legacy lesson does not; a runtime without `vector3` refuses it (`UNSUPPORTED_CAPABILITY`); validator refuses forward reference, self, non-shape, nested clip and different parent; real player builds the `clipPath`, follows `SET_GEOM` on the shape, and a backward seek restores it exactly.
- **Real Chromium** (embedded Chromium 156, Windows, 1024×768 at DPR 1.5, **one run**): a 389-byte compiled `.ves` (decoded by the built codec, not an in-page IR) cut a 700×400 bordered panel and a full-width line to a circular window. Picking at a point inside the window returned the panel; outside it returned the bare SVG. The window moved from cx 350 to 550 at 8 s and returned to 350 on seeking back. Frames were taken at 1 s and 8 s.
- Not tested: clip on a rotated/scaled clipped object in a browser, a path or polygon window in a browser (jsdom only), phone viewport, touch, other browsers.

Known limits: the window's own translate/scale/rotate animations are not applied (move it with geometry); no group clipping; no nested clipping; no soft or luminance mask; deleting the shape leaves the object unclipped.

## 2. Catalog manifest and checker

`node tools/quality/catalog-manifest.mjs [--check]` writes/verifies `lessons/catalog/manifest.json`: per entry the SHA-256, local bounds, part ids, ports and anchors, review state, declared licence/provenance, and parts JSON/gzip bytes (an estimate of authoring payload, not compiled cost). Errors: key≠folder, duplicate or non-slug part ids, unreadable or out-of-range geometry, non-finite ports, >256 parts, and **a review claim without a reviewer record**. `npm run check` now also runs `test:catalog` (the 27 converter tests, all passing), `catalog:check` and `registry:check`.

Measured on the current tree: 14 entries, 0 errors, **23 warnings** (declared, not hidden):
- **All 14 entries declare no licence or provenance field**, only free-text `reference`. I did not invent licences; they need an owner decision.
- 10 entries declare no views.
- `fcc-unit-cell` has no native parts.
- Every entry is `not-reviewed`. None is expert-reviewed; no review is claimed.
- Shared catalog authoring payload: 25,946 B JSON, about 6,915 B summed per-entry gzip (estimate, parts only). `heart-*` are the largest at 4,991 B / 1,077 B each. **Not measured:** compiled cost per instance, first-download vs cached delivery, rendering cost.

Not done: schema/versioning for entries beyond this manifest, semantic-part and pivot declarations in a machine-checked form, morph topology, supported-view variants, engine requirement fields, hash-based asset caching in the player. Catalog entries are still authoring-time; the shipped runtime does not read them.

## 3. Reuse proof (`packages/player/test/r02-catalog-instances.test.ts`, 3 tests)

`car-side` instantiated twice (scale 1 at 50,100 and scale 0.5 at 550,300) → compiled through authoring → played: no compile errors, 24 distinct ids; only the animated component of one instance (`a-wheel-front-spokes`) carries a rotation; each instance's front hub lies on its named port within 1 unit and the wheel spacing scales by 0.5. This is a **structure** check under jsdom. **Not checked:** the shape and proportions of the car against a reference silhouette, phone-viewport capture, overlaps, or zoomed-text cropping (R02 acceptance items 2 and 3). A recognisable-looking asset can still be technically wrong, and nobody has reviewed these.

## Verification run

`npm run check`: EXIT 0. 55 files / 743 tests passed (1 skipped as before), boundary audit and CLI smoke PASSED, 27 converter tests passed, catalog check 0 errors, registry check matches. One earlier run failed lint (unused variable in my test) and was fixed. No golden file changed.

## Remaining R02 work (not started)

Compound-path/arc support; reusable runtime symbols and named layers; line joins; optional shadow/hatch; level-of-detail variants and view variants; entry schema with pivots, semantic parts, supported views and morph topology; licences for all entries; content-hash asset delivery and a first-download/cached measurement; camera follow, crop windows, side-by-side panels and scene transitions; seeding and expert review of assets for the listed domains (needs qualified reviewers); proportion checks against reference silhouettes at normal and phone viewports.
