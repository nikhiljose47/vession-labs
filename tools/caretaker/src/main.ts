import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runReview } from './review.js';
import { runCreate } from './create.js';
import { runDoctor } from './doctor.js';
import { CommandProvider, FileProvider, loadProviderConfig, type Provider } from './provider.js';
import { MAX_REPLY_CHARS } from './reply.js';
import type { RunReport } from './report.js';

export interface Io { out(text: string): void; err(text: string): void }

const USAGE = `Usage: caretaker <command>

  doctor                                  check toolchain, build, secrets and paths
  create --chapter PATH --lesson ID       validate a brief, write a starter draft and a hand-off prompt
         [--provider]                     also ask the tool in local/caretaker.json for a draft (sends the brief and
                                          reference text to it; it may call a remote model)
         [--response FILE]                or validate a saved model reply from a file; nothing is sent anywhere
  review --lesson ID                      compile, capture screenshots and traces at five viewport sizes, measure layout
         [--source PATH] [--baseline PATH] [--scores FILE]
                                          and report; --scores is a human-filled VQI scorecard (without one VQI is NOT RUN)

Reports are written to reports/<runId>/. Exit codes: 0 ok, 1 a gate failed, 2 usage error.
Not yet available: feedback, improve, knowledge, release-plan.
`;

const PLANNED = new Set(['feedback', 'improve', 'knowledge', 'release-plan', 'approve']);

/** `--name value` pairs plus the bare switches given in `switches`. Repeats and unknown flags are errors. */
function flags(args: readonly string[], switches: readonly string[]): Map<string, string> | null {
  const out = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!key?.startsWith('--') || out.has(key)) return null;
    if (switches.includes(key)) { out.set(key, ''); continue; }
    const value = args[++i];
    if (value === undefined || value.startsWith('--')) return null;
    out.set(key, value);
  }
  return out;
}

/** A saved reply is read only from inside the repository and only up to the reply size limit. */
function readResponseFile(root: string, file: string): { text?: string; error?: string } {
  try {
    const path = realpathSync(isAbsolute(file) ? file : resolve(root, file));
    const rel = relative(realpathSync(root), path);
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return { error: 'the response file must be inside the repository' };
    const info = lstatSync(path);
    if (!info.isFile() || info.size > MAX_REPLY_CHARS) return { error: 'the response file is not a regular file within the size limit' };
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)) };
  } catch { return { error: 'the response file could not be read as UTF-8 text' }; }
}

function summarise(report: RunReport, dir: string | undefined, io: Io): number {
  for (const c of report.checks) io.out(`${c.status.padEnd(7)} ${c.name}: ${c.detail}\n`);
  if (dir) io.out(`\nReport: ${dir}\n`);
  io.out(`Decision: ${report.decision}\n`);
  return report.decision === 'OK' ? 0 : 1;
}

export async function main(argv: readonly string[], io: Io, root = fileURLToPath(new URL('../../..', import.meta.url))): Promise<number> {
  const [command, ...rest] = argv;
  if (command === 'doctor' && rest.length === 0) {
    const { report, dir } = runDoctor(root);
    return summarise(report, dir, io);
  }
  if (command === 'create') {
    const given = flags(rest, ['--provider']);
    const chapter = given?.get('--chapter');
    const lesson = given?.get('--lesson');
    const response = given?.get('--response');
    const useProvider = given?.has('--provider') ?? false;
    const known = ['--chapter', '--lesson', '--provider', '--response'];
    if (!given || !chapter || !lesson || [...given.keys()].some((k) => !known.includes(k)) || (useProvider && response !== undefined)) {
      io.err(USAGE);
      return 2;
    }
    const templates = ['create-v2.md', 'repair-v1.md'].map((name) => new URL(`../prompts/${name}`, import.meta.url));
    if (templates.some((t) => !existsSync(t))) { io.err('A prompt template is missing; reinstall the caretaker.\n'); return 1; }
    const [promptTemplate, repairTemplate] = templates.map((t) => readFileSync(t, 'utf8')) as [string, string];
    let provider: Provider | undefined;
    if (useProvider) {
      const loaded = loadProviderConfig(root);
      if (!loaded.config) { io.err(`${loaded.error ?? 'No provider is configured in local/caretaker.json.'}\nNothing was sent.\n`); return 1; }
      provider = new CommandProvider(loaded.config);
    } else if (response !== undefined) {
      const saved = readResponseFile(root, response);
      if (saved.text === undefined) { io.err(`${saved.error ?? 'Unreadable response file.'}\n`); return 1; }
      provider = new FileProvider([saved.text]);
    }
    const { report, dir } = await runCreate(root, { chapter, lesson, promptTemplate, repairTemplate, provider });
    return summarise(report, dir, io);
  }
  if (command === 'review') {
    const given = flags(rest, []);
    const lesson = given?.get('--lesson');
    const known = ['--lesson', '--source', '--baseline', '--scores'];
    if (!given || !lesson || [...given.keys()].some((k) => !known.includes(k))) { io.err(USAGE); return 2; }
    const { report, dir } = await runReview(root, {
      lesson, source: given.get('--source'), baseline: given.get('--baseline'), scores: given.get('--scores'),
      harnessDir: fileURLToPath(new URL('../harness/', import.meta.url)),
    });
    return summarise(report, dir, io);
  }
  if (command && PLANNED.has(command)) { io.err(`"${command}" is planned for a later roadmap task and is not implemented yet.\n`); return 2; }
  io.err(USAGE);
  return command === undefined || command === 'help' || command === '--help' ? 0 : 2;
}
