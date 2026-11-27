# Interactive templates (v0.6)

Nine single-scene lessons in the existing `schemaVersion: 1` format using only implemented `INTERACT` modes and question kinds
(see [`docs/interaction/`](../../../docs/interaction/interactive-patterns.md)); the tenth pattern, explore a variable, reuses the shipped
simulation fixtures. Copy one, replace the content, keep the structure. Cues have `audio: null`, so the audio pipeline works on them.

**All nine pass `vession validate` (2026-11-27), but none has been rendered or tried with a pointer, touch or keyboard (NOT RUN).**
After editing run `npm run vession -- validate lessons/templates/interactive/<name>.json`, then watch it in `npm run demo` and use mouse, touch and keyboard.

Checks to keep when editing: the interacted object is added before its `INTERACT`; `prompt`, `success` and `retry` present, `retry` differs from
`prompt`; interaction ids unique across the lesson; `bounds` only for drag-move and `snap` and `target` only for drag-drop; narration still
teaches the idea if the student skips; a blocking interaction is never the only teaching; every `QUESTION_SHOW` has a matching question.
