# ADR 0019 — E02: provider adapter, schema-guided generation and bounded repair

**Status:** accepted (implementation); verification deferred to Phase F. **No real model has been
run.** Every model reply seen so far came from a stub, so "one actual AI-generated draft" (spec 99
section D) is **NOT RUN** until the owner supplies access.

## Decisions

1. **A provider turns a prompt into text and nothing else.** `Provider.generate(prompt)` returns a
   string. It is given no file, network or tool capability by us, and everything it returns is
   untrusted data. `review` and `proposePatch` from spec 07 are declared as optional for E04/E05;
   no provider implements them.
2. **Two adapters, no vendor SDK.** `CommandProvider` runs a local tool configured in
   `local/caretaker.json` (git-ignored; template in `tools/caretaker/caretaker.example.json`),
   writing the prompt to its stdin and reading stdout. This covers a coding agent such as Codex CLI
   and any remote model reached "through a local tool" (spec 07 section 1) without adding a
   dependency or storing a key in this repository. `FileProvider` replays a saved reply: the manual
   round trip (`create --response FILE`) and the deterministic stand-in used here.
3. **What a tool can touch.** Spawned with `shell: false` (arguments are never re-parsed), a timeout
   (default 120 s, 5–900), a 4 MB output cap, stderr discarded, and an environment containing only
   basic system variables plus names listed in `passEnv`. Values are never logged. On Windows this
   means `.cmd` shims do not run; point `command` at the real executable. Config is strict:
   unknown keys, shell-style fields, or lower-case env names are errors, and `doctor` validates it
   without running anything.
4. **Sending requires an explicit flag.** `create` never contacts a provider unless `--provider` is
   given on that run, which is the owner's authorisation for the brief and reference text to leave
   the machine (spec 07 section 1: "never share … without authorisation"). The report records
   what was offered. With no flag, or with `--response`, nothing is sent.
5. **Replies are parsed, not trusted.** One JSON object, bare or in a `json` fence, parsed by the
   authoring package's strict parser (duplicate and prototype keys, size and depth rejected), then
   validated against the contract in prompt `create-v2` (eight required keys, bounded lists). The
   proposed `lessonSource` must then compile through the normal compiler. Nothing in a reply is
   executed or followed.
6. **Intent checks the compiler cannot make.** The draft must keep the brief's `lessonId` and
   `locale`, keep every supplied `sourceRefs` entry, and stay within `maxDurationTicks`. A question
   count different from the brief is a warning in the report, not an error.
7. **Bounded repair, graceful failure.** On a rejected reply the exact problems (JSON paths and
   messages, never the model's text as instructions) go back in prompt `repair-v1`, at most 3
   rounds, so at most 4 provider calls (spec 07 section 2). A provider fault is not retried by
   re-prompting. On failure the run reports BLOCKED with the last problems, keeps every raw reply
   under `attempts/`, and **writes nothing outside `reports/<runId>/`**: the starter and any
   approved lesson are untouched. A successful draft is saved as `draft/<id>.model.json` and
   `.model.ves` beside the starter, never over it.
8. **Prompts versioned.** `create-v1` became `create-v2` (adds the exact output contract and the
   repair-compatible keys); `repair-v1` is new. Untrusted text in both is fenced and any closing
   delimiter inside it is escaped.

## Verified by hand (stub replies and a stub tool)

- A valid reply is accepted on the first call (1,264 canonical bytes).
- A renamed `lessonId`, an invalid `kind`, and prose with an injected instruction are each rejected
  four times and reported with the exact problem, then stop (BLOCKED, no draft written).
- The command provider returns a draft; a variable not in `passEnv` did not reach the tool; a
  required one that was not listed made the tool fail; an unreachable tool and a 5-second timeout
  both report cleanly; an invalid config and a missing config send nothing.

## Not verified, deferred to Phase F (NOT RUN)

No automated tests. A real model or agent; whether real replies satisfy the contract at all; the
repair loop actually converging with a real model; output from a tool that prints non-JSON before
the object; large or hostile replies beyond the size cap; process cleanup on timeout under Windows
process trees; `FileProvider` with several replies; and prompt-injection resistance of a real agent
(the prompt asks for it; only the parser's refusal to act on text is established).
