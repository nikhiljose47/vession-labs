/**
 * Host commands, protocol version 1 (Teacher V4, ADR 0145). Public, portable, framework-free.
 *
 * WHAT THIS IS. A student presses a button in the player ("Notify my tutor", "Similar problems", "When is my next
 * class?"). The player turns that into a typed `CommandRequest` and hands it to the HOST application (your school or
 * tutoring app) through one async handler. The host does the real work with its own services and returns a typed
 * `CommandResult`. Vession never contacts your servers, never stores accounts, schedules or messages, and never sends
 * credentials or personal records. Identity, authorisation and delivery belong to the host.
 *
 * WHO OWNS WHAT.
 * - The host registers ONLY the commands it really implements (`registerCommands`). An unregistered command is never
 *   shown to the student. Registration may change at any time (after login, on lesson change).
 * - The host authenticates the user and checks permissions on every request. Nothing in a request is trusted for
 *   identity: lesson ids, tutor ids and context come from lesson data, which is untrusted.
 * - The player sends a request ONLY after an explicit student action, never on play, seek or timer, and never from
 *   lesson content. Side-effect commands (notify, call, book, report) are confirmed by the student first.
 * - The broker (this module) validates parameters before sending and every reply after receiving, correlates replies
 *   by `requestId`, times out, cancels on dispose or lesson change, drops stale or duplicate replies, and makes
 *   retries of one action idempotent. Reply content is data: no HTML, script or URL from a reply is ever executed.
 *
 * Local learning controls (speed, pause, replay, captions, next concept, working only) are player methods, not host
 * commands. Optional scenarios packed in the lesson (OFFER, ADR 0144) are local too.
 *
 * Units: `tick` is lesson time in 0.1 s steps; timeouts are milliseconds.
 */
import { checkAudience, TEACHING_ID_RE, type AudienceDescriptor } from '@vession/protocol';

export const COMMAND_PROTOCOL_VERSION = 1 as const;

// ---------------------------------------------------------------------------------------------------------- vocabulary

/** Kinds of successful result data. A descriptor lists which kinds it may return; any other kind is refused. */
export type ResultKind = 'acknowledgement' | 'text' | 'questions' | 'lessonRef' | 'scenarioRef' | 'schedule' | 'hostAction';
export const RESULT_KINDS: readonly ResultKind[] = ['acknowledgement', 'text', 'questions', 'lessonRef', 'scenarioRef', 'schedule', 'hostAction'];

/** Context fields a command can require. If a required field is unknown at the current moment the command is hidden. */
export type ContextField = 'sceneId' | 'conceptId' | 'problemId' | 'topicId' | 'courseId' | 'subjectId';

/** Declarative, bounded parameter rules. The only validation language: no regexes or code from a host or lesson. */
export type ParamSpec =
  | { type: 'string'; maxLength: number; minLength?: number; optional?: boolean }
  | { type: 'integer'; min: number; max: number; optional?: boolean }
  | { type: 'enum'; values: readonly string[]; optional?: boolean }
  | { type: 'datetime'; optional?: boolean }
  | { type: 'answer'; optional?: boolean };

/** A typed student answer for CHECK_ANSWER: exactly one of the shapes the player's question surface supports. */
export type StudentAnswer = { kind: 'choice'; index: number } | { kind: 'multi'; indices: number[] } | { kind: 'numeric'; value: number; unit?: string };

export const DIFFICULTIES = ['easier', 'same', 'harder'] as const;
const COUNT = { type: 'integer', min: 1, max: 10 } as const;
const ID = (optional = false): ParamSpec => ({ type: 'string', minLength: 1, maxLength: 64, optional });
const TEXT = (max: number, optional = false): ParamSpec => ({ type: 'string', minLength: 1, maxLength: max, optional });

interface BuiltinSpec { params: Record<string, ParamSpec>; results: readonly ResultKind[]; sideEffect: boolean; context?: readonly ContextField[] }

