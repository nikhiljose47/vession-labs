# VESSION v0.9 — Independent Client Playback Library — Implementation Report

## Executive summary

The v0.9 objective is a standalone, versioned playback distribution that external apps can install
without cloning the Vession repository. **Most of the infrastructure already exists.** The five
shipped packages (`protocol`, `codec`, `runtime`, `player`, `angular-adapter`) are already built by
`npm run build`, packed into installable tarballs by `npm run pack:runtime`, and documented in
`docs/client-distribution.md`. The remaining work is a thin wrapper layer, an ES-module flat bundle
entry point, and documentation — not a rewrite.

---

## 1. Existing functionality already covering L01–L16

| Capability | Existing code | Status |
|---|---|---|
| **L01 Standalone distribution** | `tools/quality/pack-runtime.mjs` packs 5 tarballs + `SHA256SUMS` + `release-manifest.json` into `dist/release/` | **90% done** — missing: flat ESM bundle entry, `README.md`, `VERSION` file |
| **L02 Authoring/runtime separation** | `pack-runtime.mjs` ships only `SHIPPED = ['protocol','codec','runtime','player','angular-adapter']`; `npm run audit` enforces boundaries | **Done** — encoder is in `codec` but only the decoder path is imported by runtime/player |
| **L03 Decoding & decompression** | `@vession/codec`: `decodeLessonStrict()`, `decodeEnvelope()`, sections, compression, validation, `checkManifestAgainstLesson()` | **Done** |
| **L04 Visual rendering** | `@vession/runtime`: `SvgRenderer`, `buildRenderPlan()`, viewport, layout, motion, easing, simulation, template geometry, expression evaluator | **Done** |
| **L05 Synchronized audio** | `@vession/player`: `Narration` class — recorded playback, TTS fallback, play/pause/seek/rate/mute, cue transitions, prefetch, buffering, interaction-aware pause | **Done** |
| **L06 Asset resolution** | `@vession/runtime`: `LessonLoader` — approved origins, HTTPS, local dev HTTP, SHA-256 integrity, MIME signature checks, size limits, `resolveAsset()` | **Done** |
| **L07 Public API** | `VessionPlayer` class + `VessionPlayerElement` custom element + `mountPlayer()` function | **Done** — needs a documented facade (see §4) |
| **L08 Interactions** | `InteractionController` in `@vession/player` — select, drag, diagram questions, simulation controls, blocking interactions, keyboard | **Done** |
| **L09 Caching** | `LessonCache` interface, `MemoryLessonCache`, `CacheStorageLessonCache` (Cache API), LRU eviction, host-configurable | **Done** |
| **L10 Browser compat** | No polyfills; uses Custom Elements, Shadow DOM, SVG, Web Audio, Cache API — all modern browsers | **Exists, NOT VERIFIED** |
| **L11 Low-end perf** | Zero third-party runtime deps, no AI, no GPU required, SVG rendering, bounded asset cache, cleanup in `destroy()` | **Exists, NOT MEASURED** |
| **L12 Version compat** | `release-manifest.json` carries wire version, capabilities, package versions; `checkCompatibility()` refuses incompatible lessons | **Done** |
| **L13 Security** | Protocol validation, decompression limits, SHA-256 integrity, MIME signature checks, origin allowlist, no eval/innerHTML, `VessionError` codes | **Done** |
| **L14 Framework-independent** | `VessionPlayer` is vanilla JS; custom element `<vession-player>` via `registerVessionPlayer()` | **Done** |
| **L15 Angular integration** | `LessonPlayerController` in `@vession/angular-adapter`; copyable template at `templates/vession-lesson.component.ts.txt` | **Done** |
| **L16 Portable export** | `npm run pack:runtime` → `dist/release/*.tgz` | **90% done** — needs flat-copy alternative and documentation |

---

## 2. What needs to be built (implementation tasks for the sub-agent)

### Task 1: Flat ESM bundle entry point (`packages/player-standalone/` or a build script)

**Goal:** A single-file ES module (`vession-player.js` + `vession-player.d.ts`) that re-exports
the public API from all five packages, so an external app can do:

```js
import { LessonLoader, registerVessionPlayer, LessonPlayerController } from './vession-player.js';
```

**Approach options (pick one):**

- **Option A — Thin re-export module (recommended):** A new `packages/player-standalone/` package
  (or `tools/quality/bundle-standalone.mjs`) that imports from the five packages and re-exports only
  the public surface. Use `esbuild` or `rollup` to bundle into a single `.js` file with `.d.ts`.
  Add it as a step after `pack:runtime`.

- **Option B — Export map on existing packages:** Keep the five tarballs as-is; add a
  `dist/client/index.js` that re-exports. Less ideal because external apps still need five packages.

