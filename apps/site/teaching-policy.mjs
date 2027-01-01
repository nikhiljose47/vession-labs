// Teacher V4 teaching intelligence: versioned policy data and ONE deterministic resolver (TV4-01 §2).
// Pure data and pure functions: no DOM, no network, no randomness, no clock. Site-only; never shipped in the player or to a client app.
//
// A teacher says WHAT to teach (a TeachingRequest, teaching-request.mjs); `resolveTeaching` decides HOW, in a fixed order:
//   1. the exact question and authorised sources  2. the learning outcome of the chosen card  3. the subject/topic method
//   4. the audience and its prerequisites  5. difficulty and presentation preferences  6. the capabilities that really exist.
// Teacher overrides win unless unsafe or invalid. Every decision is recorded with the policy id and revision that made it, so a lesson
// can say why it was taught the way it was. The output (`ResolvedTeaching`) is the only thing the prompt builder reads.
//
// Policies are reviewed data (provenance + reviewState). A new rule is added HERE, with a new revision, and every Teacher card inherits it
// through teacherBrief. Generated AI output is never promoted into these tables automatically.
//
// Research basis (guidance, not measured product claims): Mayer's multimedia principles (coherence, signalling, contiguity, segmenting,
// pre-training); Kalyuga et al. 2003 expertise reversal (adapt guidance to prior knowledge); Brame 2016 (manage load, keep it active).
// Reading-rate and density values elsewhere are tunable product defaults, not scientific age thresholds.
import { themeFor } from './scene-looks.mjs';
import { audienceLabel, classLevelOf, isEngineering } from '@vession/protocol';
import { checkTeachingRequest } from './teaching-request.mjs';

export const POLICY_VERSION = 'tv4-policy/1';
const PROV = Object.freeze({ author: 'Vession core team', reviewState: 'accepted', basis: 'TV4-01 specification, owner-approved 2026-12-18' });

// ---- 1. intent per card (replaces the V3 mandatory goal page) -------------------------------------------------------------------------
export const INTENTS = Object.freeze({
  concept: { id: 'intent.concept', revision: 1, ...PROV, format: 'concept',
    outcome: 'The student can explain the idea, its relationships and its conditions, and recognise an example and a non-example.',
    sequence: 'what it is and why it matters → the relationship, built one part at a time → one example and one non-example → a short check' },
  problem: { id: 'intent.problem', revision: 1, ...PROV, format: 'problem',
    outcome: 'The student can solve this exact question and problems like it, and check the answer.',
    sequence: 'the given data and what is asked → the model or principle chosen, with its reason → the working, as one connected board → the verified answer with units → an independent check' },
  chapter: { id: 'intent.chapter', revision: 1, ...PROV, format: 'chapter',
    outcome: 'The student understands the chapter\'s concepts in dependency order and can apply them to representative problems.',
    sequence: 'concepts in dependency order, one scene each → a representative problem per key idea → short checks → a closing summary' },
  practice: { id: 'intent.practice', revision: 1, ...PROV, format: 'practice',
    outcome: 'The student retrieves and transfers the ideas on varied problems.',
    sequence: 'varied questions (retrieval, then transfer) → a chance to think → a hint → the explained answer' },
});

