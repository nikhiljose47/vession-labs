# Pack 03 handoff (experimental, PARTIAL)

Engineering only. Visual quality is **not** reviewed by a person; publication is not ready. Read with `docs/pack02b-handoff.md`.

## What exists
| Piece | File | Notes |
|---|---|---|
| Importer (runs inside Blender) | `tools/assets/blender/import_snapshot.py` | BOX + MODEL, CLIP on skinned/rigid-skin GLBs, camera, HDRI, metal maps, studio/indoor looks |
| Worker | `tools/assets/blender-render.mjs` | validates snapshot, limits, digests, approval; staged atomic output; `--frames`, `--range`, `--allow-unapproved` (preview only) |
| Create job | `tools/assets/blender-export.mjs` | `.ves` -> snapshot -> worker -> MP4/PNG; started by `export-video` (`backend:'blender'`) and `inspect-frame` in `apps/console/server.mjs` |
| Create UI | `apps/site/video.js` | Rendering select + "Check one frame", only when `/api/blender-status` says Blender is found |
| Proof production | `tools/assets/pro-film.mjs` | approved assets only; `--patch` = typed scoped change with stale-revision guard |
| Review page | `tools/assets/final-review-page.mjs` | writes `local/3d-ecosystem/final/index.html` |

Run: `VESSION_INTEL_DIR=<main>/local/intelligence node tools/assets/pro-film.mjs`, then `node tools/assets/blender-export.mjs local/3d-ecosystem/final/pro-spacer-bench.ves --out <file>.mp4 --resolution 720p`. `VESSION_BLENDER` overrides the Blender path (default Blender 5.3 under Program Files). Media is git-ignored under `local/3d-ecosystem/final/`.

## Known limits (state them, do not hide them)
- Silent; no native 2D overlays, captions or narration. Generators other than BOX and MODEL stop the job.
- No pixel parity with the native renderer is claimed; model size comes from the GLB rest mesh (dressed male about 4% off the manifest).
- Plate roughness comes from the ARM map, so the bench roughness patch does not change the Blender plate.
- Snapshot samples at 10 Hz; the importer interpolates linearly to the output fps.
- Articulated/actor proof uses **quarantined** assets (toolbox) and is PREVIEW; the actor never touches the lid; no contact, grip or foot-slip measurement was made. Camera framing of that shot (legs only) is the 02B authored shot.
- Cycles, Blender GPU rendering, 4K, 2.5D and the optional MCP bridge: NOT RUN / not built. Real browser use of the Create controls: NOT RUN.
- Hardware: RTX 2050 4 GB; EEVEE ran headless; 1080p took about 616 s of render for 630 frames.

## Owner actions
Approve (in Workshop, by a person) the Pack 02B candidates you accept; the robot, lightweight male and rural road stay excluded until you confirm them. Then re-run the articulation excerpt without `--allow-unapproved`.
