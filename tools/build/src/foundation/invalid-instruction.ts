/** AD17 (ADR 0117) — bounded ML pilot: invalid-instruction classification. Development tooling only; never shipped, calls nothing.
 *  SYNTHETIC data only: single events from the repository's own lesson templates, unchanged (valid) or broken on purpose (invalid).
 *  The deterministic compiler is both the non-ML baseline and the final authority (`decide`): a model can flag, never accept.
 *  Splits are by source lesson, and an instruction already seen in training is dropped from evaluation. Nothing is promoted. */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compile } from '@vession/authoring';
import { splitOf } from './retrieval-eval.js';

export const PILOT_VERSION = 1;
type Event = Record<string, unknown>;
interface Lesson { scenes: { durationTicks: number; events: Event[] }[] }
export interface Example { id: string; family: string; split: 'train' | 'eval'; mutation: string; invalid: boolean; features: string[]; validatorInvalid: boolean }
export interface Metrics { n: number; accuracy: number; balancedAccuracy: number; invalidRecall: number; invalidPrecision: number; falseAccepts: number }

const without = (e: Event, key: string): Event => Object.fromEntries(Object.entries(e).filter(([k]) => k !== key));
const DEFINES = /^(ADD|SPATIAL_OBJECT)/;
/** Each returns a broken copy of the event, or null when it does not apply. Every one is invalid by construction. */
const MUTATIONS: Record<string, (e: Event, duration: number) => Event | null> = {
  'no-op': (e) => without(e, 'op'),
  'unknown-op': (e) => ({ ...e, op: 'NOT_AN_OPCODE' }),
  'no-tick': (e) => without(e, 'tick'),
  'negative-tick': (e) => ({ ...e, tick: -1 }),
  'late-tick': (e, duration) => ({ ...e, tick: duration + 1000 }),
  'text-tick': (e) => ({ ...e, tick: 'soon' }),
  'extra-field': (e) => ({ ...e, script: 'alert(1)' }),
  'missing-target': (e) => (typeof e.id === 'string' && !DEFINES.test(String(e.op)) ? { ...e, id: 'zz_missing' } : null),
};

/** What a model may see: the instruction's own shape, plus where its tick falls in the scene. */
function featuresOf(e: Event, duration: number): string[] {
  const op = String(e.op);
  const tick = e.tick;
  const where = typeof tick !== 'number' ? typeof tick : tick < 0 ? 'negative' : tick > duration ? 'late' : 'inside';
  return ['bias', `op=${op}`, `tick=${where}`, ...Object.entries(e).flatMap(([k, v]) => [`key=${k}`, `${op}.${k}:${Array.isArray(v) ? 'array' : typeof v}`])];
}

const validatorRejects = (lesson: unknown): boolean => compile(lesson).diagnostics.some((d) => d.severity === 'error');

/** The final authority. A model score can only add a warning to something the compiler already accepted. */
export function decide(lesson: unknown, modelInvalidProbability: number | null): { accepted: boolean; flagged: boolean } {
  const accepted = !validatorRejects(lesson);
  return { accepted, flagged: accepted && modelInvalidProbability !== null && modelInvalidProbability >= 0.5 };
}

export function buildExamples(sources: readonly { name: string; lesson: Lesson }[]): { examples: Example[]; skippedLessons: string[]; droppedNearDuplicates: number } {
  const all: (Example & { signature: string })[] = [], skippedLessons: string[] = [];
  for (const { name, lesson } of [...sources].sort((a, b) => a.name.localeCompare(b.name))) {
    if (validatorRejects(lesson)) { skippedLessons.push(name); continue; } // a broken template cannot supply "valid" labels
    const split = splitOf(name);
    lesson.scenes.forEach((scene, s) => scene.events.forEach((event, i) => {
      for (const [mutation, mutate] of [['none', (e: Event) => e] as const, ...Object.entries(MUTATIONS)]) {
        const changed = mutate(event, scene.durationTicks);
        if (!changed) continue;
        const copy = structuredClone(lesson);
        copy.scenes[s]!.events[i] = changed;
        all.push({ id: `${name}#${s}.${i}.${mutation}`, family: name, split, mutation, invalid: mutation !== 'none', features: featuresOf(changed, scene.durationTicks), validatorInvalid: mutation !== 'none' ? validatorRejects(copy) : false, signature: createHash('sha256').update(JSON.stringify(changed)).digest('hex') });
      }
    }));
  }
  const trained = new Set(all.filter((x) => x.split === 'train').map((x) => x.signature));
  const kept = all.filter((x) => x.split === 'train' || !trained.has(x.signature));
  return { examples: kept.map((x) => without(x as unknown as Event, 'signature') as unknown as Example), skippedLessons, droppedNearDuplicates: all.length - kept.length };
}

