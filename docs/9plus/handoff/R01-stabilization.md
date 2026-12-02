# R01 — Stabilization and evidence

Status: **PARTIAL.** Defects 1 and 2 are reproduced and fixed with evidence. Pointer, zoom, resize and touch checks are **NOT RUN**. Written 2026-12-02 against `HEAD` `c711579` (the audit was against `b0be3ca`; the source areas below are unchanged between them).

## Baseline reconciliation (audit claim → current source)

| Audit claim | Result |
|---|---|
| Player drops time-driven simulation output on geometry (`player.ts:676`) | **CONFIRMED and reproduced**, then fixed (below). The audit's line numbers were exact. |
| Groups ignore opacity (`plan.ts:152`) | **CONFIRMED and reproduced**, fixed. |
| FOCUS dims a group's children (`motion.ts:119`) | **CONFIRMED** for a focused group, and a second defect found: an ancestor group of a focused child would have been dimmed under any group-opacity fix. Fixed with a focus relation. |
| HIGHLIGHT on a group is not drawn (`svg.ts:64-70`) | **CONFIRMED** (only nodes with an `element` were outlined). Fixed by inheritance. A hidden child's overlay also ignored `display`; fixed. |
| Looping and path-follow have no tests | **CONFIRMED.** Now covered through the mounted player. DRAG_PARAM is **still untested** (needs a pointer). |
| `capabilities.json` stale | **CONFIRMED** (6 capabilities, 3 ops missing). Now derived from code (below). |
| `interaction-capabilities.json` contradicts itself | **PARTIALLY FIXED.** Two direct contradictions and three `tested` fields corrected; structural issue remains (below). |
| Items 6–10 (model3d, per-frame cost, converter outside check, DUST=SMOKE, DRAG_PARAM policy 0) | **NOT re-examined** in R01. |

## Evaluation order (as implemented now)

authored state → timeline tracks (ANIMATE / MORPH / path) over the **derived simulation output** → reduced-motion / reveal / focus → plan-level `geometryOf` host post-processing (model attach only) → anchors → region layout → render nodes → SVG. Drawing and `getScreenCTM` picking use the same DOM, so they cannot diverge.

The player used to re-sample each object itself, without the derived map, then hand that to the plan. The plan now passes its own sample (`geometryOf(object, sampled)`), so there is one sample per object and one evaluation order. `frame.sceneTick` equals `state.tick` on every playback path (`advance` sets it), so the tick is unchanged.

## Changes

| File | Change |
|---|---|
| `packages/runtime/src/render/plan.ts` | `geometryOf` receives the plan's sample; groups carry isolated `opacity`; group highlight is inherited by descendants without their own |
| `packages/runtime/src/render/svg.ts` | applies/clears group `opacity`; highlight overlay honours `display` |
| `packages/runtime/src/motion.ts` | FOCUS dims the topmost unrelated node once; never a target's descendants or ancestors |
| `packages/player/src/player.ts` | uses the supplied sample (the defect) |
| `tools/quality/sync-capabilities.mjs` | derives `knowledge/capabilities.json`; `--check` mode |
| `knowledge/capabilities.json` | regenerated |
| `knowledge/interaction-capabilities.json` | contradictions and `tested` fields corrected (hand file) |
| `packages/player/test/r01-evaluation-order.test.ts` | 8 tests through the mounted player |
| `packages/authoring/test/capabilities-registry.test.ts` | registry drift test |

No opcode, style flag, palette, section or golden changed. No wire change, so no ADR and no version bump.

## Compatibility and behaviour change (disclosed)

- **Wire/bytes:** unchanged. Golden files untouched; golden/roundtrip tests pass.
- **Rendering:** a group's own opacity was previously ignored and is now honoured. A legacy lesson that sets opacity on a group (animated or styled) will draw differently — this is the defect being fixed, but it is a visible change for such lessons. FOCUS on a non-group object, and unrelated groups, render as before (a dimmed group dims once through its layer where each child was dimmed individually: same visual result).
- A new **old/new compatibility fixture was not added**; compatibility rests on the existing goldens.

