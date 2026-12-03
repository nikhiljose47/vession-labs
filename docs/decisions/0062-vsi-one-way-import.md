# ADR 0062 — VSI/1 one-way import

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.

The owner authorised VSI/1 as a second named one-way adapter on 2026-12-03, alongside ADR 0028.
It rewrites bounded line-oriented input into canonical `schemaVersion: 1` source, which passes the
existing schema check, validator and compiler. It adds no runtime AI, separate compiler or schema.
The adapter caps input at 256 KiB, lines at 16 KiB, JSON depth at 12, scenes at 64 and lesson time
at 900 seconds. It reports conversion and rounding; it refuses unsupported features rather than
executing, fetching or guessing. A bare `END` closes the document.

The canonical wire is unchanged by this adapter beyond the separately described spatial records
and version choice in ADR 0061. Interaction record emission is described in the amendment to
ADR 0005. Selection-order and group-rejection tests exist; comprehensive parser, hostile-input,
external-authoring and human teaching reviews are NOT RUN.
