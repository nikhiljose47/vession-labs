# VESSION v0.9 implementation report

Date: 27 November 2026. Branch: `main`. Base commit: `95cf24e153ffb6933f939d5fa71a2214664dd078`
(`Audio system 0.8`). Changes are local and uncommitted. Local candidate only; no release approval.
The owner's pre-existing README.md edits were preserved. The final line of the supplied plan was ignored.

## 1. L01-L16 capability assessment

IMPLEMENTED means code exists; it does not mean a browser/device or teaching review passed.

| ID | Result | Evidence and limits |
|---|---|---|
| L01 | Implemented | `pack:client` builds an independently installable/copyable ESM package; local tarball consumer exercised. |
| L02 | Implemented for the new client export | Retained graph and emitted syntax inspected. No authoring, encoder, compiler, provider, FFmpeg, Node or third-party runtime modules in `dist/client`. Legacy codec tarballs retain their historical encoder exports. |
| L03 | Implemented/reused | Existing strict canonical decoder, semantic validation and capability/version checks. Existing bounded `.vespack` decompression. Valid gzip envelope, corrupt data and unsupported major refusal exercised. Native Brotli/browser behavior NOT RUN. |
| L04 | Reused, with existing gap | Same SVG renderer, text, camera, animation, scene and simulation infrastructure. No second engine. Formula support remains the existing safe readable fallback; approved mathematical typesetter remains missing. No visual/device review in this task. |
| L05 | Reused, public controls completed | Same lazy Narration and authoritative clock; programmatic mute/voice methods share native controls. Recorded audio, cue preloading, buffering and text fallback retained. Actual listening, playback, seek/rate sync and drift NOT RUN. |
| L06 | Implemented/reused | Relative manifest request URLs; approved HTTPS/root-relative asset paths; loopback opt-in; authorized host fetch injection; size/hash checks and existing adapter MIME/signature checks. No storage-provider integration. `./asset` paths inside manifests remain refused by existing policy. |
| L07 | Implemented | Narrow `createPlayer` handle, typed declarations and subscriptions; load/transport/mute/rate/restart/state/cleanup exercised with an installed artifact in jsdom. |
| L08 | Reused | Existing tap/reveal/bounded drag/drop, questions, simulations, keyboard/skip and blocking clock behavior. Completion/skip subscription added; restart resets transient interaction bookkeeping. Pointer, touch, stylus and device behavior NOT RUN here. No new OFI capability advertised. |
| L09 | Implemented/reused | One selected lesson, on-demand assets, current/next narration preloading, optional host cache. New load/destroy aborts old requests; exercised. Transport actions reuse the decoded lesson. Explicit repeated load revalidates/decodes; no new decoded-lesson cache. |
| L10 | Implemented using existing browser APIs; unverified | Import is server-safe; native autoplay/codec handling retained. Chrome/Edge/Firefox/Safari/Android/iOS playback verification NOT RUN; deferred to v0.11. |
| L11 | Architecture preserved; JS size measured | No new runtime dependency, GPU requirement, AI or video decoder. Existing resource caps/cleanup retained. Measured total JS Brotli-Q5 63,098 bytes. FPS, latency, memory and device benchmarks NOT RUN. |
| L12 | Implemented | Client 0.9.0, runtime 0.1.0, existing wire 1.0 and capability metadata; unsupported-major input exercised. No new compatibility scheme. |
| L13 | Reused and boundary checked | Strict decoder, bounded decompression, approved origins and integrity checks retained. Corrupt input/origin refusal exercised. No content execution or unsafe authored HTML introduced. Comprehensive security/fuzz audit NOT RUN. |
| L14 | Implemented | Angular-free imperative mount with no framework dependency. jsdom mount from installed bundle exercised. Real React/other framework integrations NOT RUN. |
| L15 | Guide delivered | Actual Angular lazy import, SSR guard, NgZone, loading, errors/completion and destruction example in `docs/client-playback.md`, copied into distribution README. Real Angular production/SSR compile NOT RUN. Native toolbar retained; no separate compact-toolbar variant added. Scholo untouched. |
| L16 | Implemented | `npm run pack:client`; full portable folder, closed declarations, metadata, checksums and notices. Local npm tarball produced/installed. No publish/deploy/upload. |

