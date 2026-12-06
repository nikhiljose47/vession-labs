# AM06 handover (vession-C, branch am06-deformable, from 12ea607)
Includes only the clock helper files (runtime/world/clock.ts, coordinator.ts, world/index.ts) copied from vession-A; no AM02/AM03 work. node_modules is a real dir of junctions, with @vession/* pointing at vession-C packages (never recursive-delete; use rmdir).
Done: ADR 0080, VDC1 format+validation, DeformSampler, cached adapter, examples. Check: `npm run build && node docs/amateur/examples/am06-check.mjs`.
BLOCKED: display of sampled vertices (renderer change needs KAI). NOT RUN: npm run check, vitest, browser.
Owed: vitest for deform, capability registry entry only when a renderer shows it, GUI release-log entry (experimental).

## Update: renderer integration (KAI approved)
Done: gpu3d `deformation` option, player `deformation` option, `DeformationRegistry`, demo `?lesson=deform`, `docs/amateur/examples/{build-flag-lesson,am06-browser,png-diff}.mjs`. Run: `npm run build; node docs/amateur/examples/build-flag-lesson.mjs; npm run demo; node docs/amateur/examples/am06-browser.mjs`.
vession-C node_modules: three and katex are real copies (demo server refuses junction-escaped paths); @vession/* junctions point at vession-C packages.
Owed: vitest (deform, gpu3d deformation), capability registry + GUI release log entry (experimental), AM04/05 writer claim when skeletal code lands, AM07.
Overlap note: touched shared files gpu3d/src/{renderer,index}.ts, player/src/player.ts, apps/demo/index.html, tools/quality/serve-demo.mjs. vession-B had no gpu3d/player edits at 2026-12-06.

## AM07 (vession-C)
Done: media3d.ts + examples + demo route `?lesson=media` (serve-demo allowlist). Reuses ADR 0068 particles (200/emitter, 1200/scene, density thinning); desktop 512 / mobile 128 are proposed budgets, not measured. Optional cached flow path NOT done. Owed: ADR (authoring-only, no wire), vitest for media3d + check script, registry note (particles already IMPLEMENTED; do not advertise fluids), GUI release log entry (experimental).

## Canonical binding (KAI 2026-12-06)
Asset kind 4 + MODEL v4 + capability deformcache1 (ADR 0080). Host only passes loadDeform + resolveModelAsset (hash-addressed). Demo `?lesson=deform` (and `&tamper=1` to see refusal). Scripts: build-flag-lesson, am06-lesson-check, am06-browser, am06-reject-browser.
**MERGE WARNING:** vession-B (skin3d, ADR 0076 there) uses MODEL version 3, appends `skin3d` to CAPABILITIES and capabilities.json, edits protocol spatial.ts/validate, gpu3d renderer.ts, player.ts, about.html, capability-evidence, interaction-capabilities. Mine uses version 4 and appends `deformcache1`; order the two capabilities together, regenerate schema, keep knowledge/capabilities.json == CAPABILITIES, and combine the validate/spatial.ts `wanted` asset kind logic (v3 -> model/skin asset, v4 -> deform asset). Also ADR numbering: main already has two 0078 files.