/** A sharper intent inside a card. Absent = the card's own sequence, and then nothing in a prompt or request id changes. */
export const APPROACHES = Object.freeze({
  derivation: { id: 'approach.derivation', revision: 1, basis: 'T3 bulk options, 2026-12-25; reviewed by no one yet', reviewState: 'draft', format: 'concept',
    rule: 'APPROACH: derivation. State the result to be reached and the assumptions first. Then derive it line by line: one justified transformation per beat, each naming the rule used, with the previous line kept in view. End by checking the result with a special or limiting case and saying when it does not hold. Never write "it can be shown".' },
  demonstration: { id: 'approach.demonstration', revision: 1, basis: 'T3 bulk options, 2026-12-25; reviewed by no one yet', reviewState: 'draft', format: 'demonstration',
    rule: 'APPROACH: demonstration. Draw and name the parts, then change one thing at a time in observe beats and let the student watch the effect before it is explained. State the cause and effect in words after each change. The drawing is schematic: never call it a simulation or a measurement.' },
  engineering: { id: 'approach.engineering', revision: 1, basis: 'T3 bulk options, 2026-12-25; reviewed by no one yet', reviewState: 'draft', format: 'concept',
    rule: 'APPROACH: engineering explanation. Start from what the component or system must do. Draw a labelled schematic, state the idealisations and loads or inputs, follow the force, energy, signal or data path through it, give the governing relation with units, then its limits and typical failure. Use only values that are in the request; never state a code, standard or rating that was not supplied.' },
  // `sequence` replaces the card's own; `example` names the example reply (teacher-examples.mjs) shown instead of the format's.
  experiment: { id: 'approach.experiment', revision: 1, basis: 'Quick Experiment, owner request 2026-12-27; reviewed by no one yet', reviewState: 'draft', format: 'demonstration', example: 'experiment',
    sequence: 'the question the experiment answers → the apparatus, drawn and named → a safety note where there is a real hazard → a prediction → the steps, one at a time → what is seen → why it happens → the answer, with one limit or source of error',
    rule: [
      'APPROACH: experiment. Show the experiment as if it were being done on the board. Use about three scenes: the question, apparatus and prediction; doing it and seeing the result; the reason and the answer. Ask the learner to predict before the result is shown, and do not give the result away earlier.',
      'DOING IT: one action per observe beat, in the order given. Say in the coach beat before it what will be changed and what is kept the same; show the change; then give the reading in a board beat. Say what is seen before saying why.',
      'APPARATUS: draw it large, from native shapes, in proportion, and keep it in the same place in every scene that uses it. Draw a vessel as an unfilled outline and its liquid as a separate filled shape, so that the level or colour can change. Parts that touch must stay joined: move them in the same beat with the same duration and easing (MORPH a string, spring or wire to its new end while the object on it moves with ANIMATE property 1). Give each object at most one movement in a beat; a swing to and fro is one beat for each direction.',
      'RESULTS: use only the readings and results in the request. Label a number worked out from a law as calculated, never as measured. Never invent a reading, a colour change, a product or a hazard. The drawing is schematic: never call it a simulation, a recording or a measurement.',
      'SAFETY: where the experiment has a real hazard (heat, flame, acid, mains electricity, glass, pressure, living things), say the precaution before the step that needs it and that a teacher does it or supervises. Otherwise add no safety note.',
      'If INTERACTIVITY is on, put the question after the answer and ask about a new case, so that it does not reveal the result early.',
    ].join('\n') },
});
/** How the board is drawn beyond plain 2D. Both use existing objects and events (primitive3d, group, ANIMATE); neither adds a renderer or a camera. */
export const VISUALS = Object.freeze({
  solid: { id: 'visual.solid', revision: 1, basis: 'ADR 0151', reviewState: 'draft',
    rule: 'DRAWING: basic 3D solids. Where the idea is spatial, draw the main object as a native primitive3d: {"op":"ADD","id":"box","kind":"primitive3d","layer":5,"geom":[x,y,w,h,shape,params]} with shape 1 [edge] or [width,height,depth], 2 [r], 3 [r,h], 4 [r,h] or 7 [base,height], its whole box inside the teaching canvas. At the tick it appears set its pose with {"op":"ANIMATE","id":"box","property":5,"to":[350,250],"duration":0,"easing":0}, and turn it once, in an observe beat, with property 5 and duration 30 to 60 (tenths of a degree; [3950,250] is one full turn). At least one primitive3d is required. Put dimensions in diagramText beside the solid; labels do not follow a turning solid. The projection is not to scale: say so. These are native outlines, not model assets.' },
  layered: { id: 'visual.layered', revision: 1, basis: 'ADR 0151', reviewState: 'draft',
    rule: 'DRAWING: layered 2.5D. In at least one observe beat show the scene as two or three depth planes: give each plane its own group (kind "group", geom exactly [0,0,1280,720,0,1280,720], so that its shapes keep the ordinary board coordinates) and add its shapes with "parent" set to that group; far planes have low layer numbers, near planes high ones. Then move all planes together, at the same tick and for the same duration (30 to 60), with one ANIMATE property 1 on each group. A plane at depth d (0 far, 1 near) moves by the camera shift times (0.2 + 0.8 d), so the near plane moves most, for example [-30,0], [-90,0] and [-150,0]. Every plane must stay inside the teaching canvas before and after the move. It is a flat illusion of depth: never call it a 3D model. Keep equations and labels outside the moving planes.' },
});

