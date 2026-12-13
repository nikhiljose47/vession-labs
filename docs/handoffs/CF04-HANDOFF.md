# CF04 consolidated checkpoint (closed 2026-12-13)

**Status: engineering IMPLEMENTED (experimental). Quality acceptance PARTIAL. Not accepted, not publication-ready.**
No human has watched or listened to any CF04 film; no owner scorecard exists. Brief: `Vession_CF04_Cinematic_V1_Final_Production.zip` (F04A-H). CF05 is NOT started.
Code HEAD at closing: `f949db0` (F04G/F04H, pushed). This document and the Workshop backlog are the only changes made by the closing step.

## What exists (engineering)
Create builds video itself: lower an accepted production to a baker plan (`lessons/catalog/cf04-lower.mjs`), run bake, compose, compile and 1080p export in a child process (`cf04-job.mjs`, `cf04-run.mjs`), with real stages, plan-keyed bake cache, stale-result refusal, clip jobs (3-30 s), portrait export, lock-wait retry. Capability routing sends mechanism productions (`compressor`, `workstation`) to the existing B02 lesson; everything else to the character baker (`lessons/catalog/cf04-route.mjs`). Second character Priya (CC0 Quaternius, `build-cf04-character.mjs`), recorded footsteps/knock/street sound, loudness limiter, hinged door and opening parcel, curved walk, five typed scene controls (`door`, `doorAngle`, `parcelOpens`, `walkCurve`, `ambienceDb`). ADR 0133 (job), 0134 (Workshop authority). Per-task release-log entries CF04-A/B/C-D/E and F04G/F04H already exist in `apps/console/about.html`.
Review page: `local/cf04/index.html` (built by `lessons/catalog/build-f04h-review.mjs`), gates log `local/cf04/gates.json`. Media is git-ignored under `local/cf04/films/`.

## Demonstrations (all labelled fixtures; 0 external-AI exchanges)
| Film | File (local/cf04/films/) | Measured on the file |
|---|---|---|
| A Special Delivery 180 s (comparison) | a-special-delivery-180s-1080p30.mp4 | 180.02 s 1080p30 AAC; -16.2 LUFS / -1.2 dBTP; fingers 29.9 mm, hands 2 mm, body 0; slip 0; footsteps 53/78 sounded |
| News reconstruction 60 s, "FICTIONAL RECONSTRUCTION" | news-garden-lane-60s-1080p30.mp4 | 60.02 s; -16.2 / -1.5; fingers 29.9, hands 10.2, **body 69.2 mm**; slip 0; footsteps 40/75 |
| Extended cartoon 228 s | special-delivery-extended-228s-1080p30.mp4 | 228.02 s; -16.2 / -1.3; penetration 0/0/0; slip 0; footsteps 88/113 (grip-gap figures untrusted, see defects) |
| Compressor documentary 58 s (reused B02) | compressor-documentary-58s-1080p30.mp4 | 58.00 s; -16.0 / -2.0; no characters |
| Compressor documentary portrait 9:16 | compressor-documentary-58s-portrait.mp4 | 1080x1920; -16.0 / -2.0 |
Review page headless check (Chrome via CDP, 1280x900): 5/5 videos loaded, played, sought to 60%, restarted; no media errors; no horizontal overflow. This is not human viewing. Phone width, screen reader: NOT RUN.
Earlier clip measurements (CF04-B): forearm/hand penetration 38.7 mm -> 0.5 mm on the 40 s street film; short re-bakes 0 mm penetration, 0 mm slip, worst grip gap 5.3 mm (target 5). Export identity: `local-cli` publisher accepted; unlisted and contributor refused ("video export: not found").

## Gate log (from gates.json; nothing upgraded)
Entry PASS; Review page PASS (headless only); Finite prompts NOT RUN; Pipeline PARTIAL; Continuity PARTIAL; Motion **FAIL**; Assets PARTIAL; Visual NOT RUN; Audio PARTIAL; Editing PASS (earlier batch, fixtures not edited); Reuse PASS; Reliability see check result below; Export identity PASS; Publication NOT RUN; User acceptance NOT RUN.

