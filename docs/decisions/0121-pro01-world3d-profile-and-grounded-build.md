# 0121 — Pro 0.1 baseline: `world3d` generation profile and grounded build parameters (experimental)

Date: 2026-12-09. Status: accepted for experimental use (Pro 0.1-dev; owner decisions of 2026-12-08).

## Context
PA01 asks for scoped generation: an explicit upper bound on what a request may use, with the compiler-derived capability closure checked against it.
The route profiles stopped at `articulated3d` (rig, pose, skin, environment). Every Advanced workshop lesson also uses particles, cloth, coupling or
lesson physics, so no grounded request could produce one: retrieval answered `unsupported` for any approved record that needs them.

## Decision
- New route profile **`world3d`** in `tools/build/src/foundation/route.ts`: `articulated3d` plus the existing, implemented `particles1`, `particles2`,
  `cloth1`, `cloth2`, `coupling1` and `physics1`. `routeRequest` picks it only when the request names an effect, fabric, vehicle or physical behaviour
  (spray, smoke, flame, fire, dust, cloth, fabric, towel, vehicle, car, cart, truck, physics, collide, collision, crash). An explicit 2D mode still
  wins. Other routes are unchanged. `regions1` is not in the profile yet; World adds it with its first region fixture.
- `lessons/catalog/build-workshop-demo.mjs` gains `--only <scenes>`, `--name` and `--grounding <file>`. The grounding file is a public-safe projection
  of one approved record (`source` key and `params` only). Today it can set one parameter, the valve's full-open angle (30 to 720 degrees). The manifest
  now follows the compiled asset table, and the builder deletes asset files the compiler left out.
- `tools/pro/pro01-dev.mjs` runs the Pro 0.1-dev data slice in its own store, `local/pro01-dev/intelligence`: draft, submit, review, publish,
  correction, new revision, retrieval, then a rebuilt lesson. It never opens the owner's `local/intelligence`.

No wire, opcode, asset kind, capability or schema change. Older readers are unaffected.

## Limits
- The reviewer and publisher in the slice are SYNTHETIC, scripted identities. They show that separate roles are enforced; they are not an
  independent review. Real independent approval is BLOCKED until a second person exists. No AI provider is called.
- The profile choice uses words only. A request for these effects that does not name them falls back to the earlier profiles, and the result is
  rejected rather than escalated.
- Only one grounded parameter is wired.

## Evidence and NOT RUN
`tools/build/test/route-world3d.test.ts` (2 tests). `node tools/pro/pro01-dev.mjs <quaternius dir>`: all checks PASS, report in
`local/pro01-dev/report.json`. `tools/quality/pro-baseline.mjs` (GPU playback, seek and restart). NOT RUN: a real reviewer, a provider, devices other than
the RTX 2050 laptop, human review.