/**
 * The built-in commands (TV4-03 §5). Parameters are in addition to the shared `context`. Counts are 1–10, free text is
 * bounded, ids are 1–64 chars. `sideEffect: true` means the player asks the student to confirm before sending and the
 * broker never re-sends automatically.
 */
export const BUILTIN_COMMANDS = Object.freeze({
  CALL_TUTOR: { params: { tutorId: ID(true), reason: TEXT(300, true) }, results: ['hostAction', 'acknowledgement'], sideEffect: true },
  NOTIFY_TUTOR: { params: { tutorId: ID(true), message: TEXT(1000) }, results: ['acknowledgement'], sideEffect: true },
  ASK_QUESTION: { params: { question: TEXT(1000), topicId: ID(true) }, results: ['text', 'lessonRef', 'scenarioRef'], sideEffect: false },
  EXPLAIN_AGAIN: { params: { segmentId: ID(true) }, results: ['text', 'lessonRef', 'scenarioRef'], sideEffect: false, context: ['sceneId'] },
  ALTERNATIVE_EXPLANATION: { params: { conceptId: ID(), method: TEXT(60, true) }, results: ['scenarioRef', 'lessonRef', 'text'], sideEffect: false },
  SIMPLIFY: { params: { conceptId: ID(), detailLevel: { type: 'integer', min: 1, max: 3, optional: true } }, results: ['scenarioRef', 'text'], sideEffect: false },
  EXPLAIN_DEEPER: { params: { conceptId: ID(), detailLevel: { type: 'integer', min: 1, max: 3, optional: true } }, results: ['scenarioRef', 'text'], sideEffect: false },
  GET_HINT: { params: { problemId: ID(), hintLevel: { type: 'integer', min: 1, max: 5 } }, results: ['text', 'scenarioRef'], sideEffect: false },
  GENERATE_PROBLEM: { params: { topicId: ID(), difficulty: { type: 'enum', values: DIFFICULTIES }, count: COUNT }, results: ['questions', 'lessonRef'], sideEffect: false },
  SIMILAR_PROBLEMS: { params: { problemId: ID(), difficulty: { type: 'enum', values: DIFFICULTIES }, count: COUNT }, results: ['questions', 'lessonRef'], sideEffect: false },
  CHECK_ANSWER: { params: { problemId: ID(), answer: { type: 'answer' } }, results: ['text'], sideEffect: false },
  SHOW_SCENARIO: { params: { scenarioId: ID() }, results: ['scenarioRef', 'lessonRef'], sideEffect: false, context: ['sceneId'] },
  START_ASSESSMENT: { params: { topicId: ID(), difficulty: { type: 'enum', values: DIFFICULTIES }, questionCount: COUNT }, results: ['questions', 'hostAction'], sideEffect: false },
  RECOMMEND_NEXT: { params: { curriculumId: ID(true), topicId: ID() }, results: ['lessonRef', 'text'], sideEffect: false },
  OPEN_LESSON: { params: { lessonId: ID() }, results: ['hostAction', 'lessonRef'], sideEffect: true },
  GET_NEXT_CLASS: { params: { courseId: ID(true), subjectId: ID(true) }, results: ['schedule'], sideEffect: false },
  BOOK_SESSION: { params: { tutorId: ID(true), subjectId: ID(true), preferredTime: { type: 'datetime', optional: true } }, results: ['hostAction', 'acknowledgement'], sideEffect: true },
  REVISE_TOPIC: { params: { topicId: ID(), depth: { type: 'integer', min: 1, max: 3, optional: true } }, results: ['questions', 'text', 'lessonRef'], sideEffect: false },
  BOOKMARK: { params: { lessonId: ID(), sceneId: { type: 'integer', min: 0, max: 65535 }, tick: { type: 'integer', min: 0, max: 10_000_000 } }, results: ['acknowledgement'], sideEffect: true },
  REPORT_ISSUE: { params: { lessonId: ID(), sceneId: { type: 'integer', min: 0, max: 65535 }, description: TEXT(2000) }, results: ['acknowledgement'], sideEffect: true },
} satisfies Record<string, BuiltinSpec>);
export type BuiltinCommandId = keyof typeof BUILTIN_COMMANDS;

