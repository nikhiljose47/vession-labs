# 0054 — Named layers (authoring only) and stroke line join

- Status: accepted (initial slice). Date: 2026-12-02.

**Named layers.** A lesson may declare `layers: { "front": 5 }`; `layer` on `ADD`, `SET_LAYER` and `REPARENT` then accepts a name. The compiler resolves it to the integer. **No wire, capability or golden change.** An undeclared name is a compile error (own-property lookup, so `toString` is refused).

**Line join.** New extended style key 16 `LINE_JOIN` (0 miter, 1 round, 2 bevel), rendered as `stroke-linejoin`. Absent means miter, so existing lessons are byte-identical. Declaring it requires capability `vector3`, because an older player would reject the unknown key.

**NOT RUN.** A bevel visual check; touch and device checks.
