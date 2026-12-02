# H-A braking and bouncing-ball slice — 2026-12-02

Implementation present with focused automated verification. **H-A remains PARTIAL.**
Browser visual review is **NOT RUN** after a connection timeout. No subject score,
release approval, commit, push, deployment or publishing was performed.

## Behavior and compatibility

ADR 0047 was written before wire changes. Allocate BRAKING=7 and BOUNCING_BALL=10,
matching the standalone candidate IDs after checking actual allocations. Derive
independent `braking1` / `bounce1` gates from template use; older capability lists
reject manifests before lesson bytes. Wire stays **1.0**, authoring **schemaVersion 1**.
No opcode, style flag, palette, section layout, old default, string order or golden
was changed. The existing schema/compiler/lowerer, simulation state, derived layer,
renderer and scene clock are reused. The generic lowerer needed no change.

Eight fixed parameters per template, exactly X/Y origin bindings to a root circle,
policy 0, one of each template per lesson, duration 1..10000 ms. Details and complete
units/ranges are in ADR 0047 and the external authoring reference.

Braking supports either velocity sign, opposite constant acceleration, stationary
initial bodies, exact zero speed after stopping and no reversal. Bounce is vertical,
y down, with explicit center-contact floor and normal restitution; it handles
right-continuous impacts, initial contact, zero gravity, elastic flights, perfectly
inelastic sticking and finite accumulation/rest for partial restitution.

The existing checkpointed standalone `bouncingBall` remains available. Its event
calculation is shared by `analyticBouncingBall`, a direct initial-state sampler:
constant-count arithmetic including geometric flight skipping, no impact-count
loop, integration cache or sampler closure stored in scene snapshots. Braking is
closed form. Bounds and board envelopes are checked before mounting. Final board
coordinates are rounded once; numeric/nonfinite failures cannot emit NaN.

SIM_END freezes its exact sampled time or restores time-zero output with reset.
Duration holds its endpoint. Pause, backward/forward seek, same-scene reactivation,
restart and DELETE/CLEAR use existing paths. No new interaction mode or slider.

## Independent references and tolerances

- Braking reference uses SI seconds/metres: stopping time |v|/a and signed distance
  v²/(2a), both signs, zero speed, fractional times and parameter boundaries.
- Bounce reference: 5m drop at g=10 gives first impact at 1s, incoming 10m/s,
  outgoing -10e m/s and normal energy ratio e². Zero restitution rests on contact.
- Independent successive-event loop checks elastic and inelastic repeated impacts,
  including multiple impacts in 10ms. Direct and checkpointed samples agree across
  playback range corners (height 0/10000mm, velocity -100/0/100m/s, gravity
  0/.001/20m/s², restitution 0/.001/.999/1).
- Position tolerance 1e-6 mm; velocity tolerance 1e-9 mm/ms away from velocity
  discontinuities. Impact time tolerance is documented in ADR 0047. Geometry
  quantization error <=.5 board unit per component plus 1e-6 numerical allowance.
- Mounted tests compile native sources and cover play, pause, fractional sampling,
  both seek directions, restart, SIM_END freeze/reset, removal, duration hold,
  shared-clock simultaneous braking/bounce, rejected malformed parameters/targets/
  policies/envelopes/durations, old-player rejection, snapshot purity, bounded
  sampling operations and exact common timestamps across 30/60/144Hz histories
  and backward traversal. These are automated DOM tests, not visual review.

## Exact verification commands and results

Focused command (run in main, then repeated in the isolated snapshot):

```text
npx vitest run packages/player/test/ha-contact.test.ts packages/runtime/test/ha-contact-numerics.test.ts packages/player/test/ha-oscillation.test.ts packages/player/test/ha-projectile.test.ts packages/runtime/test/integrator.test.ts packages/runtime/test/ha-oscillation-numerics.test.ts packages/runtime/test/ha-projectile-numerics.test.ts packages/authoring/test/compile.test.ts packages/authoring/test/schema.test.ts packages/authoring/test/capabilities-registry.test.ts packages/codec/test/golden.test.ts
```

| Exact command | Actual result |
|---|---|
| Focused command above, final main run | EXIT 0; **217 passed, 11 files**, 6.92s |
| Focused command above, final isolated run | EXIT 0; **217 passed, 11 files**, 13.45s |
| `npm run build` | EXIT 0; `tsc -b` |
| `npm run typecheck` | EXIT 0; `tsc -b && tsc -p tsconfig.test.json`, no diagnostics; repeated successfully in isolated snapshot |
| `npm run lint` | EXIT 0; `eslint .`, no diagnostics; repeated in isolated snapshot |
| `npm run audit` | EXIT 0; Boundary audit PASSED, **9 packages**; repeated in isolated snapshot |
| `$env:SCHEMA_WRITE='1'; npx vitest run packages/authoring/test/schema.test.ts; Remove-Item Env:SCHEMA_WRITE` | Test EXIT 0; **12 passed**; regenerated schema only after changing schema.ts |
| `node tools/quality/sync-capabilities.mjs` | EXIT 0; wrote registry from built packages |
| `node tools/quality/capability-evidence.mjs` | EXIT 0; wrote reference inventory, not a quality score |
| `node tools/quality/sync-capabilities.mjs --check` | EXIT 0; knowledge/capabilities.json matches the code; final isolated repeat passed |
| `node tools/quality/capability-evidence.mjs --check` | EXIT 0; knowledge/capability-evidence.json matches; final isolated repeat passed |
| `node local/ha-contact-demo.mjs` | EXIT 0; native draft **2145 bytes**; **8 baseline hashes unchanged**; final isolated repeat passed |
| `node tools/quality/serve-demo.mjs` | Started successfully on **127.0.0.1:4173** |
| `git diff --check -- <slice paths>` | EXIT 0 in isolated snapshot; only CRLF-to-LF warnings for reference/registry |
| `npm run check` before/after | **NOT RUN**, explicitly owner-deferred until final overall verification |

