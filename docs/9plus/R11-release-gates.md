# R11 — Release gate harness

This is the scoring and gate harness called out as H7.2 in
[`HIGH-MODEL-HANDOFF.md`](HIGH-MODEL-HANDOFF.md). It implements the rubric in
[spec 08 §4](../spec/08-quality-testing.md) as three bounded tools. Everything
is deterministic and local. **Scores are set by a reviewer, never by this
script and never by a model.** A dimension without evidence or evaluator is
`NOT VERIFIED` and fails the gate; this is not a soft fail.

## The pieces

| Tool | Purpose | Reads | Writes |
|---|---|---|---|
| [`tools/quality/release-gate.mjs`](../../tools/quality/release-gate.mjs) | Read a filled rubric, validate it, compute VQI, check gates, emit reports. | `rubric.json` | `<outDir>/report.json`, `<outDir>/report.md` |
| [`tools/quality/capability-evidence.mjs`](../../tools/quality/capability-evidence.mjs) | Inventory which tests and fixtures reference each declared capability. | code + `packages/**/*.test.ts` + fixtures | `knowledge/capability-evidence.json` |
| [`tools/quality/benchmark-runner.mjs`](../../tools/quality/benchmark-runner.mjs) | Collect payload sizes and cold-run desktop playback, seek and heap measurements on real lessons. | `.ves` lessons | `<outDir>/benchmark.json` |

## The rubric input

A person fills a JSON file; the script refuses anything missing. Every row is
one of the seven spec-08 dimensions and carries:

- `score` — integer 0..5 **or** `null` for NOT VERIFIED
- `evidence` — one or more paths or URLs the reviewer relied on
- `evaluators` — one or more names (role suffix in parentheses)
- `evaluatorKind` — `human-educator`, `human-engineer`, `automated-test`, or `ai-suggestion`
  - `ai-suggestion` may NOT carry a score; the harness rejects that at load time.
- `notes` — free-text rationale, `""` when NOT VERIFIED

Blockers are a top-level array of identifiers (feedback ids, incident tags).
A non-zero count fails the gate.

Get a blank template:

```powershell
node tools/quality/release-gate.mjs --template > reports/<runId>/rubric.json
```

## The gates (spec 08 §4 §5)

A run passes only when ALL of these are true:

- every row is verified (non-null score + at least one evidence + at least one evaluator)
- `VQI = Σ(weight * score / 5) ≥ 80`
- every row's score ≥ 3
- `accuracy` row's score ≥ 4
- `blockers = []`

An NOT VERIFIED row makes the whole VQI `null`. An unknown measurement is
never silently zero; the gate fails outright.

## Running it

```powershell
node tools/quality/release-gate.mjs reports/<runId>/rubric.json --out reports/<runId>
```

The exit code is 0 for PASS, 1 for FAIL, 2 for an input error. The `report.md`
is terse enough to paste into a PR; `report.json` holds the full structured
record (dimensions, verdict, gates, git commit, timestamp).

## Capability evidence

The inventory maps every protocol capability to the test files and fixtures
that reference it. Status is `referenced` or `unreferenced`; a reference does
not prove a test ran, passed or exercised that capability. The
summary is checked in alongside `knowledge/capabilities.json`; drift fails
`npm run evidence:check`.

Current unreferenced capabilities: see `knowledge/capability-evidence.json`.
Reviewers must interpret this inventory alongside actual test results.

## What this harness never does

- It never fills a score.
- It never approves a release.
- It never generates evidence; it only lists what already exists.
- It never pushes, tags, publishes or merges anything.
- It never runs long-running real-browser benches in CI by default; `benchmark-runner.mjs`
  is invoked explicitly on a release candidate.

Approval, publication, and release still belong to the owner, as spec 08 §5
and AGENTS.md require.

## npm scripts

- `npm run evidence:check` — fail if `knowledge/capability-evidence.json` is stale.
- `npm run test:release-gate` - release-gate, evidence-inventory and benchmark-runner unit tests.
- Both run as part of `npm run check`.
