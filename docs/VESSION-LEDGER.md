# Vession engineering ledger

Baseline commit: `9a21967bd3f60cab04dcb48ede31641468dd0f03` | Runtime version: `0.1.0`

## Current status

| Area | State | Evidence / blocker |
|---|---|---|
| Repository baseline | PASS | Fast-forward pull; tracked working tree clean at baseline. Node 22.23.1, npm 12.1.0. |
| Existing checks | PASS | `npm run check`: 1,353 tests passed, one skipped; audit and smoke passed. Catalog reported 23 provenance/view warnings. |
| Image composition | PARTIAL | Existing image objects use verified host-resolved URLs and have an unavailable fallback; pivots and grouping exist. N1 acceptance remains unverified. |
| Angular consumer | PARTIAL | Five fresh tarballs installed outside the workspace; Angular 20 strict template compilation and production app build passed. In the in-app browser, the existing circle starter loaded and advanced to 0:03 after Play. Full duration, SSR and route teardown were not checked. |
| Dependency security | PARTIAL | The isolated consumer's `npm audit --omit=dev` reports four low-severity dependency findings rooted in KaTeX (GHSA-238p-pmpm-9mq7); npm reports no fix available. |
| Governance | PARTIAL | This ledger is an active coordination record; [AGENTS.md](../AGENTS.md), normative specs, existing ADRs and executable contracts remain authoritative. |

## Work queue and changes

| ID | Priority | Change / acceptance | State | Commit / evidence |
|---|---|---|---|---|
| N0 | P0 | Reconcile governance and establish Git and clean Angular host baseline | IN PROGRESS | Clean Angular app and short playback smoke passed; governance migration remains subject to the existing invariant rules. |
| N1 | P0 | Hybrid asset import and composition; vehicle demo and fallback | TODO | Inspect existing image and catalog paths first. |
| N2 | P0 | Object assembly and rigging | TODO | Reuse existing anchors, pivots and constraints. |
| N3 | P1 | Visual realism and camera | TODO | Deterministic seek and replay required. |
| N4 | P1 | Physics and connected simulation | TODO | Reference cases and prototype comparison required. |
| N5–N8 | P1–P2 | Optional 3D, authoring, responsive quality and release/media | TODO | See supplied upgrade plan. |
| A02 | P1 | Advanced 2D authoring recipes and style profiles (`draw2d`), hydraulic press example. Authoring only: no wire, renderer, dependency or capability change, so no ADR. | PARTIAL (experimental) | Uncommitted, 2026-12-03. `npm run check` PASS (1456 passed, 5 skipped); `draw2d.test.ts` added afterwards and run on its own (5 passed). Caretaker screenshot review OK; phone text very small. Live playback, devices and human review NOT RUN. |

## Compatibility decisions

Existing decisions remain in [docs/decisions](decisions/). The supplied agent rules and [ADR 0001](decisions/0001-adr-process.md) require standalone ADRs for wire changes, browser runtime dependencies and specification deviations. This ledger does not waive those rules or authorize a wire change.

## Release gates

| Gate | Result | Evidence |
|---|---|---|
| Baseline `npm run check` / audit | PASS | 2026-12-02, baseline commit above; one test skipped. |
| Clean Angular host and existing lesson playback | PARTIAL | Angular 20 production build and short in-app browser playback passed; full lesson, SSR and route teardown NOT RUN. |
| Physical device, accessibility and subject review | NOT RUN | Human and device evidence required. |
| Final full integration and package checks | NOT RUN | No release readiness claim. |
