# 0094 — I11 (cloth part): one-way coupling of live cloth to articulated and rigid adapters

Status: experimental, uncommitted (2026-12-07). Builds on ADR 0090 and the I02 world coordinator.

## Decision
- A cloth spec may set `coupling: "world"`. Pins and sphere/capsule colliders name a `follow` id (optional `followOffset`).
- `createCoupledWorld` derives the coordinator `Dependency` list from those ids and from what each adapter writes. A missing target,
  a self-follow (feedback) or two writers of one id are rejected before playback. A missing pose at step time stops the step.
- The cloth's vertices use the existing renderer-neutral deformation source. No new clock, renderer, opcode or asset kind.
  `SelectiveHost` and the player forward the world driver's `deformation` and `input`.
- Student input is posted to the coordinator for the next tick and kept on replay (it forks history). This differs from a
  scripted cloth, where seeking back discards input.

## Wire
One optional key inside the `vession.cloth1` JSON asset. An older player rejects it as an unknown key. No schema or opcode change.

## Limits
One-way only. A followed collider translates, it does not rotate. The lesson does not describe the writers: the host does
(`apps/demo/i11-scene.mjs`), so no general authored coupling exists. Visible hands and ball are baked from the same world at build.
A cold seek replays from a checkpoint (578 ms to tick 40 on this desktop, not a device figure). The rest of I11 is not done.

## Evidence
`docs/amateur/examples/i11-cloth-coupling-proof.mjs` (20/20), `i11-cloth-coupling-browser.mjs` (6/6, software WebGL).
NOT RUN: vitest cases, real GPU, mobile, touch, screen reader, human review, full `npm run check`.
