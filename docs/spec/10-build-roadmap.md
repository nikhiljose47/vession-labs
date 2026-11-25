# 10 — Implementation sequence for a small coding agent

Each numbered task is a separate bounded issue/commit. Do not skip prerequisite gates. Read referenced spec first, inspect existing repository before edits, and use current lockfile/toolchain. Do not implement features via placeholders, fake tests or invented results. For every task: state objective and files; implement minimal complete functionality; add tests; run relevant commands; report actual outcomes, assumptions and open issues; commit only with owner permission. Keep prior tests passing. If a feature is too big, subdivide issue into smaller commits while preserving final requirement. The entire specification is the target; interim phases are not a claim of complete system.

## Phase A — foundations and codec

| Task | Input / action | Deliverable & gate |
|---|---|---|
| A01 | 01, README; initialize repo, workspaces, strict TS, test runner and docs | fresh `npm ci`, build, lint/typecheck; root commands documented |
| A02 | 02 sections 1–2, limits | protocol types, enums, capabilities, uvarint bounded reader/writer, tests |
| A03 | 02 sections 3–6 | typed schema, deterministic CBOR adapter, style flags, event schema and golden minimal fixture |
| A04 | 02 section 7 | semantic dry-run validator for IDs, scenes, graph, references, limits, branches, animations; fuzz tests |
| A05 | 03 | JSON schema, diagnostics, authoring mapping, string dictionary, deterministic IR; compile circle starter |
| A06 | 02/03 | binary encoder/decoder sections, exact byte fixtures, decode validation, inspect CLI; stable hash |
| A07 | 03 | optimizer exact safe rules, raw/gzip/Brotli adapters, offline envelope, manifest generation, streaming limits, stats |

Gate A: valid starter round trips; corrupted/oversized input rejected; compression benchmark compares JSON and binary; no rendering required yet. Resolve any inconsistency in spec via documented ADR before extending format.

## Phase B — core runtime and player

| Task | Input / action | Deliverable & gate |
|---|---|---|
| B01 | 04 scene reducer | ADD/SET/STYLE/VISIBLE/DELETE/CLEAR/layer/groups, pure state tests, no DOM |
| B02 | 04 layout | SVG circles/lines/paths/arcs/text, HTML regions, anchor solver, reflow and camera transforms |
| B03 | 04 motion | tracks/easing/reveal/morph/focus/highlight, deterministic fractional tick and screenshot tests |
| B04 | 05 time | clock, playback state machine, scene switch, pause/resume/rate, no drift accumulation |
| B05 | 05 seek | local snapshots, index, cancellation, seek equivalence, user overrides and state restore |
| B06 | 05 UI | player controls, captions, transcript, native accessible keyboard interaction, destroy lifecycle, demo |
| B07 | 04 assets/math | verified images, math typesetting with trust disabled, fonts, graph render and accessible fallback |
| B08 | 05 questions | all kinds, below board, feedback, checkpoints, branching and attempt history |

Gate B: circle starter renders and plays correctly on 5 device sizes; no audio/network requirement; all core animation and question flows work. Player and runtime import no authoring/AI packages.

## Phase C — immersive teaching

| Task | Input / action | Deliverable & gate |
|---|---|---|
| C01 | 02 AST + 05 | bounded AST evaluator, variables, bindings, atomic changes, validation and input controls |
| C02 | 05 circle and triangle | circle/chord and triangle templates; numerical tests and drag/keyboard alternatives |
| C03 | 05 graph and classification | graph controls, exact authored sorting, feedback, keyboard, no float rationality inference |
| C04 | 04/05 3D | primitive cube/sphere/cylinder/cone/molecule, model asset loader, orientation, fallback and disposal |
| C05 | 05 audio | recorded adapter, cue alignment, seek/rate/buffering, mute, local TTS capability/fallback, text-only mode |
| C06 | 04/05 accessibility | reduced motion, contrast, zoom, transcript, accessible interaction; audit and remediation |
| C07 | 09 | original full circle and number classification lessons plus additional feature fixtures; human educational review |