// ---- 2. audience profiles (TV4-01 table; age is never a proxy for ability) ------------------------------------------------------------
export const STAGE_PROFILES = Object.freeze([
  { id: 'stage.primary', revision: 1, ...PROV, match: (a) => a.stage === 'school' && a.class <= 5, character: 'teacher', pace: 'slow',
    focus: 'concrete objects, familiar situations and basic operations', density: 'short meaningful beats in familiar words; an expressive character is welcome' },
  { id: 'stage.middle', revision: 1, ...PROV, match: (a) => a.stage === 'school' && a.class <= 8, character: 'teacher', pace: 'normal',
    focus: 'relationships, labelled diagrams and worked methods', density: 'build one relationship at a time' },
  { id: 'stage.secondary', revision: 1, ...PROV, match: (a) => a.stage === 'school' && a.class <= 10, character: 'teacher', pace: 'normal',
    focus: 'standard scientific and mathematical reasoning', density: 'given → model → method → result' },
  { id: 'stage.senior-secondary', revision: 1, ...PROV, match: (a) => a.stage === 'school', character: 'teacher', pace: 'normal',
    focus: 'assumptions, laws, symbolic steps and interpretation', density: 'combine routine arithmetic into one step; expand only the conceptual jumps. Class 11-12 is not a licence to complicate a problem that is simpler than that.' },
  { id: 'stage.engineering', revision: 1, ...PROV, match: (a) => isEngineering(a), character: 'none', pace: 'normal',
    focus: 'constraints, modelling, schematics, units, verification and limitations', density: 'precise technical visuals; minimal decoration; state idealisations' },
  { id: 'stage.degree', revision: 1, ...PROV, match: (a) => a.stage === 'undergraduate', character: 'teacher', pace: 'normal',
    focus: 'disciplinary vocabulary, proofs, abstraction and data interpretation', density: 'coherent blocks of reasoning; prerequisite help is optional, not imposed' },
  { id: 'stage.postgraduate', revision: 1, ...PROV, match: (a) => a.stage === 'postgraduate', character: 'none', pace: 'normal',
    focus: 'rigorous argument, models and their assumptions, evidence', density: 'dense, precise blocks; no restating of fundamentals unless asked' },
  { id: 'stage.research', revision: 1, ...PROV, match: (a) => a.stage === 'research', character: 'none', pace: 'normal',
    focus: 'question, methodology, evidence, uncertainty and limitations', density: 'precise and compact; never invent citations or results' },
  { id: 'stage.professional', revision: 1, ...PROV, match: (a) => a.stage === 'professional', character: 'none', pace: 'normal',
    focus: 'practical application, standards and decision points', density: 'task-focused; depth follows the stated proficiency' },
]);

/** Guidance adjustment from stated proficiency (expertise reversal). Unknown means: define symbols in context and offer optional pre-training. */
export const PROFICIENCY_RULES = Object.freeze({
  unknown: 'PRIOR KNOWLEDGE: unknown. Define each symbol where it first appears; if a prerequisite is essential, teach it in one short opening beat rather than assuming it.',
  beginner: 'PRIOR KNOWLEDGE: beginner in this topic. Give more worked guidance and name each step\'s reason, whatever the stage.',
  intermediate: 'PRIOR KNOWLEDGE: intermediate. Normal guidance; skip definitions the stage already assumes.',
  advanced: 'PRIOR KNOWLEDGE: advanced. Reduce guidance: combine routine steps and spend the time on the non-obvious ideas.',
});

