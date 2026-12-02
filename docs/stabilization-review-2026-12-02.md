# Stabilization review — 2026-12-02

## History source checks

- The [Gandhi Heritage Portal Kheda chronology](https://dr.gandhiheritageportal.org/kheda-satyagraha) records the campaign from February through June 1918. The lesson uses 1918 and flags the conflicting date in some textbook reproductions. The actual classroom textbook edition has not been verified.
- The [Nehru Archive's record of the Madras proceedings](https://nehruarchive.in/documents/the-resolution-on-independence-27-december-1927-7y7pv) identifies the complete-independence resolution moved by Jawaharlal Nehru on 27 December 1927.
- The [CBSE Class X 2026–27 Social Science PDF](https://cbseacademic.nic.in/web_material/CurriculumMain27/SecPart1/SocialScience_SecP1X_2026-27.pdf) identifies the year on page 1, but labels its map-work list on page 7 as 2025–26. The reason for that mismatch has not been confirmed with CBSE.
- The Survey of India outline and derivatives remain under `local/`; redistribution permission has not been confirmed. Marker positions are approximate. A point-in-polygon check places the projected Madras centre inside the simplified mainland, but its badge overlaps the coast visually; cartographic review and a clearer presentation remain needed. The history lesson has not been reviewed by a subject expert.

## Beam arithmetic review

Independent hand calculations from equilibrium, not from the runtime solver: assume an 8 m, horizontal, simply supported beam with a pin at A, roller at B, vertical downward point loads, no applied couple, and negligible self-weight. Take sagging moment as positive. For a load P at distance a from A, RB = Pa/8 and RA = P − RB. Between point loads, shear is constant and moment is linear; M is zero at the ideal end supports. This is a static idealization and is not a design check.

1. Scene 1: model and assumptions only; no numerical answer.
2. Scene 2: horizontal equilibrium gives zero horizontal reaction for the stated vertical loads. The pin and roller supply the stated vertical reactions.
3. Scene 3: vertical and moment equilibrium give the formulas above.
4. Scene 4: P = 12 kN at a = 2 m gives RB = 24/8 = 3 kN and RA = 9 kN; moments about B are 9×8 = 12×6 = 72 kN·m.
5. Scene 5: the movable-load formulas give RA = P(8−a)/8, RB = Pa/8 and peak M = RA·a for an interior point load. At P = 12 kN and a = 2.25 m, values are 8.625 kN, 3.375 kN and 19.40625 kN·m; displayed rounding can make the individually rounded reactions sum to 12.01 kN.
6. Scene 6: for P = 10 kN at a = 0, 4 and 8 m, (RA, RB) is (10, 0), (5, 5) and (0, 10) kN, respectively.
7. Scene 7: loads of 6 kN at 2 m and 10 kN at 6 m give RB = (12+60)/8 = 9 kN, RA = 7 kN. About B, 7×8 = 6×6 + 10×2 = 56 kN·m.
8. Scene 8: for scene 4, V = +9 kN for 0 < x < 2 m and −3 kN for 2 < x < 8 m; the load causes a −12 kN jump and the B reaction closes V to zero.
9. Scene 9: M = 9x for 0 ≤ x ≤ 2 m and M = 24−3x for 2 ≤ x ≤ 8 m, in kN·m. The maximum is 18 kN·m at x = 2 m; both end moments are zero.
10. Scene 10 questions: (1) 10 kN at 2 m gives RA = 7.5, RB = 2.5 kN; (2) RA has zero moment about A; (3) 16 kN at 3 m gives RB = 6 and RA = 10 kN; (4) the worked-example maximum occurs under the load, 18 kN·m; (5) the two-load case gives RB = 9 kN.

The moving-load control permits a = 0.5–7.5 m and P = 2–20 kN. The formulas do not include distributed load, deflection, stress, material behavior, self-weight or dynamic effects. The idealization does not establish structural safety. Independent civil-engineering and educational approval remain NOT RUN; the lesson stays in `local/lessons/`.