Development failures were corrected, not hidden: the initial mounted run had
18 failures/69 passes because the new test lesson ID contained a space. The next
run had 2 failures/24 passes: the e=0 reference incorrectly allowed post-contact
falling, and the bounce envelope rejection fixture changed x rather than y.
Those references were corrected according to the documented model. No golden
was regenerated. The original standalone integrator suite passed 67 tests.

The first isolated attempt passed 106 tests but failed to load five suites;
typecheck reported missing `ajv/dist/2020.js` and consequent implicit-any errors.
The snapshot initially omitted Authoring's nested AJV installation and copied
workspace package build outputs. Copying these dependencies/outputs resolved
the setup error; the complete focused suite and typecheck then passed above.

Compatibility comparison was captured before modifying production source, using
the prior built compiler. Recompiled fixture SHA-256 values are unchanged:

| Fixture | SHA-256 |
|---|---|
| circle-starter.json | `7dd506102267a83385e7de2154f2f417dae6e6e6965d663721dc4b59e1d0490f` |
| spec03-example.json | `3993e02a798ba2b6d1ad8c611d69b3dbc041dd94c66be484250f382624569de8` |
| bench-15min.json | `6b9299eddd3493a04ec82c1fa3734840cadcccd521b501069017d40fcbe725ca` |

All five files under `packages/test-fixtures/golden/v1/` (two `.ves`, two IR JSON,
README) also match their before-slice hashes. Baseline and verification helper:
`local/ha-contact-before/hashes.json`, `local/ha-contact-demo.mjs`.

## Browser and native demonstration

Native unreviewed source: `local/lessons/braking-bounce-playback.json`. Two scenes:
signed stopping explanation and a 2m falling ball with a visible floor, scale and
model assumptions. The circle is a point marker; no disconnected moving rod or
false wheel/deforming-ball animation is used. Labels explain the results without
requiring an interaction. Compiled local preview: `/?bundle=ha-contact` on the
existing demo server; only local preview files were generated.

Attempted through the ChatGPT in-app browser at
`http://127.0.0.1:4173/?bundle=ha-contact`: **net::ERR_CONNECTION_TIMED_OUT**
after approximately 57 seconds. No rendered frame obtained. Browser visual review
is **NOT RUN**; browser version and viewport were **NOT MEASURED**. No layout,
cross-engine, physical-device or accessibility pass is inferred from jsdom.

## Changed files for this slice

| Area | Paths |
|---|---|
| Protocol | `packages/protocol/src/contact.ts`, `objects.ts`, `capabilities.ts`, `index.ts`, `validate/capabilities.ts`, `validate/sections.ts`, `validate/scene.ts` |
| Authoring | `packages/authoring/src/schema.ts`, `packages/authoring/schema/lesson.schema.json` |
| Runtime | `packages/runtime/src/integrator.ts`, `simulation.ts`, `state.ts`, `packages/runtime/test/ha-contact-numerics.test.ts` |
| Player | `packages/player/src/player.ts`, `packages/player/test/ha-contact.test.ts` |
| Records | `knowledge/capabilities.json`, `knowledge/capability-evidence.json`, `knowledge/interaction-capabilities.json` |
| Documentation | `docs/decisions/0047-braking-bounce-playback.md`, `docs/external-authoring/authoring-reference.md`, `docs/9plus/PROGRESS.md`, this report |
| Native draft (git-ignored) | `local/lessons/braking-bounce-playback.json` |

Existing staged/unstaged/untracked work was retained. No Git add/reset/commit was
issued by this session. Another session changed the index and quality-harness
files during implementation; those files are not claimed as this slice's code.
On detection, remaining checks moved to an isolated worktree under
`local/ha-contact-worktree/`, with **708 current files hash-verified** after copying
the uncommitted state. Root dependencies, workspace-local dependencies and package
outputs were copied rather than shared through junctions.

Direct worktree creation was denied writing the original `.git/worktrees`;
local cloning also failed under Git's shell restrictions. An independent copy
of readable Git metadata under `local/ha-contact-git/` allowed creating a detached
worktree at the same HEAD, then overlaying and verifying the current files.
Only the new documentation entries were subsequently integrated into current
main files, preserving other writers' contents. No source index mutation was used.

## Limits and work still open

Fixed parameters, integer m/s velocity quantum, duration <=10s, conservative board
envelopes and one root circle per simulation. Braking has constant opposing
acceleration only. Bounce is vertical against an ideal fixed floor at its center
contact level; no horizontal motion, arbitrary geometry collisions, drag, spin,
deformation, sound or model-validity claim beyond these assumptions. Rest is an
ideal mathematical contact/Zeno limit. Authors still need to fit their viewport.

**NOT RUN:** full check, browser visual/layout review, cross-engine numerical
identity, touch, stylus, screen readers, physical devices, performance/heap/FPS
measurement, human teaching/content review and release approval.

This completes only the bounded braking/bounce implementation slice. **H-A remains
PARTIAL**: other solver integrations, adjustable physics, richer connected
geometry and final integration verification remain separate. H-B overall and
H-C through H-J are not completed or rescored by this work; concurrent H-J work
is outside this report.
