// Quick Experiment: the pure state of its one page. No DOM, no network.
//
// It is a separate front door, not a separate engine. The page collects an experiment (question, apparatus, steps, result); `experimentDraft` turns it
// into the ordinary Quick Teacher draft with the `experiment` approach of the shared policy (teaching-policy.mjs), and from there the same request,
// prompt, checks, timing and compiler as every other lesson run unchanged. The experiment has its own stored draft, so it never replaces the
// lesson a teacher has open in Quick Teacher.
import { LIMITS } from './teaching-request.mjs';
import { audienceText, checkDraft, emptyDraft } from './teacher-flow.mjs';

export const EXPERIMENT_KEY = 'vession.experiment.v1.draft';
export const EXPERIMENT_ROUTE = '/create/experiment';
/** The shared lesson workspace (explain.js), told to read the experiment instead of the Quick Teacher draft. */
export const EXPERIMENT_MAKE = '/create/explanation?teacher=4&from=experiment';

export const LEVELS = Object.freeze([...Array.from({ length: 12 }, (_, i) => [String(i + 1), `Class ${i + 1}`]), ['degree', 'College']]);
export const SUBJECTS = Object.freeze(['Physics', 'Chemistry', 'Biology', 'Science']);
/** The parts a person writes. All four are needed: Vession and the AI may not invent a result. */
export const PARTS = Object.freeze([
  { id: 'question', label: 'What does the experiment find out?', max: LIMITS.topic, hint: 'One question, for example: Does a longer pendulum swing more slowly?', missing: 'Write the question the experiment answers.' },
  { id: 'apparatus', label: 'What do you need?', max: 2000, hint: 'The things used, with sizes if they matter.', missing: 'List the things you need.' },
  { id: 'steps', label: 'What do you do?', max: 6000, hint: 'One step on each line, in order.', missing: 'Write the steps.' },
  { id: 'result', label: 'What happens, and why?', max: 6000, hint: 'Your readings or the known result. The video uses only what you write here.', missing: 'Write what happens. Vession does not make up results.' },
]);

/** Ready examples. The numbers are calculated from the stated law and say so; none is a measurement. */
export const STARTERS = Object.freeze([
  { id: 'spring', title: 'Stretching a spring', level: '9', subject: 'Physics', question: 'Does double the weight stretch a spring twice as much?',
    apparatus: 'A spring of stiffness 20 N/m, a fixed support, a ruler, a 1 N weight and a 2 N weight.',
    steps: 'Hang the spring from the support and mark where its end is.\nHang the 1 N weight, wait until it is still and read the stretch.\nTake it off and check that the spring goes back.\nHang the 2 N weight and read the stretch again.',
    result: 'Calculated with stretch = force ÷ stiffness: 1 N gives 0.05 m (5 cm) and 2 N gives 0.10 m (10 cm). Double the force gives double the stretch, because the stretch is proportional to the force (Hooke’s law). This holds only below the elastic limit of the spring.' },
  { id: 'pendulum', title: 'Swinging a pendulum', level: '9', subject: 'Physics', question: 'Does a longer pendulum swing more slowly?',
    apparatus: 'A small heavy bob, a light string, a fixed support, a ruler, a protractor and a stopwatch. String lengths 0.25 m and 1.00 m.',
    steps: 'Set the length to 0.25 m, from the support to the middle of the bob.\nPull the bob to 10 degrees and let it go without pushing.\nTime 10 full swings and divide by 10.\nKeep the bob and the angle the same, change the length to 1.00 m and repeat.',
    result: 'Calculated for small swings with T = 2π√(L/g) and g = 9.8 m/s²: about 1.0 s for 0.25 m and about 2.0 s for 1.00 m. A string four times as long takes twice as long for one swing. The mass of the bob does not appear in the formula. Timing 10 swings makes the reaction-time error smaller.' },
  { id: 'circuit', title: 'Voltage and current', level: '10', subject: 'Physics', question: 'What happens to the current when the voltage goes up?',
    apparatus: 'A low-voltage supply (2 V, 4 V and 6 V), a 10 ohm resistor, an ammeter in series, a voltmeter across the resistor, a switch and wires.',
    steps: 'Connect the supply, switch, ammeter and resistor in one loop, and the voltmeter across the resistor.\nSet 2 V, close the switch, read the ammeter and open the switch.\nRepeat with 4 V and then 6 V, with the same resistor.',
    result: 'Calculated with current = voltage ÷ resistance for 10 ohms: 0.2 A at 2 V, 0.4 A at 4 V and 0.6 A at 6 V. The current is proportional to the voltage while the temperature of the resistor stays the same (Ohm’s law). Open the switch between readings so that the resistor does not warm up.' },
]);

export const emptyExperiment = () => ({ level: '9', subject: 'Physics', question: '', apparatus: '', steps: '', result: '', ask: false });
/** Read untrusted stored data. Unknown fields are dropped. */
export function sanitizeExperiment(x) {
  const e = emptyExperiment();
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return e;
  if (LEVELS.some(([v]) => v === x.level)) e.level = x.level;
  if (SUBJECTS.includes(x.subject)) e.subject = x.subject;
  for (const p of PARTS) if (typeof x[p.id] === 'string') e[p.id] = x[p.id].slice(0, p.max);
  e.ask = x.ask === true;
  return e;
}
export const fromStarter = (id, now = emptyExperiment()) => { const s = STARTERS.find((v) => v.id === id); return s ? sanitizeExperiment({ ...s, ask: now.ask }) : now; };

export function createExperimentStore(storage) {
  return {
    load: () => { try { return sanitizeExperiment(JSON.parse(storage?.getItem(EXPERIMENT_KEY) ?? 'null')); } catch { return emptyExperiment(); } },
    save: (e) => { try { storage.setItem(EXPERIMENT_KEY, JSON.stringify(e)); return true; } catch { return false; } },
  };
}

/** Missing parts as { field, message }, in page order. */
export const checkExperiment = (e) => PARTS.filter((p) => !e[p.id].trim()).map((p) => ({ field: `xp-${p.id}`, message: p.missing }));

/** The Quick Teacher draft for this experiment. The person's words are kept exactly; only the four headings are added. */
export function experimentDraft(e) {
  const d = emptyDraft(), t = (id) => e[id].trim();
  const content = checkExperiment(e).length ? '' : `QUESTION\n${t('question')}\n\nAPPARATUS\n${t('apparatus')}\n\nSTEPS\n${t('steps')}\n\nRESULT AND REASON\n${t('result')}`;
  return { ...d, card: 'concept', path: 'quick', approach: 'experiment', aud: { ...d.aud, ...(e.level === 'degree' ? { kind: 'degree' } : { kind: 'school', class: Number(e.level) }) },
    subject: e.subject, topic: t('question'), content, interactive: e.ask, extras: false, visual: 'native' };
}
export const experimentReady = (e) => checkExperiment(e).length === 0 && checkDraft(experimentDraft(e)).ok;

/** What the workspace shows above the instructions: { label, value }. */
export const experimentRows = (e) => [
  { label: 'Experiment', value: e.question.trim() }, { label: 'Audience', value: `${audienceText(experimentDraft(e))} · ${e.subject}` },
  { label: 'Drawing', value: 'Native 2D' }, { label: 'Question at the end', value: e.ask ? 'On' : 'Off' },
];
