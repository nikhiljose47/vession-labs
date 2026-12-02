# H6 — Compatible path morph and multi-segment flow

Implements the H6 primitives in [`HIGH-MODEL-HANDOFF.md`](HIGH-MODEL-HANDOFF.md).
Same wire-neutral pattern as the other handoff slices. Nothing changes on
the wire; the existing `MORPH` and `PATH_FOLLOW` opcodes are reused.

## The problem

Today `MORPH` requires **identical topology** between source and target: same
command sequence, same point count, same closure flag. That means a lesson
cannot morph a heart's systole into its diastole directly, since the two
shapes have different numbers of Bézier segments. `PATH_FOLLOW` similarly
only animates along one path, so a flow through a two-chamber loop has no
direct wire support.

## What landed

[`packages/runtime/src/path-morph.ts`](../../packages/runtime/src/path-morph.ts)
— pure, DOM-free, deterministic:

- `flattenPath(commands)` → `{points, cumulative}` — resamples any wire
  path (M, L, Q, C, Z — ADR 0005 §4) into a dense polyline with
  cumulative arc length. Béziers use 32-sample uniform-parameter
  approximation.
- `pathLength(commands)` — total arc length of the path.
- `pathToPolyline(commands, n)` — resample a path into exactly `n`
  evenly-spaced points (`4 ≤ n ≤ 1024`). The output is suitable as the
  source of a wire-compatible MORPH between two differently-shaped
  paths: resample both to the same `n` and the existing `MORPH` reads
  them as identical topology.
- `morphPolylines(a, b, t)` — linear per-point interpolation; `t`
  clamped to `[0, 1]`. Pairs with the existing `ANIMATE` easing for
  non-linear teaching.
- `flowAlongChain(chain, count, phase)` — evenly spaces `count` dots
  along a chain of connected polylines at `phase` (0..1, wraps).
  Continuity across segment joints is handled by treating the chain as
  a single virtual arc-length line. A loop (closed chain) and an open
  chain give the same positions; the `loop` flag is a hint for
  renderer-level direction ticks.

Every entry point raises `PathMorphError` on bad input and never returns
NaN.

## Tests

[`packages/runtime/test/path-morph.test.ts`](../../packages/runtime/test/path-morph.test.ts)
— 22/22 pass.

**Flattening**
- A four-sided square via L commands yields 5 points and perimeter 40.
- Must begin with Move; unknown command kinds rejected.

**`pathToPolyline`**
- Returns exactly `n` points; first lands on path start, last on path
  end (round-trip on a closed shape).
- Samples are evenly spaced by arc length (gap ≤ 1.5 × expected step).
- Supports quadratic and cubic Bézier.
- Rejects `n` out of range, non-integer `n`, zero-length path.

**`morphPolylines`** — the handoff's "pumping/elastic motion" case
- `t = 0` returns the source polyline exactly.
- `t = 1` returns the target polyline exactly.
- `t = 0.5` is the component-wise midpoint.
- `t` outside `[0, 1]` is clamped; no NaN.
- Mismatched point counts raise.
- Self-morph is identity for all `t`.

**`flowAlongChain`** — the handoff's "flow along connected paths" case
- Single dot at phase 0 lands at the chain's start.
- Two dots at phase 0 land at start and the exact join of two equal
  segments.
- A dot that crosses the segment boundary lands on the second segment
  (continuity).
- Phase wraps modulo 1 (`1 ≡ 0`, `−0.25 ≡ 0.75`).
- Many dots are evenly spaced in arc length.
- Empty chain, zero `count`, zero-length chain all raise.
- A single-segment chain reduces to flow along one polyline.

## What did NOT land

**No new opcode. No capability. No ADR.** By design — the whole point is
that the existing `MORPH` and `PATH_FOLLOW` opcodes now work for shapes
they previously refused, through authoring-time resampling.

**Authoring integration.** A compiler pass that automatically resamples
any `morph:` source + target pair into a wire-compatible polyline pair
would let a lesson author write the two shapes they want, without
thinking about point counts. That pass belongs in
[`packages/authoring/src/lower.ts`](../../packages/authoring/src/lower.ts),
not in this module, and it is held pending owner sign-off: the resampled
polyline has a different visual than the author's original shape (even
at `t = 0` it is a polyline approximation of the Bézier source), so the
author must see and approve what the compiler produced. A Studio preview
of the interpolation would be the pragmatic UI.

**Studio-authored flow routes.** A chain built by chaining existing path
objects at authoring time is straightforward; the authoring UI for it is
the next step, not this one.

## Why this holds the spec line

- No wire change. No opcode / section / style flag / palette / golden
  touched.
- No `eval`, no `Function`, no `Math.random`, no `Date.now`. Every
  output is a pure function of the inputs.
- Pure and deterministic across runs and platforms.
- Fits the H1–H5 pattern: a reviewer-owned library ready to be reached
  into from authoring or from a derived-sampling pass, documented
  clearly, with acceptance tests on every claim.
