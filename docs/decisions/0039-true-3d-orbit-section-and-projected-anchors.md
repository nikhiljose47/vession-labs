# ADR 0039 — True 3D: one camera, orbit, section, exploded view and projected anchors

**Status:** local candidate. Not approved for production. Extends [ADR 0034](0034-r2-02-shaded-projected-solids.md) (shaded projected solids, the perspective camera and the face ids) and [ADR 0035](0035-r2-03-interaction-state-and-face-picking.md) (the learner's transient pose), and supersedes one paragraph of ADR 0034, named in section 5 below.

**This ADR changes no wire format.** No opcode, geometry slot, style flag, palette entry, section layout, capability name or golden fixture changes. The authoring schema, validator and compiler are untouched. Everything here is renderer behaviour reached through data the renderer already receives.

## Context

Missing were: orbit that survives a seek and a resize, a section view, an exploded view, labels attached to a rotating solid, and near-plane clipping. The projection was also duplicated across two files.

## Decision

### 1. One camera, in one module

`packages/runtime/src/render/camera3d.ts` is the only place a three-dimensional point is turned, projected or clipped. `solids.ts` and `primitive3d.ts` both use it, so a molecule orbits by the same arithmetic as a cube. There is no second renderer, clock or interaction system. The basis, angle units and light are ADR 0034's, unchanged.

### 2. No WebGL. The 2D vector renderer stays

> **Amended 2026-12-03 by [ADR 0065](0065-gpu-spatial-adapter.md):** for the `spatial3d` capability only, an optional Three.js GPU adapter is now permitted beside the vector renderer. This section still governs the legacy `primitive3d` / solids renderer, which stays 2D vector only.

**Decided: depth-tested surfaces do NOT justify WebGL, not even as an optional dependency.**

- **It would be a second renderer.** `AGENTS.md` asks for one drawing path. An optional WebGL path means two implementations of every solid, and its fallback is the path that gets tested last.
- **There is nothing on the wire for it to draw.** The format carries a primitive type, dimensions, an orientation and an options integer, with no mesh, normals, texture or material. For a convex solid, the painter's sort by face depth is **exact**.
- **It would cost accessibility.** Solids are SVG elements with `data-solid-face` ids that `PICK_FACE` hit-tests, an `aria-label` describing the pose, and an overlay built from the element spec. A canvas has none of that.
- **The fallback would not be honest.** Depth-tested and depth-sorted paths produce different pictures of the same lesson on different machines.

The cost is stated and recorded in the registry: there is **no general depth test**. Interpenetrating solids are not resolved, one solid never occludes another, and the painter's order is exact only for the single convex body each primitive draws. A lesson needing two objects to cut through each other cannot be authored.

### 3. The view vector: orbit, section and explode, without a wire change

A pose reaches the renderer in the object's `orientation` array. Entries 0 and 1 are yaw and pitch. The renderer also reads three further **optional** entries:

| Entry | Meaning |
|---|---|
| 2 | section axis: 0 none, 1 x, 2 y, 3 z; 4..6 the same axis, keeping the far side instead |
| 3 | where the plane sits, in thousandths of the solid's half-extent, −1000..1000 |
| 4 | explode amount, in thousandths of the half-extent, 0..1000 |

A missing entry is zero, which is the view the renderer has always drawn. A two-entry array, the only kind the lesson format can produce, renders byte-for-byte the same element tree as before.

This is deliberately **not** an authoring feature. `ANIMATE` property 5 still writes a pair and the validator has no field for these entries, so **a lesson cannot request a section or an explode today**. The entries are a host-supplied view, the same channel as the learner's orbit override (`orientationOverrides` in `render/plan.ts`), kept outside the seek snapshot. Giving authors a way to ask for a section needs a wire slot, a validator rule, a capability gate and a version decision, which is its own ADR.

### 4. Orbit, seek and resize

Orbit is yaw and pitch, and it is already free: the student drags, `ROTATE_SOLID` reads the drag, and the player keeps the result outside the seek snapshot. A seek restores the authored pose and a resize keeps the learner's. This ADR makes the renderer's half of that contract hold:

- **Deterministic.** Projection is a pure function of the view vector, the object's points and the box. No clock, random source or DOM.
- **Similar under a resize.** Only the centre and scale depend on the box, so a resize scales the picture about the new centre.
- **Transient.** Student movement is a visual offset. It never mutates lesson state or bytes, and only the authored persist flag holds it, as ADR 0035 decided.

### 5. Near-plane clipping (supersedes ADR 0034 section 5's guard)

ADR 0034 rejected a whole pose if any vertex came within a fifth of the camera distance. ADR 0039 clips instead. A solid that reaches through the near plane is **cut** by it, and the rest is drawn in perspective. Edges are clipped as segments and faces as convex loops (Sutherland–Hodgman), in one place each.

The near plane sits **halfway between the solid's centre and the camera**. The projection magnifies by `D/(D − z')`, so a point on the near plane is magnified by exactly 2: a clipped solid is never more than twice the size of its parallel image, and it stays inside its box.

The old fallback remains only for a degenerate case where every vertex lies beyond the plane. A solid centred on its own origin cannot reach it, so it is a guard, not a path a lesson reaches.

The `aria-label` says "Part of it is cut away by the near plane of the camera" when clipping actually happened.

### 6. Section

A section plane is axis-aligned in the solid's **own** coordinates, so it does not swim as the solid turns. Each face is clipped to the kept half-space. The points where the plane crosses the faces, ordered about their centroid in the plane's two axes, form the cross-section polygon. For a convex solid that reconstruction is **exact**. The cut is returned as an extra face with id `cut`, drawn in the darkest shade step with 45° hatching clipped to its outline, and carries `data-solid-face="cut"`.

A sectioned solid cannot use the closed-body shortcuts. Every face is drawn, depth-sorted far to near and outlined. A face seen from behind is shaded from its normal turned toward the viewer. There are no dashed hidden edges. The `aria-label` says so.

**Flat-faced solids only** (cube, cuboid, square pyramid), for the reason in ADR 0034: a section of a cylinder or sphere is a conic. A curved solid ignores a section request and draws whole, and a wireframe molecule ignores it too.

### 7. Exploded view

Each face slides along its own outward normal by the explode amount, keeping its shape, size and orientation. A molecule explodes radially: each atom moves along its own direction from the centre, so the bonds stretch with the atoms they join. Section and explode compose, and the cut face moves as one of the faces.

### 8. Projected anchors

Every 3D primitive publishes where its named parts are, as `data-anchors3d="id:x,y,visible|…"` on the drawn element, and through `projected3dAnchors(geom, orientation)` for a caller holding the geometry.

- The id is the object's own **topological** name: a box corner is `x+y-z+`, a face is `face:z+`, an atom is `atom3`. These are the ids `PICK_FACE` and `data-solid-face` already use, so a cue bound to a corner stays on it through any turn.
- `visible` says whether the part faces the viewer. A corner is visible while any face meeting it faces the viewer.
- Section and explode move anchors with the parts they belong to. A label on a face the cut removed disappears with it.
- Bounded at 64 anchors, nearest first.

**What this is not.** It is the data a label needs, published where a consumer can read it. It is **not** wired into `layout/anchors.ts`, so **a lesson still cannot anchor a text object to a cube's corner**. Closing that needs a wire-level anchor target and an ADR. Until then: label beside the solid.

## Not done, and not advertised

- No authoring path for section or explode. The registry marks both DEFERRED.
- No anchor target on the wire, so no authored label follows a vertex.
- No section or perspective for curved solids, and no section for a wireframe.
- No general depth test (section 2).
- No new interaction mode. Orbit is still `ROTATE_SOLID` and the player's own controls.

## Verification

`npm run check` is **NOT RUN as evidence for this change**: other sessions were editing the shared checkout at the same time, so a repository-wide result would not be attributable. The focused runtime, player and protocol test suites pass, including a new camera test file and the unchanged solids tests.

New camera tests cover the view vector, anchors, visibility, determinism, resize similarity, section, explode, clipping and the anchor cap. A padded five-entry view vector of zeros renders the same element tree as the two-entry one.

**Browser smoke** at `localhost:4173` (after `npm run build`), mouse and keyboard, no console errors: the cube's anchors are published and move with a pointer drag; a resize keeps the learner's pose; a seek restores the authored pose; the molecule orbits by keyboard as predicted.

**One thing did not work and is not claimed.** A pointer drag on a wireframe molecule never reached the interaction controller, and did not take focus. `ROTATE_SOLID` by pointer on a wireframe object is therefore unverified. The same drag on a cube works. Nothing in this change touches the controller or hit-testing, so this is either a pre-existing pointer limitation on wireframes or an artifact of the throwaway lesson. It is recorded for the player's owner, not fixed here.

**NOT RUN:** touch, stylus, physical devices, screen readers, any frame-cost or byte-cost measurement, `npm run audit`, and any browser check of section or exploded view. No host supplies a view vector longer than two entries, so there is nothing to drive them with by hand.

**Compatibility evidence.** No lesson uses the optional seventh geometry slot, so no lesson has a perspective camera, and the near-plane change alters nothing that ships.

## Next dependency

A wire slot for a section or explode request, and an anchor target that names a projected part, are what turn this renderer capability into something an author can use. Each needs its own ADR, validator rule, capability gate and version decision.
