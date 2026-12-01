# Vession Next Quality: implementation report (2026-12-01)

Scope: `VESSION-NEXT-QUALITY.md`, tasks Q01-Q04. Nothing committed. Nothing deployed.

## What it does (plain words)
The Console now supports a loop: **author with any AI, review, give precise feedback, get a handoff note for a coding agent**. It works with no AI and no API key.

1. **Copy authoring prompt** (Console section 1). Builds one prompt from the installed capability registries, accepted teaching rules, the authoring contract and one example, plus your grade, objectives, chapter text, locale, duration and optional teacher feedback. Paste it into any AI chat; import the reply with the existing file picker or paste box.
2. **Give feedback** (section 3). Time and scene are taken from the paused player. Category (Teaching / Visual / Interaction / Technical), severity, optional object ID and screenshot reference. Saved locally, tied to the lesson's source hash.
3. **Four-score review.** Teaching, Visual, Interaction, Reliability, 0-5 each with reason and evidence. VQI = 5 x sum, only when a person scored all four. Shows compiled/gzip lesson bytes against the 100 KB target (flags, never rejects).
4. **Generate implementation notes** (section 4). Deterministic `VESSON-IMPROVEMENT-NOTES.md`, split into lesson-only changes, prompt/rule changes, reusable system changes, unverified observations. A system change is proposed only if reproduced or recurring. Preview, Copy, Download MD. It changes no source code.
5. **Optional AI** reuses the existing command provider (`local/caretaker.json`): Create-from-brief and **Improve lesson (proposal only)** can use it after an explicit confirmation. Status shows configured or not.

## Files changed
| File | Change |
|---|---|
| `apps/console/quality.mjs` (new) | prompt builder, feedback/review/resolution stores, VQI, notes exporter, redaction |
| `apps/console/server.mjs` | routes: authoring-prompt, feedback, feedback-resolve, review, reviews, improvement-notes, ai-status; `improve` job action |
| `apps/console/index.html`, `console.js` | prompt panel, sections 3 and 4, player Size and Feedback buttons |
| `apps/console/test/quality.test.mjs` (new) | 14 tests |
| `apps/console/README.md` | workflow section |
| `knowledge/approved-examples.json` (new) | human-editable list of approved examples (empty) |
| `tools/caretaker/src/generate.ts` | repair retries 3 -> 2 |

Data files (git-ignored): `local/feedback/feedback.jsonl` (existing), `reviews.jsonl`, `console-resolutions.jsonl`.

## Verification
- `npm run check`: PASS (648 passed, 1 skipped; boundary audit PASSED; CLI smoke PASSED). Baseline before changes also PASSED.
- Browser smoke (own instance, port 4185): prompt build, invalid feedback rejected, save, notes generation, payload display, invalid lesson source rejected (400 with message). PASS.
- Production exclusion: no change to shipped packages; audit PASSED.

## NOT RUN
- Live AI/provider calls (generate, improve with AI, vision frame review).
- Unconfigured-provider status path in browser; clipboard copy (blocked, download fallback fired); notes file download; touch/device checks.
- Chapter-style lesson demo; any human VQI scoring; lesson-quality before/after.

## Limitations and decisions
- No HTTP/OpenAI-compatible adapter: a provider already exists, so spec section 5 said reuse. Hence no Test connection, token usage or budget limit.
- Technical category is stored as `bug-security` for compatibility with the existing triage enum; the original label is kept in `reviewGroup`.
- `caretaker improve` finds sources only in `lessons/examples` and `local/lessons`; `samples/` lessons report BLOCKED.
- Notes name repository paths only if they exist, marked "relevance not inspected"; otherwise "unknown".
- The only example is a DRAFT template until a human adds an approved one.
- Educational correctness and release stay manual.
