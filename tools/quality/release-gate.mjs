#!/usr/bin/env node
// R11 release gate: read a filled rubric file, verify every dimension carries evidence and an
// evaluator, compute the weighted VQI score, check the hard gates, and emit report.{json,md}.
// Scores and evidence are AUTHORED BY A PERSON in the input file; this script never fills a
// score or decides a dimension. A dimension without evidence or evaluator is NOT VERIFIED and
// fails the gate. Unknown is never a pass.
//
// Usage:
//   node tools/quality/release-gate.mjs <rubric.json> --out <dir> [--commit HASH]
//   node tools/quality/release-gate.mjs --template > rubric.json   emit a blank rubric

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Rubric dimensions (docs/spec/08 §4). Weights sum to 100. */
export const DIMENSIONS = Object.freeze([
  { id: 'accuracy', title: 'Mathematical/scientific accuracy', weight: 20 },
  { id: 'pedagogy', title: 'Learning objectives/pedagogy', weight: 20 },
  { id: 'visual', title: 'Visual clarity/accessibility', weight: 15 },
  { id: 'interaction', title: 'Interaction and engagement', weight: 15 },
  { id: 'pacing', title: 'Pacing/narration', weight: 10 },
  { id: 'performance', title: 'Performance/data efficiency', weight: 10 },
  { id: 'reliability', title: 'Reliability/compatibility', weight: 10 },
]);

/** Hard gates applied to a verified rubric. */
export const GATES = Object.freeze({
  minVqi: 80,
  minPerDimension: 3,
  minAccuracy: 4,
  blockersAllowed: 0,
});

/** Legal evaluator kinds per spec 08. `ai` may suggest but never approves. */
const EVALUATOR_KINDS = new Set(['human-educator', 'human-engineer', 'automated-test', 'ai-suggestion']);

/** Spec 08 §4: "Human educator owns correctness and learning review". A test or engineer cannot sign these. */
const EDUCATOR_ONLY = new Set(['accuracy', 'pedagogy']);

/** Template placeholders that must be replaced before a run can identify what it evaluated. */
const PLACEHOLDER_LESSON_IDS = new Set(['example.lesson', '']);
const PLACEHOLDER_VERSIONS = new Set(['unknown', '']);

const isText = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * An evidence reference is an http(s) URL or a file path. Any other URL scheme (javascript:, file:,
 * data:) is refused: the report is read by people and tools that may follow links.
 * A Windows drive path such as C:\x is a path, not a scheme.
 */
export function isAcceptableEvidenceRef(ref) {
  if (!isText(ref)) return false;
  const t = ref.trim();
  if (/^[a-zA-Z]:[\\/]/.test(t)) return true;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(t);
  if (!scheme) return true;
  return /^https?$/i.test(scheme[1]) && /^https?:\/\/[^\s/]+/i.test(t);
}

/**
 * @typedef {object} Row
 * @property {string} id              Dimension id (one of DIMENSIONS[].id).
 * @property {number|null} score      0..5 or null (= NOT VERIFIED).
 * @property {string[]} evidence      Paths or URLs the evaluator relied on; at least one for a score.
 * @property {string[]} evaluators    Who scored; at least one for a score. Role suffix e.g. "name <email> (role)".
 * @property {string} evaluatorKind   One of EVALUATOR_KINDS.
 * @property {string} notes           Short rationale; "" for a NOT VERIFIED row.
 */

/** @typedef {object} RubricInput
 * @property {string} lessonId
 * @property {number} lessonRevision
 * @property {string} runtimeVersion
 * @property {Row[]} rows
 * @property {string[]} blockers      Free-text blocker identifiers from feedback/incident log.
 */

