# Connected worlds: readiness assessment and backlog

Companion to `docs/vession-quality-upgrade-report.md`. This is an **assessment and a backlog**, not an
implementation. No engine code, opcode or wire format was changed for it. Every status below is
labelled with how it was learned:

- **READ** = read from the repository's registry, authoring reference or source in this session.
- **NOT RUN** = not executed in a real browser or on a device in this session.
- **PROPOSED** = from the quality-upgrade specification (`07-CONNECTED-WORLDS.md`), not built.

Nothing here may be marked complete without code and real-player evidence. The scoring panel
(`apps/console/scoring.mjs`) never credits a capability from this list as "working" on the strength of
this document; it reads the registry and shows anything not marked IMPLEMENTED as an engine limit.

## 1. The audit's foundation defects against the current tree

The supplied 2 December audit named two foundation defects. The repository has moved since.

| Audit claim | What the tree says now | Evidence | Status |
|---|---|---|---|
| Time-driven x/y/size geometry is dropped by the real player | `packages/player/src/player.ts` `geometryOf` now reads `sampled.geom`, commented "carries derived simulation output (R01)". The registry records the defect as fixed and cites `packages/player/test/r01-evaluation-order.test.ts` (mounted player, jsdom). | READ. Test not re-run here; real-browser playback NOT RUN. | Reported fixed; not independently verified |
| Group opacity ignored; HIGHLIGHT on a group not drawn; FOCUS dims group children | The player's render plan file named in the audit (`packages/player/src/plan.ts`) no longer exists at that path, so the audit's line references do not apply. Not re-investigated. | READ (absence only). | **Unknown. Reproduce before relying on groups for opacity or highlight.** |
| No author-set hinge | Registry `authoredPivot` (capability `rig1`) is IMPLEMENTED: `style.extended.pivotX/pivotY`, unit and mounted-player tests, one real-Chromium run recorded by its authors. | READ. | Implemented per registry |
| No arbitrary clip | Registry `clipShape` IMPLEMENTED (ADR 0044) with real-Chromium runs recorded. | READ. | Implemented per registry |
| Anchors do not follow animated or path-followed objects | The authoring reference (section 8b) still lists this as a known limit seen in a render. | READ. | **Open limit.** The scoring panel now reports it as an engine limit when a lesson uses both. |

Consequence for scoring: motion and connected-behaviour families are scored as "used in the file, effect
not yet proven" until a person or a real-player probe supplies evidence. They are never shown as verified
from the registry alone.

## 2. Readiness against the specification's workstream

| Item (spec section) | Current engine, per registry/reference | Gap | Readiness |
|---|---|---|---|
| Reusable object templates with named parts, pivots, anchors (2) | Groups to 16 deep, `REPARENT`, `ANCHOR`, authored pivot, assemblies and vector catalog (`lessons/catalog/`). | No versioned template format with named parts and view variants; no cache-by-hash reference scheme. | PARTIAL |
| Scene graph / rigging, cycles rejected (3) | Parent transforms through groups; anchors solved in shared parent coordinates; `rig1` pivot. | No generalized hinge/slider constraints or joint chains. Two-link arm exists as a closed-form template lesson (`immersive-05`), not a constraint solver. | PARTIAL |
| Behaviour and simulation (4) | `projectile1`, `spring1`, `pendulum1`, `braking1`, `bounce1`, `circuit1`; bounded expression language (`expr2`) with scene-time reads; seeded bounded particles (`EMIT`). | No distance-derived wheel rotation as a first-class behaviour (can be authored with an expression, unverified in a browser). No fixed-step integrator or collisions. Particles are decoration only, by the registry's own rule. | PARTIAL |
| World and camera (5) | `CAMERA`/`RESET_CAMERA` pan and zoom 1x to 8x; pinch zoom implemented (touch NOT RUN). | **No camera follow, no rotation, no zoom out.** No separate world/screen-space layers. | MISSING |
| Authoring and wire format (6) | One schema, one compiler, one clock; opcode additions need an ADR. | Whitelisted `bind property to behaviour` operations are not authorable beyond existing simulation templates. | PARTIAL, by design |
| Reference scenarios (7) | Two-link arm and heart exist as lessons; "showcase compiled; expert review NOT RUN" for the heart. | Two cars with dust and camera tracking is not buildable end to end without camera follow. | NOT BUILT |

## 3. Prioritised backlog (PROPOSED, in this order)

Each item needs its own ADR where it touches the wire format, and a real-player check before the capability
registry may call it IMPLEMENTED. None is started.

1. **Re-verify the foundation in a real browser.** Reproduce time-driven x/y/size/radius through the mounted
   player (play, pause, seek, restart), then groups: opacity, highlight, focus. Effort: small. Unblocks every
   "orbit / cycle / wave" claim and lets the scoring panel record real-player evidence.
2. **Anchors follow animated and path-followed objects.** The documented limit that most affects connected
   lessons. Generalize the anchor solve over evaluated transforms; do not special-case a lesson.
3. **Camera follow.** Target id, offset, smoothing and bounds; reconstruct after seek and pause; respect
   reduced motion; invert pointer input through the camera transform. Reuse `CAMERA`; an opcode only if the
   existing one cannot carry it.
4. **A real-player evidence hook for the quality panel.** A bounded probe that records the actual rendered
   frame and object boxes at stated ticks, so readability and motion criteria can be verified rather than
   estimated. Reuse the existing Caretaker `review` capture; do not add a second renderer.
5. **Template format with named parts, local frames and provenance.** Convert and simplify offline from
   supported SVG; reference by id, version and hash; account for cold-cache bytes.
6. **Distance-derived rotation behaviour** (angle = start + signed distance / radius) as a bounded, typed
   operator, so wheels cannot drift out of sync with speed.
7. **Bounded hinge and slider constraints**, only if items 2 and 6 prove the existing mechanisms cannot
   express them.

Not recommended without evidence: a general physics engine, collisions, per-frame geometry on the wire,
untrusted expressions, or any claim of scientific accuracy for particle effects.

## 4. How the scores treat these capabilities

- Capabilities are used by the Capability utilization score only when the lesson's objectives make the
  family relevant (or a person says so, with a reason). A lesson is never asked to use 3D, particles or
  connected simulation to score well.
- A request for something the registry marks DEFERRED or UNSUPPORTED appears in the **engine-limits** list,
  not as a failure of the lesson or of the prompt.
- Engine fixes change what the registry says; they do not change a score by themselves. A score changes
  only when a lesson changes or a person or a real-player probe supplies evidence.
