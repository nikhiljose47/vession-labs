# 0053 — Colour and fill-colour tween (ANIMATE properties 6 and 7)

- Status: accepted (initial slice). Date: 2026-12-02.
- Wire impact: additive. `AnimProperty.COLOR = 6`, `FILL_COLOR = 7`, capability `tween2` derived from use. No opcode or golden changed.

**What.** `ANIMATE` and `ANIMATE_REPEAT` accept a palette index (0-7) or `[r,g,b]` (0-255). Both ends are converted to RGB and interpolated linearly, rounded at sampling, so a seek is exact (verified in Chromium: `#0057B8` to `#C62828`, midpoint `#634070`). Property 6 changes stroke/text colour, 7 the fill. An explicit `PATCH_STYLE` of the property cancels the tween.

**Limits.** A shape with no fill takes the target fill at once (it cannot fade in from nothing; use opacity). No gradient tween. RGB interpolation, not perceptual.

**NOT RUN.** Touch and device checks; the full-gamut visual check.
