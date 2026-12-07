# 0098 — I11/I15: portable recorded A+B+C scene (towel, character, ball) (experimental)

**Change.** `lessons/catalog/build-towel-portable-demo.mjs` records one coupled world into constructs a `.ves` already has: a skinned CLIP, a
MOVE track and a `deformcache1` towel. The demo's `?bundle=` route now passes `loadDeform`.

**Wire, version, capability.** None.

**Limits.** A recording: no interaction at playback. One-way coupling. At most 10 s per cached deformation.

**Evidence.** `check-towel-portable-demo.mjs` 4/4; headless software-WebGL screenshots. **NOT RUN.** Devices, real GPU, human review.
