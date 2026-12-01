# ADR 0027 — Vession Console: a thin local GUI over the existing CLIs

- **Status:** proposed (local development tool; nothing shipped changes)
- **Date:** 2026-11-26

## Context

After ADR 0026 a person still drives four commands from a terminal. Studio holds no model credential,
makes no outbound request and runs no external command (ADR 0020); adding the Caretaker to it would
break that.

## Decision

Add `apps/console`, which only **starts the existing commands** and shows their output.

1. **No new capability or logic.** Actions are `vession validate|compile` or `caretaker doctor|create|review`,
   with a fixed argument list, `process.execPath` and no shell. The browser supplies a validated lesson id
   or reference and a switch, never a command or path.
2. **Studio's posture:** loopback bind, `Host` allowlist, a per-run token on every API call, a fixed
   static-file allowlist, strict CSP, `textContent` only, writes only under `local/`.
3. **Human-only steps stay out:** no `apply`, `mark`, `knowledge`, `release-plan` or `approve`; nothing
   publishes. "Use the AI draft" copies into `local/lessons/` only on a click.
4. **`--provider` needs an explicit confirmation on each run** and the console refuses without it. It
   reads and stores no key.
5. **One command at a time**, 20-minute limit, capped output.
6. **Studio is unchanged.**

## Consequences

- `apps/console` imports no `packages/*` source. Its server imports the built `authoring` package only to
  convert proposal-format files ([ADR 0028](0028-proposal-dialect-import-adapter.md)).
- The console inherits the Caretaker's checks rather than duplicating them.
- NOT RUN: `create --provider` against a real AI tool, touch and screen-reader use, and concurrent sessions.

## Rejected

Extending Studio to spawn the Caretaker; a hosted or remote UI (the Caretaker must never be reachable
from outside the machine); `apply` or `approve` buttons.
