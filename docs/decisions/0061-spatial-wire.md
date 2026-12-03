# ADR 0061 — Bounded spatial records

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.

Add `SPATIAL_CAMERA` (0x23, arity 4), `SPATIAL_OBJECT` (0x24, 6), `SPATIAL_TRACK`
(0x25, 4) and `SPATIAL_LABEL` (0x26, 3), requiring capability `spatial3d`. They carry
bounded generator parameters, not meshes, executable code or external URLs. Lengths are integer
micrometres; angles tenths of a degree; spin milli-RPM; scale permille; axis direction milli-units;
time 100 ms ticks. Validation bounds object counts, hierarchy, expansion and a 12,000 estimated
triangle scene budget before mesh allocation.

The wire version remains 1.0 for this local candidate: the added capability and unknown-opcode
handling cause unsupported players to reject a spatial lesson. Existing opcodes, sections, palette
and golden fixtures are unchanged. The current suite passes existing goldens, but comprehensive
old-player and malformed-spatial compatibility tests remain owed. The authored scene clock drives
deterministic samples; geometry and rendering are addressed separately in ADR 0063. Device frame
cost, full interoperability review and production approval are NOT RUN.
