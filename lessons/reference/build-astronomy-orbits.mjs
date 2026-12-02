// Astronomy reference lesson: orbital motion and Kepler's third law (R06 lesson 1).
//   node lessons/reference/build-astronomy-orbits.mjs      (needs `npm run build` first)
// Model: circular orbits about the Sun (an approximation: planetary orbits are slightly oval), so the
// semi-major axis a equals the orbit radius. Kepler's third law, T^2 = a^3, with T in years and a in
// astronomical units (AU). The student sets a and scrubs time t; angle = 360 t / T. Everything is
// closed form, so a seek or a replay gives the same picture. Distances are to scale; the bodies are not.
import { K, V, add, sub, mul, div, sqrt, sin, cos, P, CUSTOM_SIM_TEMPLATE, lesson, write, add_, text, caption, setCaption, reveal, evalReal, expectClose } from './lib.mjs';

const NL = { fontSize: [1, 26] };
const CX = 290, CY = 300, PX_AU = 50;
const A = V(0), TT = V(1);
const PERIOD = mul(sqrt(A), A);                                   // a^1.5 = sqrt(a) * a
const ANGLE_P = div(mul(K(360), TT), PERIOD);                     // degrees (milli): exact numerator first
const ANGLE_E = mul(K(360), TT);
const RAD = mul(K(PX_AU), A);
const xP = add(K(CX), mul(RAD, cos(ANGLE_P))), yP = sub(K(CY), mul(RAD, sin(ANGLE_P)));
const xE = add(K(CX), mul(K(PX_AU), cos(ANGLE_E))), yE = sub(K(CY), mul(K(PX_AU), sin(ANGLE_E)));
const T2 = mul(PERIOD, PERIOD), A3 = mul(A, mul(A, A)), SPEED = div(K(1), sqrt(A));

// ---- independent reference
const rad = (d) => (d * Math.PI) / 180;
const ref = (a, t) => { const T = a ** 1.5, th = 2 * Math.PI * t / T, thE = 2 * Math.PI * t;
  return { T, x: CX + PX_AU * a * Math.cos(th), y: CY - PX_AU * a * Math.sin(th), xe: CX + PX_AU * Math.cos(thE), ye: CY - PX_AU * Math.sin(thE), speed: 1 / Math.sqrt(a) }; };
let states = 0;
for (const a of [0.4, 0.8, 1, 1.5, 2, 3, 4, 5.2]) for (const t of [0, 0.25, 1, 3, 7.5, 12]) {
  const r = ref(a, t), vars = { 0: a, 1: t };
  expectClose(`T a=${a}`, evalReal(PERIOD, vars), r.T, 0.003);
  expectClose(`x a=${a} t=${t}`, evalReal(xP, vars), r.x, 0.5); expectClose(`y a=${a} t=${t}`, evalReal(yP, vars), r.y, 0.5);
  expectClose(`xe t=${t}`, evalReal(xE, vars), r.xe, 0.3); expectClose(`ye t=${t}`, evalReal(yE, vars), r.ye, 0.3);
  expectClose(`speed a=${a}`, evalReal(SPEED, vars), r.speed, 0.002);
  expectClose(`T^2 = a^3 a=${a}`, evalReal(T2, vars), evalReal(A3, vars), 0.02 * Math.max(1, a ** 3) * 0.1 + 0.02);
  if (!(evalReal(RAD, vars) >= 1)) throw new Error('VERIFY FAILED bound radius not positive');
  states++;
}
// Sanity check of the law against well-known orbital periods (semi-major axis in AU -> period in years).
// Values are the standard textbook table; they MUST be re-checked against a primary source (e.g. the NASA
// planetary fact sheet) by a reviewer before release.
const TABLE = [['Mercury', 0.387, 0.241], ['Venus', 0.723, 0.615], ['Earth', 1.0, 1.0], ['Mars', 1.524, 1.881], ['Jupiter', 5.203, 11.86]];
for (const [name, a, T] of TABLE) expectClose(`Kepler vs table ${name}`, a ** 1.5, T, 0.01 * T + 0.002);

