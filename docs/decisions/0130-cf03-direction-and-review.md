# 0130 - CF03 direction engine, soundtrack and review server (experimental)

Status: accepted for experimental use, 2026-12-12. No wire, opcode, palette or golden change; no new renderer, clock or schema.

**What.** Build scripts under `lessons/catalog/` produce a 66 s two-environment story on the ADR 0128 production layer:
`cf03-film.mjs` (compose, one mixed audio asset sliced per scene), `cf03-soundtrack.mjs` (CC0 beds and contact cues, peak-aligned to
authored events), `cf03-direct.mjs` (pure direction edits and the manual external-AI check), `cf03-server.mjs` (127.0.0.1 review page,
native-player preview, JSON API), `cf03-export.mjs` (two profile ranges joined by FFmpeg).

**Direction edits** are functions of one direction file: hold at a still moment (later cuts and action-linked cues shift by the hold),
sound level, reframe. A project keeps up to 50 undo states in `local/cf03/project/`. The clip is baked; no edit changes what the
character does.

**Manual external AI.** Two copy/paste stages (A scenes, B shots). Replies are untrusted: size-capped, JSON only, links/script text and
script-changing fields refused, ids, actions, framings, asset availability, scope, revision and exact shot tiling checked; applied
atomically as a new revision. No AI is called by the code. Sample replies are deterministic fixtures and labelled as such.

**Limits.** The picture profile is per export, so room and garden are exported as two ranges. The native preview uses one profile.
Footsteps, voice and a real external reply are not done. Sounds were not listened to by a person.