/** Custom commands are namespaced: `x-<org>.<name>`, lower case, e.g. `x-acme.open-notes`. */
export const CUSTOM_COMMAND_RE = /^x-[a-z0-9]{1,20}\.[a-z0-9-]{1,40}$/;

// ---------------------------------------------------------------------------------------------------------- descriptors

/** What the host registers: one entry per command it really implements. */
export interface CommandDescriptor {
  /** A built-in id or a namespaced custom id (`x-org.name`). */
  command: BuiltinCommandId | string;
  /** Command version; this release defines version 1 for every built-in. */
  version: 1;
  /** Button text, already localised by the host (1–40 chars). Built-ins fall back to the player's own wording. */
  label?: string;
  /** Narrow the built-in result kinds (never widen them). Required for custom commands. */
  results?: readonly ResultKind[];
  /** Context the host needs; the command is hidden while any of these is unknown. Merged with the built-in requirement. */
  requires?: readonly ContextField[];
  /** Custom commands only: their parameters, using the bounded ParamSpec language. */
  params?: Readonly<Record<string, ParamSpec>>;
  /** Custom commands only: whether the action changes something outside the player (confirm first, never auto-retry). */
  sideEffect?: boolean;
}

/** A registered command after checking: what the player uses to build its menu. */
export interface ResolvedCommand {
  command: string; version: 1; label: string | null; results: readonly ResultKind[]; requires: readonly ContextField[];
  params: Readonly<Record<string, ParamSpec>>; sideEffect: boolean; builtin: boolean;
}

// ---------------------------------------------------------------------------------------------------------- requests

/**
 * Lesson context the player attaches automatically. Fields the player does not know are ABSENT, never guessed.
 * It never contains tokens, user ids, tutor contact details or lesson source text.
 */
export interface CommandContext {
  lessonId: string;
  revision: number;
  /** Wire scene id of the scene on screen (main or optional scenario). */
  sceneId?: number;
  /** Lesson time in ticks (0.1 s). */
  tick?: number;
  conceptId?: string;
  problemId?: string;
  topicId?: string;
  /** From the lesson's audience (ADR 0145) when present. */
  audience?: AudienceDescriptor;
  locale?: string;
  /** Host-authorised ids the host itself supplied through `setHostContext`; the lesson cannot set courseId or subjectId. */
  courseId?: string;
  subjectId?: string;
}

/** Ids only the host app may supply (it owns its catalogue). Each is optional; unknown stays absent. */
export interface HostContext { courseId?: string; subjectId?: string; conceptId?: string; problemId?: string; topicId?: string }

export interface CommandRequest {
  version: 1;
  /** Unique per attempt. */
  requestId: string;
  /** Stable across retries of ONE student action. The host should deduplicate side effects on this key. */
  idempotencyKey: string;
  command: string;
  params: Record<string, unknown>;
  context: CommandContext;
}

// ---------------------------------------------------------------------------------------------------------- results

export interface HostQuestion {
  id: string;
  kind: 'choice' | 'multi' | 'numeric';
  prompt: string;
  /** choice/multi: 2–6 options. */
  choices?: string[];
  /** choice: index; multi: indices; numeric: value with tolerance. Never shown before the student answers. */
  answer: { index: number } | { indices: number[] } | { value: number; tolerance: number; unit?: string };
  explanation?: string;
}
export interface ScheduleItem { start: string; timeZone: string; subject: string; title?: string; joinable?: boolean }

