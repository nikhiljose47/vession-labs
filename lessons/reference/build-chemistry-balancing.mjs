// Chemistry reference lesson: balancing a chemical equation (R05 lesson 1).
//   node lessons/reference/build-chemistry-balancing.mjs (needs `npm run build` first)
// Uses the conservation-of-atoms method described in OpenStax Chemistry 2e, section 4.1.
// The student adjusts the coefficient before H2; atom counts update from that value.
import { K, V, mul, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption } from './lib.mjs';

const X = V(0); // coefficient of H2
const H_LEFT = mul(K(2), X);
const H_RIGHT = K(4);
const O_LEFT = K(2);
const O_RIGHT = K(2);
const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Balance the equation']));
ev.push(caption(0, 'explain', 'Hydrogen reacts with oxygen to form water. How many molecules of each are needed so no atoms disappear?'));
ev.push(text(15, 'reactants', 90, 160, 'Reactants', 0));
ev.push(text(15, 'products', 515, 160, 'Products', 0));
ev.push(text(35, 'equation-left', 100, 245, 'H2  +  O2', 0));
ev.push(text(35, 'equation-arrow', 365, 245, '→', 0));
ev.push(text(35, 'equation-right', 510, 245, 'H2O', 0));
ev.push(add_(55, 'h-left', 'numericLabel', [115, 330, 2000, 0, 'Hydrogen atoms on left: ', ''], { fontSize: [1, 30] }));
ev.push(add_(55, 'h-right', 'numericLabel', [115, 380, 4000, 0, 'Hydrogen atoms on right: ', ''], { fontSize: [1, 30] }));
ev.push(add_(55, 'o-left', 'numericLabel', [500, 330, 2000, 0, 'Oxygen atoms on left: ', ''], { fontSize: [1, 30] }));
ev.push(add_(55, 'o-right', 'numericLabel', [500, 380, 2000, 0, 'Oxygen atoms on right: ', ''], { fontSize: [1, 30] }));
ev.push(setCaption(75, 'explain', 'A coefficient counts whole molecules. It multiplies every atom in that formula; it does not change the formula itself.'));
ev.push(setCaption(110, 'explain', 'Predict the coefficient before H2 that makes the hydrogen counts equal. Oxygen already matches. Move the slider and check.'));
ev.push({ tick: 130, op: 'SIM_START', sim: 'balance', policy: 1 });
ev.push(setCaption(130, 'explain', 'Adjust the H2 coefficient. The hydrogen count changes; the oxygen count stays equal. Press Continue when ready.'));
ev.push(setCaption(200, 'explain', 'At coefficient 2, the equation is 2 H2 + O2 → 2 H2O. Both sides have 4 hydrogen atoms and 2 oxygen atoms. Atoms are conserved.'));
ev.push(text(200, 'assumption', 20, 40, 'Simplified molecule-count diagram; formulas are fixed.', 0, { fontSize: [1, 27] }));

const sim = {
  id: 'balance', templateId: CUSTOM_SIM_TEMPLATE, description: 'Balance hydrogen and oxygen atom counts',
  variables: [[0, 'Coefficient before H2', 1000, 3000, 1000, 1000]],
  bindings: [
    ['h-left', P.value, H_LEFT], ['h-right', P.value, H_RIGHT],
    ['o-left', P.value, O_LEFT], ['o-right', P.value, O_RIGHT],
  ],
};
const questions = [
  { id: 'q-coefficient', kind: 1, prompt: 'Which coefficient balances H2 + O2 → H2O?',
    options: ['1 before H2', '2 before H2 and 2 before H2O', '2 before O2 only', '4 before H2O'],
    correct: 1, concept: 'conservation-of-atoms',
    explanation: '2 H2 + O2 → 2 H2O has 4 hydrogen atoms and 2 oxygen atoms on each side. A coefficient multiplies a formula.' },
  { id: 'q-subscript', kind: 1, prompt: 'When balancing an equation, why do we change coefficients instead of subscripts?',
    options: ['A subscript changes which substance the formula represents', 'Subscripts do not count atoms', 'Coefficients change the element', 'Either change means the same thing'],
    correct: 0, concept: 'coefficient-vs-subscript',
    explanation: 'A coefficient changes how many molecules take part. Changing a subscript changes the formula and therefore the substance; it is not balancing the original reaction.' },
];
const scenes = [
  { id: 'balance', title: 'Count atoms on both sides', durationTicks: 280, view: [800, 500], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 500], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-coefficient', policy: 0 },
    { tick: 45, op: 'QUESTION_SHOW', question: 'q-subscript', policy: 0 },
  ] },
];
const source = lesson({
  id: 'ref-chemistry-balancing', title: 'Balance a chemical equation', subject: 'Chemistry', chapter: 'Chemical equations', classLevel: 10,
  objectives: ['Count each element on both sides of an equation', 'Balance H2 + O2 → H2O using coefficients', 'Explain why subscripts are not changed when balancing'],
  sourceRefs: ['OpenStax Chemistry 2e, 4.1 Writing and Balancing Chemical Equations: https://openstax.org/books/chemistry-2e/pages/4-1-writing-and-balancing-chemical-equations', 'Atom counts in 2 H2 + O2 → 2 H2O checked directly from the formulas'],
  scenes, questions, simulations: [sim],
});
console.log('wrote', write(new URL('./chemistry-balancing.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
