import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runCreate } from './create.js';
import { runDoctor } from './doctor.js';
import type { RunReport } from './report.js';

export interface Io { out(text: string): void; err(text: string): void }

const USAGE = `Usage: caretaker <command>

  doctor                                  check toolchain, build, secrets and paths
  create --chapter PATH --lesson ID       validate a brief, write a starter draft and a hand-off prompt

Reports are written to reports/<runId>/. Exit codes: 0 ok, 1 a gate failed, 2 usage error.
Not yet available: review, feedback, improve, knowledge, release-plan.
`;

const PLANNED = new Set(['review', 'feedback', 'improve', 'knowledge', 'release-plan', 'approve']);

function flags(args: readonly string[]): Map<string, string> | null {
  const out = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (!key?.startsWith('--') || value === undefined || value.startsWith('--') || out.has(key)) return null;
    out.set(key, value);
  }
  return out;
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
    const given = flags(rest);
    const chapter = given?.get('--chapter');
    const lesson = given?.get('--lesson');
    if (!given || given.size !== 2 || !chapter || !lesson) { io.err(USAGE); return 2; }
    const templatePath = new URL('../prompts/create-v1.md', import.meta.url);
    if (!existsSync(templatePath)) { io.err('The create prompt template is missing; reinstall the caretaker.\n'); return 1; }
    const { report, dir } = runCreate(root, { chapter, lesson, promptTemplate: readFileSync(templatePath, 'utf8') });
    return summarise(report, dir, io);
  }
  if (command && PLANNED.has(command)) { io.err(`"${command}" is planned for a later roadmap task and is not implemented yet.\n`); return 2; }
  io.err(USAGE);
  return command === undefined || command === 'help' || command === '--help' ? 0 : 2;
}
