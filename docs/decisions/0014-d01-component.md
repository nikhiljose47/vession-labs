# ADR 0014 — Distribution entry points and Web Component

## Decision

- The player exports explicit registration from `/element` and automatic browser registration from `/register`. Importing either on a server is safe.
- The class is created inside registration against the supplied browser realm. Duplicate registration returns the existing constructor. The register entry is a package side effect so bundlers retain it.
- The component uses Shadow DOM, typed configure/load methods and seconds-based seek. It accepts decoded, validated lesson IR. Host loading and manifest verification are in ADR 0015.
- Disconnect disposes runtime resources and keeps the lesson for a fresh reconnect. Explicit destroy discards the retained lesson.
- Generation checks prevent stale asynchronous loads from mounting after replacement, disconnect or destruction.
- Player code loads dynamically from the element entry. Narration is imported on voice selection and model parsing on asset demand. The package ships ESM and declarations, with optional adapter subpaths. Existing runtime-only dependency boundaries are preserved.

## Consequences

- Typecheck, boundary audit, server-side imports, package dry-run and a browser mount were checked.
- NOT RUN: clean tarball install, framework integration, full lifecycle and browser regression, and release license review. No distribution release is claimed.