**Recommended: Option A.** The five-tarball distribution (`npm install ./dist/release/vession-*.tgz`)
already works and should be preserved. The flat bundle is an *additional* artifact for simpler
integration.

### Task 2: `dist/client/` output directory

After `npm run pack:runtime` (or a new `npm run pack:client`), produce:

```
dist/client/
  package.json          # name: "@vession/player-standalone", type: "module", no private:true
  vession-player.js     # flat ESM bundle
  vession-player.d.ts   # rolled-up type declarations
  README.md             # integration guide (L15 content)
  VERSION               # e.g. "0.9.0" or read from release-manifest
  LICENSE               # third-party notices (currently: none, zero runtime deps)
```

### Task 3: Public API facade (document, do not duplicate)

The public API surface to expose and document (all already exist):

```ts
// --- Mounting ---
registerVessionPlayer(target?: Window): VessionElementConstructor | undefined
mountPlayer(host: HTMLElement, lesson: IrLesson, options?: PlayerOptions): VessionPlayer

// --- Player class (VessionPlayer) ---
play(): void
pause(): void
seek(seconds: number): Promise<void>
setRate(rate: number): void
restart(): void               // via controller.restart()
destroy(): void

// --- Custom element (<vession-player>) ---
configure(options: PlayerOptions): void
load(lesson: IrLesson): Promise<void>
play(): void
pause(): void
seek(seconds: number): Promise<void>
setRate(rate: number): void
destroy(): void

// --- Options ---
interface PlayerOptions {
  resolveModelAsset?: (assetId: number) => Promise<Uint8Array | null>
  reducedMotion?: boolean
  resolveAudioAsset?: AudioResolver
  environment?: PlayerEnvironment
  transcriptOpen?: boolean
  resolveImageAsset?: (assetId: number) => Promise<Uint8Array | ArrayBuffer | Blob | null>
}

// --- Loading ---
class LessonLoader {
  constructor(options: LoaderOptions)
  load(manifestUrl: string, signal?: AbortSignal): Promise<LoadedLesson>
}
interface LoaderOptions {
  approvedOrigins: readonly string[]
  fetch?: typeof fetch
  cache?: LessonCache
  allowLocalHttp?: boolean
  runtime?: RuntimeSupport
  prefetchConcurrency?: number
}

// --- Caching ---
interface LessonCache { get, put, delete }
class MemoryLessonCache implements LessonCache
class CacheStorageLessonCache implements LessonCache

// --- Framework adapter ---
class LessonPlayerController {
  constructor(config: LessonPlayerControllerOptions)
  mount(host: HTMLElement): Promise<void>
  get player(): VessionPlayerElement | null
  destroy(): void
}

// --- Codec (decode only) ---
decodeLessonStrict(bytes: Uint8Array): IrLesson
validateManifest(json: unknown): { manifest, diagnostics }
checkManifestAgainstLesson(manifest, lesson): Diagnostic[]

// --- Events (CustomEvent on host/element, bubbles + composed) ---
'ready'           → { lessonId, revision }
'play'            → { lessonId }
'pause'           → { lessonId }
'timeupdate'      → { lessonId, revision, currentTick, totalTicks }
'progress'        → { lessonId, revision, currentTick, totalTicks }
'scenechange'     → { sceneId, sceneIndex }
'complete'        → { lessonId, revision }
'narrationstatus' → { message }
'assetready'      → (image asset loaded)
'asseterror'      → (image asset failed)
'error'           → { message }
```

### Task 4: Remove `"private": true` from shipped packages (or standalone only)

All five shipped packages have `"private": true`. For tarball installation this is fine. For the
standalone `dist/client/package.json`, omit `private: true` so it can be published to a registry
if the owner chooses.

### Task 5: `README.md` / integration guide

Write `dist/client/README.md` covering L15 (Angular), L14 (plain JS, React), and L07 (API).

### Task 6: Verify encoder exclusion

The `@vession/codec` package exports both `encodeLesson` and `decodeLessonStrict`. In the flat
bundle, tree-shaking should exclude `encodeLesson` and `encodeEnvelope` etc., but this must be
verified. If not tree-shaken, the bundle script should explicitly import only decode-path exports.

**Files in `codec/src/` that are encode-only (exclude from standalone):**
- `encodeLesson`, `encodeEnvelope`, `encodeMetadata`, `encodeStrings`, `encodeScenes`,
  `encodeQuestions`, `encodeAssets`, `encodeSimulations`, `encodeNarration`
- These are only called by `tools/build` (the compiler). The runtime/player never import them.

---

## 3. Files to create

| File | Purpose |
|---|---|
| `tools/quality/bundle-client.mjs` | Build script: runs esbuild/rollup to produce `dist/client/` |
| `dist/client/package.json` | Standalone package metadata |
| `dist/client/vession-player.js` | Flat ESM bundle |
| `dist/client/vession-player.d.ts` | Rolled-up TypeScript declarations |
| `dist/client/README.md` | Integration guide (L15, L14, L07) |
| `dist/client/VERSION` | Version string |
| `dist/client/LICENSE` | Third-party notices |