// ---- 3. subject methods (chosen by the task, not as ritual) ---------------------------------------------------------------------------
export const SUBJECT_METHODS = Object.freeze([
  { id: 'method.statistics', revision: 1, ...PROV, keys: /statistic|probabilit|regression|hypothesis|sampling|variance/,
    steps: 'the data → the model and its assumptions → the estimate and its uncertainty → the interpretation', checks: 'state the assumptions; give units and uncertainty; do not over-claim causation' },
  { id: 'method.mathematics', revision: 1, ...PROV, keys: /math|algebra|calculus|geometry|trigonom|matri|proof|number|equation|integral|derivative/,
    steps: 'definitions and conditions → the invariant or strategy → valid transformations, each justified → the result → an independent check', checks: 'proofs use claims and justifications, not stories; check the result by substitution or another method' },
  { id: 'method.structures', revision: 1, ...PROV, keys: /beam|truss|statics|structur|civil|mechanical|shear|bending|moment|free.?body|strength of materials|mechanics of solids/,
    steps: 'the system boundary and free-body diagram → loads and support constraints → equilibrium (ΣFx, ΣFy, ΣM) or kinematics → shear force and bending moment where relevant → units and limiting cases → engineering interpretation', checks: 'reactions satisfy every equilibrium equation; diagrams close to zero at free ends; units on every quantity; no claims of simulated realism or safety certification' },
  { id: 'method.circuits', revision: 1, ...PROV, keys: /circuit|electr|voltage|current|resist|kcl|kvl|ohm|transistor|diode|capacitor|inductor/,
    steps: 'the topology, reference node and polarities → KCL/KVL or the device model → the calculation → waveform or measurement → power, units and a check', checks: 'state idealisations (ideal source, ideal wires); power delivered equals power absorbed' },
  { id: 'method.physics', revision: 1, ...PROV, keys: /physic|optic|lens|mirror|force|motion|energy|wave|thermo|gravit|momentum|kinematic|field/,
    steps: 'the phenomenon → the physical model and its diagram → the governing law and sign convention → the solution → a physical check and the model\'s limitation', checks: 'sign convention stated once and kept; units throughout; diagrams geometrically consistent (collinear extensions, straight central rays)' },
  { id: 'method.computing', revision: 1, ...PROV, keys: /algorithm|program|code|data structure|complexity|sorting|graph search|computer science|recursion/,
    steps: 'an input/output example → the algorithm\'s invariant or state changes → a trace → complexity → edge cases', checks: 'code shown is display text only, never executable lesson content' },
  { id: 'method.chemistry', revision: 1, ...PROV, keys: /chemi|reaction|molecul|bond|acid|organic|stoichiometr|equilibri/,
    steps: 'the correct structures → conditions and pathway → the mechanism or calculation → a check (balance, charge, units)', checks: 'never substitute an analogy for the mechanism' },
  { id: 'method.biology', revision: 1, ...PROV, keys: /biolog|cell|gene|organ|ecolog|physiolog|anatom|photosynth|respirat/,
    steps: 'the structure → the process in order, with its conditions → why it matters → a check', checks: 'diagrams are schematic and labelled as such; never substitute an analogy for the process' },
  { id: 'method.research', revision: 1, ...PROV, keys: /research|methodolog|literature|thesis|experiment design/,
    steps: 'the question → the methodology → the evidence → uncertainty → limitations', checks: 'no invented citations, data or results' },
  { id: 'method.general', revision: 1, ...PROV, keys: /.*/,
    steps: 'what is being learned and why → the idea built in order → an example → a check', checks: 'every fact traceable to the supplied material or an authorised source' },
]);

// ---- 4. presentation (style tokens are the contract between the prompt, the Visual Coach and the player) ------------------------------
/** Whiteboard is the default. Focus never relies on colour alone: outline, underline or pointer always carries it. */
export const STYLE_TOKENS = Object.freeze({
  whiteboard: { id: 'style.whiteboard', revision: 1, ink: '#111111', board: '#FFFFFF', muted: '#555555', focus: '#111111', focusMode: 'outline', accent: null,
    rule: 'STYLE: whiteboard. Draw in near-black on white. Use line weight, dashes, outlines and labels to separate things; no coloured panels. Red and green only for wrong and right, always with words.' },
  coloured: { id: 'style.coloured', revision: 1, ink: '#17283B', board: '#FFFFFF', muted: '#4A5A6A', focus: '#D9A33D', focusMode: 'marker', accent: '#114C80',
    rule: 'STYLE: coloured. Use a few restrained semantic colours (one per meaning, the same meaning throughout); never decorative rainbow. Meaning must survive without colour.' },
});

