# 01 — Architecture, repository and package boundaries

## 1. Invariants

Build a local creation system and an independently shippable student runtime in the same Git repository. A chapter is divided into one or more Vessions, each with an ordered primary scene playlist of at most 15,000 ticks (25 minutes; ADR 0153). Additional optional remediation branches can add time, but primary duration remains bounded. Every rendering action is data, not an executable script. White canvas, black defaults, colour highlights, multiple font sizes, text reflow, math and diagram rendering, local interactions, video-style controls, optional audio and assessment are supported. Avoid lock-in to an AI provider, backend, framework or device.

```text
chapter brief -> local author/AI -> Vession script -> validate -> optimize
 -> encode -> compress -> manifest/assets/CDN
 -> client fetch/cache/integrity -> decompress -> decode/validate
 -> scene/timeline/math/layout/audio/interaction engines -> player -> student
                 local review + feedback -> caretaker -> approved changes
```

## 2. Proposed repository layout

```text
vession/
  AGENTS.md                    # invariant, short agent instructions
  README.md
  package.json / package-lock.json
  tsconfig.base.json
  docs/spec/                   # this spec set, version controlled
  docs/decisions/              # architectural decision records (ADRs)
  packages/
    protocol/                  # constants, schemas, types, version & capabilities
    codec/                     # canonical binary reader/writer, bounded validation
    authoring/                 # source schema, authoring validator, optimizer, compiler
    runtime/                   # scene, math, clock, rendering, layout, assets, audio
    player/                    # UI + custom element, no Angular dependency
    angular-adapter/           # optional thin host wrapper; not mandatory in core
    test-fixtures/             # dev-only golden fixtures and scripts
  apps/
    studio/                    # local chapter input / review / feedback UI
    demo/                      # runtime-only sample host, also used in tests
    angular-smoke/             # clean Angular consumer, installed tarball test
  tools/
    caretaker/                 # local CLI, agent provider and safe patch orchestration
    build/                     # encode / inspect / package / manifest tools
    quality/                   # benchmarks, screenshot review, VQI, audit
  lessons/
    examples/                  # original, approved sample scripts
    fixtures/                  # small deterministic data
  knowledge/
    teaching-rules.md          # approved reusable pedagogy
    visual-rules.md
    feedback-index.jsonl       # approved summary, no private data
    capabilities.json
    release-baseline.json
  local/                       # gitignored chapter sources, secrets, private notes
  reports/                     # gitignored run evidence; selected sanitized baseline tracked
  dist/                        # build output, not source
  .github/workflows/          # optional CI, no auto production deployment
```

Use npm workspaces (or approved equivalent with one lockfile). Package import names may be `@vession/protocol`, `@vession/codec`, `@vession/runtime`, `@vession/player`; use a private scope until public name rights are confirmed. ESM output with TypeScript declarations. Enable strict TypeScript, no implicit any, no unchecked index access if practicable. Set minimum Node/browser support in an ADR after testing; don't hardcode unverified latest versions. Use a single test runner for units and Playwright or comparable browser runner for E2E. Browser packages must not import Node-only modules. Local tooling must not be bundled into the runtime.

## 3. Dependency graph

- `protocol` no app/authoring/AI dependency; exports types, enums, limits, semantic validators and version negotiation.
- `codec` imports protocol; exports pure `encode`, `decode`, bounded byte primitives and offline envelope helpers. Node compression adapters belong in tooling; browser adapters optional and lazy.
- `authoring` imports protocol + codec; compiles JSON to a typed intermediate representation (IR) and normalized binary, with source diagnostics. No requirement for AI.
- `runtime` imports protocol + codec; never imports authoring, studio or caretaker. Rendering adapters separated from core deterministic scene reducer. Optional math/3D/audio modules lazy-loaded.
- `player` imports runtime; builds controls, captions, question UI, responsive host layout and custom element. `angular-adapter` imports player types and optionally wraps custom element.
- `studio` imports authoring and player and local tooling API. `caretaker` may orchestrate authoring, tests and studio, not reverse. `test-fixtures` is dev only.