## Evidence

All commands from `C:\tmp\vession-labs`, Windows 11, Node ≥ 22, vitest 4.1.12, jsdom.

1. **Reproduction.** When the file held its first 6 tests, the original source (`git stash` of `packages/*/src`) failed **6 of 6**. The path-follow and repeat tests were added afterwards and were **not** run against the original source, so they are new coverage of existing behaviour, not reproductions. With the fix all **8 of 8** pass.
   `npx vitest run packages/player/test/r01-evaluation-order.test.ts`
2. **Real player, jsdom** (minimum items 1, 2): time-driven radius at start/mid/end and after backward seek; path-follow with pause (no drift), backward seek, restart; `ANIMATE_REPEAT` ping-pong exact at leg boundaries, after the end, backward seeks, restart; nested group opacity; group highlight with a hidden child; FOCUS on a group, child and unrelated group.
3. **Real Chromium** (minimum item 5), `http://localhost:4173` via `npm run demo`, built `dist` player mounted with an in-page IR lesson (not a compiled `.ves`), Chromium 156 embedded in the Claude desktop app, Windows, 1024×768 at DPR 1.5, **one run, not a benchmark**.

   | Tick | radius (expect 10+t) | group opacity (expect 1−0.5·t/100) | child opacity | highlight overlays | path x-offset (expect 8·t) |
   |---|---|---|---|---|---|
   | 0 | 200 (authored; sim starts t=1) | – | – | 2 | 0 |
   | ≈29.7 (played 3 s) | 40 | 0.8513 | untouched | 2 | 238 |
   | 100 (seek 10 s) | 110 | 0.5 | untouched | 2 | 800 |
   | 200 (seek 20 s) | 210 | 0.5 | untouched | 0 (expired) | 800 |
   | 30 (seek back 3 s) | 40 | 0.85 | untouched | 2 | 240 |

   Ping-pong scale at ≈29.7 was 1.513 (expected 1.515). A 3 s screenshot was taken and showed the red highlighted pair, the scaled circle and the path follower. Three seeks took 8 ms in total.
4. **Registry:** `node tools/quality/sync-capabilities.mjs --check` passes; drift test passes.
5. **Full `npm run check` on the final tree:** EXIT 0 — 53 files / 735 tests passed (1 skipped, as in the baseline), boundary audit and CLI smoke PASSED. The baseline run on the unmodified tree passed (51 files, 726 tests) but overlapped my first edits, so treat it as approximate.

A first full check after the fix **failed typecheck** (a `NodeListOf` iteration in my own test); it was fixed and re-run.

## NOT RUN / remaining blockers

- **Pointer drag after zoom and after resize; evaluated dependency following a drag** (minimum item 3) — jsdom cannot hit-test; no browser pointer test written. NOT RUN. DRAG_PARAM remains "NOT TESTED".
- **Real touch device, stylus, screen reader** — NOT RUN.
- **Compiled `.ves` through the browser** — the Chromium lesson was an in-page IR object. A compiled lesson with these features has not been played.
- **Frame-rate independence** across refresh rates — NOT RUN; analytic sampling by tick makes it expected, not measured.
- **`interaction-capabilities.json`** still files IMPLEMENTED items (RESIZE, 2D rotate, 3D manipulation, student variables) under `notAvailable`, and `AGENTS.md` still calls resize and 2D rotate deferred while the registry says IMPLEMENTED via DRAG_PARAM (untested). Needs an owner decision on a status scheme (PARTIAL / UNVERIFIED) and a registry restructure; not done here.
- **Audit items 6–10** not examined. Per-frame cost (`structuredClone` per sample, event-list copy) is unmeasured and now sampled once per object per plan, which may help but is unmeasured.
- **Group opacity on a mask/clip child, hidden ancestor, and Safari/Firefox rendering** — not checked.
