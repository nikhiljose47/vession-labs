import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { findBrowser } from './cdp.js';
import { loadProviderConfig } from './provider.js';
import { baseReport, createRunDir, hasFailure, writeReport, type Check, type RunReport } from './report.js';

/** Credential shapes that must never be committed. Deliberately specific, to avoid false alarms. */
const SECRET_PATTERNS: readonly [string, RegExp][] = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['API key (sk- prefix)', /\bsk-[A-Za-z0-9_-]{20,}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
];
const MAX_SCAN_BYTES = 1_000_000;

function trackedFiles(root: string): string[] | null {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64_000_000 }).split('\0').filter(Boolean);
  } catch { return null; }
}

/** Scan tracked text files for credential shapes. Reports file and kind only, never the value. */
export function scanForSecrets(root: string): { files: number; hits: string[] } | null {
  const files = trackedFiles(root);
  if (!files) return null;
  const hits: string[] = [];
  let scanned = 0;
  for (const rel of files) {
    const path = join(root, rel);
    let size: number;
    try { size = statSync(path).size; } catch { continue; }
    if (size > MAX_SCAN_BYTES) continue;
    const text = readFileSync(path, 'latin1');
    if (text.includes('\0')) continue;
    scanned++;
    for (const [kind, pattern] of SECRET_PATTERNS) if (pattern.test(text)) hits.push(`${rel}: ${kind}`);
  }
  return { files: scanned, hits };
}

export function runDoctor(root: string): { report: RunReport; dir: string } {
  const report = baseReport(root, 'doctor', null, ['caretaker doctor']);
  const add = (name: string, status: Check['status'], detail: string): void => { report.checks.push({ name, status, detail }); };

  const major = Number(process.versions.node.split('.')[0]);
  add('Node version', major >= 22 ? 'PASS' : 'FAIL', `Node ${process.version}; 22 or newer required`);

  const built = ['protocol', 'codec', 'authoring'].filter((p) => !existsSync(join(root, 'packages', p, 'dist', 'index.js')));
  add('Workspace build', built.length === 0 ? 'PASS' : 'FAIL',
    built.length === 0 ? 'protocol, codec and authoring are built' : `not built: ${built.join(', ')}; run npm run build`);

  // The provider is optional: the manual hand-off path needs no key (spec 07 section 1).
  // The config is validated here but never run, so doctor makes no call and sends nothing.
  const loaded = loadProviderConfig(root);
  if (loaded.error) add('AI provider', 'FAIL', loaded.error);
  else if (loaded.config) {
    add('AI provider', 'PASS', `configured: ${loaded.config.command.split(/[\\/]/).pop() ?? 'tool'}, ${loaded.config.args.length} argument(s), `
      + `${loaded.config.passEnv.length} environment name(s) passed; not run. Use create --provider to send material`);
  } else add('AI provider', 'PASS', 'none configured; the manual hand-off adapter is used. No key is required');

  // Optional: only `review` capture needs a browser; the manual and compile paths do not.
  const browser = findBrowser();
  if (browser) add('Browser for rendering', 'PASS', `found ${browser.split(/[\\/]/).pop() ?? 'a browser'}; review capture is available`);
  else add('Browser for rendering', 'NOT RUN', 'no Chrome or Edge found; review cannot capture screenshots (set VESSION_BROWSER)');

  const ignore = existsSync(join(root, '.gitignore')) ? readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/) : [];
  const unignored = ['local/', 'reports/', '.env'].filter((p) => !ignore.includes(p));
  add('Private paths ignored', unignored.length === 0 ? 'PASS' : 'FAIL',
    unignored.length === 0 ? 'local/, reports/ and .env are git-ignored' : `not in .gitignore: ${unignored.join(', ')}`);

  const tracked = trackedFiles(root);
  const envTracked = tracked?.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.example')) ?? [];
  const scan = scanForSecrets(root);
  if (!scan) add('No secrets in repository', 'NOT RUN', 'not a git checkout, or git is unavailable');
  else {
    const problems = [...envTracked.map((f) => `${f}: tracked env file`), ...scan.hits];
    add('No secrets in repository', problems.length === 0 ? 'PASS' : 'FAIL',
      problems.length === 0 ? `${scan.files} tracked text files scanned for credential patterns` : problems.join('; '));
  }

  report.decision = hasFailure(report.checks) ? 'BLOCKED' : 'OK';
  const dir = createRunDir(root, report);
  writeReport(dir, report);
  return { report, dir };
}
