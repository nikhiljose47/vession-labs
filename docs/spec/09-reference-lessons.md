# 09 — Reference lessons, teaching examples and fixtures

## 1. Reference policy

Build original examples based on the requested teaching concepts. The sample number-classification board uses nested whole numbers inside integers inside rational numbers and a separate irrational region. The original teacher reference had coloured handwritten content on a dark board; recreate the concept, not the image or its pixels. Vession uses pure white background and black defaults with optional accessible colour accents. The chapter divisions below are proposed teaching sequences, not asserted official NCERT section numbering. Obtain and verify grade-specific syllabus/source before publishing. Use only licensed source materials and original explanations.

The JSON snippets in this document follow 03; copy them into fixtures and validate them against the implemented schema. They are small starter fixtures, not complete 15-minute scripts. Build the expanded lessons using the scene schedules and acceptance requirements below. Do not merely stretch a short example with idle time. Every teaching concept should include explanation, example, misconception and check.

## 2. Circles — reference scene and exact JSON starter

Copy into `lessons/fixtures/circle-starter.json`. Geometry: centre (500,350), radius 200. The horizontal chord at y=230 is 120 away from centre; its endpoints x=340 and x=660 satisfy radius exactly (160²+120²=200²). Radius on x-axis. Use anchored label to keep it connected to chord. Fresh board demonstrates clearing within same lesson. No assets or recorded voice required for starter.

```json
{
  "schemaVersion": 1,
  "metadata": {
    "lessonId": "circle-starter", "revision": 1, "title": "Circles — starter",
    "locale": "en-IN", "classLevel": 9, "subject": "Mathematics",
    "chapter": "Circles", "division": "A", "objectives": ["Distinguish radius, chord and diameter"],
    "sourceRefs": ["Original Vession reference example"], "layout": 0
  },
  "main": ["intro", "fresh-board"],
  "scenes": [
    {"id":"intro","durationTicks":120,"title":"Parts of a circle","view":[1000,750],"events":[
      {"tick":0,"op":"ADD","id":"c","kind":"circle","geom":[500,350,200]},
      {"tick":0,"op":"REVEAL","id":"c","duration":10,"mode":0},
      {"tick":10,"op":"ADD","id":"caption","kind":"reflowText","geom":[2,0,"A circle is the set of points at the same distance from a fixed centre."]},
      {"tick":25,"op":"ADD","id":"o","kind":"circle","geom":[500,350,5],"style":{"fill":"black"}},
      {"tick":25,"op":"ADD","id":"ol","kind":"diagramText","geom":[480,385,"O",0]},
      {"tick":25,"op":"ADD","id":"r","kind":"line","geom":[500,350,700,350],"style":{"color":"blue","width":4}},
      {"tick":25,"op":"REVEAL","id":"r","duration":10,"mode":0},
      {"tick":35,"op":"SET_TEXT","id":"caption","text":"A radius joins the centre to a point on the circle."},
      {"tick":35,"op":"ADD","id":"rl","kind":"diagramText","geom":[600,380,"radius",1],"style":{"fontSize":[1,27]}},
      {"tick":50,"op":"ADD","id":"chord","kind":"line","geom":[340,230,660,230],"style":{"color":"green","width":4}},
      {"tick":50,"op":"ADD","id":"cl","kind":"diagramText","geom":[500,205,"AB — chord",1]},
      {"tick":50,"op":"ANCHOR","id":"cl","property":1,"anchor":["chord",4,0,0,-25]},
      {"tick":50,"op":"SET_TEXT","id":"caption","text":"A chord joins any two points on the circle."},
      {"tick":60,"op":"HIGHLIGHT","id":"chord","color":"orange","width":6,"duration":10},
      {"tick":80,"op":"ADD","id":"diam","kind":"line","geom":[300,350,700,350],"style":{"color":"purple","width":4,"dash":[12,6]}},
      {"tick":80,"op":"SET_TEXT","id":"caption","text":"A diameter is a chord through the centre; it is the longest chord."},
      {"tick":100,"op":"QUESTION_SHOW","question":"q1","policy":0},
      {"tick":110,"op":"CLEAR","scope":0}
    ]},
    {"id":"fresh-board","durationTicks":60,"title":"Another view","view":[1000,750],"events":[
      {"tick":0,"op":"ADD","id":"c2","kind":"circle","geom":[500,350,200]},
      {"tick":10,"op":"ADD","id":"sector","kind":"arc","geom":[500,350,200,-900,900,true],"style":{"fill":"#DDEEFF","color":"blue"}},
      {"tick":20,"op":"ADD","id":"caption2","kind":"reflowText","geom":[2,0,"A sector is bounded by two radii and an arc."]},
      {"tick":40,"op":"CHECKPOINT","concept":"parts-of-circle"}
    ]}
  ],
  "questions": [{"id":"q1","kind":1,"prompt":"Which is the longest chord of a circle?","options":["Radius","Diameter","Arc","Tangent"],"correct":1,"explanation":"The diameter passes through the centre and has length twice the radius.","concept":"parts-of-circle"}],
  "assets": [], "simulations": [], "narration": []
}
```

