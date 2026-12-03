# ADR 0064 — Local Console spatial workflow

**Status:** local candidate, not approved for production. **Date:** 2026-12-03.

Extend ADR 0027's local Console with a shared brief, mode-specific prompts and a VSI/1 paste/file
import. Normal mode uses the existing prompt builder. Pure 3D uses the checked local VSI/1 reference
and the same compiler as other authoring. The server validates the actual submitted text again before
saving canonical source under `local/lessons/`; the existing player compiles and plays it. Token,
loopback and host restrictions remain. No provider is contacted by the new flow.

Compiling is not a human review. This development tool changes no wire or
runtime version beyond ADR 0061. Focused helper, HTTP and UI tests and a local browser smoke were
run; complete hostile-input and browser coverage, touch, screen readers and human review remain
NOT RUN. The feature is not an approval or publishing mechanism.
