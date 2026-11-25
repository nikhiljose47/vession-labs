# 06 — Angular integration, packaging, deployment, security and caching

## 1. Product integration boundary

The existing Angular application is a consumer of the Vession runtime, not the source repository. The caretaker, model credentials, chapter research, generation prompts, compiler and authoring studio are development-only. Production receives a pinned runtime release, a lesson catalog, compressed lesson data and approved asset files. No model inference endpoints, live generative AI, or local development server are necessary in production. Runtime can render pre-authored adaptive branches and local simulations without network. Do not copy the entire monorepo into the Angular app.

Preferred distribution: publish versioned packages in a private registry or use `npm pack` tarballs from CI. Export compiled ESM, `.d.ts`, styles, custom element registration, asset manifest, license notices and optional math/3D modules. Mark peer dependencies accurately; either install all version-matched runtime packages or supply a tested bundled runtime with all required imports resolved. Do not declare source-workspace paths in published dependencies. Secondary option: copy the standalone built `dist/runtime-bundle/` and its static assets into Angular's assets directory; same release contents and versioning. A copied source folder is acceptable only if self-contained build and consumer test succeed, but is less reproducible. Pin versions in the app lockfile, do not use floating latest. Keep authoring/compiler dependencies out of browser bundle (verify import graph and production source maps).

## 2. Framework-neutral API and Angular wrapper

Expose a Web Component `vession-player` registered once (guard against duplicate registration); Shadow DOM or carefully scoped styles isolate it from host design. Use imperative typed API from 01 rather than stringifying objects into attributes. Angular wrapper loads runtime lazily for lesson routes, awaits element definition, configures `assetResolver`, voice, locale and progress, attaches event handlers, and destroys on route change. Angular custom-element schema may be needed only in wrapper component. Use existing Angular version and build setup; no mandated upgrade. Test SSR if host uses it: browser-only DOM/audio/WebGL access behind platform guard, render stable placeholder on server; hydrate/client load on mount. No direct global window access at module evaluation on SSR. Use Angular zone outside high-frequency frame loop where applicable; signal/UI events throttled. Avoid CSP violations (no eval, inline scripts, arbitrary HTML). Example conceptual code (implement actual imports in package):

```ts
// Consumer component after view initialization (browser only)
await import('@vession/player/register');
await customElements.whenDefined('vession-player');
const player = this.playerRef.nativeElement;
player.configure({voiceMode:'none', locale:'en-IN', autoplay:false,
  assetResolver: this.approvedResolver, progressStore: this.progressStore});
const lesson = await this.lessonLoader.load(lessonId, this.abort.signal);
await player.load(lesson);
// On destroy: abort request, remove events, player.destroy().
```

UI course routing: chapter > division > lesson player > questions below. Catalog contains title, grade, topic, division, revision, prerequisites, duration, locale, accessibility and manifest URL. Resume position stored per user or anonymous local device by host; no mandatory account. If host collects analytics, consent/minimization and age-appropriate privacy apply. Only coarse progress, completion and quiz concepts; no free-form children's personal data sent to caretaker. Offline mode must not require auth refresh once an authorized lesson is cached, unless host content access policy explicitly restricts it.

## 3. Manifest and content delivery

Example manifest (illustrative placeholder values not valid production hashes):

```json
{
  "manifestVersion":1,"lessonId":"circles-a","revision":1,
  "protocol":{"major":1,"minor":0},"requiredCapabilities":["core2d","responsive"],
  "canonical":{"url":"/vessions/circles-a/r1/lesson.ves","sha256":"<64 hex>","sizeBytes":12345},
  "transport":{"brBytes":4321,"gzipBytes":5678},"optionalCapabilities":[],
  "assets":[],"durationTicks":9000
}
```

