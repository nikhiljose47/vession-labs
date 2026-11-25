import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROTOCOL_MAJOR, PROTOCOL_MINOR } from '@vession/protocol';

/** Anything not actually executed is NOT RUN and can never satisfy a gate (spec 08 section 5). */
export type CheckStatus = 'PASS' | 'FAIL' | 'NOT RUN';
export interface Check { name: string; status: CheckStatus; detail: string }

/** The subset of spec 08 section 5 that E01 can honestly fill; the rest is added by later tasks. */
export interface RunReport {
  runId: string;
  command: string;
  gitCommit: string;
  runtimeVersion: string;
  protocolVersion: string;
  lessonId: string | null;
  environment: { node: string; platform: string };
  commands: string[];
  checks: Check[];
  artifacts: string[];
  openIssues: string[];
  /**
   * Who found what, kept apart (spec 07 section 5): what the machine measured, what a person
   * judged, and what a model judged. Only the first is ever filled automatically.
   */
  findings?: { automated: string[]; human: string[]; modelJudged: string[] };
  /** Extra readable sections for report.md; machine-readable data lives in sibling files. */
  extra?: { title: string; lines: string[] }[];
  decision: 'BLOCKED' | 'OK';
}

export const hasFailure = (checks: readonly Check[]): boolean => checks.some((c) => c.status === 'FAIL');

/** A sortable UTC id such as 20261125-143005-create. Reports are never overwritten. */
export function newRunId(command: string, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${stamp}-${command}`;
}

function git(root: string, ...args: string[]): string {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return 'unknown'; }
}

export function baseReport(root: string, command: string, lessonId: string | null, commands: string[]): RunReport {
  let runtimeVersion = 'unknown';
  try {
    runtimeVersion = String((JSON.parse(readFileSync(join(root, 'packages', 'runtime', 'package.json'), 'utf8')) as { version?: string }).version ?? 'unknown');
  } catch { /* reported as unknown */ }
  return {
    runId: newRunId(command), command, gitCommit: git(root, 'rev-parse', 'HEAD'), runtimeVersion,
    protocolVersion: `${PROTOCOL_MAJOR}.${PROTOCOL_MINOR}`, lessonId,
    environment: { node: process.version, platform: process.platform },
    commands, checks: [], artifacts: [], openIssues: [], decision: 'BLOCKED',
  };
}

/** Create reports/<runId>/ (suffixing on collision so a failed run is kept) and return its path. */
export function createRunDir(root: string, report: RunReport): string {
  const base = join(root, 'reports');
  let id = report.runId;
  for (let n = 2; existsSync(join(base, id)); n++) id = `${report.runId}-${n}`;
  report.runId = id;
  const dir = join(base, id);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function renderMarkdown(report: RunReport): string {
  const rows = report.checks.map((c) => `| ${c.name} | ${c.status} | ${c.detail.replace(/\|/g, '\\|')} |`);
  return [
    `# Caretaker run ${report.runId}`, '',
    `- Command: \`${report.command}\``,
    `- Lesson: ${report.lessonId ?? 'n/a'}`,
    `- Git commit: ${report.gitCommit}`,
    `- Runtime ${report.runtimeVersion}, protocol ${report.protocolVersion}, Node ${report.environment.node} (${report.environment.platform})`,
    `- Decision: **${report.decision}**`, '',
    '## Checks', '', '| Check | Status | Detail |', '|---|---|---|', ...rows, '',
    '## Artifacts', '', ...(report.artifacts.length ? report.artifacts.map((a) => `- ${a}`) : ['None.']), '',
    '## Open issues', '', ...(report.openIssues.length ? report.openIssues.map((i) => `- ${i}`) : ['None.']), '',
    ...(report.findings ? ['## Findings by source', '',
      `- Automated (measured): ${report.findings.automated.length}`, ...report.findings.automated.slice(0, 40).map((f) => `  - ${f}`),
      `- Human review: ${report.findings.human.length || 'none yet (NOT RUN)'}`,
      `- Model-judged review: ${report.findings.modelJudged.length || 'none (NOT RUN)'}`, ''] : []),
    ...(report.extra ?? []).flatMap((section) => [`## ${section.title}`, '', ...section.lines, '']),
  ].join('\n');
}

export function writeReport(dir: string, report: RunReport): void {
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  writeFileSync(join(dir, 'report.md'), renderMarkdown(report));
}
