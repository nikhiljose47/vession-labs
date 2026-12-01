# ADR 0009: B07/B08 interim runtime baseline

Status: accepted for implementation baseline; Phase B gate deferred by owner

## Decisions

- Graph series render as bounded SVG polylines (up to 8 series and 1,024 points each). Expression-AST series belong to C01.
- Formula content renders as bounded plain text, never as HTML or markup. A production typesetter remains subject to dependency and licence review.
- Images use an injected host byte resolver keyed by asset ID. Before an object URL is created, the player checks descriptor byte size, an allowlisted raster MIME signature, SHA-256, decoded width and height, and the pixel cap. Player-owned URLs are revoked on failure or destroy. Lesson data cannot supply a URL. Sanitized SVG stays unsupported.
- Questions render as accessible cards for MCQ, multi-select and fixed-point numeric answers. Blocking questions pause on first observation. Attempts are player-local. No automatic grade is reported.
- Wrong-answer remediation branches have a branch-local clock, bounded visits, frozen main state and a main seek exit.
- No wire format, opcodes, goldens or compiled output changed.

## Verification

The source build and test typecheck ran. The test runner, browser behaviour, image decoding and the Phase B gate are **NOT RUN**. Do not mark the Phase B gate as met.
