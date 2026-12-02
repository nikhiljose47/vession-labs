# ADR 0048 — Offline map and timeline authoring foundation

Date: 2026-12-02. Status: implementation decision; no release, subject, licence or geopolitical approval.

**Decision.** `lessons/catalog/geo-time.mjs` turns a small explicit dataset into a plain `schemaVersion: 1`
source (existing `rect`, `circle`, `line`, `polygon`, `diagramText`, `reflowText`; ops `ADD`, `REVEAL`,
`SET_TEXT`). No wire, schema, opcode, capability, renderer, clock or asset change; compiled bytes of existing
lessons are untouched. No SVG, geodata file, URL or remote load: shapes are polygons the author supplies.

**Datasets** (strict keys, bounded): ≤10 timeline events, ≤24 regions, ≤64 points per polygon, ≤400 total,
≤8 sources, ≤8 legend entries, label ≤28 chars. Any string containing a URL scheme or `www.` is refused.

- **Provenance.** Every event/region names a declared source `{id, kind, citation, license}`. `published`
  needs a real `retrieved` date; `owner-provided` needs a licence/permission text; `fictional` is allowed only in
  datasets marked `fictional: true`, which are titled `[FICTIONAL TEST DATA]` on every scene. Sources and
  "NOT REVIEWED" go into `metadata.sourceRefs` and a final sources scene.
- **Time.** Dates are `{year, era}` (no year 0; converted internally to astronomical years so spans are exact),
  years only. Uncertainty is stated margins in years (≤1000): drawn as dashed whiskers, shown as "c." and "±N";
  a point date's margin applies to both sides. Events with margins must fit the declared axis.
- **Maps.** Projection is `schematic` (coordinates 0..1000, not geographic) or `equirectangular` (lon/lat within
  declared bounds, no antimeridian wrap). `toScale` must be `false`: v1 never claims distance or area is to scale,
  and every map states "not to scale" on the board and in the limits text. No scale bar. Polygons must be simple
  (no self-crossing, non-zero area). A legend is required and every region carries a direct text label.
- **Disputed boundaries.** The helper never picks a line. A boundary policy (statement + the source whose
  lines are drawn) is mandatory. Each region declares `boundaryStatus` with no default: real datasets use
  `schematic`, `as-sourced` (drawn as the cited source gives it; no claim of acceptance) or `disputed`; there is
  no "agreed" status. `disputed` needs a note and is drawn dashed, marked † in words, listed in the legend and
  stated "the map does not take a position". Human geopolitical review is still required.

**Deferred.** Linked map-time layers, evidence/causal graphs, real geodata import and simplification, scale bars,
month/day precision, calendars other than CE/BCE years, label collision solving for maps, translations.

**Verification.** `node --test lessons/catalog/geo-time.test.mjs` (not part of `npm run check`, like ADR 0042's
suite; add to `test:catalog` at integration). The fictional demo is built by `lessons/catalog/build-geo-time-demo.mjs`
into `local/lessons/`. The 100 KB goal is unverified for real lessons; the two fictional demos are ~1.2 KB gzip.
