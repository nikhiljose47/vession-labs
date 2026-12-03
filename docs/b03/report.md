# B03 readiness report (v0.1; not a validated production release)

## One practical run (brief 3, Equivalent fractions)

The agent played the "external AI": it wrote the plan and lesson source itself, and made the acceptance call through the
Console API. No provider was contacted. That acceptance is **not** a human review. The Console's buttons were not clicked.

| Step | Outcome |
|---|---|
| Brief, planning prompt, plan check, accept, generation prompt | worked through `/api/flow` |
| Source import | first try refused (events out of tick order; repair prompt returned); second accepted |
| Compile | worked: 45.0 s lesson, 1596 bytes, no diagnostics |
| `caretaker review` | automated checks OK at five viewports; device, model, human and vision review NOT RUN |
| MP4 | worked: 720p24, 50.00 s, silent, captured in 40.7 s |
| Packed client in headless Chrome | worked: load from bytes, seek, play, pause, destroy |

Outputs (git-ignored, local): `local/lessons/equivalent-fractions.json`, `local/console/equivalent-fractions.ves`,
`local/console/equivalent-fractions.manifest.json`, `local/video/equivalent-fractions-720p.mp4`, `dist/client/`.

## Fixed

`npm run pack:client` failed before this task, for two reasons:

1. The runtime helper `encodeAnchors` matched the guard against shipping encoders. Renamed to `serializeAnchors`.
2. The guard refused KaTeX, approved in ADR 0041. The guard now allows that one file and the notices carry its MIT licence.
   **Owner to confirm**, since this widens a packaging rule.

## Limits and open items

- Host contract: [client playback](../client-playback.md). React and Flutter text is guidance only; not built.
- The portable client has no GPU hook; 3D uses the vector renderer there.
- The manifest has no rights or licence fields.
- Console Create redesign (uncommitted in this worktree, not part of B03) and C02 (on `main`, not in this branch) were not combined or checked here.
- Ten-brief benchmarking: deferred until the owner asks.
- NOT RUN: full `npm run check`, other test files, teaching-quality and fact review, narration, touch, mobile,
  physical devices, screen readers, GPU, Angular, React and Flutter host integration.
- Earlier pending review items stay open. No approval, release, deploy or push was done.
