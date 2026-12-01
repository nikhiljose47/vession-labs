# Exact output contract for the authoring agent

## Native mode (preferred)
If a "Vession authoring bundle" accompanies this prompt, native mode is mandatory: author `schemaVersion: 1` from the bundle's reference and examples, copy geometry from the embedded catalog entries instead of re-drawing it, and do not use the proposal envelope below.

Use the existing repository's real schema/version and naming convention. Deliver the complete source file (e.g. `lesson.json` only if that is the actual convention), required reusable assets/references, optional narration plan and questions in the native locations, and a concise authoring report. A course uses the existing manifest if one exists; otherwise provide a separate planning manifest, not a falsely native format. Do not modify approved lessons or embed third-party API keys. Encode/export only with actual tools and only when requested/available.

Authoring report fields: lesson ID, title, class/level, locale, learning objectives, estimated authored duration, scenes, interaction count and completion rules, requested vs implemented capabilities, schema/version and provenance, validator result (pass/fail/not run), compile result, playback status, visual payload bytes measured or unknown, asset/audio bytes separately, assumptions and scientific sources, adaptation gaps. Specify exact run/load path when known. Distinguish authored timeline from extra wall-clock interaction time.

## External proposal mode (when schema is unknown)
Use a JSON document as a semantic interchange proposal; it is NOT guaranteed compatible with the current player and must not be named as a native compiled lesson. Example envelope below is a **suggested external proposal convention**, not the actual protocol. If a supplied adapter specifies different fields use those instead. Write all intended scene objects, events, interactions and cues, not just empty examples. Include unique stable IDs, object relationships, timing and coordinate conventions. Express behavior declaratively with named safe operations, not executable code.

```json
{
  "format": "vession.external-source.proposal",
  "version": 1,
  "adapterStatus": "required_unverified",
  "metadata": {"id":"example","title":"Example","level":"introductory","locale":"en","durationTicks":600,"tickMs":100},
  "objectives": ["State the intended learning outcome"],
  "board": {"width":1000,"height":750,"background":"#FFFFFF"},
  "scenes": [{"id":"s1","startTick":0,"endTick":600,"objects":[],"events":[],"interactions":[],"narrationCues":[]}],
  "assets": [],
  "questions": [],
  "capabilityRequirements": [],
  "knownLimitations": ["Not validated by native Vession codec"]
}
```

Suggested proposal event semantics: `tick`, `op`, `targetId`, `params`, optional `durationTicks`, easing; same-tick operations ordered by list order. Objects have `id`, `kind`, geometry, style overrides and optional anchor/group relationships. Interactions name target IDs, permitted gesture, constraints, success condition, feedback, completion/skip and clock policy. A native adapter must map these to real supported behavior. Do not claim these names are native. Store no raw executable code. Use bounded declarative math and allowlisted operations only; never evaluate arbitrary user-generated source in player. Preserve metadata and list unsupported fields in the adapter report.

Static review in proposal mode: JSON syntax, unique IDs, references to existing scene objects, nonnegative integral ticks, ordered timeline within duration, finite coordinates, readable text, meaningful success criteria and correct questions. If tools unavailable, mark review as manual/not run accordingly. Supply `lesson.proposal.json` and authoring report, not a fake `.ves` binary.

## Narration plan
Use actual cue schema if known. Otherwise include a separate proposed plan with scene ID, cue ID, start/end ticks, spoken text, locale and optional pronunciation notes. Do not fabricate generated audio or URLs. Align cue and visual durations; if speech is longer, adjust timing via existing workflow or report mismatch. Never auto-call paid TTS without authorization.

## Return order
1. Artifact links / exact editable source filename(s).
2. Compact lesson overview and interaction list.
3. Validation/adapter status and any missing capabilities. Do not paste a huge source into chat if a downloadable file can be provided.
