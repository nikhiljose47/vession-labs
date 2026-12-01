# Your 3–4 line Vession request

After loading the universal pre-prompt and optional subject overlay, send this:

```text
Generate: [subject] — [chapter / exact concept / problem], [class or experience level], [duration].
Cover: [3–5 concepts, provided problem values or learning objectives]; [curriculum/locale if relevant].
Experience: [desired diagrams, 2.5D views, animation, direct interaction, worked examples]; [text-only / AI narration cues / recorded narration cues].
Output: complete editable Vession source using the supplied actual schema; include answer explanations and validation status. [Optional constraints/reference]
```

## Example — crystallography
```text
Generate: Materials Science — cubic unit cells and Miller indices (110), first-year engineering, 8 minutes.
Cover: simple cubic, BCC, FCC, fractional lattice-site counting, and constructing the (110) plane in a cubic cell.
Experience: rotatable projected unit cells, reveal corner/face/body sites, drag/select plane intercepts, compare cells side by side; text-only with optional narration cues.
Output: full Vession lesson source; include worked atom counts for a conventional monatomic model and two concept checks. Use current schema; flag unavailable capabilities.
```

## Example — biotechnology
```text
Generate: Biotechnology — DNA transcription and translation, Class 12, 10 minutes.
Cover: template strand, RNA base pairing, codons, ribosome, polypeptide; conceptual overview only.
Experience: animated strand separation, direct base matching and codon selection, labeled molecular cutaway; English AI narration cues.
Output: complete editable Vession lesson and explanations; no wet-lab protocol; use provided specification.
```

## Example — aviation
```text
Generate: Aerospace Engineering — four forces on an aircraft, introductory undergraduate, 6 minutes.
Cover: lift, weight, thrust, drag; straight level flight and a qualitative angle-of-attack comparison.
Experience: projected wing and aircraft, anchored vector arrows, drag wing to vary angle, prediction question; text-only.
Output: full Vession source; mark conceptual model not flight training, use current schema and show validation status.
```

## Course version
```text
Generate course: [subject/chapter], [level], [total scope]; divisions max 15 min each.
Cover: [ordered outcomes and prerequisites]; make each division independently playable.
Experience: [preferred representations/interactions/narration], include cumulative practice and misconception checks.
Output: course manifest, per-division editable Vession sources, asset manifest and validation report, current schema only.
```

The subject overlay informs the representation, not a different file format. Use primary + secondary overlays for interdisciplinary lessons. If no subject overlay is present, the universal pre-prompt still applies.