export const DEPTH_RULES = Object.freeze({
  detail: { less: 'DETAIL: less. Keep only the essential steps; the student can ask for more.', standard: '', more: 'DETAIL: more. Expand the reasoning behind each conceptual step; do not add repetitive arithmetic.' },
  difficulty: { easier: 'DIFFICULTY: easier than the question\'s natural level for this audience; add scaffolding, keep it correct.', standard: '', harder: 'DIFFICULTY: harder. Add warranted depth (assumptions, limiting cases, a transfer problem), not longer arithmetic.' },
});

export const SOURCE_RULES = Object.freeze({
  'supplied-only': 'SOURCES: supplied-only. Use only facts in the request and the teacher\'s material. If the material lacks the governing theory, do not invent it: teach what is supported, and list the missing context in the first scene\'s objective note so Vession can ask the teacher.',
  'authorised-reference': 'SOURCES: authorised references are listed below by id. Use them to verify facts only. Write every explanation, diagram and example in original words and drawings; never copy restricted wording or figures. Quote only excerpts marked excerpt-licensed. Never invent a source, citation, exam trend or marking scheme.',
});

/** Planning rules every lesson inherits (TV4-01 §2 "Planning rules"). */
export const PLANNING_RULES = Object.freeze({ id: 'planning.core', revision: 1, ...PROV, text: [
  'One new meaningful focus per beat and one coherent objective per scene: never one scene per arithmetic operation.',
  'Keep the connected equation or diagram on the board while working on it; do not redraw it scene after scene.',
  'Choose diagram, graph, simulation or text for a reason; text-only playback must still teach.',
  'No idle padding and no narration that repeats the board word for word.',
  'Every diagram is geometrically consistent: compute coordinates, keep extensions collinear and intersections exact before rounding.',
  'The main lesson is complete on its own; optional examples are extra, never required for the answer.',
].join(' ') });

/** The rules every Teacher prompt carries. Vession's part is stated so that the AI does not draw it again. */
export const FLOW_RULES = [
  'FILM FLOW. The lesson plays as one continuous film: an opening, connected scenes and a closing. Vession adds these, so do NOT draw them: an animated opening card (metadata.title, the subject and your scene titles as the route), an animated heading for every scene, a soft change between scenes that names the next one, a simple entrance for every object you ADD without a REVEAL, and a closing card when there are two or more scenes.',
  'YOU WRITE THE CONNECTION. metadata.title is specific and at most 60 characters. Every scene "title" is a short, specific step of the journey (at most 40 characters; never "Introduction" or "Part 1"), so that the titles read in order as a route. The FIRST coach cue of the lesson raises the question the lesson will answer and says what the learner will be able to do. The first cue of every LATER scene starts from the result just reached and says why this step follows from it. The last cue of every scene except the last says what is now known and what is still open. The LAST cue of the lesson answers the opening question. Use the real quantities and ideas of this lesson, never stock phrases such as "let us move on".',
  'NO EMPTY BOARD. While the tutor speaks, the learner must be looking at the thing being discussed. Start a scene by drawing its main object in the first coach beat (shapes may be ADDed there), or open with a board beat that shows the result carried over from the scene before. When a later scene still needs a diagram or an equation, draw it again at the same place and size. List the equation being discussed in the contextIds of the coach beat that discusses it. Use the whole teaching canvas: the main drawing should fill most of it.',
  'MOVEMENT WITH A REASON. In every scene that shows a relationship, a process or a change, include at least one observe beat where the drawing itself changes: MORPH a shape (same kind and same number of points), move an object with ANIMATE property 1 (to: [dx, dy] from its place), or draw it on. Use REVEAL mode 0 with duration 10 to 30 for unfilled lines, paths and curves, in the order you explain them (a ray travels from the object, a curve grows along its axis); use REVEAL mode 2 for text, arrows, dashed lines and filled shapes. Use easing 3 for movement. Say what to watch before it moves and what it showed afterwards. No decorative movement.',
].join('\n');
/** Hands-on steps (ADR 0157). The JSON is compiled by a test, so what the prompt shows really works. */
export const HANDS_ON_SIM = Object.freeze({ id: 'spring', templateId: 5, description: 'Force and stretch of a spring', variables: [[0, 'Force (N)', 1000, 5000, 1000, 2000]],
  bindings: [['knob', 1, [2, [0, 500000], [4, [0, 80000], [1, 0]]]], ['bar', 8, [4, [0, 80000], [1, 0]]], ['f-val', 13, [1, 0]], ['s-val', 13, [4, [0, 5000], [1, 0]]]] });
