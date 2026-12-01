# Vession Quality Analyzer (VQA)

A local, deterministic Caretaker tool that analyzes one lesson source and reports four heuristic scores,
capability gaps, per-scene facts and copyable prompt feedback. It calls no AI and no network, never edits a
lesson, and is not part of any shipped package. Code: `tools/caretaker/src/vqa.ts`.

```powershell
npm run build
npm run caretaker -- analyze --lesson <id> [--brief local/chapters/<id>/brief.md] [--reference <id|file>] [--compare reports/<run>/vqa-report.json]
```

`--source FILE` replaces `--lesson`. Inputs must be inside the repository. Output goes to `reports/<runId>/`:
`vqa-report.json` (machine) and `vqa-report.md` (human); both come from the same data. In the console, the
**Analyze lesson** toolbar button runs it on the selected lesson.

## What it reuses
The real strict parser, schema, protocol validator and compiler (round-trip included), the OFI review in
`ofi-check.ts`, and the capability registry (`knowledge/capabilities.json` plus `knowledge/interaction-capabilities.json`).
The registry version is a hash of those two files, so comparisons are reproducible.

## Scores (rubric `vqa-rubric-1`)
Capability compatibility 25%, educational richness 30%, immersive experience 30%, technical efficiency 15%.
Each criterion is graded 0-5, `UNKNOWN` or `N/A`. A dimension score uses only scored criteria; **coverage** is
scored weight over applicable weight (UNKNOWN counts as applicable). Coverage below 70% is labelled provisional.
Overall is null if any dimension is null, and is not renormalised. Scores are rubric heuristics, not measured
learning outcomes, and are separate from VQI.

## Gate
BLOCKED: compile errors, unknown operation, an INTERACT mode the registry does not mark IMPLEMENTED, or an OFI
error. Otherwise NEEDS REVIEW. READY FOR HUMAN APPROVAL is unreachable from this tool, because the rendered and
human layers are always reported `not-run`. A high score never overrides a blocker.

## What it cannot prove
Rendering, factual accuracy, teaching quality, interaction behaviour on a device, audio, label overlap. Without a
`--brief`, concept coverage and capability relevance are UNKNOWN. With one, matching is keyword overlap only and
is capped at "partial"; duration is the one requirement checked numerically. Compressed bytes are the measured gzip
size of the compiled `.ves`; assets and audio are excluded, and absent values are reported as unknown, never zero.

## Using the feedback
The prompt addendum is a proposal. Copy it into the next brief yourself; nothing edits prompts or the knowledge
store. Save a reusable rule only through the existing `knowledge --approve` flow. Findings carry a root-cause
class (A prompt, B authoring, C asset, D unsupported capability, E pipeline, F unknown) and an owner. System gaps are
listed separately, because a prompt change cannot fix them.
