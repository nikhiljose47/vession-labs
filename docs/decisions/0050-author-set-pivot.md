# 0050 — Author-set pivot (extended keys 14 and 15) and render-compatibility decision

- Status: accepted (written retroactively from shipped code, H-C review of F-4 and F-5)
- Date: 2026-12-02
- Scope: `ExtendedStyle.PIVOT_X` (14), `ExtendedStyle.PIVOT_Y` (15), capability `rig1`, validator pair rule, `pivotOverride` in the renderer, authoring `style.extended.pivotX/pivotY`.
- Wire impact: **additive.** No opcode, section or style-flag change; no golden changed.
- Number: 0050 was chosen because 0048 is taken twice on main; renumber at integration if 0049 or 0050 is claimed first.

## Decision

1. **Keys 14 and 15** carry an integer pivot point in the object's *parent* coordinates, range -32768..32768, defaulting to absent. They follow the extended-style rules: replaced as a group by `PATCH_STYLE` (a patch whose `extended` omits them removes the pivot).
2. **Both or neither.** One alone is `SEMANTIC_INVALID`, enforced in the protocol validator (`checkStyle`), so authoring, patches and hand-built lessons are all covered.
3. **Capability `rig1`**, appended to `CAPABILITIES`, derived from use. A player without it refuses the lesson (`UNSUPPORTED_CAPABILITY`) instead of silently turning objects about the wrong point.
4. **Semantics.** `pivotOverride(style)` replaces every type's own pivot (`rotationPivot`, a circle's centre, a group's centre) for rotation and scale, in one place used by drawing, motion, anchors and picking (`pivotOf`). Specifically: shapes route through `paint()`; groups through `motionRotation`/`motionTransform`; **text and numeric labels now follow it too** (H7.1 F-4: they bypassed `paint()` and turned about their own origin); anchors read the displayed point through `pivotOf`, so a line end anchored to a hinged rect follows it. The pivot is a fixed point in the parent space and does not move with the object's own translation (the translation is applied after the turn). A clip shape's pivot applies to its window (ADR 0044 amendment).
5. **Not provided:** joint chains, link lengths, inverse kinematics, per-frame pivot animation.

## Render-compatibility decision (version and capability)

R01 and R02/R03 changed rendering for objects in *old* lessons without any wire change. They are bug fixes to the one renderer, not new features, so they carry **no new capability and no version bump**; the wire is byte-identical.

| Change | Old lesson affected only if it... | Effect |
|---|---|---|
| Group opacity is isolated (`opacity` on the group element) | animates or styles a **group's** opacity | the fade now shows (before: ignored). A child's own alpha still multiplies once |
| Group highlight | highlights a **group** | descendants without their own highlight are outlined (before: nothing) |
| FOCUS ancestor/descendant rule | focuses a **grouped** object or a group | the group's members and ancestors are no longer dimmed, and a dimmed group's children are not dimmed twice. A flat scene dims exactly as before (tested) |
| Hidden object's highlight overlay | hides a highlighted object | the overlay hides with it |
| `clipShape`, `pivotX/Y` | uses the keys | new; gated by `vector3` and `rig1`. Lessons without them compile to identical bytes and need neither capability |

A lesson that does none of these renders and encodes as before. The one visible difference for a lesson that does is intentional correction; a lesson author who relied on a group's opacity being ignored must remove the opacity. Pixel appearance of these R01 changes is not re-verified here.

## Consequences

- The pivot rules are now written down. Old players refuse new lessons cleanly; old lessons are unaffected.
- Reviewed and still open: touch, stylus and screen readers; non-Chromium browsers.
