# ADR 0002 — Toolchain baseline

- **Status:** accepted
- **Date:** 2026-11-25

## Context

`docs/spec/01-architecture-repo.md` requires npm workspaces, strict ESM TypeScript with declarations, and one unit runner. It leaves minimum Node and browser versions to a tested ADR.

## Decision

- **Node 22 LTS** minimum. `packages/protocol` and `packages/codec` use no Node APIs.
- **npm workspaces**, one root `package-lock.json`, private scope `@vession/*` (scope unregistered; name rights unverified).
- **TypeScript 5.6**: `strict`, `noImplicitAny`, `noUncheckedIndexedAccess`, `composite`, ESM, emitted declarations.
- **`lib: ["ES2022", "DOM"]`**, not `@types/node`, so browser packages carry no Node typings.
- **vitest 2.1** as the unit runner; a browser runner is chosen in a later ADR.
- **ESLint 9 flat config** with `typescript-eslint`, plus a separate boundary audit script.

## Alternatives considered

- **General CBOR library** rejected: it accepts floats, tags and non-canonical maps on decode. A strict subset (integers, strings, byte strings, arrays, maps, booleans, null) lives in `packages/protocol/src/cbor.ts`.
- **pnpm or yarn** offered no advantage.

## Consequences

Versions are a floor. The browser-support matrix belongs in a Phase B ADR.
