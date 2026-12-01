# ADR 0016 — D03: Angular adapter and runtime packaging

**Status:** accepted (implementation); verification deferred to Phase F.

## Decision

1. **Source-only, no Angular dependency.** `@vession/angular-adapter` imports nothing from Angular. It ships a framework-neutral `LessonPlayerController` and a standalone component template (`.txt`) that the host copies. The template is unchecked against a real Angular compiler.
2. **The controller owns the lifecycle; the host owns trust.** It dynamically imports `@vession/player/register`, awaits `customElements.whenDefined`, configures, loads and, on destroy, aborts and releases the element. It takes a `loadLesson(signal)` callback, so transport, approved origins and caching stay host decisions. Its only dependency is the player.
3. **SSR guard.** `mount` is a no-op without `window`, `document` and `customElements`. No browser global is touched at module evaluation.
4. **Zones.** The template runs `mount` under `NgZone.runOutsideAngular` and re-enters the zone only to publish an error or the ready flag.
5. **Supersession.** Each `mount` aborts the previous one; a superseded mount returns before it can configure or load. `destroy` is idempotent.
6. **Packaging.** `npm run pack:runtime` packs protocol, codec, runtime, player and angular-adapter into `dist/release/*.tgz` with `SHA256SUMS`. Authoring, test-fixtures and build-tools are never packed. Packages stay `private: true` and install from tarballs.

## Consequences

- NOT RUN: controller tests, the template under a real Angular build (production and SSR), clean-consumer install, tarball content inspection for stray sources or secrets, and license manifests.
- Packed tarballs are unsigned and private. Nothing was published.