Expected main duration 180 ticks = 18 seconds. At tick 0 circle begins reveal, at 35 radius and caption, at 50 overlay chord and label, at 80 diameter, at 110 board cleared, at absolute tick 120 fresh scene, at 140 sector explanation. Scene-local IDs reset. Verify circle/chord geometry and clear, no extra images requested, custom fill and font size applied, diagram and text reflow. Quiz correct index 1.

## 3. Expanded circles chapter (15 minutes maximum)

Implement `lessons/examples/circles-a.json` as a complete reviewed reference, using 9,000 ticks primary playlist. Suggested durations can be adjusted while staying within cap and maintaining genuine teaching time. Use source objectives appropriate to selected class. Include at least 5 questions with explanations; optional recorded and local TTS cues; no unnecessary filler. Each scene can use CLEAR, transitions or a separate scene; main timeline automatic. Branch optional beyond primary duration.

| Main time | Scene / objective | Visual teaching and interaction |
|---|---|---|
| 0:00–1:30 | Definition and everyday examples | Wheel outline; identify centre and constant distance; trace circle; no misleading definition as filled disk |
| 1:30–3:00 | Radius and diameter | Draw both, demonstrate `d=2r`, solve r=7 => d=14; show centre |
| 3:00–4:45 | Chords and arcs | Add several chords, highlight longest diameter, label endpoints; arc vs chord |
| 4:45–6:30 | Sectors and segments | Fresh boards, sector two radii + arc; segment chord + arc; compare minor/major cases |
| 6:30–8:30 | Angle at centre | Radii and arc with animated angle, numeric labels; avoid confusing arc measure with length |
| 8:30–10:30 | Chord distance simulation | Slider radius and chord offset, animate endpoints and numeric length; tangency; pause option |
| 10:30–12:30 | Worked problem | Derive chord length using perpendicular from centre and right triangle; example r=5,d=3 gives chord 8 |
| 12:30–14:00 | Misconceptions and comparison | Side by side sector/segment and radius/chord; optional 3D sphere vs 2D circle comparison explicitly distinguish them |
| 14:00–15:00 | Recap and question review | Key facts, 5 below-board questions, explanation and remediation option |

Simulation authoring guide: create centre at (500,350), circle object c, chord line ch, numeric labels for radius/distance/length, and variables radius 10–200 units, u -1..1. Wire constants are scaled by 1000, so radius 39 => 39000, u .5 => 500. AST shorthand `r=[1,1]`, `u=[1,2]`, `d=[4,r,u]`, `h=[6,[3,[4,r,r],[4,d,d]]]`. Replace shorthands with arrays in actual JSON. Use bindings circle radius property 3 r, chord x1 property 4 `[3,[0,500000],h]`, y1 property 5 `[2,[0,350000],d]`, x2 property 6 `[2,[0,500000],h]`, y2 property 7 same as y1, numeric length property 13 `[4,[0,2000],h]`. Display distance abs(d), radius r; use readable variable labels. Validate values, template semantics and anchor bounds; if r changes, dependent geometry changes atomically. Template 1 uses those variables and bindings. Expected length at 39,.5 approximately 67.55; at u=±1 length=0 (degenerate chord shown as a point). Ensure numeric labels and geometry use same rounding conventions. Use keyboard slider and reset. Add a math formula `L=2\\sqrt{r^2-d^2}` in JSON (JSON escaping required). For lower grade, demonstrate visually before introducing derivation.

Division B optional additional Vession (separate <=15 min): chord properties, perpendicular from centre, equal chords/equidistance, subtended angles and selected syllabus theorems, proof animation and worked problems. Do not overload A with every theorem. Verify textbook-specific syllabus before finalizing B.

## 4. Rational and irrational numbers — original board recreation

Goal: not just copy a teacher's static diagram, but animate sorting, explain why, allow student-controlled classification, and reveal misconceptions. Draw a large rational region, nested integers and nested whole numbers; a separate irrational region. Title "Real numbers"; the two categories together represent real numbers, not all numbers (e.g., nonreal complex numbers excluded). Use visual set containment and labels, never colour alone. Rational non-integers go outside integer circle but inside rational region. Integers that are not whole (negative integers) lie outside whole region but inside integers. Whole numbers include 0 and positive integers; clarify convention; 0 is rational. Do not treat nested set circles as proportional cardinality.

Example values from reference board, with a newly authored recurring decimal example where the handwritten source is ambiguous:

| Expression | Simplification/reason | Most specific category |
|---|---|---|
| 3 | 3/1 | whole |
| -5 | -5/1 | integer, not whole |
| 0.25 | 1/4 | rational, not integer |
| 22/7 | integer ratio, not exactly π | rational, not integer |
| 0.27 repeating 13 (`0.27\\overline{13}`) | repeating decimal, equals 1343/4950 | rational, not integer |
| sqrt(10) | 10 not a perfect square | irrational |
| 14/7 | 2 | whole |
| 2π | nonzero rational multiple of π | irrational |
| -sqrt(25) | -5 | integer, not whole |
| sqrt(9)/7 | 3/7 | rational, not integer |

