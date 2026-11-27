# ADR 0029 - Independent playback client export (v0.9)

Status: local implementation candidate; no release approval or publishing.

Implement v0.9 as one thin distribution task over D01-D04. Preserve `pack:runtime`, Content Factory
and audio exports. `npm run pack:client` produces a portable `@vession/client` 0.9.0 ESM package,
self-contained declarations and lazy native narration/model chunks. Internal packages remain 0.1.0;
wire remains 1.0. No opcodes, styles, palette, sections, schemas, compiled ordering or goldens change.

`createPlayer` owns the existing VessionPlayer and LessonLoader, not another controller, renderer or
clock. Runtime wraps the existing strict decoder and bounded offline decompressor; player gains no
codec dependency or widened boundary. New load/destroy aborts old lesson and asset requests. Existing
adapters verify assets; authorization and optional caching remain host-owned.

Historical codec tarballs include encode/decode exports. The strict client has only createPlayer,
CLIENT_VERSION and CLIENT_PROTOCOL runtime exports. Its packager inspects retained module contributions
and generated syntax, refusing tooling/third-party inputs, unresolved externals and encoder/compiler
declarations. No source maps/source trees are exported. esbuild 0.21.5 was already locked; it is now
a direct devDependency and is not shipped. This inspection goes beyond tree-shaking assumptions.

Imperative methods and native controls share mute/voice state. Subscriptions observe transport and
existing throttled progress without polling or a second timer. Restart resets transient interaction
bookkeeping and stops narration before redraw. Completion/skip events observe the existing callback.
No OFI mode or capability status changes; the hand-maintained registry therefore remains unchanged.

Canonical and `.vespack` formats only; HTTP content encoding remains fetch-owned, native Brotli support
feature-detected. Manifest data retains root-relative/HTTPS URL rules; manifest request URLs may be
relative to document/host base. No provider storage, Angular dependency, paid call or deployment.
No third-party runtime modules are retained. No owner license grant is invented: private package
metadata is UNLICENSED because this repository declares no Vession redistribution license.

The owner's plan explicitly requests targeted verification and no new/full test suites, overriding
the usual full `npm run check` for this task. Baseline typecheck/audit passed. Actual final checks
and sizes are in the root `VESSION_V0.9_IMPLEMENTATION_REPORT.md`. Temporary portability smoke checks
are ignored under `local/`; no suite was added. Browser/device, pointer, screen reader, real audio/sync,
Angular production/SSR, full suites and device performance remain NOT RUN for this candidate (v0.11/F).
No score or approval is assigned.
