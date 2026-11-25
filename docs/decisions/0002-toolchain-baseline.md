# ADR 0002 — Toolchain baseline

- **Status:** accepted
- **Date:** 2026-11-25

## Context

`docs/spec/01-architecture-repo.md` requires npm workspaces with one lockfile, strict
TypeScript with ESM output and declarations, and a single test runner for units plus a
browser runner for E2E later. It explicitly declines to pin versions, requiring that the
minimum Node and browser support be set in an ADR after testing rather than hardcoded
from an unverified assumption.

## Decision

- **Node 22 LTS** as the development minimum, verified on 22.23.1. No Node API is used
  in `packages/protocol` or `packages/codec`; both target standard web APIs so they run
  unchanged in a browser.
- **npm workspaces**, one root `package-lock.json`, packages under the private scope
  `@vession/*`. The scope is unregistered; public name rights are unverified, per the
  specification's warning.
- **TypeScript 5.6** with `strict`, `noImplicitAny`, `noUncheckedIndexedAccess`,
  `composite` project references, ESM (`"type": "module"`) and emitted declarations.
- **`lib: ["ES2022", "DOM"]`.** `TextEncoder`/`TextDecoder` are standard web APIs used
  by the canonical CBOR codec. Including DOM rather than `@types/node` keeps the browser
  packages free of Node typings, which is what the dependency boundary requires.
- **vitest 2.1** as the single unit/integration runner. Playwright or an equivalent
  browser runner will be chosen in a later ADR when Phase B needs E2E.
- **ESLint 9 flat config** with `typescript-eslint`, plus a separate boundary audit
  script, because lint rules alone cannot see the workspace graph.

## Alternatives considered

- **A general CBOR library.** The specification permits a tested small library if it can
  enforce the deterministic profile. The surveyed libraries accept floats, tags and
  non-canonical map ordering on decode, and enforcing canonical re-encode equality on top
  of one costs more code than the restricted subset itself. A purpose-built strict subset
  (integers, strings, byte strings, arrays, maps, booleans, null) is implemented in
  `packages/protocol/src/cbor.ts` and tested against the RFC 8949 reference vectors.
  Revisit if the subset grows.
- **pnpm or yarn workspaces.** No benefit that outweighs matching the specification's
  default and the host application's existing npm toolchain.

## Consequences

Versions here are a floor, not a ceiling, and are revisited when a package needs a newer
feature. The browser-support matrix is still unset; it belongs in a Phase B ADR once a
renderer exists to test against.