Verify repeating example exact: 0.27131313... = 0.27 + 0.00131313... = 27/100 + 13/9900 = 2686/9900 = 1343/4950. The reference image is not a required source for exact ambiguous handwriting; do not claim its repeating notation was definitively transcribed. Explain rational number p/q, p and q integers, q≠0, terminating or eventually repeating decimal. Irrational real numbers not expressible as p/q; decimal nonterminating/non-eventually-repeating. Decimal approximation of π or sqrt(10) can be rational but exact value irrational. Roots of positive nonsquare integers irrational; don't generalize all square roots are irrational.

### Starter layout (logical coordinates, exact object plan)

Scene viewBox 1000x750. Use ellipse rational `(270,365,245,300)`, integers `(275,430,175,205)`, whole `(275,490,100,115)`; irrational `(750,365,225,285)`. All ellipses transparent fill, black or palette accent outlines, 3 units thick, labels above within regions, choose position avoiding overlap. Whole fully nested in integers; integer fully nested in rational. Use diagram text tokens with labels, separate responsive explanation region. On narrow devices, allow diagram zoom and text fallback, no distortion. Put draggable examples near top or below board, not over labels; use template 3 controls with keyboard/select alternative. Use `ANIMATE` translation offset to move token from source location into region; then keep it in place or replace with local label. Use `EXPLAIN` with proof/reason. For multiple tokens, avoid crowding by clearing and reusing examples or showing a second board. `QUESTION_SHOW` policy 0 makes quiz available below. When simplifying roots/fractions use formula objects or readable reflow text with actual typeset math. Ensure noninteger and whole placement is accurate, e.g. 3 and 14/7 both whole; -5 and -sqrt(25) integer not whole; sqrt(10) and 2π irrational. No visual algorithm infers classification from float.

### Complete example script to implement (up to 15 minutes)

| Time | Scene | Required educational/interactive content |
|---|---|---|
| 0:00–1:30 | Real number family | Draw two disjoint regions, reveal names, identify sets |
| 1:30–3:30 | Rational definition | Fraction form, q≠0, examples 3 and -5 |
| 3:30–5:00 | Nested sets | Reveal integers and whole; 0 example; animate placement |
| 5:00–7:00 | Decimals | Terminating 0.25 and recurring example with formula; distinguish exact values |
| 7:00–9:00 | Irrational numbers | sqrt(10), π, 2π; compare 22/7 and π; clarify approximations |
| 9:00–11:00 | Simplify before classify | 14/7, -sqrt(25), sqrt(9)/7; reveal answers stepwise |
| 11:00–13:00 | Interactive sorting | Template 3, at least 5 tokens, accessible controls, explanation after submission, reset |
| 13:00–14:00 | Misconceptions | All roots irrational? Is 22/7 exactly π? Is negative integer whole? |
| 14:00–15:00 | Recap and assessment | At least 5 MCQs/numeric questions, optional blocking remediation branch |

Question example: `{ "id":"q-root", "kind":1, "prompt":"What is the most specific category of −√25?", "options":["Whole number","Integer, not whole","Rational, not integer","Irrational"], "correct":1, "explanation":"−√25 = −5, an integer but not a whole number.", "concept":"number-classification" }`. For template 3 use matching concept questions as sorting tokens and their exact keys; display original expression, destination label, feedback. At least one blocking question with wrong-answer branch showing simplification and then returning to main, not changing primary clock. Recorded/TTS optional; text is complete. Compare before/after board snapshots on mobile and desktop. Ask human reviewer to judge clarity and correct classifications, not to rate merely prettier animation.

## 5. Other feature fixtures (small, explicit)

- Graph: y=mx+b with m and b sliders, x/y axes, intercept readouts; second series 1/x with gap at zero, keyboard and zoom.
- 3D: cube and sphere with rotation, molecule using primitive atoms/bonds, 2D fallback; explain sphere is not circle, include text.
- Freehand/path: 100 points, stroke reveal, erase selected path, layer overlap, custom RGB/dash/font size, multilingual UTF-8 (approved translation).
- Audio: local licensed short recorded sample and text cue, seek midpoint, playback speed, TTS unavailable fallback. Do not require a private source or model key for tests.
- Asset: safe raster/SVG image with alt and manifest, corrupted hash and oversize tests.
- Stress: representative 15m full lesson with realistic mix of diagrams, text, ~500–1500 events as appropriate, 5–15 questions, multiple scenes, interactions. Use actual educational pacing; separately generate worst-case synthetic stress fixture for limits, not a pedagogical benchmark. Report exact counts and sizes.

## 6. Acceptance

Compile starters, expand both chapters, validate correctness with educator, generate deterministic canonical bytes, record sizes and screenshots, run all responsive/interaction tests, verify no hidden production AI. Archive approved source and golden output hashes as baseline. If 15-minute target cannot be met without loss of clarity, split division or adjust pacing; do not silently remove required objectives. Example chapters are not evidence of better learning outcomes until reviewed and measured.