Enforce dependency graph in CI via import-boundary checks and bundle inspection. Avoid circular imports. Keep network retrieval in an explicit `AssetLoader`/host adapter; engine accepts predecoded bytes and resolver for deterministic tests.

## 4. Interfaces to implement

The following is an API contract (adapt generic names only through documented ADR; source types in protocol package). All errors use codes, paths/offsets, safe user messages and optional developer diagnostics; never leak secrets.

```ts
interface Diagnostic { code: string; severity: 'error'|'warning'; path: string; message: string; }
interface CompileResult { bytes?: Uint8Array; diagnostics: Diagnostic[]; stats: CompileStats; }
interface LessonLoader { load(id: string, signal?: AbortSignal): Promise<VerifiedLesson>; }
interface PlayerConfig {
  voiceMode: 'none'|'recorded'|'tts'; locale: string; autoplay: boolean;
  reducedMotion?: boolean; assetResolver: AssetResolver; progressStore?: ProgressStore;
}
interface PlayerHandle {
  load(lesson: VerifiedLesson): Promise<void>; play(): Promise<void>; pause(): void;
  seek(seconds: number): Promise<void>; setRate(rate: number): void;
  setVoiceMode(mode: PlayerConfig['voiceMode']): Promise<void>; destroy(): void;
}
```

`compile(source, options)` returns errors rather than partially valid bytes. `decode(bytes, limits)` rejects malformed data, returns typed IR without side effects, and verifies semantic constraints before runtime consumes it. `renderAt(lesson, sceneId, tick, inputs, viewport)` is a testable pure state projection (time may include fractional ticks); draw side effects separate. `getCapabilities()` returns supported protocol major/minor and required capabilities. Host player events: `ready`, `play`, `pause`, `timeupdate`, `scenechange`, `checkpoint`, `answer`, `complete`, `error`, `progress`. Typed event details only, no private information. Progress saving is host-owned and opt-in; app can use anonymous local storage. `destroy()` aborts fetch, removes listeners/timers, disposes GL buffers, stops audio and releases object URLs.

## 5. Asset / content separation

A release manifest binds lesson ID, lesson version, protocol version, required features, URL, expected decompressed size, SHA-256 and separately hashed asset descriptors. Assets include approved images, audio and optional models; fonts/math engine are runtime assets, not repeated in every lesson. The same lesson payload is reused on desktop and mobile. Each device reflows layouts, does not request a different lesson for screen size. Voice/language alternatives may be separate manifest assets or approved translated script variants.

Store canonical `.ves` bytes on the origin and allow Brotli transfer. For local preview use static files or a localhost-only server. For production use existing static content infrastructure/CDN (e.g. R2 behind the existing application origin) with immutable URLs and appropriate CORS. No cloud dependencies in core.

## 6. Build tools and deliverables

Root commands listed in README are required. `build` runs workspace builds in dependency order. `pack:runtime` generates independently installable tarballs or one bundled public runtime distribution with declarations and explicit license manifest, not a copy of `src/` with hidden local dependencies. `audit` verifies lockfile, dependency boundaries, bundle contents, protocol fixture compatibility and QA results. Use semantic package versions separate from wire protocol version and lesson version. Prefer package publishing to copying folders; copying the self-contained distribution folder is acceptable if tested in a clean host with no repository paths.

## 7. Acceptance

- Fresh clone, documented Node/tool prerequisites, `npm ci` and build work without credentials.
- Local no-model/manual workflow can compile and play a fixture.
- `npm pack` package installed into clean host; no caretaker or provider dependency in lock graph/bundle.
- Demo renders a 15-minute fixture without requesting anything except runtime and approved lesson/assets. Local player can run without network after cache warmup.
- Failures are actionable and no production deployment is automatic.