export function metrics(examples: readonly Example[], predict: (x: Example) => boolean): Metrics {
  let tp = 0, tn = 0, fp = 0, fn = 0;
  for (const x of examples) { const p = predict(x); if (x.invalid) { if (p) tp++; else fn++; } else if (p) fp++; else tn++; }
  const r = (a: number, b: number): number => (b ? +(a / b).toFixed(4) : 0);
  return { n: examples.length, accuracy: r(tp + tn, examples.length), balancedAccuracy: +((r(tp, tp + fn) + r(tn, tn + fp)) / 2).toFixed(4), invalidRecall: r(tp, tp + fn), invalidPrecision: r(tp, tp + fp), falseAccepts: fn };
}

/** Logistic regression over shape features, class-balanced, fixed order and no randomness, so a rerun gives the same weights. */
export function train(examples: readonly Example[], epochs = 40, rate = 0.1): Map<string, number> {
  const weights = new Map<string, number>();
  const positives = examples.filter((x) => x.invalid).length;
  const weightOf = (invalid: boolean): number => examples.length / (2 * Math.max(1, invalid ? positives : examples.length - positives));
  for (let epoch = 0; epoch < epochs; epoch++) for (const x of examples) {
    const step = (rate / (1 + epoch * 0.2)) * weightOf(x.invalid) * ((x.invalid ? 1 : 0) - score(weights, x));
    for (const f of x.features) weights.set(f, (weights.get(f) ?? 0) + step);
  }
  return weights;
}
export const score = (weights: ReadonlyMap<string, number>, x: Example): number => 1 / (1 + Math.exp(-x.features.reduce((s, f) => s + (weights.get(f) ?? 0), 0)));

export function runPilot(sources: readonly { name: string; lesson: Lesson }[]): { report: Record<string, unknown>; examples: Example[]; weights: Map<string, number> } {
  const started = performance.now();
  const { examples, skippedLessons, droppedNearDuplicates } = buildExamples(sources);
  const training = examples.filter((x) => x.split === 'train'), held = examples.filter((x) => x.split === 'eval');
  const families = (xs: Example[]): string[] => [...new Set(xs.map((x) => x.family))].sort();
  if (!training.length || !held.length) throw new Error('not enough lesson families for a held-out split');
  const weights = train(training);
  const manifest = {
    format: 'vession.ml.invalid-instruction/1', pilotVersion: PILOT_VERSION, origin: 'synthetic', rights: 'original repository lesson templates; no personal, restricted or reviewed-content records',
    families: { train: families(training), eval: families(held) }, counts: { train: training.length, eval: held.length }, skippedLessons, droppedNearDuplicates,
    examplesSha256: createHash('sha256').update(JSON.stringify(examples)).digest('hex'),
  };
  const report = {
    manifest,
    onHeldOutLessons: {
      majorityClass: metrics(held, () => true),
      validatorBaseline: metrics(held, (x) => x.validatorInvalid),
      candidate: metrics(held, (x) => score(weights, x) >= 0.5),
    },
    candidateMissesByMutation: Object.fromEntries(Object.keys(MUTATIONS).map((m) => [m, held.filter((x) => x.mutation === m && score(weights, x) < 0.5).length])),
    model: { kind: 'logistic-regression', epochs: 40, features: weights.size, sha256: createHash('sha256').update(JSON.stringify([...weights])).digest('hex') },
    compute: { device: 'cpu', seconds: +((performance.now() - started) / 1000).toFixed(2), cost: 'local machine only; no paid service' },
    realDataTraining: 'NOT RUN (no record is published with training rights)',
    promotion: 'none: the compiler stays the only authority; owner review is needed before any use',
  };
  return { report, examples, weights };
}

/** `node tools/build/dist/foundation/invalid-instruction.js` from the repository root; writes the private report under local/ml/. */
function main(): void {
  const sources = ['lessons/templates', 'lessons/templates/interactive', 'lessons/examples'].flatMap((dir) =>
    readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ name: `${dir}/${f}`, lesson: JSON.parse(readFileSync(join(dir, f), 'utf8')) as Lesson })));
  const { report, examples, weights } = runPilot(sources);
  const out = 'local/ml/invalid-instruction';
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
  writeFileSync(join(out, 'examples.jsonl'), examples.map((x) => JSON.stringify(x)).join('\n'));
  writeFileSync(join(out, 'model.json'), JSON.stringify([...weights]));
  process.stdout.write(`${JSON.stringify(report, null, 1)}
`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
