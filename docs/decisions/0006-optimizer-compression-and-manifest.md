# ADR 0006 — Optimizer, compression, offline envelope and manifest

- **Status:** accepted (owner may amend). Section 6, the format question, is **open for the
  owner's decision**.
- **Date:** 2026-11-25

## Context

Roadmap task A07 (spec 03 §2–3, spec 06 §3) adds:
- an exact optimizer;
- raw, gzip and Brotli adapters;
- the `.vespack` offline envelope;
- manifest generation;
- streaming limits;
- a benchmark comparing JSON with binary.

The specification fixes the envelope layout and the manifest outline, and requires that every
optimization be provably exact. Several details are left open, and each is decided here.

## Decisions

### 1. Optimizer: two exact rules, opt-in, self-verifying

The optimizer is **off by default**, so plain compiles follow ADR 0005 byte for byte. It is
enabled with `compile --optimize` or `compile(source, { optimize: true })`.

- **Rule 1 — explicit defaults on ADD are dropped.** Spec 02 §5: "ADD missing properties use
  defaults". The defaults dropped are:
  - colour black (palette 0 or `#000000`, which render identically);
  - fill `null`;
  - width 2, opacity 1000, rotation 0;
  - an empty dash;
  - font size token body (`[0,0]`);
  - extended `fontWeight` 400.

  `PATCH_STYLE` is never touched, because there an explicit value means "set".
- **Rule 2 — superseded same-tick assignments are removed.** Frames are drawn only between
  tick batches (spec 02 §2). So within one tick, an assignment followed by another of the same
  kind on the same object is never visible, provided nothing in between can observe it.
  - Covered assignments: `SET_GEOM`, `SET_VISIBLE`, `SET_LAYER`, `SET_TEXT` and `PATCH_STYLE`.
    Two patches are folded into one: later values win, and explicit resets are kept.
  - Only these events may sit in between: ADD and the same five assignments when they do not
    name the object, plus `NARRATE`, `STOP_NARRATION` and `CHECKPOINT`.
  - Anything that samples state (`ANIMATE`, `MORPH`, `REVEAL`), reads other objects (`ANCHOR`,
    `SIM_START`), or pauses or branches is a barrier.
  - Two patches that **both** set `extended` are not folded. Spec 02 does not say whether a
    patch replaces the extended map or merges into it, and the two readings give different
    results.
- **Strings left unreferenced** after these rules are dropped. The rest keep their relative
  order and are renumbered.
- **Not implemented, deliberately: point-sequence compression.** Removing duplicate or collinear
  points cannot be proved invisible for every renderer (joins, caps, stroke-reveal timing).
  It would also break `MORPH`, which requires identical point counts between keyframes.
- **Proof.** Before returning, the optimizer computes a semantic timeline for the input and for
  its output, and throws if they differ. The timeline records, for each scene and after each
  tick batch:
  - the fully resolved state of every live object: type, parent, layer, visibility, insertion
    order, geometry with text resolved, and style with every default and colour RGB resolved;
  - plus the exact list of non-state events.

  Tests confirm the timeline detects changed geometry, styles, text and non-state events, and
  removals visible at earlier ticks. It ignores purely representational changes: string
  renumbering, and palette black versus `#000000`. A screenshot comparison (spec 03 acceptance)
  needs the Phase B renderer and is NOT RUN.

### 2. Compression settings

- **Measurement** (spec 03 §3): gzip level 6, Brotli quality 5 and 9.
- **Offline `.vespack` packaging:** gzip level 9, Brotli quality 11. It is done once, at build
  time, so size wins over speed.
- **Manifest `transport` sizes:** gzip 6 and Brotli 9. They are informative only and never
  trusted for decoding.

### 3. Decompression adapters and limits

- `Decompressor(payload, codec, maxOutput)` is a pluggable function, and every implementation
  must enforce the cap *during* decompression.
  - **Browser:** `DecompressionStream`, read through `readBounded`, which cancels the stream at
    the cap.
  - **Node tooling:** zlib with `maxOutputLength`. A 14-byte Brotli bomb that would inflate to
    3 MB stops at the cap, without allocating.
- **Brotli is feature-detected.** Where `DecompressionStream('brotli')` is missing, the error
  tells the caller to request the raw or gzip version (spec 03 §3).
- **SHA-256 uses Web Crypto** (`crypto.subtle`) in the browser-safe codec. It needs a secure
  context, as the spec's HTTPS requirement already implies.

### 4. `.vespack`

- **Layout:** magic `56 50 4B 00`, a codec byte (0 none, 1 gzip, 2 Brotli), uvarint decoded
  length, uvarint compressed length, the 32-byte canonical SHA-256, then exactly the payload.
- **Parsing** checks every bound before decompressing: decoded length ≤ 2,000,000 bytes,
  payload ≤ 2,000,000 bytes, no truncation and no trailing bytes.
- **Unpacking** caps output at the declared decoded length, then requires that exact length and
  the declared hash. A doubly-compressed payload therefore fails integrity rather than being
  silently accepted.

### 5. Manifest

- **Fields and order** follow spec 06 §3. Asset entries carry
  `id, kind, url, sha256, sizeBytes, mime, width, height, durationTicks`. Alternative asset
  variants are not supported yet, and unknown fields are rejected until a variant format is
  defined.
- **Default URLs** are immutable and revision-scoped:
  `<base>/<lessonId>/r<revision>/lesson.ves`. Assets are addressed by content hash:
  `<base>/<lessonId>/r<revision>/assets/<sha256>`. The default `<base>` is `/vessions`
  (same origin).
- **URL policy:** a same-origin absolute path, or HTTPS, or HTTP only for `localhost`,
  `127.0.0.1` or `[::1]`. Rejected: protocol-relative `//host`, embedded credentials, and every
  other scheme (`javascript:`, `data:` and so on).
- **`verify-manifest`** checks the structure, then matches the manifest against the lesson
  bytes: size, hash, identity, protocol, capabilities, and every asset's descriptor.

### 6. JSON versus binary — measured, not switched (open for the owner)

Measured on this machine (`npm run bench`, Brotli quality 9):

| Fixture | Minified JSON | Binary | Binary after Brotli vs JSON after Brotli |
|---|---:|---:|---:|
| circle starter (18 s) | 2,832 B → 1,009 B | 1,207 B → 740 B | −26.7% |
| spec 03 example (8 s) | 740 B → 386 B | 396 B → 291 B | −24.6% |
| synthetic 15 min | 55,209 B → 4,017 B | 16,641 B → 3,493 B | −13.0% |

Raw binary is 47–70% smaller than minified JSON. After Brotli the advantage narrows to 13–27%.
Both are far below the 100,000-byte typical target for a 15-minute lesson. Spec 03 §3 says:
"if compressed JSON is comparable, document the complexity tradeoff; do not silently switch the
spec."

The tradeoff:
- **The binary format costs** the codec code (envelope, sections, deterministic CBOR) and its
  tests.
- **It buys:**
  - a bounded, allocation-safe decoder for untrusted input;
  - one canonical byte form to hash and pin;
  - smaller raw bytes when transport compression is unavailable, as in some offline or cache
    paths;
  - the measured 13–27% after compression.

The synthetic fixture's captions are template-based, so its compressed ratios are optimistic.
This needs re-measuring on the real 15-minute lessons from task C07 before any decision. This
ADR does not change the format: the specification stands unless the owner decides otherwise.

## Consequences

Spec 03 acceptance items that need later phases are recorded as NOT RUN, not claimed:
- optimizer screenshot comparison (Phase B);
- real CDN negotiation and network waterfall (Phase D);
- device timings (Phase F).
