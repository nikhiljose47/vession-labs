import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The model boundary (spec 07 section 1). A provider turns a prompt into text and nothing more:
 * it never receives file or network capabilities from us, and everything it returns is untrusted
 * data that `reply.ts` parses and validates before anything is used.
 *
 * `review` and `proposePatch` (spec 07) are declared for later tasks (E04, E05). No provider
 * implements them yet, so callers must treat them as absent.
 */
export interface GenerateRequest { prompt: string; signal?: AbortSignal }
/** Owner declarations, not verified model abilities. The command transport currently sends text only. */
export interface ProviderCapabilities {
  textReasoning: boolean;
  structuredOutput: boolean;
  imageAnalysis: boolean;
  audioAnalysis: boolean;
  contextChars: number;
  estimatedInrPerMillionChars?: number;
}
export const TEXT_CAPABILITIES: ProviderCapabilities = {
  textReasoning: true, structuredOutput: false, imageAnalysis: false, audioAnalysis: false, contextChars: 100_000,
};
export interface Provider {
  readonly id: string;
  /** True when chapter material leaves this machine (a configured tool may call a remote model). */
  readonly external: boolean;
  readonly capabilities?: ProviderCapabilities;
  generate(request: GenerateRequest): Promise<string>;
  review?(evidence: unknown, rubric: string): Promise<string>;
  proposePatch?(task: string): Promise<string>;
}

export interface CommandConfig {
  type: 'command';
  command: string;
  args: string[];
  timeoutSeconds: number;
  /** Names of environment variables to hand to the tool, e.g. its own API key. Values are never logged. */
  passEnv: string[];
  capabilities?: ProviderCapabilities;
}
export type ProviderConfig = CommandConfig;

const MAX_OUTPUT_BYTES = 4_000_000;
const MAX_ARGS = 50;
const MAX_ARG = 1000;
const MIN_TIMEOUT = 5;
const MAX_TIMEOUT = 900;
const BASE_ENV = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'LANG'];
const ENV_NAME_RE = /^[A-Z][A-Z0-9_]*$/;

/**
 * Read `local/caretaker.json` (git-ignored). Strict: unknown keys and malformed values are errors,
 * so a typo cannot silently widen what is handed to a tool. Returns `config: undefined` with no
 * error when no file exists, meaning manual mode.
 */
export function loadProviderConfig(root: string): { config?: ProviderConfig; error?: string } {
  const path = join(root, 'local', 'caretaker.json');
  if (!existsSync(path)) return {};
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { return { error: 'local/caretaker.json is not valid JSON' }; }
  const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(raw) || Object.keys(raw).some((k) => k !== 'provider')) return { error: 'local/caretaker.json must contain only a "provider" object' };
  const p = raw['provider'];
  if (!obj(p)) return { error: 'provider must be an object' };
  const allowed = ['type', 'command', 'args', 'timeoutSeconds', 'passEnv', 'capabilities'];
  const unknown = Object.keys(p).find((k) => !allowed.includes(k));
  if (unknown) return { error: `provider: unknown field "${unknown}"` };
  if (p['type'] !== 'command') return { error: 'provider.type must be "command"' };
  const command = p['command'];
  if (typeof command !== 'string' || command === '' || command.length > MAX_ARG || /[\r\n\0]/.test(command)) return { error: 'provider.command must be a single-line executable path or name' };
  const args = p['args'] ?? [];
  if (!Array.isArray(args) || args.length > MAX_ARGS || args.some((a) => typeof a !== 'string' || a.length > MAX_ARG || a.includes('\0'))) return { error: 'provider.args must be a list of text arguments' };
  const timeoutSeconds = p['timeoutSeconds'] ?? 120;
  if (typeof timeoutSeconds !== 'number' || !Number.isInteger(timeoutSeconds) || timeoutSeconds < MIN_TIMEOUT || timeoutSeconds > MAX_TIMEOUT) return { error: `provider.timeoutSeconds must be an integer from ${MIN_TIMEOUT} to ${MAX_TIMEOUT}` };
  const passEnv = p['passEnv'] ?? [];
  if (!Array.isArray(passEnv) || passEnv.length > 20 || passEnv.some((n) => typeof n !== 'string' || !ENV_NAME_RE.test(n))) return { error: 'provider.passEnv must be a list of UPPER_CASE variable names' };
  let capabilities: ProviderCapabilities | undefined;
  if (p['capabilities'] !== undefined) {
    const c = p['capabilities'];
    const keys = ['textReasoning', 'structuredOutput', 'imageAnalysis', 'audioAnalysis', 'contextChars', 'estimatedInrPerMillionChars'];
    if (!obj(c) || Object.keys(c).some(k => !keys.includes(k)) ||
        keys.slice(0, 4).some(k => typeof c[k] !== 'boolean') ||
        !Number.isSafeInteger(c['contextChars']) || Number(c['contextChars']) < 1000 || Number(c['contextChars']) > 500_000 ||
        (c['estimatedInrPerMillionChars'] !== undefined && (typeof c['estimatedInrPerMillionChars'] !== 'number' ||
          !Number.isFinite(c['estimatedInrPerMillionChars']) || c['estimatedInrPerMillionChars'] < 0))) {
      return { error: 'provider.capabilities must declare four booleans, contextChars (1000..500000), and optional nonnegative estimatedInrPerMillionChars' };
    }
    capabilities = c as unknown as ProviderCapabilities;
  }
  return { config: { type: 'command', command, args: args as string[], timeoutSeconds, passEnv: passEnv as string[], capabilities } };
}

