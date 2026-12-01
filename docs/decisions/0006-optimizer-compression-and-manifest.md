# ADR 0006 — Optimizer, compression, offline envelope and manifest

- **Status:** accepted (owner may amend). Section 6, the format question, is **open for the owner's decision**.
- **Date:** 2026-11-25

## Context

Task A07 (spec 03 §2–3, spec 06 §3) adds an exact optimizer, raw, gzip and Brotli adapters, the `.vespack` envelope, manifest generation and a benchmark. Every optimization must be provably exact.

## Decisions

### 1. Optimizer: two exact rules, opt-in, self-verifying

Off by default, so plain compiles follow ADR 0005. Enable with `compile --optimize` or `compile(source, { optimize: true })`.

- **Rule 1: explicit defaults on ADD are dropped.** Defaults: colour black (palette 0 or `#000000`), fill `null`, width 2, opacity 1000, rotation 0, empty dash, font size token body, extended `fontWeight` 400. `PATCH_STYLE` is never touched, since an explicit value there means "set".
- **Rule 2: superseded same-tick assignments are removed.** Frames are drawn only between tick batches. Covered: `SET_GEOM`, `SET_VISIBLE`, `SET_LAYER`, `SET_TEXT`, `PATCH_STYLE`, where two patches fold with later values winning. Allowed in between: ADD and those assignments on other objects, plus `NARRATE`, `STOP_NARRATION`, `CHECKPOINT`. Barriers: state sampling (`ANIMATE`, `MORPH`, `REVEAL`), reads of other objects (`ANCHOR`, `SIM_START`), and pauses or branches. Two patches that **both** set `extended` are never folded, because spec 02 does not say whether they replace or merge.
- Unreferenced strings are dropped and the rest renumbered.
- **Not implemented: point-sequence compression.** It cannot be proved invisible for every renderer, and it would break `MORPH`.
- **Proof.** The optimizer builds a semantic timeline (resolved object state and the exact non-state events, per tick batch) for input and output, and throws if they differ.

### 2. Compression settings

- Measurement: gzip 6, Brotli 5 and 9. Offline `.vespack`: gzip 9, Brotli 11. Manifest `transport` sizes (gzip 6, Brotli 9) are informative and never trusted for decoding.

### 3. Decompression limits

- `Decompressor(payload, codec, maxOutput)` **must enforce the cap during decompression**. Browser: `DecompressionStream` via `readBounded`, cancelled at the cap. Node: zlib with `maxOutputLength`.
- Brotli is feature-detected; its absence tells the caller to request raw or gzip. SHA-256 uses Web Crypto.

### 4. `.vespack`

- Layout: magic `56 50 4B 00`, codec byte (0 none, 1 gzip, 2 Brotli), uvarint decoded length, uvarint compressed length, the 32-byte SHA-256, then exactly the payload.
- Bounds checked before decompressing: decoded and payload each ≤ 2,000,000 bytes, no truncation, no trailing bytes.
- Unpacking caps output at the declared length, then requires that exact length and hash. Double compression fails integrity.

### 5. Manifest

- Fields in spec 06 §3 order. Asset entries carry `id, kind, url, sha256, sizeBytes, mime, width, height, durationTicks`. Asset variants are unsupported, and unknown fields are rejected.
- Default URLs are immutable: `<base>/<lessonId>/r<revision>/lesson.ves`, with assets at `<base>/<lessonId>/r<revision>/assets/<sha256>`. Default `<base>` is `/vessions`.
- URL policy: same-origin absolute path, HTTPS, or HTTP only for `localhost`, `127.0.0.1` or `[::1]`. Rejected: `//host`, embedded credentials, all other schemes.
- `verify-manifest` matches the manifest against the lesson bytes: size, hash, identity, protocol, capabilities and every asset descriptor.

### 6. JSON versus binary: measured, not switched (open for the owner)

Raw binary is 47–70% smaller than minified JSON. After Brotli the gap is 13–27%. Both are far below the 100,000-byte target. Spec 03 §3 requires documenting the trade-off rather than silently switching. The synthetic fixture's captions make its ratios optimistic, so re-measure on the C07 lessons before deciding. This ADR does not change the format.

## Consequences

Spec items that need later phases are NOT RUN: the optimizer screenshot comparison (Phase B), real CDN negotiation (Phase D), device timings (Phase F).