/** Result data by kind. Only plain text and ids: never HTML, script, or a URL the player would navigate to. */
export interface ResultData {
  acknowledgement: { delivery: 'delivered' | 'queued' | 'accepted' };
  text: { text: string };
  questions: { questions: HostQuestion[] };
  /** A lesson the HOST will load through its own approved loader after the student confirms. */
  lessonRef: { lessonId: string; revision?: number; title?: string };
  /** An optional scenario inside the CURRENT lesson (ADR 0144 OFFER id). */
  scenarioRef: { offerId: number };
  schedule: { items: ScheduleItem[] };
  /** The host already did something itself (opened its own screen, started a call). `message` is shown as plain text. */
  hostAction: { action: 'opened' | 'started' | 'booked' | 'navigated'; message?: string };
}

export type CommandErrorCode =
  | 'UNREGISTERED' | 'INVALID_PARAMS' | 'MISSING_CONTEXT' | 'TIMEOUT' | 'CANCELLED' | 'DISPOSED' | 'INVALID_RESPONSE'
  | 'HOST_ERROR' | 'OFFLINE' | 'PERMISSION_DENIED' | 'UNAVAILABLE';

export type CommandResult =
  | { [K in ResultKind]: { version: 1; requestId: string; status: 'ok'; kind: K; data: ResultData[K]; message?: string } }[ResultKind]
  | { version: 1; requestId: string; status: 'cancelled' | 'unavailable' | 'error'; code: CommandErrorCode; message?: string };

/** What the host's handler may resolve with: the result without `version`/`requestId` (the broker fills and checks them), or a full result. */
export type HostReply = unknown;

/** The host's implementation. `signal` aborts when the player cancels (dispose, lesson change, student Cancel, timeout). */
export type CommandHandler = (request: Readonly<CommandRequest>, signal: AbortSignal) => Promise<HostReply>;

// ---------------------------------------------------------------------------------------------------------- validation

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Plain text: bounded, and no C0 control characters other than tab, line feed and carriage return. */
const hasControl = (v: string): boolean => { for (let i = 0; i < v.length; i++) { const c = v.charCodeAt(i); if (c < 32 && c !== 9 && c !== 10 && c !== 13) return true; } return false; };
const plain = (v: unknown, max: number, min = 1): v is string => typeof v === 'string' && v.length >= min && v.length <= max && !hasControl(v);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
export const MAX_REPLY_BYTES = 64 * 1024;

function checkAnswer(v: unknown): boolean {
  if (!isObj(v)) return false;
  if (v.kind === 'choice') return Number.isInteger(v.index) && (v.index as number) >= 0 && (v.index as number) < 10 && Object.keys(v).length === 2;
  if (v.kind === 'multi') return Array.isArray(v.indices) && v.indices.length <= 10 && v.indices.every((i) => Number.isInteger(i) && i >= 0 && i < 10) && Object.keys(v).length === 2;
  if (v.kind === 'numeric') return Number.isFinite(v.value) && (v.unit === undefined || plain(v.unit, 20)) && Object.keys(v).length <= 3;
  return false;
}

/** Check params against specs. Unknown params are refused (versioned contract, not open bags). Returns issues; empty = valid. */
export function checkParams(params: unknown, specs: Readonly<Record<string, ParamSpec>>): string[] {
  const out: string[] = [];
  if (!isObj(params)) return ['params must be an object'];
  for (const k of Object.keys(params)) if (!Object.hasOwn(specs, k)) out.push(`unknown parameter "${k.slice(0, 40)}"`);
  for (const [k, s] of Object.entries(specs)) {
    const v = params[k];
    if (v === undefined) { if (!s.optional) out.push(`missing parameter "${k}"`); continue; }
    const ok = s.type === 'string' ? plain(v, s.maxLength, s.minLength ?? 0)
      : s.type === 'integer' ? Number.isInteger(v) && (v as number) >= s.min && (v as number) <= s.max
      : s.type === 'enum' ? typeof v === 'string' && s.values.includes(v)
      : s.type === 'datetime' ? typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v))
      : checkAnswer(v);
    if (!ok) out.push(`parameter "${k}" is not a valid ${s.type}`);
  }
  return out;
}