## 2. Existing functionality reused

- Protocol: limits, semantic validator, capability registry, version negotiation and errors.
- Codec: `decodeLessonStrict`, canonical envelope/sections, `unpackVespack`, `webDecompress`, manifest checks.
- Delivery: `LessonLoader`, host fetch/cache interfaces, bounded downloads, approved origins and SHA-256 checks.
- Playback: `VessionPlayer`, `PlaybackController`, `SvgRenderer`, `InteractionController`, lazy Narration/model adapters.
- Existing native controls, simulation/question UI, accessible alternatives and asset verification.

No second decoder, renderer, clock, interaction engine, authoring format or compression algorithm was created.
`pack:runtime`, v0.7 Factory and v0.8 narration/content bundle contracts remain unchanged.

## 3. Files created and modified

Created:

- `packages/player/src/client-api.ts`: self-contained public types.
- `packages/player/src/client.ts`: lifecycle/delivery facade and distribution metadata.
- `packages/runtime/src/decode-playback.ts`: existing decoder/decompressor plus compatibility gate for bytes.
- `tools/quality/pack-client.mjs`: build, graph/output inspection, declarations, checksums, notices and size metadata.
- `docs/client-playback.md`: portable usage and Angular integration guide.
- `docs/decisions/0029-independent-client-distribution.md`: distribution/version/boundary decision.

Modified:

- `VESSION_V0.9_IMPLEMENTATION_REPORT.md`: replaced the earlier report with this implementation handover.
- `packages/player/src/player.ts`: shared public mute/voice/state/restart methods, state/interaction notifications,
  transient interaction/narration reset on restart. Existing renderer/controller retained.
- `packages/player/package.json`: `./client` subpath.
- `packages/runtime/src/index.ts`: exports byte-loading wrapper.
- Root `package.json`: `pack:client`, direct devDependency on already locked esbuild 0.21.5.
- Root `package-lock.json`: matching direct dependency metadata; no new dependency version introduced.
- `docs/client-distribution.md`: correct distinction between historical codec tarballs and strict client export.

Generated: `dist/client/` and a local `vession-client-0.9.0.tgz`. Temporary consumer/smoke evidence lives under
ignored `local/`; no test suite, educational content, external repository or lesson source was added/modified.
README.md was already modified by the owner and was not edited by this work.

## 4. Exact public player API

Runtime exports: `createPlayer`, `CLIENT_VERSION`, `CLIENT_PROTOCOL`. Types are exported from `client-api.d.ts`.

```ts
const player = createPlayer(hostElement, {
  approvedOrigins: ['https://content.example.edu'],
  // Optional: baseUrl, allowLocalHttp, fetch, cache, reducedMotion,
  // voiceMode ('none' | 'recorded'), resolveAsset(id, signal).
});
await player.load({manifestUrl: 'https://content.example.edu/selected/r1/manifest.json'});
// Alternative: await player.load({bytes: canonicalVesOrVespackUint8Array});
player.play();
player.pause();
await player.seek(12.5); // seconds
await player.restart(); // zero, ready and stopped
player.setRate(1.25); // 0.5, 0.75, 1, 1.25, 1.5, 2
player.setMuted(true);
player.setVoiceMode('recorded'); // or 'none'
const state = player.getState();
const unsubscribe = player.subscribe(event => { /* type, state, unknown detail */ });
unsubscribe();
player.destroy(); // idempotent
```

State: `status`, `currentSeconds`, `durationSeconds`, `sceneId`, `rate`, `muted`, `voiceMode`.
Position is the last rendered snapshot; reading it never advances the clock.
Events: `loading`, `statechange`, `ready`, `play`, `pause`, `timeupdate`, `progress`, `scenechange`,
`interaction`, `complete`, `narrationstatus`, `asseterror`, `error`.
Transport state includes buffering and interaction-paused. Existing progress detail uses ticks (10/s).
Interaction detail: `{interactionId, how: 'completed' | 'skipped'}`. No per-pointer telemetry.
Subscriber exceptions are isolated. Loading failures emit error and reject; superseded/destroyed loads
settle without mounting stale content. Load before invoking controls. No automatic playback.