// ---- lesson
const a0 = 4, t0 = 0, r0 = ref(a0, t0);
const f2 = (n) => n.toFixed(2);
const ev = [];
ev.push(add_(0, 'heading', 'reflowText', [1, 0, 'Orbits and Kepler’s third law']));
ev.push(caption(0, 'explain', 'Planets travel around the Sun. Some take a short time to go round, others a very long time. Is there a pattern?'));
ev.push(add_(0, 'sun', 'circle', [CX, CY, 14], { fill: 'black' }));
ev.push(add_(30, 'orbit-earth', 'circle', [CX, CY, PX_AU], { width: 3 }));
ev.push(reveal(30, 'orbit-earth', 12, 0));
ev.push(add_(40, 'earth', 'circle', [CX + PX_AU, CY, 8], { fill: 'black' }));
ev.push(setCaption(30, 'explain', 'The Earth’s path (solid circle) is 1 unit from the Sun. We call this distance 1 astronomical unit, 1 AU. One trip around takes 1 year.'));
ev.push(add_(100, 'orbit-planet', 'circle', [CX, CY, Math.round(PX_AU * a0)], { width: 3, dash: [10, 8] }));
ev.push(reveal(100, 'orbit-planet', 12, 0));
ev.push(add_(110, 'planet', 'circle', [Math.round(r0.x), Math.round(r0.y), 11], { width: 5 }));
ev.push(setCaption(100, 'explain', `Another planet (the hollow ring, dashed path) orbits ${a0} AU from the Sun: ${a0} times farther than the Earth. Do you think its year is ${a0} times as long?`));
ev.push(add_(160, 'a-value', 'numericLabel', [570, 70, a0 * 1000, 1, 'a = ', ' AU'], NL));
ev.push(add_(160, 't-value', 'numericLabel', [570, 115, Math.round(r0.T * 1000), 2, 'T = ', ' yr'], NL));
ev.push(setCaption(160, 'explain', 'a is the planet’s distance from the Sun in AU. T is the time for one full orbit, its year, in Earth years.'));
ev.push(add_(220, 't2-value', 'numericLabel', [570, 160, Math.round(r0.T ** 2 * 1000), 2, 'T² = ', ''], NL));
ev.push(add_(220, 'a3-value', 'numericLabel', [570, 205, Math.round(a0 ** 3 * 1000), 2, 'a³ = ', ''], NL));
ev.push(setCaption(220, 'explain', `Johannes Kepler found the pattern: T squared equals a cubed (T² = a³). For a = ${a0}: a³ = ${a0 ** 3}, so T² = ${a0 ** 3} and T = ${f2(r0.T)} years, not ${a0}.`));
ev.push(add_(280, 'v-value', 'numericLabel', [570, 250, Math.round(r0.speed * 1000), 2, 'speed ÷ Earth = ', ''], NL));
ev.push(setCaption(280, 'explain', 'Far planets also move slower along their path, and they have farther to go, so their year is longer than the distance alone suggests.'));
ev.push(add_(330, 'time-value', 'numericLabel', [570, 295, t0 * 1000, 2, 't = ', ' yr'], NL));
ev.push(setCaption(330, 'explain', 'Predict: when the Earth has gone round 4 times, where is the outer planet? Then test it with the time slider.'));
ev.push({ tick: 360, op: 'SIM_START', sim: 'orbit', policy: 1 });
ev.push(setCaption(360, 'explain', 'Change the planet’s distance a and move time t forward. Compare the black dot (Earth) with the ring (your planet). Press Continue when you are ready.'));
ev.push(setCaption(430, 'explain', 'For every distance, T² and a³ stay equal. Real orbits are slightly oval and the planets and the Sun are far smaller than drawn here; the distances are to scale, the bodies are not.'));
ev.push(text(430, 'legend', 20, 590, '● Earth     ○ your planet', 0, NL));
ev.push(text(430, 'assume', 20, 625, 'Distances to scale; bodies not. Circular orbits.', 0, NL));

const sim = { id: 'orbit', templateId: CUSTOM_SIM_TEMPLATE, description: 'Orbit distance and time',
  variables: [[0, 'Planet distance a (AU)', 400, 5200, 100, a0 * 1000], [1, 'Time t (years)', 0, 12000, 250, t0 * 1000]],
  bindings: [['orbit-planet', P.radius, RAD], ['planet', P.x, xP], ['planet', P.y, yP], ['earth', P.x, xE], ['earth', P.y, yE],
    ['a-value', P.value, A], ['t-value', P.value, PERIOD], ['t2-value', P.value, T2], ['a3-value', P.value, A3], ['v-value', P.value, SPEED], ['time-value', P.value, TT]] };

const questions = [
  { id: 'q-period', kind: 1, prompt: 'A planet orbits 4 AU from the Sun. How long is its year, in Earth years?',
    options: ['8 years', '4 years', '16 years', '2 years'], correct: 0, concept: 'keplers-third-law',
    explanation: `T² = a³ = 4³ = 64, so T = √64 = 8 years. It is not 4 years: the year grows faster than the distance. (T = a^1.5, which is ${f2(4 ** 1.5)} for a = 4.)` },
  { id: 'q-speed', kind: 1, prompt: 'Compared with the Earth, how does a planet at 4 AU move along its orbit?',
    options: ['Slower, at half the Earth’s speed', 'Faster, at twice the Earth’s speed', 'At the same speed', 'It stays still'], correct: 0, concept: 'orbital-speed',
    explanation: `Its path is 4 times longer (2π × 4 AU) and it takes 8 years, so its speed is 4 ÷ 8 = 0.5 of the Earth’s, which is 1 ÷ √4. Farther planets move more slowly.` },
];
const scenes = [
  { id: 'orbits', title: 'Orbits and Kepler’s law', durationTicks: 500, view: [800, 650], events: ev },
  { id: 'check', title: 'Check your understanding', durationTicks: 90, view: [800, 650], events: [
    add_(0, 'check-heading', 'reflowText', [1, 0, 'Check your understanding']),
    { tick: 5, op: 'QUESTION_SHOW', question: 'q-period', policy: 0 }, { tick: 45, op: 'QUESTION_SHOW', question: 'q-speed', policy: 0 }] },
];
const source = lesson({ id: 'ref-astronomy-kepler-orbits', title: 'Orbits and Kepler’s third law', subject: 'Astronomy', chapter: 'Orbital motion', classLevel: 10,
  objectives: ['Read an orbit diagram with the Sun at the centre and distances in AU', 'Use T² = a³ to find an orbital period or a distance', 'Explain why farther planets have longer years and move more slowly'],
  sourceRefs: ['Kepler’s third law, T² = a³ with T in years and a in AU (standard astronomy textbooks); circular-orbit approximation', 'Expressions verified against independent formulas at 48 states; law checked against a standard planetary table (table values to be re-checked against a primary source before release)'],
  scenes, questions, simulations: [sim] });
console.log('wrote', write(new URL('./astronomy-kepler-orbits.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), source));
console.log(`a=${a0}: T=${f2(r0.T)} yr; verified at ${states} states + ${TABLE.length} table rows`);