function checkQuestion(q: unknown): boolean {
  if (!isObj(q) || !plain(q.id, 64) || !plain(q.prompt, 1000) || (q.explanation !== undefined && !plain(q.explanation, 2000))) return false;
  const a = q.answer;
  if (q.kind === 'numeric') return isObj(a) && Number.isFinite(a.value) && Number.isFinite(a.tolerance) && (a.tolerance as number) >= 0 && (a.unit === undefined || plain(a.unit, 20)) && q.choices === undefined;
  if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 6 || !q.choices.every((c) => plain(c, 300))) return false;
  const n = q.choices.length;
  if (q.kind === 'choice') return isObj(a) && Number.isInteger(a.index) && (a.index as number) >= 0 && (a.index as number) < n;
  if (q.kind === 'multi') return isObj(a) && Array.isArray(a.indices) && a.indices.length >= 1 && a.indices.every((i) => Number.isInteger(i) && i >= 0 && i < n) && new Set(a.indices).size === a.indices.length;
  return false;
}

/** Validate result data of one kind. Shape and bounds only: a well-formed answer key is not thereby a correct one. */
export function checkResultData(kind: ResultKind, d: unknown): boolean {
  if (!isObj(d)) return false;
  switch (kind) {
    case 'acknowledgement': return ['delivered', 'queued', 'accepted'].includes(d.delivery as string);
    case 'text': return plain(d.text, 4000);
    case 'questions': return Array.isArray(d.questions) && d.questions.length >= 1 && d.questions.length <= 10 && d.questions.every(checkQuestion) && new Set(d.questions.map((q) => (q as HostQuestion).id)).size === d.questions.length;
    case 'lessonRef': return plain(d.lessonId, 64) && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(d.lessonId as string) && (d.revision === undefined || (Number.isInteger(d.revision) && (d.revision as number) >= 1)) && (d.title === undefined || plain(d.title, 200));
    case 'scenarioRef': return Number.isInteger(d.offerId) && (d.offerId as number) >= 1 && (d.offerId as number) <= 255;
    case 'schedule': return Array.isArray(d.items) && d.items.length <= 10 && d.items.every((i) => isObj(i) && typeof i.start === 'string' && ISO.test(i.start) && plain(i.timeZone, 64) && plain(i.subject, 120) && (i.title === undefined || plain(i.title, 200)) && (i.joinable === undefined || typeof i.joinable === 'boolean'));
    case 'hostAction': return ['opened', 'started', 'booked', 'navigated'].includes(d.action as string) && (d.message === undefined || plain(d.message, 500));
  }
}

/** Check and normalise one descriptor. Throws a TypeError with a precise message: registration errors are host programming errors. */
export function resolveDescriptor(d: CommandDescriptor): ResolvedCommand {
  if (!isObj(d) || d.version !== 1) throw new TypeError(`command descriptor needs version 1 (${String((d as { command?: unknown })?.command)})`);
  const label = d.label === undefined ? null : plain(d.label, 40) ? d.label : (() => { throw new TypeError(`label of ${d.command} must be 1–40 characters`); })();
  const builtin = (BUILTIN_COMMANDS as Record<string, BuiltinSpec>)[d.command];
  const requires = [...new Set([...(builtin?.context ?? []), ...(d.requires ?? [])])];
  if (builtin) {
    if (d.params !== undefined || d.sideEffect !== undefined) throw new TypeError(`${d.command} is built in; its params and sideEffect are fixed`);
    const results = d.results ?? builtin.results;
    if (!results.length || results.some((k) => !builtin.results.includes(k))) throw new TypeError(`${d.command} may return only ${builtin.results.join(', ')}`);
    return { command: d.command, version: 1, label, results, requires, params: builtin.params, sideEffect: builtin.sideEffect, builtin: true };
  }
  if (!CUSTOM_COMMAND_RE.test(d.command)) throw new TypeError(`unknown command "${String(d.command).slice(0, 60)}"; custom commands are named x-<org>.<name>`);
  if (!d.results?.length || d.results.some((k) => !RESULT_KINDS.includes(k))) throw new TypeError(`${d.command} must list its result kinds`);
  if (!label) throw new TypeError(`${d.command} needs a label`);
  if (typeof d.sideEffect !== 'boolean') throw new TypeError(`${d.command} must say whether it has a side effect`);
  const params = d.params ?? {};
  if (Object.keys(params).length > 8) throw new TypeError(`${d.command}: at most 8 parameters`);
  return { command: d.command, version: 1, label, results: [...d.results], requires, params, sideEffect: d.sideEffect, builtin: false };
}

