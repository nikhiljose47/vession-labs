// Area presets: predefined, honest guidance for the prompt when the teacher picks an area.
// Every simulation and drawing named here exists today (knowledge/capabilities.json, lessons/catalog/).
// Nothing here is run; it is plain text added to the brief. Where an area needs something the engine
// cannot do, the preset says so and asks for a passive alternative.

const NO_SIM = 'No built-in simulation fits; use drawn objects, ANIMATE and INTERACT instead.';
export const AREAS = Object.freeze([
  { id: 'social', label: 'Social science (history, civics, geography)',
    draw: 'maps, timelines, flow diagrams, comparison tables built from shapes and text', sim: NO_SIM,
    drawings: [], catalog: 'none directly; build the map or timeline from shapes',
    move: 'a timeline that fills in event by event; arrows showing trade, migration or cause and effect',
    try: 'sort events into order; tap a region and answer a question about it',
    check: 'ordering or match-the-pair questions; one short reason question',
    care: 'Take every date, name and place only from the supplied chapter text. Never invent statistics or quotations.' },
  { id: 'mechanical', label: 'Mechanical engineering',
    draw: 'side views of machines, gear pairs, cranks, linkages', sim: 'Spring (spring1), pendulum (pendulum1) or braking (braking1) if one matches; give the numbers.',
    drawings: ['gear-pair', 'car-side', 'bicycle-side'], catalog: 'gear-pair, car-side, bicycle-side',
    move: 'gears turning with the speed ratio shown; a crank turning a slider; a car braking to rest',
    try: 'drag a gear to turn the pair; pick the input speed and read the output speed',
    check: 'a numeric question on gear ratio or stopping distance with a worked explanation',
    care: 'Check every ratio, unit and stopping distance by hand before writing the answer key.' },
  { id: 'civil', label: 'Civil and structural engineering',
    draw: 'beams, trusses, loads as arrows, cross-sections', sim: 'Spring (spring1) for elastic deflection; otherwise drawn objects only. No structural-analysis engine exists.',
    drawings: [], catalog: 'none directly; draw beams and arrows from shapes',
    move: 'load arrows growing; a beam bending by a stated amount; force arrows balancing',
    try: 'drag a load along the beam and see which support carries more',
    check: 'a reaction-force question with all forces summing correctly',
    care: 'State that diagrams are illustrative, not design values. Verify equilibrium sums for every example.' },
  { id: 'electrical', label: 'Electrical and electronics',
    draw: 'circuit diagrams, symbols, a battery and a bulb', sim: 'Circuit (circuit1) for a DC series or parallel circuit; give battery voltage and each resistance.',
    drawings: ['series-circuit'], catalog: 'series-circuit',
    move: 'current shown as dots along the wire; a switch closing',
    try: 'change one resistor value and watch the current change',
    check: 'an Ohm\'s-law question where V = I x R is checked',
    care: 'Recompute every current and voltage drop; the drops must sum to the supply.' },
  { id: 'medical', label: 'Medical and life science',
    draw: 'labelled organs and cells, flow arrows for blood or signals', sim: NO_SIM,
    drawings: ['heart-cross-section', 'heart-two-state', 'animal-cell'], catalog: 'heart-cross-section, heart-two-state, animal-cell',
    move: 'blood flow arrows; the heart changing between two states; labels appearing one by one',
    try: 'tap a part to name it; drag a label to its place',
    check: 'a label-the-part question and one function question',
    care: 'Educational only, never medical advice. Take every fact from the supplied chapter text; no invented values.' },
  { id: 'physics', label: 'Physics',
    draw: 'force diagrams, ray diagrams, graphs of the motion', sim: 'Projectile (projectile1), pendulum (pendulum1), spring (spring1) or bounce (bounce1); give the numbers.',
    drawings: ['convex-lens', 'concave-mirror', 'airfoil-profile'], catalog: 'convex-lens, concave-mirror, airfoil-profile',
    move: 'a projectile along its path; a pendulum swinging; rays bending at a lens',
    try: 'choose the launch speed and angle; drag the object to see the image move',
    check: 'a numeric question with units, solved in the explanation',
    care: 'Recompute every value with units. Use g = 9.8 m/s2 unless the chapter says otherwise.' },
  { id: 'chemistry', label: 'Chemistry',
    draw: 'beakers, molecules, unit cells, particle pictures', sim: NO_SIM,
    drawings: ['beaker', 'water-molecule', 'fcc-unit-cell'], catalog: 'beaker, water-molecule, fcc-unit-cell',
    move: 'liquid level rising; particles speeding up when heated',
    try: 'pour to a marked volume; rotate the crystal model if a 3D solid is used',
    check: 'a count or ratio question with the working shown',
    care: 'Balance every equation and check every molar mass before writing the answer key.' },
  { id: 'maths', label: 'Mathematics and geometry',
    draw: 'shapes with exact coordinates, graphs, number lines', sim: 'Usually none; use drawn geometry with INTERACT drag.',
    drawings: [], catalog: 'none needed; geometry is built from shapes',
    move: 'a point moving along a curve; a chord sliding; a shape being measured',
    try: 'drag a point or an end of a segment and read the changing length',
    check: 'a numeric or multiple-choice question with every step in the explanation',
    care: 'Verify every coordinate, length and answer by hand. Equation rearranging by dragging is not supported.' },
  { id: 'computing', label: 'Computer science',
    draw: 'flowcharts, arrays as boxes, step-by-step state tables', sim: NO_SIM,
    drawings: [], catalog: 'none; build boxes and arrows from shapes',
    move: 'a pointer stepping through an array; values changing one step at a time',
    try: 'press next to step; predict the next value',
    check: 'predict-the-output questions with each step in the explanation',
    care: 'Trace every example by hand. No code is executed by the lesson.' },
]);

export const areaById = (id) => AREAS.find((a) => a.id === id) ?? null;

/** Plain-text section for the prompt; empty when no area is chosen. */
export function areaSection(id) {
  const a = areaById(id);
  if (!a) return '';
  return [
    `## Area guidance: ${a.label}`,
    `- Draw: ${a.draw}.`, `- Built-in simulation: ${a.sim}`, `- Catalog drawings to reuse: ${a.catalog}.`,
    `- Movement ideas: ${a.move}.`, `- Learner can try: ${a.try}.`, `- Check with: ${a.check}.`,
    `- Take care: ${a.care}`,
    '- Use only features marked IMPLEMENTED in the contract; for anything else write a passive version and name the gap.',
  ].join('\n');
}

/** One-line plain summary shown under the chooser. */
export const areaNote = (id) => { const a = areaById(id); return a ? `Added to the prompt: what to draw (${a.draw}), simulation (${a.sim}), drawings (${a.catalog}).` : ''; };
