#!/usr/bin/env node
// Capability-reference inventory: for every capability the protocol declares, list the test files
// and fixtures that NAME it. Emits knowledge/capability-evidence.json.
//
// HONESTY: this is an inventory of references, not proof of coverage. A name in a test file does not
// show that the test ran, passed, or exercises the capability (it may be a comment, a list of names or
// an unrelated string). A capability with no reference is `unreferenced`; one with a reference is only
// `referenced`. A reviewer reads the listed files; the release gate never treats this as a score.
//
// Usage:
//   node tools/quality/capability-evidence.mjs            rewrite the file
//   node tools/quality/capability-evidence.mjs --check    exit 1 if stale (no write)
//
// Needs `npm run build` first (it reads the built protocol package). Match rule, deliberately strict:
// the capability name as a whole quoted token ('x', "x" or `x`). Bare substring matches are NOT used:
// 'math', 'graph', 'focus' and 'images' occur in ordinary prose and would count almost everything.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaultRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SKIP_DIRS = new Set(['node_modules', 'dist', 'reports', 'local', '.git']);
/** Bump when the match rule or output shape changes; it is part of the file so a rule change reads as drift. */
export const EVIDENCE_RULE = 'quoted-name-reference-v2';

/** Walk a directory in sorted order, yielding file paths that match an extension set. */
function* walk(dir, exts) {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full, exts);
    else if (exts.some((e) => entry.name.endsWith(e))) yield full;
  }
}

/** Repository-relative path with forward slashes on every platform. */
export function posixRelative(root, file) {
  return relative(root, file).split(sep).join('/');
}

/** True when `text` contains the capability as a whole quoted token. Pure. */
export function mentionsCapability(text, cap) {
  const esc = cap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(['"\`])${esc}\\1`).test(text);
}

function readIfText(file, binary) {
  // `.ves` is binary: decode as latin1 so a UTF-8 identifier inside stays one byte per character.
  return readFileSync(file, binary ? 'latin1' : 'utf8');
}

/**
 * Build the inventory. `capabilities` and `mandatory` come from the built protocol package (see main).
 * Deterministic: sorted walk, sorted hits, no clock. `generatedAt` is deliberately NOT written; a date
 * in the file made every day look like drift.
 */
export function deriveEvidence({ root = defaultRoot, capabilities, mandatory = [] } = {}) {
  if (!Array.isArray(capabilities) || capabilities.length === 0) throw new Error('deriveEvidence needs the capability list');
  const testRoots = [resolve(root, 'packages')];
  const fixtureRoots = [resolve(root, 'packages/test-fixtures'), resolve(root, 'packages/codec/test/goldens'), resolve(root, 'lessons')];
  const exists = (r) => { try { return statSync(r).isDirectory(); } catch { return false; } };

  // Read each file once, not once per capability.
  const collect = (roots, exts) => {
    const seen = new Map();
    for (const r of roots.filter(exists)) {
      for (const file of walk(r, exts)) {
        const rel = posixRelative(root, file);
        if (!seen.has(rel)) seen.set(rel, readIfText(file, file.endsWith('.ves')));
      }
    }
    return seen;
  };
  const tests = collect(testRoots, ['.test.ts']);
  const fixtures = collect(fixtureRoots, ['.json', '.ves', '.jsonl']);

  const perCap = capabilities.map((cap) => {
    const testHits = [...tests].filter(([, t]) => mentionsCapability(t, cap)).map(([f]) => f).sort();
    const fixtureHits = [...fixtures].filter(([, t]) => mentionsCapability(t, cap)).map(([f]) => f).sort();
    return {
      capability: cap,
      mandatory: mandatory.includes(cap),
      status: testHits.length + fixtureHits.length > 0 ? 'referenced' : 'unreferenced',
      tests: testHits,
      fixtures: fixtureHits,
    };
  });
  return {
    generatedFrom: 'packages/protocol CAPABILITIES; regenerate with `node tools/quality/capability-evidence.mjs`',
    rule: EVIDENCE_RULE,
    disclaimer: 'Name references only. Not proof a test ran, passed or exercises the capability; a person reviews the listed files.',
    summary: {
      total: perCap.length,
      referenced: perCap.filter((c) => c.status === 'referenced').length,
      unreferenced: perCap.filter((c) => c.status === 'unreferenced').map((c) => c.capability),
      referencedOnlyByFixture: perCap.filter((c) => c.tests.length === 0 && c.fixtures.length > 0).map((c) => c.capability),
    },
    capabilities: perCap,
  };
}

export function serialize(evidence) { return `${JSON.stringify(evidence, null, 2)}\n`; }

/** Compare a stored file with a fresh one, ignoring line endings (git autocrlf). Returns null when current, else a reason. */
export function staleReason(storedText, freshText) {
  const norm = (t) => t.replace(/\r\n/g, '\n');
  return norm(storedText) === norm(freshText) ? null : 'content differs from a fresh derivation';
}

async function main(argv) {
  const target = resolve(defaultRoot, 'knowledge/capability-evidence.json');
  let protocol;
  try { protocol = await import(pathToFileURL(resolve(defaultRoot, 'packages/protocol/dist/index.js')).href); }
  catch { process.stderr.write('packages/protocol/dist is missing; run `npm run build` first\n'); process.exit(2); }
  const { CAPABILITIES, MANDATORY_CAPABILITIES } = protocol;

  // The registry is generated from the same source; if the built package disagrees, dist is stale.
  try {
    const registry = JSON.parse(readFileSync(resolve(defaultRoot, 'knowledge/capabilities.json'), 'utf8'));
    if (JSON.stringify(registry.capabilities) !== JSON.stringify([...CAPABILITIES])) {
      process.stderr.write('packages/protocol/dist disagrees with knowledge/capabilities.json; run `npm run build`\n');
      process.exit(2);
    }
  } catch (e) { if (e && e.code !== 'ENOENT') throw e; }

  const text = serialize(deriveEvidence({ capabilities: [...CAPABILITIES], mandatory: [...MANDATORY_CAPABILITIES] }));
  if (argv.includes('--check')) {
    let current;
    try { current = readFileSync(target, 'utf8'); }
    catch { process.stderr.write(`${target} is missing; run capability-evidence.mjs\n`); process.exit(1); }
    const why = staleReason(current, text);
    if (why) { process.stderr.write(`${target} is stale (${why}); regenerate with capability-evidence.mjs\n`); process.exit(1); }
    process.stdout.write('knowledge/capability-evidence.json matches\n');
  } else { writeFileSync(target, text); process.stdout.write(`wrote ${target}\n`); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
