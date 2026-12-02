# Pending work (written 2026-12-02, mid-task)

## Done and committed locally (not pushed)
- Commit 32c0cc8: arc path command (path2), DERIVATION authoring, ADRs 0059/0060, registry, reference, tests. `npm run check` passed (1331 tests).

## Uncommitted, in the working tree
- `lessons/reference/india-map-prep.mjs` (map + inset preparation) and `lessons/reference/build-nationalism-in-india.mjs` (H-F lesson generator).
- Generated, git-ignored: `local/lessons/nationalism-in-india.json`, `local/maps/*` (Survey of India shapefile, downloaded with owner permission; licence NOT confirmed, so do not commit map data), `local/audio/export/nat/`.
- Stray scratch: `local/patch-nat.py`, `local/nat-*.txt`, `local/demo.log`; demo server may still run on port 4173 (stop it).
- Regenerate: `H=500 VIEW_W=880 MIN_AREA=7 TOL=1.2 node lessons/reference/india-map-prep.mjs local/maps/soi-extract/Outline_of_India/Outline_of_India.shp`, then `node lessons/reference/build-nationalism-in-india.mjs`.

## H-F lesson (12.5 min, 8 scenes, 6 questions, 52 KB compiled)
- Works in Chromium: outline, markers, timeline, inset windows (replaced camera zoom, which spilled onto the text), tap interaction (real click works on desktop and 375 px).
- Pending: Kheda 1917 vs 1918 (sources differ); 1927 Madras session details (not in chapter text read); textbook edition unverified; NCERT site unreachable (TLS); syllabus map-work heading reads 2025-26 in the 2026-27 file; Madras marker sits just off the simplified coast.
- UNREVIEWED by a subject expert. Keep in `local/lessons/` until reviewed.

## Device checks (automated, Chromium emulation only)
- 375x812: no overflow, min diagram label 9.6-10.4 px (below 12 px guidance, a limitation), buttons 44 px. 768x1024: min 15 px. 1280x800: min 17 px. Playback, seek determinism PASS.
- Synthetic touch PointerEvents did not complete the interaction; real click did. On phone the interaction bar overlaps the caption (player behaviour).
- Markers expose `role=button` and aria-label only when interactive; plain markers have no alt text exposed (`markersWithAlt` 0): investigate `extended.alt`.
- NOT RUN: physical devices, touch/stylus, screen readers.

## Still to do
1. Commit the generator scripts (ask owner before pushing); clean scratch files; stop server.
2. Beam lesson: written verification record of the 10 scenes and 5 questions (generator already asserts numbers against `solveBeam`), assumptions and simulation limits; subject approval stays pending; keep under `local/lessons/`.
3. Optional ADR for the inset approach and generator, authoring-reference note for DERIVATION already added.
4. Deferred: level-of-detail variants until performance measurements justify.
