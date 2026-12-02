# H-A spring and pendulum slice — 2026-12-02

Implemented with focused automated verification. Browser visual verification
is **NOT RUN**: both connection attempts failed. H-A overall is **PARTIAL**.
No subject score, release approval, commit, push or deployment. Existing staged,
unstaged and untracked work was preserved; the index was not modified.

## Compatibility and numerical review

ADR 0046 was written before protocol changes. Templates 8 and 9 derive independent
`spring1` and `pendulum1` gates; identifier 7 remains unallocated and rejected.
Wire stays 1.0, authoring schemaVersion 1. Existing record and lowerer are reused.
No opcodes, flags, palette, sections or golden fixtures changed. Existing pinned
compiler hash and both golden fixtures pass without regeneration.

The spring's legacy stiffness (1000 N/m per integer) was independently checked
and preserved; a mutually exclusive fine stiffness field supports 0.001 N/m
increments. Pendulum uses the existing linear angular solver with circular bob
geometry. Independent SI sweeps check displacement, velocity, spring energy,
bob radius and period landmarks at fractional times and parameter corners.
Tolerances are 1e-6 mm position and 1e-9 mm/ms velocity. Board output rounds once,
with <=0.5 board unit/component quantization plus <=1e-6 board-unit floating
arithmetic tolerance. Cross-engine bit identity is not claimed.

The one fractional scene clock supplies elapsed time. Each active motion samples
once analytically and writes two coordinates, with no trajectory cache or second
timer. Snapshots contain parameters only. Mounted tests cover play, pause,
fractional sampling, backward/forward seek, restart, repeat SIM_START, SIM_END
freeze/reset, duration hold, DELETE/CLEAR, cold/cached seeks and simultaneous
spring/pendulum playback. 30/60/144 Hz histories match at shared timestamps.
Reset restores displaced time-zero geometry after the normal variable reset.

Validation rejects malformed/nonfixed/missing parameters, unsafe envelopes,
wrong targets/bindings/policy, excessive duration, duplicate templates and
overlapping active bindings. Older support lists reject the manifest before
fetching bytes; removing the actual capability also fails validation. Nonfinite
derived queries emit no geometry and preserve persistent fallback coordinates.

## Actual commands and results

| Command | Actual result |
|---|---|
| Baseline focused projectile/player/integrator Vitest run | EXIT 0; 3 files, 94 tests passed |
| `$env:SCHEMA_WRITE='1'; npx vitest run packages/authoring/test/schema.test.ts` after schema edit | EXIT 0; 12 tests; schema regenerated |
| Final focused combined Vitest command below | EXIT 0; 10 files, 190 tests passed |
| `npm run typecheck` (includes build and test typecheck), final | EXIT 0 |
| `npm run lint`, final | EXIT 0 |
| `npm run audit`, final | EXIT 0; 9 packages, boundary audit PASSED |
| `node local/oscillation-draft.mjs` | EXIT 0; native unreviewed draft compiled, 2084 bytes |
| `node tools/quality/sync-capabilities.mjs` and `node tools/quality/capability-evidence.mjs` | EXIT 0; records updated |
| Both generated-record scripts with `--check` | EXIT 0; match |
| `git diff --check` | EXIT 0; CRLF normalization warnings only |
| `npm run check` before/after | **NOT RUN**, explicitly deferred by owner |

```text
npx vitest run packages/player/test/ha-oscillation.test.ts packages/runtime/test/ha-oscillation-numerics.test.ts packages/player/test/ha-projectile.test.ts packages/runtime/test/ha-projectile-numerics.test.ts packages/runtime/test/integrator.test.ts packages/runtime/test/sim-end.test.ts packages/authoring/test/compile.test.ts packages/authoring/test/schema.test.ts packages/authoring/test/capabilities-registry.test.ts packages/codec/test/golden.test.ts
```

## Browser evidence and unreviewed draft

`node local/oscillation-browser.mjs`: **EXIT 1**, Edge found at
`C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`, but BrowserSession
reported **"could not connect to the browser"** before any navigation/capture.
Zero states and screenshots. Exact evidence is
`reports/ha-oscillation/browser-evidence.json`. The attempted harness targets
1280 px and 375 px; its visual assertions did not execute.

Fallback browser interface: demo server started at `http://127.0.0.1:4173/`,
but opening it returned **`net::ERR_CONNECTION_TIMED_OUT`**. No rendered lesson
was observed; the demo server was stopped. Browser visual verification is
**NOT RUN**, not a pass.

Native source: `local/lessons/spring-pendulum-playback.json`; compiled preview:
`local/reference/spring-pendulum-playback.ves`. Two 12-second black-on-white
scenes, using concept-demonstration as the starting template. The spring mass
moves about a marked equilibrium; the pendulum bob moves about its pivot.
Explanations explicitly omit deforming spring/rod connections rather than drawing
misleading static connectors. Human review is **NOT RUN**. No audio or AI calls.

## Limits and remaining work

Fixed parameters, one spring and one pendulum per lesson, root circles, horizontal
spring only. No damping, gravity sag, arbitrary spring initial velocity, coupling,
dynamic connectors, collisions or general solver-output binding. Pendulum starts
at rest and is limited to ±15 degrees: linear angular approximation, not exact
nonlinear dynamics. Leading period correction at 15 degrees is about 0.43%;
physical phase drift can accumulate. Full parameter ranges, units, signs,
duration, mapping, rounding and overflow policy are in ADR 0046/reference.

**NOT RUN:** full npm run check and remaining repository-wide suites/CLI smoke;
browser playback, layout, overlap, pixel and viewport verification; touch,
stylus, screen readers, physical devices, cross-engine/platform comparisons,
device performance benchmarks, human teaching/mathematics review and release
approval. Braking, bouncing-ball playback and other solver integrations remain
separate H-A work. This slice does not mark H-A complete.

## Changed files

- `docs/decisions/0046-spring-pendulum-playback.md` (new)
- `docs/9plus/HA-spring-pendulum-playback.md` (new)
- `docs/9plus/PROGRESS.md`
- `docs/external-authoring/authoring-reference.md`
- `knowledge/capabilities.json`
- `knowledge/capability-evidence.json`
- `knowledge/interaction-capabilities.json`
- `packages/protocol/src/oscillation.ts` (new)
- `packages/protocol/src/objects.ts`
- `packages/protocol/src/index.ts`
- `packages/protocol/src/capabilities.ts`
- `packages/protocol/src/validate/capabilities.ts`
- `packages/protocol/src/validate/sections.ts`
- `packages/protocol/src/validate/scene.ts`
- `packages/authoring/src/schema.ts`
- `packages/authoring/schema/lesson.schema.json`
- `packages/runtime/src/integrator.ts`
- `packages/runtime/src/simulation.ts`
- `packages/runtime/src/state.ts`
- `packages/runtime/src/reducer.ts`
- `packages/player/src/player.ts`
- `packages/runtime/test/ha-oscillation-numerics.test.ts` (new)
- `packages/player/test/ha-oscillation.test.ts` (new)
- Ignored local draft/preview and evidence paths above, plus
  `local/oscillation-draft.mjs` and `local/oscillation-browser.mjs`.
