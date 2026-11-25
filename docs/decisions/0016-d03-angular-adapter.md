# ADR 0016 — D03: Angular adapter and runtime packaging

**Status:** accepted (implementation); verification deferred to Phase F.

## Decisions

1. **Source-only, no Angular dependency (owner decision).** `@vession/angular-adapter` imports
   nothing from Angular. It ships `LessonPlayerController`, a framework-neutral lifecycle
   controller, plus `templates/vession-lesson.component.ts.txt`, a standalone Angular component
   the host copies. The template is `.txt` so this repository neither compiles nor lints it; it
   is therefore **unchecked against a real Angular compiler**. The spec's proof of Angular
   integration (a clean consumer installing the tarballs) belongs to F04 in the host app.

2. **The controller owns the lifecycle, the host owns trust.** It follows spec 06 section 2:
   dynamic-import `@vession/player/register`, await `customElements.whenDefined`, configure, load,
   and on destroy abort the request and release the element. It takes a `loadLesson(signal)`
   callback instead of importing the runtime loader, so transport, approved origins and caching
   remain host decisions and the adapter keeps its single dependency on the player (the boundary
   audit already allowed only `player`).

3. **SSR guard.** `mount` is a no-op without `window`, `document` and `customElements`. No browser
   global is touched at module evaluation. The component template renders a stable placeholder on
   the server and mounts on the client.

4. **Zones.** The template runs `mount` under `NgZone.runOutsideAngular` and re-enters the zone
   only to publish an error or the ready flag, so the frame loop never triggers change detection.

5. **Supersession.** Each `mount` aborts the previous one; a superseded mount returns before it can
   configure or load into the element. `destroy` is idempotent.

6. **Packaging.** `npm run pack:runtime` builds, then packs protocol, codec, runtime, player and
   angular-adapter into `dist/release/*.tgz` with a `SHA256SUMS` file. Authoring, test-fixtures
   and build-tools are never packed. The packages stay `private: true` and are installed together
   from tarballs, since the registry scope is unconfirmed (spec 01 section 2). Ran once: five
   tarballs produced.

## Deferred to Phase F (NOT RUN)

No tests were written. NOT RUN: the controller itself (no DOM test), the Angular template under a
real Angular build (production and SSR), a clean-consumer install of the tarballs, tarball content
inspection for stray sources or secrets, and license manifests (spec 01 section 6). The packed
tarballs are unsigned and `private`; nothing was published.
