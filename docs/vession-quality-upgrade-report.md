# Quality upgrade report (VQS, PQS, CUS in the console)

Implements the supplied quality-upgrade package against the real repository. Labels used throughout:
**MEASURED** (run in this session), **READ** (read from code or docs), **ESTIMATED**, **NOT RUN**.
Nothing was committed, pushed or deployed.

## What now exists

A live "Quality check" panel at the top of the Vession Console (`npm run console`) with three
independent scores, never combined:

| Score | Shown as | Counts toward the number when |
|---|---|---|
| VQS, Lesson quality | 6 weighted checks (25/20/20/15/10/10) | a person rated it, bound to the current lesson file hash |
| PQS, Prompt quality | 6 weighted checks (20/20/15/15/20/10) | a deterministic check the rubric permits (capped at 3 of 4), or a person's rating |
| CUS, Use of Vession tools | 6 tool families (25/20/20/20/10/5) | a person rated it; relevance comes from the objectives or a reasoned human profile |

Contract behaviour (all covered by tests): unknown is never zero or perfect; N/A needs a reason; coverage =
verified weight / applicable weight; provisional score only with coverage shown; full score only at 100%;
estimates are shown separately as "Source-only estimate (not verified)"; compile failure or a reviewer's
blocking finding shows a blocking banner and overrides "Good/Strong"; a source edit invalidates source-bound
ratings (listed as "no longer apply"), a prompt-only edit does not; comparisons require the same rubric version
and the same profile hash and always show coverage change beside score change.

UI: three cards, one "next best improvement" with **Show me** (moves the existing player's seek bar to the
scene time, or focuses the brief field), **How to fix**, **Copy the hint**, **Mark reviewed** (a person's own
0 to 4 rating with name and note; never an automatic rise), **Review next issue**, scene filter, per-check table,
before/after history, Recheck, engine-limits list, size/asset/narration/preview diagnostics. Text is 16px+,
buttons 44px+, native controls, status is words plus a symbol, `aria-live` announces only settled results.
Requests are debounced 400 ms and obsolete responses are ignored by a revision token.

### Files
New: `apps/console/scoring.mjs` (pure scoring), `apps/console/quality-store.mjs` (ratings, profile, history under
git-ignored `local/quality/`), `apps/console/quality-ui.js`, `quality/rubrics/rubric-1.json` (versioned rubric,
bands, thresholds, unsupported-request patterns), `apps/console/test/scoring.test.mjs`,
`apps/console/test/quality-ui.test.mjs`, `docs/quality-connected-worlds-readiness.md`, this report.
Edited: `apps/console/server.mjs` (3 endpoints: `/api/quality-report`, `/api/quality-rating`,
`/api/quality-profile`; static allow-list entry), `apps/console/index.html` (section and CSS),
`apps/console/console.js` (3 hooks). No change to `.ves`, opcodes, goldens, packages or the registry.
`quality/profiles/` was created empty; profiles are written under `local/quality/profiles/`.

## Verification
| Check | Result |
|---|---|
| `apps/console` tests (scoring 40, panel 7, existing 73) | **MEASURED: 120 passed** |
| typecheck, lint, audit, smoke, test:catalog, catalog:check, registry:check, evidence:check, test:release-gate | **MEASURED: each exit 0** |
| `npm run check` (full) | **MEASURED: exit 0, 1264 tests passed, 5 skipped.** An earlier run failed `packages/player/test/ha-circuit.test.ts`: ADR 0048 specifies capability `circuit1`, derived from circuit template use, but the code never added it. Fixed by appending it to `CAPABILITIES` and `deriveCapabilities`; `knowledge/capabilities.json` and `capability-evidence.json` regenerated with their sync scripts. |
| Spec 08 math example (60 rated 3 + 40 unknown) | **MEASURED**: provisional 75, coverage 60, no full score; 3 and 4 gives 85 at 100% |
| Server end to end (real HTTP) | **MEASURED**: report, rating, validation error, history append, cache hit |
| Scoring time, server side, 30 uncached runs (includes compile and prompt build) | **MEASURED** on this Windows machine: median 9.7 ms, p95 13.7 ms, max 17.1 ms (target 200 ms). First cold request 215 ms. Cached: about 7 ms |
| Real browser (Edge headless) at 1280 px and 500 px | **MEASURED**: renders, cards stack, status settles. Screenshots: `reports/quality-upgrade/console-quality-desktop-1280.png`, `...-narrow-500.png` (git-ignored) |
| 390 px phone, 200% zoom, keyboard walk-through, screen reader, real novice user | **NOT RUN** (headless Edge has a ~500 px minimum width; keyboard and focus are only covered by native elements and jsdom tests) |
| Show me against the real player | **jsdom only**: drives the real `.vp-seek` input, not exercised in a browser. **NOT RUN** in a browser |
| Production build excludes quality UI | **NOT RUN**; the panel lives in the local console, which is not a shipped package (audit passes) |
| Compatibility | No compiler, format or fixture touched, so `.ves` bytes are unchanged by construction (**READ**, not re-diffed) |

Example sizes (**MEASURED**): `class8-maths-circles-intro-01` compiles to 3827 bytes, 1864 gzipped, against a 100 KB guide;
assets and narration are reported separately.

## Example before/after (circles lesson, brief "Class 8, two objectives, 5 min")
Before any review: VQS not checked (source-only estimate 67), PQS provisional 69 at 85% coverage, CUS not checked (estimate 50).
After one local test rating of "4" for teaching correctness (test data, since deleted): VQS provisional 100 at 25% coverage,
which is why the card now reads "100/100 (provisional)" with "25% checked". This illustrates that one rating must not look final.

## Limitations (honest)
- **Verified coverage starts low by design.** No real-player frames, interaction probes or motion samples are
  collected yet, so VQS and CUS are "Not checked yet" with an advisory estimate until a person rates them.
  The readability finding (overlap, off-screen, label on a circle outline) is a text-size estimate from the
  source and says so on screen; it can be a false alarm.
- PQS free-text criteria (motion/interaction) are keyword estimates, not verified. Template-inherited credit is
  labelled as such. The minutes field defaults to 6 in the form, so "length given" counts as user-supplied.
- CUS opportunities are one per tool family, not per scene or objective; explicit per-scene opportunities and
  alternatives are not implemented. Relevance defaults come from objective keywords.
- The existing four-score review and Analyze (VQA) remain separate and are not merged into these scores.
- Caretaker integration is limited to shared local storage and the existing feedback flow: ratings and
  history are not yet fed into `caretaker improve` prompts. No rollback of approved revisions was built.
- No repair proposal generation; hints are deterministic templates.
- Audit claims that I could check changed: time-driven geometry was reported fixed in code (R01) and authored
  pivots exist; neither is verified in a browser. Group opacity/highlight status is unknown (see readiness doc).

## Next priorities
1. Review the `circuit1` capability change (below the quality work, separate concern) before any commit.
2. Collect real-player evidence (frames, boxes at stated ticks) via the existing Caretaker `review` capture and attach
   it as verified evidence for readability, motion and interaction.
3. Run the usability checks marked NOT RUN, including one novice creator.
4. Feed ratings and history into `caretaker improve`.
5. Engine items in `docs/quality-connected-worlds-readiness.md` (re-verify foundation, anchors following moving objects, camera follow).