## Known defects (preserved verbatim in substance)
- **Motion FAIL** vs targets (<=2 mm penetration, <=5 mm grip gap, <=10 mm slip): A Special Delivery fingers 29.9 mm at 128.4 s and Priya's right-hand gap 738 mm (hand does not reach the box); news fingers 29.9, hands 10.2, body 69.2 mm at the handover (about 50-60 s), Priya right-hand gap 825 mm; walk home shows the notebook-carry arm pose with empty hands. Extended cartoon grip-gap values (Maya 1574/1671 mm) come from the measure picking the wrong box/time and are not trusted.
- Continuity: extended cartoon still shows a parcel-like box on Maya's desk/floor in the final room (about 212-228 s) after the gift is given; in the walk home (196-212 s) she is partly off frame at first.
- Lengths short of brief: news 60 s (brief 180), cartoon 228 s (brief 300; baker caps character films at 230 s), documentary 58 s (brief 300; reused lesson is 58 s).
- Priya has no clothing (outfit pack download pending). Street footsteps silent (freesound 856942 not fetched); no machine sound (none CC0 in library). Hands do not touch door/parcel flaps; receiver palms sit slightly off the box. Portrait uses the 16:9 camera, small captions. Shot exposure edits stored but not applied. News/branch and garden v2 remain drafts.
- Not run: human watch/listen, owner scorecard, real external-AI exchanges, physical devices, pilot users, screen reader, publication approval.

## Owner review checklist (timestamps of worst defects)
News 50-60 s Priya body vs parcel; A Special Delivery 128.4 s Maya's fingers in box; extended cartoon 196-228 s walk home and final room; portrait documentary framing. Rate each film 0-10: story, environment, characters, movement/contact, camera, lighting, audio, overall, publication readiness.

## Reproduce
Server `node lessons/catalog/cf03-server.mjs 4181` (restart after module edits); clips via `POST /api/c04/start {"id":...,"kind":"clip","clip":{"from":30,"to":34}}`. `local/intelligence/users.json` must keep `"local-cli": ["publisher"]` or every MP4 export fails with "not found" (agreed with Workshop). Rebuild review page: `node lessons/catalog/build-f04h-review.mjs`.

## Outstanding work
Moved to `docs/workshop-backlog.md` (WB-CF04-01..). Nothing is started.

## Reconciliation of the earlier uncommitted handoff (`docs/cf04-cde-handoff.md`, 2026-12-12)
That file was written mid-task. Its open items are now: Priya's pose/placement defect and retarget - resolved in CF04-C/D (legs straighten, grounded, clear of facade); dressing her - still open (WB-CF04-01); footsteps, knock, env beds, loudness - done except street pavement (WB-CF04-02); door, parcel, curved walk - done (CF04-E); per-world lighting - not done (WB-CF04-08); targeted edits - five typed controls done, rest planned (WB-CF04-09); full export and re-measure - done; owed items: ADR 0133 addendum, release-log entry (done), focused tests in `apps/site/test/cf04-job.test.mjs`, capability registry and rights records - see WB-CF04-10. Its build recipe is kept below.

### Preserved recipe (from the superseded file)
`node lessons/catalog/build-cf04-character.mjs "<Quaternius pack dir>" quat-female female Hair_Buns && cp local/cf04/assets/quat-female.json local/cf04/assets/priya.json` (converts Superhero_Female_FullBody CC0 to the baker rig: J_Bip_* names, Root/shadow/prop, retargeted 'story' clip, hips scaled by leg ratio, textures 1024 px). `cf035-motion.mjs` face morph targets are optional. `SHAS.priya` uses `local/cf04/assets/priya.json` (`PRIYA_IS_DISTINCT`). CC0 sounds `local/cf03/src/fs/{536770,856190,865363,812416}-hq.mp3` with provenance pages. Commit only on owner's say-so.
