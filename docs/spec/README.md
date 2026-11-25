# Vession — implementation specification and agent handbook

**Status:** build specification, not an implemented repository. **Target:** a reusable, lightweight, interactive teaching format and a local AI caretaker. **Specification revision:** 1.0 (2026-11-25). All numeric budgets below are proposed acceptance targets, not measured results.

## 1. What to build

Vession is a timed, programmable lesson rather than a recorded movie. An author supplies a school chapter (e.g., NCERT Mathematics), the local creation system generates a validated Vession script, a codec produces compact binary lesson data, and the student device renders the experience with its installed decoder/player. Typical divisions are at most 15 minutes of automatic playback. The whiteboard starts pure white, defaults to pure black text/drawings, supports limited colour accents and custom colours, and has responsive diagrams, equations, text, freehand strokes, images, narration, simulations, 3D primitives and questions below the board. Content can change, accumulate, be erased or switch to a fresh scene. Optional prerecorded/AI voice assets are separate; on-device TTS is optional. There is no production generative AI, no arbitrary executable code in lesson data, and no requirement to use the network while an already cached lesson plays.

The local **Vession Caretaker** learns operationally from chapter input, human review, tests and approved repository knowledge; it improves scripts and reusable capabilities under human approval. It does not fine-tune itself or modify production unattended. The runtime is published independently and integrated into the existing Angular production application (Scholo or another host). Publishing the runtime and publishing lesson content are separate actions.

## 2. Read/build order

| File | Purpose | Completion gate |
|---|---|---|
| 01-architecture-repo.md | Monorepo, boundaries, commands and contracts | Buildable skeleton, independent runtime |
| 02-wire-protocol.md | Normative binary format, timing, opcodes, styles and versioning | Golden fixtures and safe round trip |
| 03-authoring-codec.md | Script schema, validator, optimizer, encoder, compression | Script-to-binary compilation |
| 04-rendering-layout.md | Scene graph, SVG, text, math, responsiveness, effects and 3D | Deterministic responsive rendering |
| 05-player-interactivity.md | Clock, seek, audio, simulations, branching, questions, accessibility | Working end-to-end player |
| 06-angular-distribution.md | Angular host, package release, CDN, security and caching | Clean consumer app smoke test |
| 07-caretaker-ai.md | Local agent, feedback, memory, prompting, approval and authoring workflow | Repeatable chapter-to-review cycle |
| 08-quality-testing.md | Tests, VQI, budgets, regression, quality evaluation | Evidence-based quality report |
| 09-reference-lessons.md | Circles and rational/irrational numbers examples | Two complete teaching fixtures |
| 10-build-roadmap.md | Ordered tasks for a small coding agent | All staged gates completed |
| 99-final-verification.md | Final checklist, release blocker and sign-off | Complete independent audit |

## 3. Quick start for the coding agent

1. Create a new Git repository, not a folder inside the current production app. Read this README and documents 01–03 fully first. Copy the invariant rules into root `AGENTS.md` and retain this entire specification as `docs/spec/`.
2. Implement in the order given in document 10. Do not attempt every feature in a single change. Each task should compile, test and commit independently. Prefer TypeScript, a strict compiler, a workspace lockfile, standard web APIs and small well-maintained libraries. Verify selected dependency versions, licences and compatibility against the installed Node/Angular environment before locking them; this specification does not prescribe a current package version number.
3. For each task, identify input/output, change only the relevant packages, run the named checks, save evidence, and write an entry in `docs/decisions/` for significant changes. If a specification needs an amendment, stop that part, record the proposal, obtain owner approval and update all dependent docs/fixtures. Do not silently change opcode assignments or format semantics.
4. Finish the checklist in 99. It is not acceptable to mark an unimplemented feature as working or to invent test results. Features can be staged during development, but a full-system claim requires all required gates.

## 4. Expected commands (implement these in the repository)

```sh
npm ci
npm run build
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run bench
npm run demo
npm run caretaker -- doctor
npm run caretaker -- create --chapter ./local/chapters/circles --lesson circles-a
npm run caretaker -- review --lesson circles-a
npm run caretaker -- improve --feedback feedback-001
npm run caretaker -- release-plan
npm run audit
npm run pack:runtime
```

The local caretaker CLI is a development tool. `create` produces a draft; `review` runs preview/evaluation; `improve` proposes a patch and reruns checks; `release-plan` builds candidate release artifacts but never publishes by default. The exact model provider is selectable; a human/manual adapter must work without an AI key. Commands must produce nonzero exit status for failure, clear diagnostics and machine-readable output where applicable. See document 07.

## 5. Key decisions and boundaries

- Human-readable authoring JSON; compact versioned binary wire format; 100 ms delta ticks and smooth client interpolation. SHA-256 is an identifier/integrity check, never a substitute for reversible lesson bytes.
- One reusable runtime; a pure TypeScript API and Web Component adapter so the existing Angular application does not depend on local editor/AI packages. SVG + responsive HTML first; Canvas/WebGL optional implementation paths for appropriate workloads. Never stretch circles into ellipses due to device size.
- Brotli via HTTP content encoding for normal delivery; optional explicit compressed offline envelope with a bounded decoder. No bespoke Huffman compressor. Compare against compressed JSON using real fixtures and keep the binary format only if it is justified; any future wire format change requires versioning.
- 100 KB = 100,000 transmitted bytes, an initial target for a typical 15-minute core lesson, excluding separately counted recorded audio, heavy images and cold runtime downloads. No universal maximum exists without enforced limits. Budgets and absolute safety caps are defined separately in 02/08.
- No arbitrary JS/HTML/CSS execution, unrestricted expression evaluation, remote model calls or model keys in the student runtime. Support pre-authored adaptive branches and deterministic local simulations. AI generation and semantic review occur in development.
- Baseline learning is automatic playback; student-triggered simulations/checkpoints may pause explicitly, and questions are available below the board. Optional voice may be recorded, locally synthesized, or absent; visual instruction and captions always remain usable.
- The name, file extension `.ves`, repository structure, thresholds, data schema and package names are design proposals, not externally registered standards. Verify name/licence availability before public publication. Example topic divisions are teaching examples, not a claim of official textbook subdivision. Use appropriately licensed chapter sources and original explanations/diagrams; do not assume textbook content is freely redistributable.

## 6. How a student or author uses the finished system

Author: add chapter objectives and source references locally, run `caretaker create`, inspect the rendered draft in the demo, record timestamped feedback, run `caretaker improve`, review its changes, run full checks, approve release, compile/publish the approved `.ves` and assets. For an engine feature change, publish the tested runtime package version separately. Student: the Angular app loads the runtime once, requests the lesson manifest and lesson bytes, verifies and decodes them, then plays, seeks, interacts, answers questions, or resumes from stored progress; no AI service is required. For upgrades, the host pins the runtime version, runs compatibility tests, and deploys its own app when approved.

**Definition of done:** all required functionality is implemented, two reference lessons run end-to-end, quality gates are evidenced, and the production artifact contains only the allowed runtime packages and assets. See 99-final-verification.md.