// ---------------------------------------------------------------------------------------------------------- broker

export interface CommandBrokerOptions {
  /** Default 15 000 ms; bounded to 1 000–120 000. */
  timeoutMs?: number;
  /** Injected for tests; defaults to crypto.randomUUID. */
  newId?: () => string;
}

export interface RequestOptions {
  /** Pass the same key to retry ONE student action (e.g. after a timeout); a new action gets a new key. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface CommandBroker {
  /** Replace the registration (all at once; registration is a snapshot, not additive). Throws on an invalid descriptor. */
  registerCommands(descriptors: readonly CommandDescriptor[]): void;
  /** Connect or replace the host handler; `null` means no host (all commands unavailable). Returns a disconnect function. */
  setHandler(handler: CommandHandler | null): () => void;
  /** Host-authorised context (course, subject). Only the host may set these. */
  setHostContext(ctx: HostContext): void;
  /** Commands executable now for this context: registered, a handler is connected, and every required field is known. */
  available(context: CommandContext): ResolvedCommand[];
  /** The context exactly as a request would carry it: validated, with the host's own ids applied. Null when it is not usable. */
  contextFor(context: CommandContext): CommandContext | null;
  /** Send one request. Never throws: every failure is a CommandResult with status cancelled/unavailable/error. */
  request(command: string, params: Record<string, unknown>, context: CommandContext, options?: RequestOptions): Promise<CommandResult>;
  /** Cancel every pending request (lesson change). Late replies are ignored. */
  cancelAll(): void;
  /** Cancel everything and refuse further requests. */
  dispose(): void;
  /** Observe registration changes (to rebuild a menu). Returns unsubscribe. */
  onChange(listener: () => void): () => void;
}

const fail = (requestId: string, status: 'cancelled' | 'unavailable' | 'error', code: CommandErrorCode, message?: string): CommandResult =>
  ({ version: 1, requestId, status, code, ...(message ? { message } : {}) });

const CTX_STR = ['conceptId', 'problemId', 'topicId', 'courseId', 'subjectId', 'locale'] as const;
/** Copy only known, well-formed context fields (lesson data is untrusted). */
function cleanContext(c: CommandContext, host: HostContext): CommandContext | null {
  if (!isObj(c) || !plain(c.lessonId, 64) || !Number.isInteger(c.revision) || c.revision < 1) return null;
  const out: CommandContext = { lessonId: c.lessonId, revision: c.revision };
  if (Number.isInteger(c.sceneId) && (c.sceneId as number) >= 0) out.sceneId = c.sceneId;
  if (Number.isInteger(c.tick) && (c.tick as number) >= 0) out.tick = c.tick;
  for (const k of CTX_STR) if (k !== 'courseId' && k !== 'subjectId' && plain(c[k], 64)) out[k] = c[k];
  if (c.audience !== undefined && checkAudience(c.audience).length === 0) out.audience = c.audience;
  // The host owns its own catalogue: a topic, problem or concept id it supplies replaces one the lesson carried.
  for (const k of ['conceptId', 'problemId', 'topicId'] as const) if (plain(host[k], 64) && TEACHING_ID_RE.test(host[k])) out[k] = host[k];
  if (plain(host.courseId, 64)) out.courseId = host.courseId;
  if (plain(host.subjectId, 64)) out.subjectId = host.subjectId;
  return out;
}

