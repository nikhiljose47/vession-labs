# 0127 — Script-first video Create lowers to ordinary lessons

**Decision (2026-12-10).** `/create/video` keeps a private project record (`apps/site/project.mjs`) in the browser. Recipes
(`recipes.mjs`) lower it, one way, to an ordinary `schemaVersion: 1` lesson that goes through the existing validator,
compiler, player and MP4 exporter. Looks are data (`looks.mjs`); compatibility is derived.

**Why.** One compiler and one renderer, so a preview, a scene still and the export show the same pictures.

**Effect.** No wire, opcode or schema change and no new capability. The local server gains `GET /api/video?name=` (bare
`.mp4` name in `local/video`, token required) and a job reports `file` only when the output exists and is not empty.
A pasted AI reply can change headlines, notes, timing, recipe and one picture, never the script; it is validated as data.

Deleting a draft calls `POST /api/video-forget`, which removes that project's lesson source and compiled copies on this
computer. Exported MP4 files are the author's and stay in `local/video`.

**Limits.** Silent video with captions. Export is local (FFmpeg and Chrome or Edge). One export or compile job at a time.
No custom image upload, maps, charts, music or voice. Drafts live in one browser. NOT RUN: real users, touch devices,
screen readers, keyboard-only walk, external AI.

## Amendment (ZIP02, 2026-12-10): pictures and evidence

What: Create recipes may declare image assets (committed library files in `apps/site/art/`, or one author upload) and
draw charts, timelines and coastline maps with existing vector objects. A painterly look and per-layer move, size and
hide were added to the private project record.
Why: richer video without a second renderer.
Wire, version and capability effect: none; existing IMAGE objects and animation operations only (`images`, `motion2`).
Limits: only coastlines, no political boundaries; one upload per project; drawn characters have fixed pose and
expression sets; no walking or lip sync; export copies library files into the console hash store.
NOT RUN: human review, 9:16 viewing of the new pictures, touch devices, screen readers.