## 4. Files to modify

| File | Change |
|---|---|
| `package.json` (root) | Add `"pack:client": "node tools/quality/bundle-client.mjs"` script |
| `docs/client-distribution.md` | Update with flat-bundle distribution option |

---

## 5. Exact packaging commands

```bash
# Existing tarball distribution (already works)
npm run pack:runtime
# → dist/release/*.tgz + SHA256SUMS + release-manifest.json

# New flat-bundle distribution (to be built)
npm run pack:client
# → dist/client/package.json, vession-player.js, .d.ts, README.md, VERSION, LICENSE
```

External app installation:

```bash
# Option A: tarball (existing, works now)
npm install ./path-to/dist/release/vession-*.tgz

# Option B: flat copy (new, to be built)
cp -r dist/client/ ../my-angular-app/vendor/vession/
# or: npm install ./path-to/dist/client/
```

---

## 6. Minimal external application integration example

### Plain JavaScript

```html
<div id="lesson-host"></div>
<script type="module">
  import {
    LessonLoader, MemoryLessonCache,
    registerVessionPlayer
  } from './vendor/vession/vession-player.js';

  registerVessionPlayer();

  const loader = new LessonLoader({
    approvedOrigins: ['https://cdn.example.com'],
    cache: new MemoryLessonCache(),
    allowLocalHttp: false,
  });

  const { lesson, resolveAsset } = await loader.load(
    'https://cdn.example.com/lessons/geo-101/r1/manifest.json'
  );

  const el = document.createElement('vession-player');
  el.configure({
    resolveAudioAsset: (id) => resolveAsset(id),
    resolveImageAsset: (id) => resolveAsset(id),
  });
  document.getElementById('lesson-host').append(el);
  await el.load(lesson);

  // Events
  el.addEventListener('complete', (e) => {
    console.log('Lesson complete:', e.detail.lessonId);
  });
  el.addEventListener('error', (e) => {
    console.error('Player error:', e.detail.message);
  });

  // Cleanup on page unload
  window.addEventListener('beforeunload', () => el.destroy());
</script>
```

### React wrapper

```tsx
import { useEffect, useRef } from 'react';
import { LessonPlayerController } from '@vession/angular-adapter';
import { LessonLoader, MemoryLessonCache } from '@vession/runtime';

const loader = new LessonLoader({
  approvedOrigins: ['https://cdn.example.com'],
  cache: new MemoryLessonCache(),
});

export function VessionLesson({ manifestUrl }: { manifestUrl: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctrl = new LessonPlayerController({
      loadLesson: (signal) => loader.load(manifestUrl, signal).then(r => r.lesson),
      onError: (msg) => console.error(msg),
    });
    ctrl.mount(hostRef.current!);
    return () => ctrl.destroy();
  }, [manifestUrl]);

  return <div ref={hostRef} style={{ width: '100%', aspectRatio: '16/9' }} />;
}
```

---

## 7. Angular integration instructions (L15)

An existing template is at `packages/angular-adapter/templates/vession-lesson.component.ts.txt`.

### Steps

1. **Install** the five tarballs (or copy the flat bundle):
   ```bash
   npm install ./vendor/vession-*.tgz
   ```

2. **Copy** `vession-lesson.component.ts.txt` → `src/app/vession-lesson.component.ts`
   (remove `.txt`).

3. **Provide `LessonLoader`** in the host app module:
   ```ts
   providers: [{
     provide: LessonLoader,
     useFactory: () => new LessonLoader({
       approvedOrigins: ['https://cdn.example.com'],
       cache: new CacheStorageLessonCache({ maxBytes: 100_000_000 }),
     }),
   }]
   ```

4. **Use** in a template:
   ```html
   <app-vession-lesson [manifestUrl]="lessonUrl" />
   ```

5. **Supply audio/image resolvers** via `PlayerOptions` in the component's `options` input (extend
   the template as needed).

6. **Destroy** is automatic: `ngOnDestroy` calls `controller.destroy()` → aborts fetch, removes
   element, releases player, revokes object URLs, stops audio.

7. **Handle errors**: the template shows `error` as an `<p role="alert">`. Hook into `onError` for
   logging/analytics.

8. **Handle completion**: listen for `'complete'` CustomEvent on the element to record progress.

---

## 8. Client dependency boundary

### Included (client-safe)

| Package | What it provides |
|---|---|
| `@vession/protocol` | Wire constants, IR types, validator, capabilities, CBOR decoder |
| `@vession/codec` | `.ves` decoder, manifest parser, integrity checks, decompression |
| `@vession/runtime` | State reducer, layout, SVG renderer, playback controller, loader, cache |
| `@vession/player` | Native UI, narration, interactions, custom element |
| `@vession/angular-adapter` | `LessonPlayerController`, Angular template |