export function createCommandBroker(options: CommandBrokerOptions = {}): CommandBroker {
  const timeoutMs = Math.min(120_000, Math.max(1_000, options.timeoutMs ?? 15_000));
  const newId = options.newId ?? (() => globalThis.crypto.randomUUID());
  let registry = new Map<string, ResolvedCommand>(), handler: CommandHandler | null = null, hostCtx: HostContext = {};
  let disposed = false, generation = 0;
  const pending = new Map<string, AbortController>();
  /** One in-flight promise per idempotency key; a settled ok result is kept so a repeated tap does not repeat a side effect. */
  const byKey = new Map<string, Promise<CommandResult>>();
  const listeners = new Set<() => void>();
  const changed = () => { for (const l of [...listeners]) { try { l(); } catch { /* a listener error must not break the broker */ } } };

  const broker: CommandBroker = {
    registerCommands(descriptors) {
      const next = new Map<string, ResolvedCommand>();
      for (const d of descriptors) { const r = resolveDescriptor(d); if (next.has(r.command)) throw new TypeError(`${r.command} registered twice`); next.set(r.command, r); }
      registry = next; changed();
    },
    setHandler(h) {
      handler = h; changed();
      return () => { if (handler === h) { handler = null; changed(); } };
    },
    setHostContext(ctx) { hostCtx = { ...(plain(ctx?.courseId, 64) ? { courseId: ctx.courseId } : {}), ...(plain(ctx?.subjectId, 64) ? { subjectId: ctx.subjectId } : {}),
        ...Object.fromEntries((['conceptId', 'problemId', 'topicId'] as const).flatMap((k) => (plain(ctx?.[k], 64) && TEACHING_ID_RE.test(ctx[k]!) ? [[k, ctx[k]]] : []))) }; changed(); },
    contextFor(context) { return disposed ? null : cleanContext(context, hostCtx); },
    available(context) {
      if (disposed || !handler) return [];
      const ctx = cleanContext(context, hostCtx);
      if (!ctx) return [];
      return [...registry.values()].filter((c) => c.requires.every((f) => ctx[f] !== undefined));
    },
    request(command, params, context, opts = {}) {
      const requestId = newId();
      if (disposed) return Promise.resolve(fail(requestId, 'unavailable', 'DISPOSED'));
      const spec = registry.get(command);
      if (!spec || !handler) return Promise.resolve(fail(requestId, 'unavailable', 'UNREGISTERED', 'This action is not available here.'));
      const ctx = cleanContext(context, hostCtx);
      if (!ctx || spec.requires.some((f) => ctx[f] === undefined)) return Promise.resolve(fail(requestId, 'unavailable', 'MISSING_CONTEXT'));
      const issues = checkParams(params, spec.params);
      if (issues.length) return Promise.resolve(fail(requestId, 'error', 'INVALID_PARAMS', issues.slice(0, 3).join('; ')));
      const key = opts.idempotencyKey && plain(opts.idempotencyKey, 128) ? opts.idempotencyKey : requestId;
      const known = byKey.get(key);
      if (known) return known;
      const req: CommandRequest = { version: 1, requestId, idempotencyKey: key, command, params: { ...params }, context: ctx };
      const ac = new AbortController(), gen = generation, h = handler;
      pending.set(requestId, ac);
      const onOuterAbort = () => ac.abort();
      opts.signal?.addEventListener('abort', onOuterAbort, { once: true });
      if (opts.signal?.aborted) ac.abort();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<'timeout'>((res) => { timer = setTimeout(() => res('timeout'), timeoutMs); });
      const aborted = new Promise<'aborted'>((res) => { if (ac.signal.aborted) res('aborted'); else ac.signal.addEventListener('abort', () => res('aborted'), { once: true }); });
      const call = Promise.resolve().then(() => h(req, ac.signal)).then((v) => ({ v }), (e: unknown) => ({ e }));
      const p = Promise.race([call, timeout, aborted]).then((r): CommandResult => {
        if (r === 'timeout') { ac.abort(); return fail(requestId, 'error', 'TIMEOUT', 'The service did not answer in time.'); }
        if (r === 'aborted' || gen !== generation) return fail(requestId, 'cancelled', disposed ? 'DISPOSED' : 'CANCELLED');
        if ('e' in r) {
          const code = isObj(r.e) && ['OFFLINE', 'PERMISSION_DENIED', 'UNAVAILABLE'].includes(r.e.code as string) ? (r.e.code as CommandErrorCode) : 'HOST_ERROR';
          return fail(requestId, code === 'UNAVAILABLE' ? 'unavailable' : 'error', code); // never surface host stack traces
        }
        return acceptReply(r.v, req, spec);
      }).finally(() => {
        clearTimeout(timer); pending.delete(requestId); opts.signal?.removeEventListener('abort', onOuterAbort);
      });
      byKey.set(key, p);
      // keep a settled ok/unavailable result for the key (repeat taps return it); forget failures so a deliberate retry can resend
      void p.then((res) => { if (res.status === 'error' || res.status === 'cancelled') byKey.delete(key); else if (byKey.size > 200) byKey.delete(byKey.keys().next().value as string); });
      return p;
    },
    cancelAll() { generation++; for (const ac of pending.values()) ac.abort(); pending.clear(); byKey.clear(); },
    dispose() { if (disposed) return; broker.cancelAll(); disposed = true; registry = new Map(); handler = null; listeners.clear(); },
    onChange(l) { listeners.add(l); return () => listeners.delete(l); },
  };
  return broker;
}

