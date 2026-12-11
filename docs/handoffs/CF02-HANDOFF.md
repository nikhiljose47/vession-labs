# CF02 handover (2026-12-11)

Status: **ready for the owner's visual review**; local commits on `main`, not pushed. Production standard 1080p; 4K deferred by the
owner. CF03 not started. Decision record: `docs/decisions/0129-cf02-faces-and-picture-profile.md`.

## Done
- F02A: `BlobStore.exportPinned` and opt-in `maxGlbBytes`; CF01 files hashed in `local/cf02/baseline.json`.
- Picture profile (opt-in, never lesson data): rounded edges, key light, floor/wall texture slots, `flat` painted mode, `sky` backdrop.
- Skinned clips may animate facial shape targets.
- Illustrated room with a 12 s Maya story (walk, search, grasp, lift, expressions); fictional street, 18 s; workshop take. 16:9 and 9:16.
- Maya from the CC0 VRoid sample "Sendagaya Shino", three views of five poses and four expressions.
- Assets, licences (CC0) and hashes: `docs/creator/cf02-assets.json`.

## Review
Open `local/cf02/index.html`.

## Reproduce
Needs Blender 5.3, FFmpeg, Chrome or Edge, and one manual download: `UAL1_Standard.glb` (free, CC0) from
https://quaternius.itch.io/universal-animation-library into `local/cf02/assets-src/quaternius_anim/ual/`
(SHA-256 `69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997`). Run `build-cf01-assets.mjs` first (the workshop reuses its drill).
`npm run build`, then from `lessons/catalog/`: `node build-cf02-assets.mjs`, `node build-cf02-benchmark.mjs`; Blender 5.3 with
`-b --factory-startup -P cf02-{maya,room,street}-blender.py -- local/cf02/assets-src local/cf02/{maya3d,room,street}`;
`node build-cf02-pack.mjs maya room street`, `node build-cf02-story.mjs`; compile `local/cf02/demos/*.json`; export each with
`npm run video -- <ves> --assets local/cf02/assets --surfaces local/cf02/<flat|sky|surfaces> --aspect <16:9|9:16> --renderer gpu --silent`;
`node build-cf02-review.mjs`. The face and pose sheets are the renders in `local/cf02/maya3d/`.

## Renderer decision (F02G)
Same assets, cameras, HDRI, sun, exposure and ACES curve on the workshop. Cycles 128 samples OptiX: about 49 s per 1080p frame;
Vession about 1 to 1.5 s. Main visible difference: Cycles occludes indoor sky light (darker, deeper contact shadows) and looks more
solid. **Keep gpu3d**; Cycles stays offline (comparison, asset preparation, and baking painted sets, as the room does).
Try next: indoor environment occlusion or a lower fill per shot.

## Limitations
Not feature-film quality (free VRoid sample, no hair or cloth motion). Poses and faces are baked into one clip: no runtime posing,
IK or lip sync. The grasp is placed by calculation, not contact. Silent. Low-polygon car with fixed wheels; stock pedestrian;
repeating facades; street props carry colour only. Portrait mostly reuses the landscape staging; the workshop portrait opens with a blank strip above the wall (a lower camera stalled the screenshot capture), and its floor looks blotchy. Videos are built by scripts, not from Create.
Touch, other browsers, screen readers: NOT RUN. Owner scores: not given.

## Owed
A browser test of the screenshot capture option (`fastCapture`).
