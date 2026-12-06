# 0076 — Scoped AI generation adapters (AM11)

Status: accepted (experimental, development tooling). Date: 2026-12-06. Decisions from KAI, 2026-12-06.

## What changed
- `tools/build/src/foundation/generation.ts`: deterministic scoped prompt builder, strict response validator (strict JSON, executable scan, real compiler, route profile), provider-neutral `GenProvider`, an OpenAI-compatible Chat Completions adapter and a Responses API adapter (`store:false`, no tools, no redirects, token cap, truncation rejected), a labelled mock, a usage ledger with daily and monthly INR ceilings (repairs counted), concurrency and hourly limits, hash-only private lineage.
- Server policy file `ai-policy.json` (in the Intelligence data directory) is the only source of endpoint, models, limits and ceilings. Models are operator-supplied candidates in three tiers (economical, complex, advanced); no model is hardcoded and nothing escalates automatically. `GET /generate/models` (owner only) checks availability explicitly.
- `Rights.providers` allowlist and `Query.provider`: external-provider use needs approved rights AND the provider named in the record's allowlist. Default deny; copy-paste uses the id `manual-copy`.
- Service routes `POST /generate`, `/generate/import`, `/generate/run`; Console Intelligence panel gained reply check and provider controls.

## Not changed
No wire, opcode, schema, registry or playback change. No provider is called during playback or unrelated capability selection. Credentials stay in the server environment.

## Limits / NOT RUN
No live provider call was made; cost and latency are unmeasured. Model availability is unverified for any account. Live generation stays disabled until the owner supplies credentials and a spending limit; first live evaluation must use synthetic or nonconfidential knowledge. Existing records without `providers` are no longer retrieved for external transfer until their rights are updated. Browser pointer/visual check of the Console panel NOT RUN. Full regression deferred to AM13.