/** Runs a configured local tool with the prompt on stdin and returns its stdout. */
export class CommandProvider implements Provider {
  async review(evidence: unknown, rubric: string): Promise<string> {
    if (!this.capabilities.imageAnalysis) throw new Error('Provider does not declare image analysis');
    // The configured executable must implement this JSON image envelope, not a text-only CLI.
    return this.generate({ prompt: JSON.stringify({ format: 'vession.vision-review.v1', rubric, evidence }) });
  }
  readonly id: string;
  readonly external = true;
  readonly capabilities: ProviderCapabilities;
  constructor(private readonly config: CommandConfig, private readonly env: NodeJS.ProcessEnv = process.env) {
    this.capabilities = { ...(config.capabilities ?? TEXT_CAPABILITIES) };
    this.id = `command:${config.command.split(/[\\/]/).pop() ?? config.command}`;
  }

  generate(request: GenerateRequest): Promise<string> {
    const env: NodeJS.ProcessEnv = {};
    // Only the basics plus names the owner listed; the tool never inherits the whole environment.
    for (const name of [...BASE_ENV, ...this.config.passEnv]) if (this.env[name] !== undefined) env[name] = this.env[name];
    return new Promise((resolve, reject) => {
      const timeout = AbortSignal.timeout(this.config.timeoutSeconds * 1000);
      const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
      // shell:false, so arguments are never re-parsed. On Windows this means .cmd shims will not
      // run; point `command` at the real executable.
      const child = spawn(this.config.command, this.config.args, { env, shell: false, windowsHide: true, signal, stdio: ['pipe', 'pipe', 'ignore'] });
      const chunks: Buffer[] = [];
      let size = 0;
      let tooBig = false;
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_OUTPUT_BYTES) { tooBig = true; child.kill(); return; }
        chunks.push(chunk);
      });
      child.on('error', (error: NodeJS.ErrnoException) => {
        if (timeout.aborted) reject(new Error(`the tool did not finish within ${this.config.timeoutSeconds} seconds`));
        else if (error.code === 'ENOENT') reject(new Error('the configured tool was not found'));
        else reject(new Error('the configured tool could not be started'));
      });
      child.on('close', (code) => {
        if (tooBig) return reject(new Error('the tool produced more output than the limit'));
        if (code !== 0) {
          // A tool's own error line ("Not logged in", "rate limited") is what lets the owner fix
          // it. Show one short, sanitised line of it; never the whole output, which could be a
          // model reply or an echo of the prompt.
          const first = Buffer.concat(chunks).toString('utf8').split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
          // eslint-disable-next-line no-control-regex
          const hint = first.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
          return reject(new Error(`the tool exited with code ${String(code)}${hint ? ` (it said: "${hint}")` : ''}`));
        }
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
      child.stdin.on('error', () => { /* the tool closed stdin early; its exit code reports it */ });
      child.stdin.end(request.prompt);
    });
  }
}

/** Replays a saved model reply: the manual round trip, and a deterministic stand-in under test. */
export class FileProvider implements Provider {
  readonly id = 'file';
  readonly external = false;
  constructor(private readonly replies: readonly string[]) {}
  private next = 0;
  generate(): Promise<string> {
    const reply = this.replies[Math.min(this.next++, this.replies.length - 1)];
    return reply === undefined ? Promise.reject(new Error('no saved reply is available')) : Promise.resolve(reply);
  }
}