export const HANDS_ON_RULES = [
  'HANDS-ON. The learner must also be able to touch the drawing: multiple-choice questions alone are not enough. Give a short lesson at least one hands-on step and a longer one about one for every three scenes, wherever something is drawn. The video waits, the learner acts on the real object, and the video goes on. Put each step in its own observe beat, after its objects are drawn; nothing else moves in that beat. The next beat says what was found, so a learner who skips still learns it. Use "flags": 1 and a different "interaction" number each time; "success" says why it is right and "retry" gives a hint. Choose the kind that teaches the point:',
  '- CHANGE A VALUE AND WATCH (best for any relationship): the learner drags a knob and the drawing and the numbers follow. Add a top-level "simulations" entry, for example ' + JSON.stringify(HANDS_ON_SIM) + '. All numbers are in thousandths. variables = [number, name, min, max, step, start]; bindings = [object, property, formula] with property 1 x, 3 radius, 5 y1, 7 y2, 8 width, 9 height, 13 the value of a numericLabel; formula [0,c] constant, [1,v] variable, [2,a,b] add, [3,a,b] subtract, [4,a,b] multiply, [5,a,b] divide. In the observe beat ADD the bound objects (for a value: "kind":"numericLabel","geom":[x,y,2000,0,"F = "," N"]), then {"op":"SIM_START","sim":"spring","policy":2}, then {"op":"INTERACT","interaction":1,"mode":8,"object":"knob","target":"spring","prompt":"Drag the knob. What happens to the stretch?","flags":3,"snap":0,"bounds":[580,360,900,440],"success":"...","retry":"..."} (flags 3 = wait, sideways; "snap" is the variable number; "bounds" is the track, so its left end is the minimum and its right end the maximum). Draw every object where the start value puts it, the knob on a higher layer than its track, list the numericLabels in contextIds, and use {"op":"SIM_END","sim":"spring","reset":false} in the next beat.',
  '- TOUCH IT: {"op":"INTERACT","interaction":2,"mode":1,"object":"<the shape to tap>","target":null,"prompt":"Tap the ...","flags":1,"snap":0,"bounds":[],"success":"...","retry":"..."}. Use it at most once in a lesson, and never as the only hands-on step when something can be dragged. Tap a shape, not a text. The player outlines the object, so this makes the learner look and act; to test a choice use a question.',
  '- PUT IT IN PLACE: "mode":3, "object" the shape to drag, "target" the shape it belongs on (also outlined), "snap":30, "bounds":[].',
  '- LONGEST CHORD: "mode":5, "object" a line, "target" its circle, "snap":8, "bounds":[].',
].join('\n');
/** The last words of the instructions when Activities is on: replies forgot the rule above, or used only taps (counted in saved lessons, 2026-12-31). */
export const HANDS_ON_CHECK = 'LAST CHECK BEFORE YOU REPLY (Activities is on): count the INTERACT events in your JSON. There must be at least one, and about one for every three scenes. A tap alone is weak: at least one step must be one in which the learner DRAGS something (mode 8 where a quantity can vary, otherwise mode 3 or 5), unless nothing in this topic can be moved honestly. A question does not count as a hands-on step. If a step is missing, add it before you reply.';
/** The same rules for a curriculum reply (semantic v3), which writes meaning only: no drawing operations, titles or timing fields that the reply may not contain. */
export const SEMANTIC_FLOW_RULES = [
  'FILM FLOW. The lesson plays as one continuous film. Vession adds an animated opening card, an animated heading for every step (from its "purpose"), a soft change that names the next step, and a closing card. Do not write these yourself.',
  'YOU WRITE THE CONNECTION. "title" is specific and at most 60 characters. Every "purpose" is a short, specific step of the journey (never "Introduction" or "Part 1"), so that the purposes read in order as a route. The first "explanation" raises the question the lesson will answer. Every later explanation starts from the result just reached and says why this step follows; it ends with what is still open. "answer.reason" answers the opening question. Use the real quantities of this problem, never stock phrases.',
  'NO EMPTY BOARD. Every step has a block that shows what its explanation is about. Prefer a recipe that draws the idea over text where one fits honestly.',
].join('\n');
/** How the scenes become one film (coach-flow.mjs). Drafted by an agent on the owner's request; the wording is reviewed by no one yet. */
export const FLOW_POLICY = Object.freeze({ id: 'planning.flow', revision: 1, basis: 'ADR 0152, owner request 2026-12-26', reviewState: 'draft', text: FLOW_RULES });

