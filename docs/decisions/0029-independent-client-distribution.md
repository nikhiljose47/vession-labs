# ADR 0029 - Independent playback client export (v0.9)

Status: local implementation candidate; no release approval or publishing.

`npm run pack:client` produces a portable `@vession/client` 0.9.0 ESM package. Wire remains 1.0. No opcodes,
styles, palette, sections, schemas, compiled ordering or goldens change.

`createPlayer` owns the existing VessionPlayer and LessonLoader; it adds no controller, renderer or clock. The
runtime wraps the existing strict decoder and bounded decompressor. A new load or destroy aborts old lesson and
asset requests. Asset verification is by existing adapters; authorization and caching remain host-owned.

The client exports only `createPlayer`, `CLIENT_VERSION` and `CLIENT_PROTOCOL` at runtime. The packager refuses
tooling or third-party inputs, unresolved externals and encoder or compiler declarations. No source maps or
source trees are exported.

Mute and voice state are shared between imperative methods and native controls. Subscriptions use the existing
throttled progress, not a second timer. No OFI mode or capability status changes; the registry is unchanged.

Only canonical and `.vespack` formats are supported. Private package metadata is UNLICENSED because the repository
declares no redistribution license; none is invented. No provider storage, Angular dependency, paid call or deployment.

Browser, device, pointer, screen-reader, real audio, Angular production and SSR, full suites and device performance
are NOT RUN for this candidate. Checks run are in the root `VESSION_V0.9_IMPLEMENTATION_REPORT.md`. No score or approval is assigned.
