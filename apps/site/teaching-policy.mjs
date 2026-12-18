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
  // 3. subject method: the subject field first, then the topic and content
  const hay = `${r.subject} ${r.topic}`.toLowerCase(), hay2 = `${hay} ${r.content.slice(0, 2000)}`.toLowerCase();
  const method = use(SUBJECT_METHODS.find((m) => m.id !== 'method.general' && m.keys.test(hay)) ?? firstMatch(SUBJECT_METHODS, (m) => m.keys.test(hay2)), `subject "${r.subject}"`);
  // 4. audience
  const stage = use(STAGE_PROFILES.find((s) => s.match(a)), audienceLabel(a));
  const proficiency = a.proficiency ?? 'unknown';
  // 5. preferences (teacher overrides win when valid)
  const style = p.style ?? 'whiteboard';
  use(STYLE_TOKENS[style], p.style ? 'teacher choice' : 'default');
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

  const resolved = {
    resolvedVersion: 1, policyVersion: POLICY_VERSION, policies, rationale,
    card: r.card, format: intent.format, locale: r.locale ?? 'en-IN',
    audience: a, audienceLabel: audienceLabel(a), ...(r.teachingIds ? { teachingIds: r.teachingIds } : {}),
    // Compatibility only: the wire code old players accept. Every teaching decision above reads `audience`, never this number.
    legacyClassLevel: classLevelOf(a),
    subject: r.subject, topic: r.topic, content: r.content,
    sources: { mode: r.sources.mode, refs: r.sources.refs.map((s) => ({ ...s })) },
    presentation: { style, interactive, character, extras, extraKinds: p.extraKinds ?? [], aspect: p.aspect ?? 'wide', pace: p.pace ?? stage.pace, subtitles: p.subtitles ?? false },
    depth: { detail: p.detail ?? 'standard', difficulty: p.difficulty ?? 'standard', proficiency },
    ...(capabilities.curriculum?.sem ? { semantic: capabilities.curriculum.sem } : {}),
    plan: [
      `OUTCOME: ${intent.outcome}`,
      `SEQUENCE (adapt to the task; not a ritual): ${intent.sequence}.`,
      `METHOD (${method.id}): ${method.steps}. CHECKS: ${method.checks}.`,
      `AUDIENCE: ${audienceLabel(a)}${a.specialisation ? `, ${a.specialisation}` : ''}. Focus on ${stage.focus}. Density: ${stage.density}.`,
      a.prerequisites?.length ? `KNOWN PREREQUISITES: ${a.prerequisites.join('; ')}.` : '',
      PROFICIENCY_RULES[proficiency],
      DEPTH_RULES.detail[p.detail ?? 'standard'], DEPTH_RULES.difficulty[p.difficulty ?? 'standard'],
      p.examGuidance ? `EXAM WORKING: follow this marking guidance from the teacher exactly; do not invent any other: ${p.examGuidance}` : 'Do not present working as an exam marking scheme.',
      STYLE_TOKENS[style].rule,
      ...(capabilities.curriculum?.planLines ?? []),
      PLANNING_RULES.text,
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