// ---- the resolver ---------------------------------------------------------------------------------------------------------------------
const firstMatch = (list, pred) => list.find(pred) ?? list[list.length - 1];
const SAFE_CHARACTER = /^[a-z][a-z0-9-]{0,30}$/;

/**
 * Resolve a TeachingRequest into the brief the prompt builder uses. Deterministic: the same request always gives the same result.
 * Returns { ok: false, errors } for an invalid request (nothing is guessed), else { ok: true, resolved }.
 * `capabilities` (optional) is the real snapshot: { interactive: boolean, characters: string[], scenarios: boolean }; a preference the
 * product cannot honour is downgraded with a recorded reason rather than advertised.
 */
export function resolveTeaching(request, capabilities = { interactive: true, characters: null, scenarios: true }) {
  const check = checkTeachingRequest(request);
  if (!check.ok) return { ok: false, errors: check.errors };
  const r = request, p = r.preferences ?? {}, a = r.audience, rationale = [], policies = [];
  const use = (pol, why) => { policies.push({ id: pol.id, revision: pol.revision }); if (why) rationale.push(`${pol.id}@${pol.revision}: ${why}`); return pol; };

  // 1. question and sources
  const sourceRule = SOURCE_RULES[r.sources.mode];
  rationale.push(`sources: ${r.sources.mode}${r.sources.refs.length ? ` (${r.sources.refs.map((s) => s.id).join(', ')})` : ''}`);
  // 2. outcome
  const intent = use(INTENTS[r.card], `card "${r.card}"`);
  const approach = p.approach ? use(APPROACHES[p.approach], 'teacher choice') : null;
  // A curriculum recipe lays out its own drawing, so a drawing preference cannot be honoured there and is not promised.
  const visual = p.visual && !capabilities.curriculum?.sem ? use(VISUALS[p.visual], 'teacher choice') : null;
  if (p.visual && !visual) rationale.push(`visual "${p.visual}" is not available for curriculum recipes; native 2D used`);
  // 3. subject method: the subject field first, then the topic and content
  const hay = `${r.subject} ${r.topic}`.toLowerCase(), hay2 = `${hay} ${r.content.slice(0, 2000)}`.toLowerCase();
  const method = use(SUBJECT_METHODS.find((m) => m.id !== 'method.general' && m.keys.test(hay)) ?? firstMatch(SUBJECT_METHODS, (m) => m.keys.test(hay2)), `subject "${r.subject}"`);
  // 4. audience
  const stage = use(STAGE_PROFILES.find((s) => s.match(a)), audienceLabel(a));
  const proficiency = a.proficiency ?? 'unknown';
  // 5. preferences (teacher overrides win when valid)
  const style = p.style ?? (p.theme ? 'coloured' : 'whiteboard');
  use(STYLE_TOKENS[style], p.style ? 'teacher choice' : 'default');
  const theme = style === 'coloured' && p.theme ? (p.theme === 'auto' ? themeFor({ audience: a, subject: r.subject, approach: p.approach ?? null }) : p.theme) : null;
  if (theme) rationale.push(`theme "${theme}" (${p.theme === 'auto' ? 'from the subject and the learners' : 'teacher choice'})`);
  let character = p.character ?? stage.character;
  if (!SAFE_CHARACTER.test(character)) character = 'none';
  // 6. capabilities
  if (capabilities.characters && character !== 'none' && !capabilities.characters.includes(character)) { rationale.push(`character "${character}" is not in the roster; none used`); character = 'none'; }
  let interactive = p.interactive ?? true;
  if (interactive && !capabilities.interactive) { interactive = false; rationale.push('interactions unavailable here; passive lesson'); }
  let extras = p.extras ?? true;
  if (extras && !capabilities.scenarios) { extras = false; rationale.push('optional examples unavailable here'); }
  if (p.examGuidance) rationale.push('exam working follows the teacher\'s marking guidance');
  use(PLANNING_RULES);
  use(FLOW_POLICY);

  const resolved = {
    resolvedVersion: 1, policyVersion: POLICY_VERSION, policies, rationale,
    card: r.card, format: approach?.format ?? intent.format, ...(approach?.example ? { example: approach.example } : {}), locale: r.locale ?? 'en-IN',
    audience: a, audienceLabel: audienceLabel(a), ...(r.teachingIds ? { teachingIds: r.teachingIds } : {}),
    // Compatibility only: the wire code old players accept. Every teaching decision above reads `audience`, never this number.
    legacyClassLevel: classLevelOf(a),
    subject: r.subject, topic: r.topic, content: r.content,
    sources: { mode: r.sources.mode, refs: r.sources.refs.map((s) => ({ ...s })) },
    presentation: { style, ...(theme ? { theme } : {}), ...(p.layout ? { layout: p.layout } : {}), interactive, character, extras, extraKinds: p.extraKinds ?? [], aspect: p.aspect ?? 'wide', pace: p.pace ?? stage.pace, subtitles: p.subtitles ?? false, ...(visual ? { visual: p.visual } : {}) },
    depth: { detail: p.detail ?? 'standard', difficulty: p.difficulty ?? 'standard', proficiency },
    ...(capabilities.curriculum?.sem ? { semantic: capabilities.curriculum.sem } : {}),
    plan: [
      `OUTCOME: ${intent.outcome}`,
      `SEQUENCE (adapt to the task; not a ritual): ${approach?.sequence ?? intent.sequence}.`,
      approach?.rule ?? '',
      `METHOD (${method.id}): ${method.steps}. CHECKS: ${method.checks}.`,
      `AUDIENCE: ${audienceLabel(a)}${a.specialisation ? `, ${a.specialisation}` : ''}. Focus on ${stage.focus}. Density: ${stage.density}.`,
      a.prerequisites?.length ? `KNOWN PREREQUISITES: ${a.prerequisites.join('; ')}.` : '',
      PROFICIENCY_RULES[proficiency],
      DEPTH_RULES.detail[p.detail ?? 'standard'], DEPTH_RULES.difficulty[p.difficulty ?? 'standard'],
      p.examGuidance ? `EXAM WORKING: follow this marking guidance from the teacher exactly; do not invent any other: ${p.examGuidance}` : 'Do not present working as an exam marking scheme.',
      STYLE_TOKENS[style].rule,
      visual?.rule ?? '',
      ...(capabilities.curriculum?.planLines ?? []),
      PLANNING_RULES.text,
      FLOW_POLICY.text,
      sourceRule,
      r.sources.refs.length ? `AUTHORISED SOURCES (ids only; cite by id in metadata.sourceRefs):\n${r.sources.refs.map((s) => `- ${s.id}: ${s.title} [${s.licence}; ${s.rights}]${s.excerpt ? `\n  Licensed excerpt: ${s.excerpt}` : ''}`).join('\n')}` : '',
    ].filter(Boolean),
  };
  return { ok: true, resolved };
}

/** What a lesson records about how it was made (authoring metadata, outside the wire; stored with the draft and the export record). */
export function teachingRecordOf(resolved, requestId) {
  return { teachingRecordVersion: 1, requestId, policyVersion: resolved.policyVersion, policies: resolved.policies, rationale: resolved.rationale,
    card: resolved.card, ...(resolved.semantic ? { curriculum: { manifestId: resolved.semantic.manifestId, manifestRevision: resolved.semantic.manifestRevision, topicId: resolved.semantic.topicId, problemId: resolved.semantic.problemId, sourceStatus: resolved.semantic.sourceStatus, manifestStatus: resolved.semantic.manifestStatus, knowledgeUsed: resolved.semantic.knowledgeUsed } } : {}), audience: resolved.audience, subject: resolved.subject, topic: resolved.topic,
    sources: resolved.sources.refs.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'excerpt'))), sourceMode: resolved.sources.mode, presentation: resolved.presentation, depth: resolved.depth };
}
