# ADR 0043 — Condense ADRs in place

- **Status:** accepted
- **Date:** 2026-12-02
- **Amends:** [ADR 0001](0001-adr-process.md) (the append-only rule)

## Context

ADR 0001 makes ADRs append-only: a superseded ADR keeps its file and is never rewritten.
The decision records have grown to 43 files and about 220 KB, most of it per-task
implementation detail (file lists, test counts, roadmap steps). That detail is useful once
and then costs every reader and agent time. The owner asked to halve the set's size.

## Decision

1. Existing ADRs may be **condensed in place**. Each keeps its file name, number, title,
   Status and Date lines, and cross-references. The body is cut to a high-level record:
   Context, Decision and Consequences, aiming at about half the original length.
2. A condensed ADR must keep every **normative** point: wire-format and opcode rules,
   golden policy, caps and bounds, security rules, "never" and "must" constraints, and
   the deferred or unsupported list. Per-task detail (step logs, test counts, file
   inventories) may be dropped. Git history keeps the full originals.
3. Numbers are never reused, and ADRs are not deleted. A decision that is no longer
   true is still marked `Superseded by` a new ADR, as ADR 0001 already requires.
4. The append-only rule in ADR 0001 is amended only to allow condensing under point 1.
   Other ADR changes keep following ADR 0001.

## Consequences

- The record is about half its former size, and the decisions that govern code remain
  readable at a glance.
- The full text of each original decision is no longer in the working tree. It is
  recoverable from git history (commit prior to this ADR).
- Duplicate numbering (two files numbered 0033) is not fixed by this ADR and is left for
  a separate change.
