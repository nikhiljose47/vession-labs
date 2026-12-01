# Native illustration catalog (authoring only)

Reusable, subject-owned illustrations written in the **existing** `schemaVersion: 1` geometry (paths, ellipses, lines). This is an
authoring-time library: nothing here is read by the protocol, codec, runtime, player or Angular app, and there is no new format. Subject
knowledge lives here, in the authoring profiles and in the Caretaker, never in the shipped packages.

| Entry | Domain | Native example |
|---|---|---|
| [`heart-cross-section`](heart-cross-section/entry.json) | anatomy | [`samples/human-anatomy-college`](../../samples/human-anatomy-college/lesson.json) |
| [`airfoil-profile`](airfoil-profile/entry.json) | aerospace | [`samples/airfoil-angle-of-attack`](../../samples/airfoil-angle-of-attack/lesson.json) |
| [`fcc-unit-cell`](fcc-unit-cell/entry.json) | materials | [`samples/fcc-unit-cell-demo`](../../samples/fcc-unit-cell-demo/lesson.json) |

Status of every entry: original schematic geometry, **not reviewed by a subject expert**. Do not call an entry "vetted".

## Entry shape (sidecar metadata, never sent to the decoder)
`key`, `domain`, `purpose`, `units`/local bounds, `regions` (logical groups), `idMap`, `ports` and `labelAnchors` (named points, local
coordinates), `layers`, `colour`, `simplifications`, `reference` and licence, `reviewStatus`, and `parts`: a list of native `ADD`
descriptors `{id, region, kind, geom, layer, style}` in one local frame. `heart-cross-section` and `airfoil-profile` carry `parts`;
`fcc-unit-cell` points to its native example, because its geometry is the projected cube already in `immersive-01`.

## Use an entry
```js
import { instantiate } from '../../lessons/catalog/instantiate.mjs';
const entry = JSON.parse(readFileSync('lessons/catalog/heart-cross-section/entry.json', 'utf8'));
const { parts, ports, anchors } = instantiate(entry, { prefix: 'h2-', scale: 0.6, ox: 170, oy: 190, only: ['ra', 'rv'] });
events.push({ tick: 0, op: 'ADD', ...strip(part) });   // drop `region`: the schema has no such field
```
- **Insert a region:** pass `only` with the part ids you want. **Scale:** `scale`, `ox`, `oy` expand every coordinate at authoring time
  (stroke widths scale down but not below half). **Distinct ids:** use `prefix` for each instance and update every later reference.
- **Tap or highlight:** the part id is the object id. Add `{"op":"INTERACT","mode":1,"object":"<id>", ...}` (authoring reference §10) or
  `{"op":"HIGHLIGHT","id":"<id>","color":"orange","width":6,"duration":30}`. See §5a of the reference for a full example.
- **Labels:** use `anchors` for text positions; keep labels as separate `diagramText` objects beside the region.
- **Rotation:** follow the pivot table in the reference (§8a). The airfoil entry equalises bounding boxes so its parts turn together.
- The helper only emits plain data. Validate and compile with the existing `npm run vession -- validate|compile`.

## Add an entry
Author it in one local frame with closed cubic/quadratic paths, distinct region ids and the sidecar fields above; record provenance and
licence; do not import raw SVG or web artwork (SVG assets are rejected by the player); set `reviewStatus` honestly.