/** Verify input shape; throws with a clear message on the first problem. */
export function validateRubric(rubric) {
  if (!rubric || typeof rubric !== 'object') throw new Error('rubric must be a JSON object');
  const must = (k, t) => { if (typeof rubric[k] !== t) throw new Error(`rubric.${k} must be a ${t}`); };
  must('lessonId', 'string'); must('runtimeVersion', 'string');
  if (!Number.isInteger(rubric.lessonRevision) || rubric.lessonRevision < 1) throw new Error('lessonRevision must be a positive integer');
  if (!Array.isArray(rubric.rows)) throw new Error('rows must be an array');
  if (!Array.isArray(rubric.blockers) || !rubric.blockers.every(isText)) throw new Error('blockers must be an array of non-empty strings');
  const byId = new Map(DIMENSIONS.map((d) => [d.id, d]));
  const seen = new Set();
  for (const r of rubric.rows) {
    if (!r || typeof r !== 'object') throw new Error('each row must be an object');
    if (!byId.has(r.id)) throw new Error(`unknown dimension "${r.id}"`);
    if (seen.has(r.id)) throw new Error(`dimension "${r.id}" repeated`);
    seen.add(r.id);
    if (r.score !== null && !(Number.isInteger(r.score) && r.score >= 0 && r.score <= 5)) {
      throw new Error(`row ${r.id}: score must be an integer 0..5 or null`);
    }
    if (!Array.isArray(r.evidence) || !Array.isArray(r.evaluators)) throw new Error(`row ${r.id}: evidence and evaluators must be arrays`);
    if (!r.evidence.every(isAcceptableEvidenceRef)) throw new Error(`row ${r.id}: every evidence entry must be a non-empty path or an http(s) URL`);
    if (!r.evaluators.every(isText)) throw new Error(`row ${r.id}: every evaluator must be a non-empty string`);
    if (typeof r.evaluatorKind !== 'string' || !EVALUATOR_KINDS.has(r.evaluatorKind)) {
      throw new Error(`row ${r.id}: evaluatorKind must be one of ${[...EVALUATOR_KINDS].join(', ')}`);
    }
    if (typeof r.notes !== 'string') throw new Error(`row ${r.id}: notes must be a string`);
    if (r.evaluatorKind === 'ai-suggestion' && r.score !== null) {
      // Spec 08: AI may suggest but cannot approve. A scored row must name a human or a test.
      throw new Error(`row ${r.id}: ai-suggestion cannot carry a score; a human or automated-test must sign it off`);
    }
  }
  for (const d of DIMENSIONS) if (!seen.has(d.id)) throw new Error(`row for dimension "${d.id}" is missing`);
}

/**
 * Compute per-row verification status, VQI score, gate verdicts. Pure.
 * `options.evidenceExists(ref)` lets the caller confirm that a local evidence path exists; when it
 * returns false the row is NOT VERIFIED (a missing file proves nothing). Without it, existence is
 * not checked and the report says so.
 */
export function evaluate(rubric, options = {}) {
  const byId = new Map(DIMENSIONS.map((d) => [d.id, d]));
  const exists = options.evidenceExists;
  const perRow = rubric.rows.map((r) => {
    const reasons = [];
    if (r.score === null) reasons.push('no score');
    if (r.evidence.length === 0) reasons.push('no evidence');
    if (r.evaluators.length === 0) reasons.push('no evaluator');
    if (r.evaluatorKind === 'ai-suggestion') reasons.push('ai-suggestion cannot verify');
    if (EDUCATOR_ONLY.has(r.id) && r.evaluatorKind !== 'human-educator') reasons.push('requires human-educator');
    if (exists) {
      for (const e of r.evidence) {
        if (!/^https?:\/\//i.test(e.trim()) && !exists(e.trim())) reasons.push(`evidence not found: ${e}`);
      }
    }
    const verified = reasons.length === 0;
    const dim = byId.get(r.id);
    const contribution = verified ? (dim.weight * r.score) / 5 : 0;
    const warnings = r.evaluators.some((e) => !/\([^)]+\)\s*$/.test(e)) ? ['evaluator has no role suffix "(role)"'] : [];
    return { id: r.id, title: dim.title, weight: dim.weight, score: r.score, verified, reasons, warnings, contribution: Math.round(contribution * 1000) / 1000 };
  });
  const allVerified = perRow.every((r) => r.verified);
  const vqi = allVerified ? perRow.reduce((n, r) => n + r.contribution, 0) : null;
  const perDimOk = perRow.every((r) => r.verified && r.score >= GATES.minPerDimension);
  const accuracyRow = perRow.find((r) => r.id === 'accuracy');
  const accuracyOk = !!accuracyRow && accuracyRow.verified && accuracyRow.score >= GATES.minAccuracy;
  const blockersOk = rubric.blockers.length === GATES.blockersAllowed;
  const vqiOk = vqi !== null && vqi >= GATES.minVqi;
  const identified = !PLACEHOLDER_LESSON_IDS.has(rubric.lessonId.trim()) && !PLACEHOLDER_VERSIONS.has(rubric.runtimeVersion.trim().toLowerCase());
  const gates = { allVerified, vqiOk, perDimOk, accuracyOk, blockersOk, identified };
  return {
    perRow,
    vqi,
    gates,
    evidenceChecked: typeof exists === 'function',
    passed: allVerified && vqiOk && perDimOk && accuracyOk && blockersOk && identified,
  };
}

