# ADR 0134: Workshop V1 — one employee surface, one review authority, one build path

Status: accepted (owner, 2026-12-13). Experimental.

## Decision
- `/workshop` (Console, `apps/console/workshop.{html,js,mjs}`) replaces the employee pages `/intelligence` (hub) and `/intelligence/improve`
  (dashboard). Old links redirect with their context (`?cat=` becomes the component). `/intelligence/studio` stays as owner/developer advanced tools.
- IntelService review is the only approval authority for new contributions. `POST /api/intel/workshop/project` (owner or publisher) turns an
  APPROVED record into an approved version of a Create profile through `projectApproved` (`lessons/catalog/cf035-profiles.mjs`). The version
  carries `source {key, revision, digest, tenant}`; the same source and digest returns the existing version (idempotent). The projection mints
  no approval and refuses records whose values have no implemented consumer ("Approved reference / integration needed").
- Create's `profile-review` no longer approves (`approved` is refused; reject or reopen still work). Approvals made before V1 stay valid.
- Pinning into a film stays an explicit Create action (`profile-pin`); old pins and the legacy dashboard pins (`improvement-pins.json`,
  read-only in the Library) are not migrated or rewritten.
- Adjust accepts only parameters marked `implemented` in `knowledge/profile-routing.json`. Previews use the existing CF04 clip job
  (`apps/console/workshop-preview.mjs`), on an in-memory copy with a throw-away profile store; an adjustment cannot be submitted or approved
  without its attached preview manifest, and a preview made with other values is refused.
- Roles come from the server (verified identity, or the local roster in development mode). Self-review is refused in the route and in the store.

## Wire, version, capability
No change to `.ves`, opcodes, schema, goldens or the capability registry. New local files: `previews/<id>/`, `workshop-projections.jsonl` in the
intelligence store; a `source` field on projected profile versions.

## Limits and NOT RUN
Local test identities are not authentication; Firebase sign-in is NOT DEPLOYED. Add/Replace stores a quarantined reference asset; no uploaded
asset becomes selectable in Create (integration needed). The proof used a test store with a mechanical approval. Physical devices, screen readers
and human visual review: NOT RUN.
