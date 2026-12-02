# 0058 — Clipping a group through a window (capability clip2)

- Status: accepted (initial slice). Date: 2026-12-02. Amends 0044 (which refused to clip a group).
- Wire impact: **none on the format.** Extended style key 13 is unchanged; capability `clip2` is new and derived from use (a clip shape set on a group by `ADD` or `PATCH_STYLE`). Lessons that do not clip a group are byte-identical and do not declare it.

**What.** The validator no longer refuses a clip shape on a group, and the renderer wraps the whole group in the clip window, outside its own motion transform, so a diagram of many parts can be shown through one rectangle, circle or polygon. Other rules from 0044 hold: the shape must exist, be a circle, rect, ellipse, path or polygon, share the group's parent, and not be itself clipped. Verified in Chromium: a three-circle group shown through a rectangle, with the outer circles cut at the edges.

**Why a capability.** A `vector3` player would have accepted the lesson and silently drawn the group unclipped (the 0044 text said the style "would be dead"); `clip2` makes it refuse instead.

**Test changed.** `hc-clip-pivot-compat.test.ts` asserted the old refusal; it now asserts acceptance.

**Limits.** Same as 0044: no soft edge or luminance mask; the window moves through its own geometry or motion, not the group's. Pointer behaviour follows the browser and is not tested in jsdom.

**NOT RUN.** Pointer hit-testing through the window; touch and device checks.
