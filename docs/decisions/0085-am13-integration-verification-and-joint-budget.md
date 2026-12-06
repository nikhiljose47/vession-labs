# 0085 — AM13 integration verification and the mobile joint budget

Status: accepted by KAI 2026-12-06; implemented, experimental. Wire: none. Capabilities: none added.

## What changed
- `selectVariant` (`packages/runtime/src/selective.ts`) now also fits a variant against `maxJointsPerSkin`
  (`VariantOption.joints`). The mobile profiles cap skins at 40, so the approved 65-joint humanoid (approved for desktop) falls back to a
  lighter representation on phones; explicit 2D stays a hard constraint.
- The demo host (`apps/demo/index.html`) adds `?lesson=combined` (hash-addressed assets), allows `SkeletonUtils` (now imported by gpu3d)
  and calls `selective.dispose()` on page hide so load counters record the release.
- Verification scripts: `docs/amateur/examples/{build-combined-lesson,am13-browser,am13-isolation}.mjs`.
- `deformcache1` evidence is now `referenced` by `packages/authoring/test/deformcache1.test.ts`; registry text in `capabilities.ts` corrected.

## Evidence (headless Chrome, software WebGL, 2026-12-06)
Combined lesson (rigid cube, skinned humanoid, cached flag): canvas mounted, no asset error, objects differ between ticks, same object
pixels after seeking away and back (colour threshold 80/255; edge antialiasing differs below it). Pure 2D fixture: no optional module
requested. Teardown: adapter disposed once, WebGL context lost, canvas detached. Clean Angular 20 consumer from fresh tarballs: strict
`ng build --configuration production`, playback, teardown, remount.

## NOT RUN
Physical devices (Galaxy A14, Pixel 7a, iPhone 12), touch, stylus, screen readers, frame rate, GPU time, a real CDN. Live AI generation and
optional cached flow fields stay deferred (KAI).
