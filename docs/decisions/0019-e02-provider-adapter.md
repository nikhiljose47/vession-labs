# ADR 0019 — E02: provider adapter, schema-guided generation and bounded repair

**Status:** accepted (implementation); verification deferred to Phase F. **No real model has been run.** Every reply so far came from a stub, so one actual AI-generated draft is NOT RUN until the owner supplies access.

## Decision

1. **A provider turns a prompt into text and nothing else.** `Provider.generate(prompt)` returns a string. We grant it no file, network or tool capability. Everything it returns is untrusted data. `review` and `proposePatch` are optional and implemented by no provider.
2. **Two adapters, no vendor SDK.** `CommandProvider` runs a local tool configured in git-ignored `local/caretaker.json`, writing the prompt to stdin and reading stdout. `FileProvider` replays a saved reply (`create --response FILE`).
3. **What a tool can touch.** Spawned with `shell: false`, a timeout (default 120 s, range 5–900), a 4 MB output cap, stderr discarded, and an environment holding only basic system variables plus names listed in `passEnv`. Values are never logged. Config is strict: unknown keys, shell-style fields or lower-case env names are errors. On Windows, `command` must be a real executable, not a `.cmd` shim.
4. **Sending requires an explicit flag.** `create` contacts a provider only when `--provider` is given on that run. With no flag, or with `--response`, nothing is sent.
5. **Replies are parsed, not trusted.** One JSON object, bare or in a `json` fence, goes through the strict parser (duplicate and prototype keys, size and depth rejected), then the `create-v2` contract (eight required keys, bounded lists). The proposed `lessonSource` must compile through the normal compiler. Nothing in a reply is executed or followed.
6. **Intent checks.** The draft must keep the brief's `lessonId` and `locale`, keep every supplied `sourceRefs` entry, and stay within `maxDurationTicks`. A question-count mismatch is a warning, not an error.
7. **Bounded repair.** Rejected replies return the exact problems (JSON paths and messages, never model text as instructions) in `repair-v1`, at most 3 rounds, so at most 4 provider calls. A provider fault is not retried by re-prompting. On failure the run reports BLOCKED, keeps raw replies under `attempts/`, and writes nothing outside `reports/<runId>/`. A successful draft is saved as `draft/<id>.model.json` and `.model.ves` beside the starter, never over it.
8. **Prompts are versioned.** `create-v2` and `repair-v1`. Untrusted text in both is fenced and any closing delimiter inside it is escaped.

## Consequences

- Verified only with stub replies and a stub tool.
- NOT RUN (Phase F): a real model or agent, whether real replies satisfy the contract, repair convergence with a real model, large or hostile replies beyond the size cap, process cleanup on timeout under Windows, and prompt-injection resistance of a real agent.