## 5. Actual distribution structure

| Path under `dist/client/` | Purpose |
|---|---|
| `package.json` | Private `@vession/client` 0.9.0; ESM; no runtime dependencies |
| `vession-player.js` | Portable bundled client entry |
| `vession-player.d.ts` | Public entry declarations |
| `client-api.d.ts` | Closed public contracts, no workspace imports |
| `chunks/chunk-K4CQTOOL.js` | Shared protocol/state/error code |
| `chunks/model-W7QJRTZQ.js` | Lazy model adapter |
| `chunks/narration-XSEB4MXZ.js` | Lazy native narration adapter |
| `README.md` | Installation, API, asset policy, Angular example and limitations |
| `VERSION` | `0.9.0` |
| `distribution.json` | Actual versions, dirty-tree status, measured sizes and inspection result |
| `SHA256SUMS` | SHA-256 inventory; not a signature |
| `THIRD_PARTY_NOTICES.txt` | No retained third-party runtime module; build-tool notice and licensing status |

Chunk names are generated and can change on rebuild; copy the entire folder. There are no runtime font,
typesetter or other required static assets introduced by this export. Media belongs to the selected content bundle.

## 6. Exact packaging commands

```sh
npm run pack:client
npm pack ./dist/client --pack-destination ./dist
```

For a copied-folder installation in another repository:

```sh
npm install ./vendor/vession-client
```

For a tarball: `npm install ./vession-client-0.9.0.tgz`. Pin in the host lockfile.
Direct browser modules can import the hosted `vession-player.js`; retain relative chunk paths.
Existing five-package command remains `npm run pack:runtime`, output `dist/release/`.

## 7. Minimal external application integration

```js
import { createPlayer } from '@vession/client';
const player = createPlayer(document.querySelector('#board'), {
  approvedOrigins: [location.origin], voiceMode: 'recorded',
});
player.subscribe(event => {
  if (event.type === 'error') console.error(event.detail);
  if (event.type === 'complete') console.log('Completed');
});
await player.load({manifestUrl: '/lessons/selected/r1/manifest.json'});
// Native controls are included. A host play button can call player.play() in a student click.
// Route cleanup:
// player.destroy();
```

Host manages catalog/curriculum mapping, cloud storage, authorization and optional caching.
Canonical bytes loaded directly have structural validation, not manifest-origin authenticity.
Host byte-asset resolvers must honor AbortSignal; the player still verifies assets before using them.

## 8. Angular integration

Copy/install the client, import `ClientHandle` as a type, and dynamically import `createPlayer` after
`isPlatformBrowser`/view initialization. Mount outside NgZone, subscribe before load, re-enter the zone
for errors/completion, and destroy on `ngOnDestroy`. Guard a late dynamic import after navigation away.
The complete actual-API component is in `docs/client-playback.md` and the distribution README.
For existing five-package consumers, `LessonPlayerController`/Web Component remains optional and unchanged.
No Angular dependency enters this client. No Scholo routing/database/cloud changes were made.

## 9. Client dependency boundary

Allowed retained code: protocol, codec decode/validation/decompression, runtime and player only.
No authoring/compiler/encoding entry point, Caretaker, Node built-in, provider integration or third-party
runtime dependency is retained. Build checks inspect module contributions and function/class/variable
declarations in the emitted JS, and reject unresolved external imports. Consumer declarations import
only the bundled client API types. Source maps, sources, local config, credentials, lessons and reports
are excluded. The consumer installs only `@vession/client`; that package has no runtime dependencies.
Distribution JS is inspectable; no source secrecy claim is made.

No root license was declared; the private candidate uses UNLICENSED metadata and does not invent a
redistribution grant. Build-only esbuild/TypeScript are absent from shipped JS. Protocol constants and
capability registry were not changed.

## 10. Measured distribution size