/** Check a host reply against the request and the command's allowed result kinds. */
function acceptReply(v: unknown, req: CommandRequest, spec: ResolvedCommand): CommandResult {
  const bad = (m: string) => fail(req.requestId, 'error', 'INVALID_RESPONSE', m);
  let size = 0;
  try { size = JSON.stringify(v)?.length ?? 0; } catch { return bad('reply is not plain data'); }
  if (size > MAX_REPLY_BYTES) return bad('reply too large');
  if (!isObj(v)) return bad('reply must be an object');
  if (v.version !== undefined && v.version !== 1) return bad('unsupported reply version');
  if (v.requestId !== undefined && v.requestId !== req.requestId) return bad('reply belongs to another request');
  const message = plain(v.message, 300) ? { message: v.message } : {};
  if (v.status === 'cancelled' || v.status === 'unavailable' || v.status === 'error') {
    const code = ['OFFLINE', 'PERMISSION_DENIED', 'UNAVAILABLE', 'HOST_ERROR'].includes(v.code as string) ? (v.code as CommandErrorCode) : v.status === 'cancelled' ? 'CANCELLED' : v.status === 'unavailable' ? 'UNAVAILABLE' : 'HOST_ERROR';
    return { version: 1, requestId: req.requestId, status: v.status, code, ...message };
  }
  if (v.status !== 'ok') return bad('status must be ok, cancelled, unavailable or error');
  const kind = v.kind as ResultKind;
  if (!spec.results.includes(kind)) return bad(`kind must be one of ${spec.results.join(', ')}`);
  if (!checkResultData(kind, v.data)) return bad(`data is not a valid ${kind}`);
  return { version: 1, requestId: req.requestId, status: 'ok', kind, data: v.data, ...message } as CommandResult;
}