Actual asset entries: `id,kind,url,sha256,sizeBytes,mime,width,height,durationTicks` plus validated alternative variants (explicit descriptor hash and sizes, not arbitrary fallback URL); all URLs restricted to approved origins and HTTPS except localhost development. Manifest validates against payload IDs, kinds, expected sizes and capabilities. Main payload hash on decompressed bytes; asset hash on original asset bytes after transport decompression. Immutable versioned or content-hash URLs: `Cache-Control: public,max-age=31536000,immutable` only for public immutable content; mutable catalog short cache/ETag; protected assets follow host access controls (never blindly mark private assets public). Configure `Content-Type`, `X-Content-Type-Options:nosniff`, allowed CORS origins, `Vary:Accept-Encoding` when negotiated, appropriate CSP media/img/font/connect sources. If deploying to existing Cloudflare R2/Worker, test actual static path routing and content encoding; do not assume Cloudflare automatically compresses binary MIME. Prefer static delivery rather than Worker logic per frame/event. Asset prefetch at scene boundaries if needed; bounded parallelism and abort unused downloads. Cache by hash + revision in IndexedDB/Cache Storage via an adapter, evict least recently used with configurable cap (e.g. 100 MB) and handle quota errors gracefully. Cache validated canonical bytes. A hash alone cannot retrieve uncached content offline. Cold vs warm network measurements separate runtime install from lesson transfer.

## 4. Runtime security and privacy

All lesson content untrusted even if generated locally. Validate version, canonical format, counts, strings, sizes, resources, expressions and assets; verify trusted manifest before playback. No eval, Function, executable scripts, arbitrary markup or remote URLs in Vession data. Reject XSS strings as code; render them literally as text. No external model dependencies or credentials in package, public assets, sourcemaps, environment variables or telemetry. Parse math with trust disabled and resource bounds. SVG/3D assets require structural validation and no external resource refs. Enforce max decompressed length while streaming and worker cancellation. Minimize data collection; feedback gathered by local author, not a student recording system. Avoid copying private chapter source into distributed artifacts. Run dependency audit and license scan; resolve vulnerabilities or document owner-approved mitigation. Never auto-deploy based on agent output.

## 5. Release workflow

1. Caretaker opens local branch with scoped patch, fixtures and feedback evidence. Human reviews actual rendered lesson and changes.
2. Run full checks (08,99), benchmark previous release vs candidate, verify old fixtures and ABI/API consumer. Package version semver: patch bugfix compatible, minor backward-compatible features, major breaking API. Wire major/minor tracked separately; never reinterpret opcodes. Lesson revision increment on content changes. New runtime should decode previous supported wire version; if truly incompatible provide migration tool and documented support window.
3. Build release tarball and `release-manifest.json` with git commit, runtime version, supported wire versions/capabilities, dependency/license report, artifact hash and QA results. Test installation in fresh Angular consumer, not symlinked workspace. Test old lessons on new runtime and new lesson on old runtime (friendly unsupported error).
4. Human approves `npm publish` to configured registry or manually copies tested dist bundle. Publish lesson bytes/assets under immutable revision URL after approval. Update host lockfile, catalog/config and perform its own staging build and smoke tests. Deploy through existing Angular app's release process, with explicit human approval. Avoid exposing test or caretaker routes.
5. Rollback: preserve prior runtime and catalog, revert app pin and lesson pointers, do not mutate previous immutable files. If new lesson requires new engine, publish/activate only when compatible host is available. Verify rollback in staging. Record release notes and changelog; add approved learnings to caretaker knowledge.

## 6. Acceptance

Fresh Angular build with production optimization and SSR if used, runtime-only install, no AI secrets/deps, working playback on routes, resize, route destruction, errors and offline cache; actual network waterfall verifies no video-frame requests, no model endpoint and immutable asset caching. Reject tampered manifest/content and unknown features; confirm package works from tarball and copied standalone dist if offered. Demonstrate rollback using previous fixture/runtime. Report cold runtime JS/CSS/font costs separately, including lazy math/3D and audio adapters.