Gate C: L1 static, L2 animated, L3 voice, L4 math simulation, L5 3D, and L6 pre-authored AI-assisted adaptive teaching capabilities supported through same protocol. Live AI doubt answering is NOT a production feature; approved local explanation/branch and pre-generated variants serve this need. If user wants live AI later, separate product/security decision; do not add to this release.

## Phase D — production distribution

| Task | Input / action | Deliverable & gate |
|---|---|---|
| D01 | 06 | runtime-only exports, Web Component, declarations, lazy optional adapters and assets |
| D02 | 06 | manifest loader, hash/size validation, cache/evict, approved origin, HTTP transport tests |
| D03 | 06 | Angular wrapper, clean consumer installed tarball, route cleanup, SSR guard where required |
| D04 | 06 | release manifest, package version/compatibility tests, sample CDN instructions, rollback procedure |

Gate D: clean runtime release install; no model secrets or local files; offline/cache/transport works; host unchanged until approved integration. Do not deploy to production during build verification.

## Phase E — local Caretaker and Studio

| Task | Input / action | Deliverable & gate |
|---|---|---|
| E01 | 07 | local CLI/manual adapter, chapter intake, prompts, AGENTS.md, approved knowledge and run report format |
| E02 | 07 | model provider adapter configurable and safe; schema-guided generation/repair with bounded retries; fail graceful |
| E03 | 07 | Studio preview/editor, scene inspector, responsive review, timing scrubbing, byte stats, feedback creation |
| E04 | 07/08 | local automated screenshot/trace capture, objective review, VQI report and baseline comparison |
| E05 | 07 | feedback triage and improve workflow, lesson vs reusable patch, human approval and sanitized knowledge |
| E06 | 07/06 | release-plan, compatibility checks, explicit approval, no auto publish, version history |

Gate E: demonstrate one complete chapter cycle through model adapter and one manual path, timestamped feedback improves an actual lesson, reusable feedback improves system with regression evidence. No production AI dependency. If no model credential is available, implement adapter and test via stub, explicitly mark actual model run NOT RUN until owner provides access.

## Phase F — integration and independent audit

| Task | Input / action | Deliverable & gate |
|---|---|---|
| F01 | 08 | full unit/integration/E2E/fuzz test suite, actual environment and reports |
| F02 | 08/09 | real size, decode/seek/FPS/memory/audio benchmarks, compare alternatives and baseline |
| F03 | 08 | educator review of two lessons, VQI with evidence and holdout, resolve blockers |
| F04 | 06/99 | clean pack, clean Angular integration, old runtime/lesson compatibility and rollback |
| F05 | 99 | independent checklist every item PASS/FAIL/NOT RUN, link evidence, owner approval before release |

## Reusable task prompt for low-capability agent

```text
Implement ONLY task <ID> in docs/spec/10-build-roadmap.md.
Read README, AGENTS.md and the specified docs first. Inspect repo and tests.
Do not modify public protocol/format or prior goldens without approved ADR.
1. List files and exact acceptance criteria.
2. Implement the smallest complete solution.
3. Add positive, negative and edge tests for this task.
4. Run targeted tests, typecheck and relevant integration checks.
5. Report actual commands, outcomes, evidence, limitations and next prerequisite.
Never claim PASS for unrun tests. Do not add production AI, deploy, or access secrets.
If a spec conflict blocks you, describe it precisely and propose a resolution.
```

## Gate definitions

Every milestone has working code + automated tests + reproducible commands + documentation. The AI agent may propose improvements but cannot waive gates. A partial milestone may be merged for development with flags and explicitly declared gaps; production-ready full-system status requires document 99. Unknown dependencies, unsupported browser APIs and model credentials are risks, not excuses to fake completion. Use fallback adapters and document supported browser/device matrix. Prefer correct, clear, testable baseline over unnecessary optimization; measure compression/renderer alternatives before changing the core architecture.