/** Render a terse Markdown report. Nothing is invented; numbers are what `evaluate` returned. */
export function toMarkdown(rubric, verdict, meta) {
  const line = (s) => s + '\n';
  const one = (t) => String(t).replace(/[\r\n|]+/g, ' ');
  const out = [];
  out.push(line(`# Release gate — ${one(rubric.lessonId)} r${rubric.lessonRevision}`));
  out.push(line(`- Runtime: ${one(rubric.runtimeVersion)}`));
  out.push(line(`- Commit: ${meta.gitCommit ? `${one(meta.gitCommit)}${meta.gitDirty ? ' (working tree has uncommitted changes)' : ''}` : 'NOT RECORDED'}`));
  out.push(line(`- Local evidence files checked for existence: ${verdict.evidenceChecked ? 'yes' : 'NO (not checked)'}`));
  out.push(line(`- Generated: ${meta.generatedAt}`));
  out.push(line(''));
  out.push(line(`## Verdict: ${verdict.passed ? 'PASS' : 'FAIL'}`));
  out.push(line(`- VQI: ${verdict.vqi === null ? 'NOT VERIFIED' : verdict.vqi.toFixed(1)} / 100 (gate ≥ ${GATES.minVqi})`));
  out.push(line(`- All verified: ${verdict.gates.allVerified ? 'yes' : 'no'}`));
  out.push(line(`- Every dimension ≥ ${GATES.minPerDimension}: ${verdict.gates.perDimOk ? 'yes' : 'no'}`));
  out.push(line(`- Accuracy ≥ ${GATES.minAccuracy}: ${verdict.gates.accuracyOk ? 'yes' : 'no'}`));
  out.push(line(`- Lesson and runtime identified: ${verdict.gates.identified ? 'yes' : 'no (template placeholder)'}`));
  out.push(line(`- Blockers = 0: ${verdict.gates.blockersOk ? 'yes' : `no (${rubric.blockers.length})`}`));
  out.push(line(''));
  out.push(line('## Dimensions'));
  out.push(line(''));
  out.push(line('| Dimension | Weight | Score | Verified | Contribution | Why not verified |'));
  out.push(line('|---|---:|---:|:---:|---:|---|'));
  for (const r of verdict.perRow) {
    const score = r.score === null ? 'NOT VERIFIED' : String(r.score);
    out.push(line(`| ${r.title} | ${r.weight} | ${score} | ${r.verified ? '✓' : '✗'} | ${r.contribution.toFixed(1)} | ${one(r.reasons.join('; '))} |`));
  }
  if (rubric.blockers.length > 0) {
    out.push(line(''));
    out.push(line('## Blockers'));
    for (const b of rubric.blockers) out.push(line(`- ${one(b)}`));
  }
  return out.join('');
}

function emitTemplate() {
  const rows = DIMENSIONS.map((d) => ({
    id: d.id, score: null, evidence: [], evaluators: [], evaluatorKind: 'human-educator', notes: '',
  }));
  const template = {
    lessonId: 'example.lesson',
    lessonRevision: 1,
    runtimeVersion: 'unknown',
    rows,
    blockers: [],
  };
  process.stdout.write(`${JSON.stringify(template, null, 2)}\n`);
}

function gitCommit() {
  try { return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); }
  catch { return null; }
}

function gitDirty() {
  try { return execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().length > 0; }
  catch { return null; }
}

function fail(message, code = 2) { process.stderr.write(`${message}\n`); process.exit(code); }

/** Value of a `--flag value` pair; undefined when absent, null when the value is missing. */
function flagValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? null : v;
}

function main(argv) {
  if (argv.includes('--template')) return emitTemplate();
  const valued = new Set(['--out', '--commit']);
  const input = argv.find((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));
  if (!input) fail('usage: release-gate.mjs <rubric.json> --out <dir> [--commit HASH] [--force]');
  const out = flagValue(argv, '--out');
  if (!out) fail('--out <dir> is required');
  const outDir = resolve(out);
  const commitFlag = flagValue(argv, '--commit');
  if (commitFlag === null) fail('--commit needs a value');
  const commit = commitFlag ?? gitCommit();

  let rubric;
  try {
    rubric = JSON.parse(readFileSync(resolve(input), 'utf8'));
    validateRubric(rubric);
  } catch (e) { fail(`input error: ${e instanceof Error ? e.message : String(e)}`); }

  // Evidence paths are resolved against the working directory, then the rubric's own folder.
  const base = dirname(resolve(input));
  const evidenceExists = (p) => existsSync(resolve(p)) || existsSync(resolve(base, p));
  const verdict = evaluate(rubric, { evidenceExists });
  const meta = { gitCommit: commit, gitDirty: commitFlag ? null : gitDirty(), generatedAt: new Date().toISOString() };
  // Spec 08 section 5: keep failed runs, do not overwrite. A new run needs a new directory (or --force).
  if (!argv.includes('--force') && (existsSync(resolve(outDir, 'report.json')) || existsSync(resolve(outDir, 'report.md')))) {
    fail(`${outDir} already holds a report; use a new --out directory (or --force to replace it)`);
  }
  mkdirSync(outDir, { recursive: true });
  const reportJson = { rubric, verdict, meta, gates: GATES };
  writeFileSync(resolve(outDir, 'report.json'), `${JSON.stringify(reportJson, null, 2)}\n`);
  writeFileSync(resolve(outDir, 'report.md'), toMarkdown(rubric, verdict, meta));
  process.stdout.write(`${verdict.passed ? 'PASS' : 'FAIL'} VQI=${verdict.vqi ?? 'NOT VERIFIED'} -> ${outDir}\n`);
  process.exit(verdict.passed ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
