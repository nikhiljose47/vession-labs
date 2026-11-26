# ADR 0027 — Vession Console: a thin local GUI over the existing CLIs

- **Status:** proposed (local development tool; nothing shipped changes)
- **Date:** 2026-11-26

## Context

After ADR 0026 an outside AI can author a lesson, but a person still has to drive four commands
(`caretaker create`, `vession validate`, `vession compile`, `caretaker review`) from a terminal. The owner
asked for a very simple GUI above the whole system: input a file or a brief, get output, and run the
Caretaker AI.

Studio (`apps/studio`) already previews, edits and records feedback, but by design it holds no model
credential, makes no outbound request and runs no external command (ADR 0020). Adding "run the Caretaker"
to it would break those guarantees.

## Decision

Add a separate app, `apps/console`, that only **starts the existing commands** and shows their output.

1. **No new capability, no new logic.** Each action is `vession validate|compile` or
   `caretaker doctor|create|review`, started with a fixed argument list, `process.execPath` and no shell.
   The browser supplies a validated lesson id or reference and a switch, never a command or path.
2. **Same safety posture as Studio:** loopback bind, `Host` allowlist, a per-run token on every API call,
   a fixed static-file allowlist, a strict CSP, `textContent` only, writes only under `local/`.
3. **The human-only Caretaker steps stay out.** No `apply`, `mark`, `knowledge`, `release-plan` or
   `approve`; nothing publishes. "Use the AI draft" is a copy into `local/lessons/` the person clicks.
4. **`--provider` keeps its meaning.** It is the owner's say-so for that run (AGENTS.md), so the console
   requires an explicit confirmation each time and refuses without it. The console reads and stores no key.
5. **One command at a time**, 20-minute limit, capped output.
6. **Studio is unchanged.** Studio stays the place to edit, preview and record feedback.

## Consequences

- Package boundaries are untouched: `apps/console` imports no `packages/*` source. Its page loads the built
  `codec`/`player` browser packages exactly as Studio and the demo do, and its server imports the built
  `authoring` package (as Studio's server does) only to convert a proposal-format file on save
  ([ADR 0028](0028-proposal-dialect-import-adapter.md)). The boundary audit still passes.
- The console inherits the Caretaker's checks rather than duplicating them, so a reply that renames the
  lesson or changes the locale is refused with the Caretaker's own message.
- Pure input handling (`apps/console/lib.mjs`) is unit-tested (34 tests). The HTTP server and page were
  driven end to end in a real browser for validate, compile, play, brief, reply-check, tampered-reply
  refusal, review with screenshots, and the host/token/traversal refusals. Not run: `create --provider`
  against a real AI tool (it would send a brief out), touch/screen-reader use of the page, and a concurrent
  second browser session.
- A browser tab that stays open for a long review polls once per 700 ms; nothing else is scheduled.

## Rejected

- **Extending Studio** to spawn the Caretaker: weakens a deliberate guarantee.
- **A hosted or remote UI:** the Caretaker must never be reachable from outside the machine.
- **Exposing `apply`/`approve` buttons:** those are human decisions recorded by a person at the CLI.
