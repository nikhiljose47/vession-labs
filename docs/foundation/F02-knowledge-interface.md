# F02 — Private knowledge contract (interface v1, draft)

Code: `tools/build/src/foundation/knowledge.ts`. Development-only; never part of the `.ves` wire, the JSON authoring schema or any shipped package.

- **Envelope:** `recordId`, `revision` (integer, approved revisions are never edited), `revisionId()` (SHA-256 of content fields, excludes review state, reviewers and private notes), `schemaVersion` (only `1` accepted), `kind`, `name`, `aliases`, `tags`, `domain`, `language`, `provenanceRefs`, `sourceEvidence?`, `reviewState`, `authorId`, `reviewerIds`, `createdAt`, `factStatus` (`physical-fact` | `illustrative` | `unknown`), `capabilities`, `relations`, `parts` (`partId` + `role`, e.g. `graspSurface`, `axle`, `support`, `collisionProxy`), `params` (value + unit from a fixed list), `body`, `extensions?` (flat scalars, max 16), `privateNotes?`.
- **Kinds:** object, material, action, interaction, environment, physics, teaching, correction. `KIND_REQUIRED_BODY` / `completeness()` list the domain content each needs before approval (advisory at draft time).
- **Relations** reference an exact `targetId@targetRevision`. `REL_RULES` declares direction (source kind → target kind) and max outgoing count per type. `partOf` must be acyclic; other links may cycle and `related()` is bounded (default 64 nodes).
- **Capabilities** must be a registry id (`@vession/protocol` `CAPABILITIES`) or one of `PRIVATE_FUTURE_CAPABILITIES`. `mapToRuntime()` splits them into `supported` (exists in the registry) and `unsupported` (private-only). Registry presence is not evidence a lesson was exercised or reviewed.
- **Rejected:** unknown schema version, bad units, unknown capabilities, missing or wrongly-directed references, containment cycles, strings with script/URL/`eval` text, unbounded arrays.
- **Public projection** (`publicProjection`) is an allowlist: no relations, provenance, evidence, extensions, author/reviewer IDs or notes.

## Examples (`fixtureRecords()`)
| Record | Shows | Runtime |
|---|---|---|
| `pythagoras-diagram` | flat 2D object, no physics/3D | maps to `core2d, math`; checked against the `basic2d` profile in `foundation proof` |
| `gear-a`, `gear-mesh` | rigid assembly | registry capabilities (`assemblies`, `linkage3d`) |
| `robot-arm` | articulated object, parts with roles | `rig1`, `pose3d` in registry; not exercised |
| `human-cube-turn` | human manipulation | **unsupported**: `human-rig-actions` is private-only |
| `cloth-drape` | deformable | **unsupported**: `deformable` is private-only |

## Limits / NOT RUN
No PostgreSQL or ML needed. Bicycle and Rubik-cube fixtures are not written; no ADR or unit tests yet (owed at end of batch). Compiler mapping is a capability-level check, not a record-to-lesson generator.

## KAI corrections (2026-12-06)
- **Completeness:** drafts and submissions may be incomplete. `completeness()` is enforced by the store when a revision is **approved** and again when **published** (`incomplete` error). An object needs `body.summary` and one part; an action needs `action.actorRole`; physics needs `solverId`, `assumptions`, `validity`; interaction needs `causalEffect`.
- **Digest binding:** at approval the store writes `digests[recordId@revision] = revisionId(record)` in the same atomic file replace (tmp + rename) as the state change; a failed save undoes both. Publication, snapshots and every store load re-check it. A different draft for a bound key is `digest-conflict`; edited approved content makes the store refuse to open (`digest-conflict`). A pre-F02 file with no digests is bound once on first load, which can only attest content from that moment.
- **Canonical form (`CANONICAL_VERSION` 1, `canonicalContent()`):** the record minus `reviewState`, `reviewerIds`, `privateNotes`; object keys sorted by UTF-16 code unit at every depth; **array order preserved** (significant); `undefined` members dropped; NaN, +/-Infinity, bigint, function, symbol throw (never silently `null`); `-0` becomes `0`; compact JSON in UTF-8; digest is lowercase hex SHA-256. `authorId`, `createdAt`, `revision`, `sourceEvidence` and `representations` are content. A new canonical version means a new digest, so it needs an ADR.
- **Definitions vs instances:** `scope` is `definition` (default) or `instance`. Definitions compose with `hasComponent` (parent to child, max 64, acyclic), so one component may sit in many assemblies (`bicycle` and `tricycle` both use `bike-wheel@1`). `partOf` is single-parent containment **between instances only**. `instanceOf` links one instance to its definition.
- **Action metadata (`action`, kind `action` only):** `actorRole` (required), `targetRole`, `durationRange {min,max,unit s|ms}` (finite, 0 <= min <= max), `anchorRoles`, `contactRoles` (up to 16 plain ids) and `motionRefs` (up to 16 ids, never URLs). It describes intent only; no playback exists.
- **Extensions:** keys must be namespaced `ns.name` and may become effective only if listed in `EXTENSION_REGISTRY` (empty today) with the right type. `effectiveExtensions()` is the only reader generation or compilation may use; everything else is inert.
- **Unsafe-text regex** is supplementary. Typed fields, bounds, id patterns, registries and the allowlisted projection are the actual controls.
- **Not owned here:** asset formats (F07) and units/frame conventions (F05). The unit list is a validation allowlist only.