### Excluded (never shipped)

- `packages/authoring` (compiler, schema, encoder)
- `packages/test-fixtures`
- `tools/build` (CLI, factory, narration, audio)
- `tools/caretaker` (AI agent)
- `tools/quality` (dev scripts, except pack scripts)
- `local/` (sources, plans, keys, caches)
- `reports/`, `lessons/`, `docs/`, `apps/`
- Zero third-party runtime dependencies (confirmed: `thirdPartyRuntimeDependencies: []` in
  `release-manifest.json`)

---

## 9. Distribution size

### Actual (from existing `dist/release/` tarballs)

| Artifact | Size |
|---|---|
| `vession-protocol-0.1.0.tgz` | **NOT MEASURED** (tarballs exist but sizes not read this session) |
| `vession-codec-0.1.0.tgz` | NOT MEASURED |
| `vession-runtime-0.1.0.tgz` | NOT MEASURED |
| `vession-player-0.1.0.tgz` | NOT MEASURED |
| `vession-angular-adapter-0.1.0.tgz` | NOT MEASURED |

### Estimated (flat bundle)

- **Uncompressed JS:** ~150–250 KB (five packages, zero deps, SVG rendering, no frameworks)
- **Brotli-compressed:** ~40–80 KB estimated
- **TypeScript declarations:** ~30–50 KB

These are estimates. Actual measurement requires running the bundle step, which is deferred to the
implementing agent.

---

## 10. Missing capabilities and genuine blockers

| Item | Status | Notes |
|---|---|---|
| **Flat ESM bundle** | NOT BUILT | The core v0.9 deliverable; existing tarball distribution works |
| **`private: true` on packages** | BLOCKS npm publish | Tarball install works; registry publish needs the flag removed |
| **Encoder in codec** | RISK | `encodeLesson` is exported from `@vession/codec`; a flat bundle must tree-shake or manually exclude it |
| **No bundler in devDependencies** | BLOCKS flat bundle | Need to add `esbuild` (or `rollup`) as a devDependency |
| **Browser testing** | NOT RUN | Deferred to v0.11 per spec |
| **Bundle size measurement** | NOT RUN | Requires building the bundle |
| **License report** | NOT RUN | `release-manifest.json` says `"licenseReport": "NOT RUN"` |
| **QA** | NOT RUN | `release-manifest.json` says `"qa": "NOT RUN"` |
| **npm registry publishing** | NOT IMPLEMENTED | Owner's decision; tarball and copy distribution are sufficient |
| **Signing** | NOT IMPLEMENTED | Only `SHA256SUMS`; no code signing |

---

## 11. Implemented but unverified functionality

- **Browser autoplay handling:** Narration respects autoplay policy via user interaction; NOT TESTED
  across browsers.
- **Touch/stylus interactions:** `InteractionController` has pointer event handling; NOT TESTED on
  mobile devices.
- **iOS Safari audio:** Audio element used; Safari-specific quirks NOT TESTED.
- **Screen reader accessibility:** ARIA attributes present throughout player; NOT TESTED with actual
  screen readers.
- **Cache Storage eviction:** `CacheStorageLessonCache` implements LRU eviction; NOT TESTED under
  quota pressure.
- **TTS fallback:** `SpeechSynthesis` API fallback exists; NOT TESTED across browser engines.
- **3D model rendering:** `ThreeControls` and `model.ts` exist; described as wireframe, NOT VERIFIED
  in browser.
- **Offline playback:** Cache-first loading path exists in `LessonLoader`; NOT TESTED offline.

---

## 12. Implementation order for the sub-agent

1. Add `esbuild` as a devDependency (`npm install -D esbuild`).
2. Create `tools/quality/bundle-client.mjs`:
   - Import and re-export only the decode/playback API from the five packages.
   - Run esbuild in ESM bundle mode targeting `dist/client/vession-player.js`.
   - Generate rolled-up `.d.ts` (or use `dts-bundle-generator` / manual re-export file).
   - Write `package.json`, `VERSION`, `LICENSE`, `README.md` into `dist/client/`.
3. Add `"pack:client"` script to root `package.json`.
4. Run `npm run build && npm run pack:client` and verify output.
5. Verify that `encodeLesson` and other encoder exports are NOT in the bundle (grep the output).
6. Measure actual bundle sizes (uncompressed and Brotli).
7. Update `docs/client-distribution.md`.
8. Write `README.md` with integration examples (plain JS, Angular, React).
9. Run `npm run typecheck` to confirm nothing broke.

**Do not:** run full test suite, deploy, make paid API calls, generate content, modify external
repos, or remove `private: true` from the five workspace packages (only the standalone output
package should lack it).
