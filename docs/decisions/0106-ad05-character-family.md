# 0106 Humanoid character family and rig data (AD05)

Status: experimental, 2026-12-07 (KAI decisions for AD05). No wire, runtime or capability change.

## What changed
- Role names in character rig profiles are the runtime's camelCase names (`hips`, `upperArmL`, `index1L`); source joint names are only the mapping values. `thumbL` and `fingersL` are role groups on rigs with fingers.
- `tools/assets/build-character-family.mjs` derives, from the pinned male GLB and the CC0 sources: female desktop (clips retargeted; her rest pose differs by up to 23 degrees), male and female mobile (23 joints, about 7,300 triangles) and an original robot (22 joints).
- `knowledge/characters/humanoid-limits-v1.json` holds provisional per-axis limits with per-rig overrides; each rig profile stores the mapped axes, rest offsets and a runtime projection (hinge or cone), measured anchors and capsule proxies.
- `selectCharacter` keeps finger motion off rigs without fingers and returns `UNSUPPORTED_ON_PROFILE` when no alternative is given. The 65-joint rigs exceed the mobile budget of 40, so finger motion is unsupported on mobile.
- `meshoptimizer` 0.22.0 is an explicit development dependency (already in the lockfile).

## Amendment 2026-12-08: dressed default
- Two dressed desktop variants, `character-ubc-male-dressed` (rig `humanoid-ubc65d`, the family's `defaultAssetId`) and `character-ubc-female-dressed` (`humanoid-ubc65fd`), built by the same script and checks from CC0 Quaternius *Modular Character Outfits - Fantasy [Standard]* (Peasant outfits) and the head-rigged hairstyles of *Universal Base Characters*. Sources and digests are in each asset record.
- The outfits ship without a head. The base head (vertices at least half weighted to `Head`/`neck_01`), eyes and eyebrows are rebound from the base bind pose to the outfit's, so joints, weights and clip compatibility are unchanged. Only clothing is simplified, so the face keeps its full geometry. Base colour maps only: skin and hair at most 1024 px, clothing at most 2048 px.
- Male: 13,996 triangles, 65 joints; clips copied by joint name as for the base male. Female: clips retargeted as for the female. The undressed male stays pinned and is still used by locomotion, manipulation, workshop and tests (their anchors and IK were measured on it).
- No wire, runtime or capability change. Mobile dressed variants, remeasuring anchors for manipulation on clothed hands, and human review are NOT RUN.

## Limits
Humanoid is one family, not a restriction on other bodies. Retarget profiles are drafts, so reuse is not approved. Multi-axis limits project to a cone; forearm and knee twist in the clips exceed a pure hinge. Nothing enforces limits on clip playback.

## NOT RUN
New tests (owed), full `npm run check`, devices, hardware GPU, mobile variants in a browser, human review of deformation and anatomy.
