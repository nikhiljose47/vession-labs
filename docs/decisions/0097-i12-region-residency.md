# 0097 — I12: bounded region residency and level of detail (experimental, runtime module only)

**Change.** `RegionResidency` (`packages/runtime/src/world/regions.ts`) chooses the current, pinned and neighbouring regions, picks a level of
detail with hysteresis inside a byte and triangle budget, loads hash-addressed assets through an injected host resolver with bounded
concurrency, cancels stale loads and releases what is no longer wanted. A failed required region is reported as blocked.

**Why.** I12 requires a small streamed environment; massive worlds are deferred. Budgets are KAI's proposed profiles, not measurements.

**Wire, version, capability.** None. Nothing in a `.ves` names a region, the player does not call this module, and no capability is advertised.

**Open decision.** How a lesson declares regions (a wire addition) before portable playback can stream them.

**Limits.** A level change releases before loading, so the host must cover the gap. Shared assets are counted once.

**Evidence.** A local Node smoke run, 8 of 8 checks. **NOT RUN.** Browser, devices, real assets. **Owed.** Vitest cases, player wiring, demo.
