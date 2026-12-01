# ADR 0039 — True 3D: one camera, orbit, section, exploded view and projected anchors

**Status:** local candidate. Not approved for production. Extends
[ADR 0034](0034-r2-02-shaded-projected-solids.md) (shaded projected solids, the perspective camera and the
face ids) and [ADR 0035](0035-r2-03-interaction-state-and-face-picking.md) (the learner's transient pose),
and supersedes one paragraph of ADR 0034, named in section 5 below.

**This ADR changes no wire format.** No opcode, geometry slot, style flag, palette entry, section layout,
capability name or golden fixture changes. The authoring schema, the validator and the compiler are
untouched, and no lesson in the repository renders differently (none uses the perspective camera option;
see "Verification"). Everything here is renderer behaviour reached through data the renderer already
receives.

## Context

Task 2 of `docs/HIGH-MODEL-TASKS.md`. `primitive3d` drew a wireframe with grey faces and `ROTATE_SOLID`
turned it. Five things were missing: free orbit about two axes that survives a seek and a resize, a
slice or section view, an exploded view, labels and teaching cues that stay attached to a rotating solid,
and near-plane clipping. ADR 0034 had also left the projection spread across two files, each with its own
copy of the rotation arithmetic, and ADR 0034's own "not done" list names anchors on a projected vertex as
a gap.

## Decision

### 1. One camera, in one module

`packages/runtime/src/render/camera3d.ts` is now the only place a three-dimensional point is turned,
projected or clipped. `solids.ts` and `primitive3d.ts` both use it, so a molecule orbits by exactly the
arithmetic a cube orbits by. There is no second renderer, no second clock and no parallel interaction
system; the basis, the angle units and the light are ADR 0034's, unchanged.

### 2. No WebGL. The 2D vector renderer stays, and says what it is not

**Decided: depth-tested surfaces do NOT justify WebGL, not even as an optional dependency.**

The argument for it is real — a z-buffer would depth-test arbitrary interpenetrating geometry, which a
painter's sort cannot. The arguments against it decided this one:

- **It is a second renderer.** `AGENTS.md` says one opcode, one controller, one clock, and the spirit of
  that rule is one drawing path. An optional WebGL path means two implementations of every solid, two
  sets of defects and two things to verify, and the fallback is the one that gets tested last.
- **There is nothing on the wire for it to draw.** The format carries a primitive type, dimensions, an
  orientation and an options integer. It carries no mesh, no normal map, no texture and no material.
  A GPU would be handed the same six convex primitives this module builds analytically, and for a convex
  solid the painter's sort by face depth is **exact**, not an approximation.
- **It would cost accessibility.** Every solid today is SVG: real elements with `data-solid-face` ids
  that `PICK_FACE` hit-tests, an `aria-label` that describes the pose in words, and a highlight overlay
  built by cloning the element spec. A canvas has one node and none of that.
- **The honest fallback is not honest.** A WebGL path that depth-tests and a 2D path that depth-sorts
  produce different pictures of the same lesson on different machines. A lesson is teaching material; the
  picture a class sees should not depend on a GPU driver.

What that costs, stated plainly and repeated in the capability registry: there is **no general depth
test**. Two solids that interpenetrate are not resolved, one solid never occludes another, and the
painter's order is exact only for the single convex body each primitive draws. A lesson that needs two
objects to cut through each other cannot be authored, and that gap is recorded rather than approximated.

### 3. The view vector: orbit, section and explode, without a wire change

A pose reaches the renderer in the object's `orientation` array. Entries 0 and 1 have always been yaw and
pitch. ADR 0039 reads three further **optional** entries:

| Entry | Meaning |
|---|---|
| 2 | section axis: 0 none, 1 x, 2 y, 3 z; 4..6 the same axis keeping the far side instead |
| 3 | where the plane sits, in thousandths of the solid's half-extent, −1000..1000 |
| 4 | explode amount, in thousandths of the half-extent, 0..1000 |

A missing entry is zero, which is the view the renderer has always drawn, so a two-entry array — the only
kind the lesson format can produce — renders to the same picture it did before, byte for byte in the
emitted element tree. A test asserts exactly that.

This is deliberately **not** an authoring feature. `ANIMATE` property 5 still writes a pair, the validator
has not grown a field, and **a lesson cannot request a section or an explode today**. The extra entries
are a *host-supplied view*: the player already hands the renderer a learner's orbit override outside the
semantic seek snapshot (`orientationOverrides` in `render/plan.ts`), and this is the same channel carrying
more of the same kind of thing — transient view state, never lesson state. Giving an author a way to ask
for a section needs a wire slot, a validator rule, a capability gate and a version decision, which is its
own ADR; the renderer being ready first is the point of doing it this way round, not an oversight.

### 4. Orbit, seek and resize

Orbit about two axes is yaw and pitch, and it is already free: the student drags, `ROTATE_SOLID` reads the
drag, and the player keeps the result in a map that is **not** part of the seek snapshot, so a seek
restores the authored pose and a resize keeps the learner's. ADR 0039 does not add a second mechanism for
this; it makes the renderer's half of the contract hold:

- **Deterministic.** Projection is a pure function of the view vector, the object's own points and the box
  it is drawn into. No clock, no random source, no DOM. The same view vector always gives the same picture.
- **Similar under a resize.** Only the centre and the scale depend on the box, so a resize scales the
  picture about the new centre and changes nothing else. Tested: the same pose in a 300 px box and a 600
  px box puts every anchor at exactly twice the offset from the centre.
- **Transient.** Student movement is a visual offset. It never mutates lesson state or lesson bytes, and
  only the authored persist flag holds it, as ADR 0035 decided. Nothing here changes that.

### 5. Near-plane clipping (supersedes ADR 0034 section 5's guard)

ADR 0034 rejected the whole pose if any vertex came within a fifth of the camera distance, and fell back
to parallel projection. ADR 0039 clips instead: a solid that reaches through the near plane is **cut** by
it, and the rest is drawn in perspective. Edges are clipped as segments and faces as convex loops
(Sutherland–Hodgman), in one place each, so nothing else in the renderer knows about it.

The near plane sits **halfway between the solid's centre and the camera**, not a fifth of the way from the
camera. That is what makes clipping safe to draw rather than something to bail out of: the projection
magnifies by `D/(D − z')`, so a point on the near plane is magnified by exactly 2, and a clipped solid can
never be more than twice the size of its parallel image. It stays inside the box it was given instead of
spilling across the board. ADR 0034's fifth would have allowed a fivefold magnification, which is why it
rejected the pose outright.

The old fallback remains for the one case clipping cannot rescue — every vertex beyond the plane, where
there is no image at all. For a solid centred on its own origin that cannot happen, because the body
straddles `z' = 0`; it is a guard against a degenerate camera, not a path a lesson reaches.

The `aria-label` says "Part of it is cut away by the near plane of the camera" when clipping actually
happened, so the change is not hidden from a screen reader.

### 6. Section

A section plane is axis-aligned in the solid's **own** coordinates, so it does not swim as the solid
turns: cutting a cube across x and then orbiting shows the same cut from every side, which is what a
teacher means by "cut it in half and look inside".

Each face is clipped to the kept half-space; the points where the plane crossed the faces, ordered about
their centroid in the plane's own two axes, are the cross-section polygon. For a convex solid that
reconstruction is **exact**, and the cut is returned as an extra face with the id `cut`. It is drawn in
the darkest step of the shade ramp with 45° hatching clipped analytically to its own outline — the
drawing convention that tells a student where the solid was cut — and carries `data-solid-face="cut"`.

A sectioned solid cannot use the closed-body shortcuts: you are looking at the inside of faces through
the cut, so every face is drawn, depth-sorted far to near and outlined, a face seen from behind is shaded
from its normal turned toward the viewer, and there are no dashed hidden edges, because there is no
single body whose edges could be hidden. The `aria-label` says so.

**Flat-faced solids only** (cube, cuboid, square pyramid), for ADR 0034's reason about curved solids: the
section of a cylinder or a sphere is a conic, and reconstructing one from rim samples would be an
approximation presented as exact geometry. A curved solid ignores a section request and draws whole.
A wireframe molecule has no surface to cut and ignores it too.

### 7. Exploded view

Each face slides along its own outward normal by the explode amount, keeping its shape, size and
orientation: only its position changes, which is what an exploded diagram means. A molecule explodes
radially instead — every atom moves out along its own direction from the centre, so no angle at the
centre changes and the bonds stretch with the atoms they join. Section and explode compose: the cut face
is one of the faces that moves.

This reuses the idea the `assembly` primitive (shape 8) already has on the wire for a part hierarchy; it
does not touch that primitive or add a second mechanism for it.

### 8. Projected anchors

Every 3D primitive now publishes where its named parts are on the board, as
`data-anchors3d="id:x,y,visible|…"` on the drawn element, and through
`projected3dAnchors(geom, orientation)` for a caller that holds the geometry rather than the DOM.

- The id is the object's own **topological** name — a box corner is `x+y-z+`, a face is `face:z+`, an
  atom is `atom3` — the same ids `PICK_FACE` and `data-solid-face` already use. A cue bound to a corner
  stays on that corner through any turn.
- `visible` says whether that part faces the viewer, so a cue can be hidden rather than drawn over the
  back of the solid. A corner counts as visible while any face meeting it faces the viewer.
- Section and explode move the anchors with the parts they belong to, because they are computed from the
  same faces the renderer draws. A label on a face the cut removed disappears with it rather than hanging
  in the air.
- Bounded at 64 anchors, nearest first, so a 256-atom molecule cannot grow the attribute without limit.

**What this is not.** It is the data a label needs, published where a consumer can read it. It is not yet
wired into `layout/anchors.ts`, so **a lesson still cannot anchor a text object to a cube's corner**;
anchors are solved on geometry before any projection, which is the same gap ADR 0034 recorded, and closing
it means a wire-level anchor target and an ADR. Until then: label beside the solid. The registry says this
in those words.

## Not done, and not advertised

- **No authoring path for section or explode.** The renderer does them; no lesson can ask for them. The
  registry marks both DEFERRED for that reason.
- **No anchor target on the wire**, so no authored label follows a vertex (section 8).
- **No section or perspective for curved solids**, and no section for a wireframe.
- **No general depth test**: no interpenetrating geometry, no solid occluding another (section 2).
- **No new interaction mode.** Orbit is still `ROTATE_SOLID` and the player's own controls; nothing here
  adds a gesture, and there is no pointer behaviour in this change to verify.

## Verification

`npm run check` **NOT RUN as evidence for this change**: four other sessions were editing this shared
checkout at the same time, so a repository-wide result would not be attributable. What was run:

| Check | Result |
|---|---|
| `tsc -p packages/runtime/tsconfig.json --noEmit` | **PASS** |
| `vitest run packages/runtime packages/player packages/protocol` | **PASS** — 30 files, 397 tests, 0 failures |
| New `packages/runtime/test/camera3d.test.ts` | **PASS** — 25 tests |
| Existing `packages/runtime/test/solids.test.ts` | **PASS** — 10 tests, unchanged |

The new tests cover the view vector and its defaults, anchor positions against an independently written
projection, visibility flipping as a face turns away, the same anchors from the element and from the API,
determinism from one view vector, similarity under a resize, the exact square cross-section of a halved
cube and which side survives, an off-centre cut, the cut face's id and hatching, anchors dropped with the
part the cut removed, exploded faces keeping their shape and moving by exactly the amount asked, a
molecule opening radially, near-plane clipping and its magnification cap, and the anchor attribute's
round trip and its cap.

**Compatibility evidence.** No lesson in `lessons/` uses the optional seventh geometry slot, so no lesson
has a perspective camera and the near-plane change in section 5 alters nothing that ships. Under parallel
projection the clipper is the identity and the projection arithmetic is ADR 0034's unchanged, which a test
asserts by rendering a padded five-entry view vector of zeros and comparing the whole element tree with the
two-entry one.

**Browser smoke**, `npm run build` then the demo server on `localhost:4173`, mouse and keyboard, no console
errors. The pages were served from the freshly built `packages/*/dist`, so the code under test is this
change; the lesson fixtures are the repository's own.

| Evidence | Result |
|---|---|
| `?lesson=motion`, cube: every part published as `data-anchors3d` | **PASS** — 8 corners and 6 face centres, e.g. `x+y+z+:223.17,137.84,1` |
| Real pointer drag on the cube (`ROTATE_SOLID`) moves the anchors with it | **PASS** — every anchor moved; `face:z+` went 1 to 0 and `face:z-` 0 to 1 as the cube turned away |
| Resize, 670x593 board to 926x444 | **PASS** — the learner's pose survived and the published anchors were byte-identical, because a solid's points are in the lesson's own logical coordinates and only the viewport transform changes |
| Seek back ten seconds | **PASS** — the authored pose returned exactly (`face:z+:180.14,198.19,1`), the learner's transient turn discarded, as ADR 0035 requires |
| `?lesson=geometry`, molecule: four atoms and a centre published | **PASS** |
| Molecule orbited by keyboard from yaw 35 to 55 degrees | **PASS** — `atom1` moved to 195.74, 84.42, which is the projection of (70, 50, 0) at that pose to within the two decimals the attribute carries |

The molecule lesson is a throwaway under git-ignored `local/lessons/adr0039-molecule-orbit-check.json`,
compiled to `local/geometry-explorers.ves`, not teaching material and not for review. **One thing did not
work and is not claimed:** a pointer drag on that molecule never reached the interaction controller — it
did not even take focus — so `ROTATE_SOLID` by pointer on a WIREFRAME object is unverified. The same drag
on a cube works. Nothing in this change touches the controller, hit-testing or the player, so this is
either a pre-existing limitation of pointer hit-testing on a wireframe or an artifact of the throwaway
lesson; it is recorded here for whoever owns the player, not fixed here.

**NOT RUN:** touch, stylus, physical devices, screen readers, any frame-cost or byte-cost measurement,
`npm run check`, `npm run audit`, and any check of section or exploded view in a browser — no host in this
repository supplies a view vector longer than two entries, so there is nothing to drive them with by hand.

## Changed files

`packages/runtime/src/render/camera3d.ts` (new), `packages/runtime/src/render/solids.ts`,
`packages/runtime/src/render/primitive3d.ts`, `packages/runtime/test/camera3d.test.ts` (new),
`knowledge/interaction-capabilities.json`, this ADR.

## Next dependency

A wire slot for a section or explode request, and an anchor target that names a projected part, are the
two things that turn this from renderer capability into something an author can use. Each needs its own
ADR, a validator rule, a capability gate and a version decision.