Local Node compression measurements, not estimated sizes or browser network transfer measurements.
Brotli quality 5; gzip uses Node's default level. Decimal bytes.

| JS output | Raw bytes | Gzip bytes | Brotli-Q5 bytes |
|---|---:|---:|---:|
| Entry | 225,781 | 63,231 | 59,648 |
| Shared chunk | 1,577 | 603 | 566 |
| Lazy model | 1,267 | 628 | 586 |
| Lazy narration | 6,732 | 2,410 | 2,298 |
| Total including lazy adapters | 235,357 | 66,872 | 63,098 |

Cold entry plus shared chunk: 60,214 Brotli bytes, below the documented 250,000-byte cold-core target.
Total includes model/narration adapters but excludes lesson/image/audio/model payloads. No HTTP capture,
performance improvement, memory, FPS, decode latency or audio drift measurement is claimed.

The final npm tarball is 73,268 bytes. SHA-256:
`73b0e0785e2cf015f948659a41e5f9ee85b4f77d37f6549dd3ba38391b85b386`.
It matches the tarball installed for the final consumer smoke check.

## 11. Missing capabilities and blockers

No blocker remains for the local portable client export. Production readiness still requires the
deferred verification/owner gates. Genuine existing gaps remain: approved math typesetter; OFI resize,
rotate, pinch zoom and 3D manipulation; freehand answers and equation manipulation (unsupported).
The native toolbar is retained rather than redesigned into a compact toolbar.
No CDN, publishing, signature, registry rollout, host database, upload flow or actual Angular integration
was implemented. Unavailable recorded audio uses the existing visible status and user-selected Text only fallback.

## 12. Actual verification and unverified work

| Command/action | Outcome |
|---|---|
| Baseline `npm run typecheck` | PASS, exit 0: `tsc -b && tsc -p tsconfig.test.json` |
| Baseline `npm run audit` | PASS, exit 0: `Boundary audit PASSED (9 package(s) checked...)` |
| Final `npm run typecheck` | PASS, exit 0 |
| Final `npm run lint` | PASS, exit 0 |
| Final `npm run audit` | PASS, exit 0: nine packages |
| `git diff --check` | Flags only pre-existing README Markdown hard-break spaces; owner's edits preserved. Changed-code check excluding README passes. |
| `npm run pack:client` | PASS, four JS outputs; generated graph/symbol boundary inspection PASS |
| `npm pack ./dist/client` | PASS, 12-file tarball inspected; includes no sources/tooling |
| Fresh local consumer tarball install, offline/no scripts | PASS, one installed package, no runtime dependency download |
| `node local/v09-smoke.mjs` | PASS: installed bundle mount/controls/state/events/restart/destroy; malformed/version/gzip rejection; relative manifest load/origin refusal; supersession/destroy abort; subscriber isolation; independent TypeScript declarations |
| `npm run check` before/after, full suites/new suites | NOT RUN/not added, owner's explicit fast-execution policy |
| Actual narration/listening, audio synchronization and autoplay | NOT RUN |
| Browser matrix, pointer/touch/stylus, physical devices, screen reader, visual review | NOT RUN |
| Angular production/SSR build and React integration | NOT RUN |
| Performance, memory, FPS, drift, real CDN/network/offline-device audit | NOT RUN |
| Production approval, publishing, deployment, paid calls, educational-content generation, cloud upload | NOT RUN |

The smoke uses jsdom, not a real browser, and makes no hit-testing or audio claim. The final consumer
contains the tarball's actual bundled JS and closed declarations; it does not import workspace packages.
No golden fixture was changed. No educational or visual score was filled.

Transient setup findings were corrected: initial bundling followed TS aliases (now resolves built package
exports); an offline esbuild install lacked registry metadata (the already installed/locked version is
declared directly); the first manifest smoke used a forbidden `./lesson.ves` path (corrected to existing
root-relative policy); clean-consumer setup was corrected to initialize its own package before installing.
The temporary Node smoke script needed explicit Node global declarations for the repository-wide lint;
that was corrected and the final lint/audit passed.
Final reported outcomes refer to the corrected candidate. Nothing was committed or deployed.
