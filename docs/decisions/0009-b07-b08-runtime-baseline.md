# ADR 0009: B07/B08 interim runtime baseline

Status: accepted for implementation baseline; Phase B gate deferred by owner

## Context

The B07/B08 roadmap needs image, math, graph and assessment rendering. The current player receives
decoded IR but has no trusted asset-byte resolver, selected math dependency, or branch-local
playback controller. The owner requested implementation of B07 and B08 before the consolidated
Phase B tests.

## Decisions

- Sampled graph series are rendered with bounded SVG polylines (up to 8 series and 1,024 points
  per series). Expression-AST graph series are not evaluated here; that belongs to C01.
- Formula content is rendered as bounded plain text with a restricted readable fallback. It is
  never inserted as HTML or interpreted as executable markup. A production typesetter remains
  subject to dependency and licence review.
- Images use an injected host byte resolver keyed by asset ID. Before creating an object URL,
  the player checks descriptor byte size, allowlisted raster MIME signature, SHA-256, decoded
  width/height and pixel cap. URLs are player-owned and revoked on failure or destroy. Lesson
  data cannot provide a URL. Sanitized SVG remains unsupported.
- Questions render as accessible practice cards for MCQ, multi-select and fixed-point numeric
  answers. Blocking questions pause when first observed by the player render loop. Attempts and
  concept milestones are player-local. No automatic grade is reported.
- Wrong-answer remediation branches have a branch-local clock, bounded visits, frozen main state
  and main seek exit. The player allows explicit return and restores the blocking question.
- No wire format, opcodes, goldens, or compiled output changed.

## Verification

Comprehensive verification is explicitly deferred by the owner until Phase B is assembled. The
source build and test typecheck were run successfully. The test runner, browser UI behavior,
image decoding and full Phase B gate are **NOT RUN**. Do not mark the Phase B gate as met.
