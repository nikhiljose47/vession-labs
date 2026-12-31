// Teacher V3 shared configuration: pure data and pure functions (no DOM, no network, no imports), used by the Teacher pages
// (apps/site/teacher.mjs, explain.js), the scenario step (scenario.mjs) and the authoring prompt (apps/console/quality.mjs).
// A new teaching rule, option or prompt override is added HERE once and every Teacher format and variant inherits it through teacherBrief.

/** A small, stable, non-cryptographic 64-bit-ish hash. It only binds a reply to the request it answers; it is not a security feature. */
export function hash64(text) {
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 0x01000193) >>> 0; b = Math.imul(b + text.charCodeAt(i), 0x85ebca6b) >>> 0; b = (b ^ (b >>> 13)) >>> 0; }
  return `${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

// ---- Page A: what should students achieve? (one list per top-level card; `variant` is an existing TEACHER_CARDS variant id) -------------
export const OBJECTIVES = Object.freeze([
  { id: 'understand', card: 'concept', variant: 'concept', label: 'Understand an idea', desc: 'Build a clear mental picture of what the idea means.', note: '' },
  { id: 'how-it-works', card: 'concept', variant: 'demonstration', label: 'See how it works', desc: 'Watch the parts, the change and the cause and effect.', note: '' },
  { id: 'story', card: 'concept', variant: 'story', label: 'Learn through a story', desc: 'A short educational story that ends in the learning point.', note: '' },
  { id: 'method', card: 'problem', variant: 'steps', label: 'Learn the method', desc: 'See each step of the method and the reason for it.', note: 'OBJECTIVE: the student learns the general method; give the reason before every step.' },
  { id: 'difficult', card: 'problem', variant: 'steps', label: 'Solve a difficult question', desc: 'Work through a hard question carefully, with a check.', note: 'OBJECTIVE: solve the difficult question exactly as given, one verified operation per beat, and name the usual trap before it is reached.' },
  { id: 'exams', card: 'problem', variant: 'steps', label: 'Prepare for exams', desc: 'Show the working the way it is written for full marks.', note: 'OBJECTIVE: exam-style working. Lay out the solution as it would be written in an answer. Do not invent marking schemes or exam trends.' },
  { id: 'whole', card: 'chapter', variant: 'chapter', label: 'Learn the whole chapter', desc: 'Short coherent sections from the goals to a final summary.', note: '' },
  { id: 'selected', card: 'chapter', variant: 'topics', label: 'Focus on selected topics', desc: 'Only the topics you name, one scene each.', note: '' },
  { id: 'recap', card: 'chapter', variant: 'summary', label: 'Recap the chapter', desc: 'Recall the whole chapter briefly, then one worked question.', note: '' },
  { id: 'practice', card: 'practice', variant: 'questions', label: 'Work through practice', desc: 'Question first, a chance to think, then the explained answer.', note: '' },
  { id: 'recall', card: 'practice', variant: 'recall', label: 'Recall important ideas', desc: 'Short recall points, one at a time.', note: '' },
  { id: 'exam', card: 'practice', variant: 'exam', label: 'Exam revision', desc: 'Key recall, one exam-style question and tips.', note: '' },
]);
export const objectivesOf = (cardId) => OBJECTIVES.filter((o) => o.card === cardId);
export const findObjective = (id) => OBJECTIVES.find((o) => o.id === id) ?? null;
export const objectiveOfVariant = (variantId) => OBJECTIVES.find((o) => o.variant === variantId) ?? null;

// ---- Page B: how should it be taught? (`variant` overrides the objective's variant; `only` restricts it to some objectives) ---------------
export const PRESENTATIONS = Object.freeze([
  { id: 'visual', card: 'concept', label: 'Visual explanation', desc: 'Diagrams that build up one part at a time.', note: 'PRESENTATION: lead with the diagram; reveal it progressively and tie every event to the idea being taught.' },
  { id: 'stepwise', card: 'concept', label: 'Step-by-step explanation', desc: 'One clear step after another, each with its reason.', note: 'PRESENTATION: number the ideas in order; one new idea per beat, each with its reason.' },
  { id: 'illustrated', card: 'concept', only: ['story'], label: 'Illustrated learning story', desc: 'Drawings the lesson can really make, told as a story.', note: 'PRESENTATION: tell the story in coach beats and show only drawings the lesson can really make.' },
  { id: 'steps', card: 'problem', variant: 'steps', label: 'Step-by-step solution', desc: 'Algebra or calculation, one verified operation at a time.', note: '' },
  { id: 'graph', card: 'problem', variant: 'graph', label: 'Graphical solution', desc: 'Axes, regions and points drawn to scale.', note: '' },
  { id: 'discovery', card: 'problem', variant: 'try', label: 'Guided discovery', desc: 'Thinking prompts, then the student tries a similar step.', note: '' },
  { id: 'sections', card: 'chapter', label: 'Short visual sections', desc: 'Small coherent sections with a picture each.', note: 'PRESENTATION: short sections, each built on one picture, with a goal and a one-line recap.' },
  { id: 'examples', card: 'chapter', label: 'Worked examples', desc: 'Each idea followed by a verified worked example.', note: 'PRESENTATION: after each idea give one worked example with every step verified.' },
  { id: 'structured', card: 'chapter', label: 'Structured recap', desc: 'Checkpoints and recaps that tie the sections together.', note: 'PRESENTATION: recap after every section and a checkpoint at the end of each part.' },
  { id: 'guided', card: 'practice', label: 'Guided practice', desc: 'Think first, hint if stuck, then the explained answer.', note: 'PRESENTATION: question first, then a thinking pause, a hint and the explained answer.' },
  { id: 'quiz', card: 'practice', variant: 'quiz', label: 'Interactive quiz', desc: 'Several short real questions with feedback.', note: '' },
  { id: 'visual-revision', card: 'practice', label: 'Visual revision', desc: 'Recall points shown as one picture each.', note: 'PRESENTATION: one recall point per board beat, each with a small picture; end with a one-slide summary.' },
]);
export const presentationsOf = (cardId, objectiveId = null) => PRESENTATIONS.filter((p) => p.card === cardId && (!p.only || p.only.includes(objectiveId)));
export const findPresentation = (id) => PRESENTATIONS.find((p) => p.id === id) ?? null;
/** The default presentation of a family: its first applicable one (for the problem family that is the existing step-by-step variant). */
export const defaultPresentation = (cardId, objectiveId = null) => presentationsOf(cardId, objectiveId)[0] ?? null;

// ---- teaching enhancements asked on the brief page ---------------------------------------------------------------------------------
export const ENHANCEMENT_NOTES = Object.freeze({
  mistakes: 'COMMON MISTAKES: in the main lesson show one plausible incorrect approach briefly, clearly marked as incorrect (red only for the error), then correct it. The incorrect work must never be the final state, and every number in it must still be computed correctly for that approach.',
  guided: 'GUIDED PRACTICE: after the teaching add new practice items sized to the scope (one for a short lesson, more for a chapter), different from the worked example. Ask the student to think first, then show the answer in a later beat. Use a real question (questions[] with QUESTION_SHOW in an answer beat) only if INTERACTIVITY is on; otherwise a timed think-then-reveal that is clearly passive.',
  scenarios: 'OPTIONAL SCENARIOS: the teacher may later ask for optional visual scenarios in a separate step. This main lesson must stay complete and accurate on its own and must NOT contain any branch, offer or optional scene.',
});

/** Optional scenario kinds: `label` is the OFFER wire value (protocol OfferLabel); the button text is fixed by the player, never authored. */
export const SCENARIO_KINDS = Object.freeze([
  { id: 'real-world', label: 1, name: 'Real-world problem', note: 'a real situation the learner may meet, stated as a short problem and solved with exactly this step' },
  // The button text comes from the closed wire list (OfferLabel), which has no word for a related problem yet: the nearest one is used and the example's own heading names it.
  { id: 'related-problem', label: 4, name: 'Related problem', note: 'a NEW problem on the same idea with different numbers, a little easier or a little harder than the lesson: state the question first, then solve it step by step' },
  { id: 'mathematical-visualization', label: 2, name: 'Mathematical visualization', note: 'an animated mathematical picture (graph, geometry, regions) of why the step works' },
  { id: 'scientific-demonstration', label: 3, name: 'Scientific demonstration', note: 'a schematic demonstration of the principle; no claim of a physical simulation' },
  { id: 'technical-application', label: 4, name: 'Technical application', note: 'a technical use of the principle that can be drawn with native shapes' },
]);
export const findScenarioKind = (id) => SCENARIO_KINDS.find((k) => k.id === id) ?? null;
export const MAX_SCENARIOS = 6;

/** Depth and tone from the audience text. Guidance for the AI, not a separate engine. */
export function audienceGuidance(text) {
  const t = String(text ?? '').toLowerCase();
  if (/engineer|b\.?\s?tech|diploma|polytechnic|undergrad/.test(t)) return 'AUDIENCE: engineering students. Use technical principles, correct units and supported demonstrations; no childish analogies.';
  if (/class\s*(11|12)\b|grade\s*(11|12)\b|\b(xi|xii)\b|senior secondary/.test(t)) return 'AUDIENCE: Class 11-12. Use mathematical models, graphs and accurately explained experiments; never force a story analogy onto an abstract proof.';
  if (/class\s*(6|7|8|9|10)\b|grade\s*(6|7|8|9|10)\b|secondary|middle school|high school/.test(t)) return 'AUDIENCE: secondary students. Use diagrams and simple, accurate applications.';
  if (/class\s*[1-5]\b|grade\s*[1-5]\b|primary|kindergarten|young/.test(t)) return 'AUDIENCE: younger students. Use concrete objects and familiar situations, short sentences and one idea at a time.';
  return '';
}

// ---- the Teacher prompt: explicit coach composition (replaces regex edits of the generic prompt) -----------------------------------------
export const COACH_VISUAL = `## Visual requirements
- The Visual Coach theme in the lesson plan below fixes the canvas size, colours, text sizes and the regions you may draw in. Follow it exactly. Keep every label readable on a 390 px wide phone and never on top of another label.`;
const OUTPUT_COMMON = 'Reply in the chat as plain JSON text: never a PDF, file, document, canvas, artifact or attachment. Reply with ONE JSON object and nothing else';
export const COACH_OUTPUT = `## Output contract
- ${OUTPUT_COMMON}: {"coachContractVersion": 2, "requestId": "<the id in the lesson plan>", "lesson": <the schemaVersion 1 lesson>, "teaching": [<one beats entry per scene>]}. No other keys, no prose, no code fence, no HTML, no scripts, no SVG and no external URLs.
- If you need a capability that is not IMPLEMENTED, do not invent syntax: author the supported fallback and keep the data in the request exactly as given.
- You cannot run the validator, so do not claim the lesson passed. Vession checks it, and a person must watch it: a lesson that compiles is not thereby correct or good.`;
export const SCENARIO_OUTPUT = `## Output contract
- ${OUTPUT_COMMON}: {"coachScenarioVersion": 1, "requestId": "<the id in the request>", "baseRequestId": "<the main request id>", "baseDigest": "<the main digest>", "scenarios": [{"id", "anchor": {"sceneIndex", "beatId"}, "kind", "reason", "lesson": <a schemaVersion 1 lesson with exactly one scene>, "teaching": [<one beats entry for that scene, sceneIndex 0>]}], "unavailable": [{"anchor": {"sceneIndex", "beatId"}, "reason"}]}. No other keys, no prose, no code fence, no HTML, no scripts, no SVG and no external URLs.
- Every scenario lesson is complete native source in the same form as the example: one scene, its narration cues, no questions, no INTERACT, no BRANCH or OFFER, no assets.
- If you need a capability that is not IMPLEMENTED, do not invent syntax: author the supported fallback.
- You cannot run the validator, so do not claim the lesson passed. Vession checks and merges it, and a person must watch it.`;

/**
 * The edits that turn the generic authoring rules into the Teacher rules. Each [pattern, replacement] must match exactly once; the caller reports
 * any that do not, so a wording change in the generic rules fails loudly instead of silently dropping a Teacher override.
 */
export const COACH_EDITS = Object.freeze([
  [/## Opening, headings and flow[\s\S]*?(?=\n## Visual requirements)/, '## Opening, headings and flow\n- Follow FILM FLOW in the lesson plan. Vession adds the opening card, the animated headings, the change between scenes and the closing card.\n'],
  [/## Visual requirements[\s\S]*?(?=\n## Text-only)/, COACH_VISUAL],
  [/- Default sequence:[^\n]*/, '- Follow the TEACHING FORMAT progression in the lesson plan, one meaningful new focus at a time; do not repeat yourself.'],
  [/- Teach progressively\.[^\n]*/, '- Teach progressively and keep related objects connected. Vession hides earlier text for you; keep only essential context visible, listed in contextIds.'],
  [/- Use the existing 0\.1-second[^\n]*/, '- 1 tick = 0.1 s. Use plain source ticks for the beats; Vession replaces them with reading-aware timing and places every NARRATE event.'],
  [/- Include questions[^\n]*/, '- Include a question only if INTERACTIVITY is on in the lesson plan, as a real question with an explanation. Verify every number, answer key and geometry yourself.'],
  [/- Every scene must be meaningful with narration off\.[^\n]*/, '- Every scene must be meaningful with narration off. The character\'s words go only in the top-level `narration` array.'],
]);

// ---- how the reply is delivered -----------------------------------------------------------------------------------------------------------
const CHAT_WORDS = [/Reply in the chat as plain JSON text(?:\. Do NOT create|: never) a PDF, file, document, canvas, artifact or attachment\./g, /as plain JSON text in the chat \([^)]*\)/g];
export const replyFileName = (requestId) => `vession-${String(requestId ?? 'lesson').replace(/[^A-Za-z0-9-]/g, '-').slice(0, 60) || 'lesson'}.json`;
/** A correction or improvement request: the same file again. */
export const askForFile = (text, name) => String(text).replace(CHAT_WORDS[1], () => `as ONE downloadable JSON file named "${name}" (one JSON object only; if you cannot make files, one single code block)`);
/**
 * The same instructions for a person's own AI chat, which can hand over a file: one download instead of a long text to copy. Lessons made by the local AI
 * tool (Teacher Studio) keep the plain text, because that tool only prints. The last lines of a prompt are followed best, so the rule is stated there.
 */
export function deliverAsFile(text, name) {
  return `${text.replace(CHAT_WORDS[0], () => 'Put the reply in ONE JSON file (see HOW TO HAND IT OVER at the end).').trimEnd()}

## HOW TO HAND IT OVER (this decides the form of your reply)
1. Before you write, plan the whole lesson. Before you hand it over, check it: every part of the request is taught, every number is calculated again, and every id in "teaching" exists in its scene.
2. Make ONE downloadable file named "${name}" that holds only the finished JSON object. Use your file or code tool: write the file, read it back, and check that it is complete, valid JSON (nothing cut, no "..." and no comment).
3. In the chat give only the download link of that file. Do NOT type the JSON line by line in the chat, do not split it into parts, and do not make a PDF, a document or a web page.
4. Only if you really cannot make files here, put the whole JSON object in one single \`\`\`json code block, so that one press copies all of it, with nothing else in the reply.
`;
}
