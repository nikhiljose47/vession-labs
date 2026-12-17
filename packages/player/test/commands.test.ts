// ADR 0145: host command broker. Registration, availability, parameter and reply validation, correlation, timeout, cancellation,
// stale replies and idempotency. No DOM and no network: the host handler is a stub.
import { describe, expect, it, vi } from 'vitest';
import { checkParams, createCommandBroker, resolveDescriptor, type CommandContext, type CommandHandler } from '../src/commands.js';

const ctx: CommandContext = { lessonId: 'eye', revision: 1, sceneId: 2, tick: 450, problemId: 'p7', locale: 'en-IN', audience: { audienceVersion: 1, stage: 'school', class: 11 } };
const ids = () => { let n = 0; return () => `r${++n}`; };
const ok = (data: unknown, kind = 'questions') => ({ status: 'ok', kind, data });
const question = { id: 'q1', kind: 'choice', prompt: 'Power of a lens with f = 0.5 m?', choices: ['+2 D', '-2 D'], answer: { index: 0 } };

describe('command descriptors', () => {
  it('fixes built-in params and narrows results only', () => {
    expect(resolveDescriptor({ command: 'SIMILAR_PROBLEMS', version: 1 }).results).toEqual(['questions', 'lessonRef']);
    expect(resolveDescriptor({ command: 'SIMILAR_PROBLEMS', version: 1, results: ['questions'] }).results).toEqual(['questions']);
    expect(() => resolveDescriptor({ command: 'SIMILAR_PROBLEMS', version: 1, results: ['text'] })).toThrow(/may return only/);
    expect(() => resolveDescriptor({ command: 'NOTIFY_TUTOR', version: 1, sideEffect: false })).toThrow(/fixed/);
    expect(resolveDescriptor({ command: 'NOTIFY_TUTOR', version: 1 }).sideEffect).toBe(true);
  });
  it('requires namespaced, fully described custom commands', () => {
    expect(() => resolveDescriptor({ command: 'OPEN_NOTES', version: 1 })).toThrow(/x-<org>/);
    expect(() => resolveDescriptor({ command: 'x-acme.notes', version: 1, label: 'Notes', results: ['text'] })).toThrow(/side effect/);
    const c = resolveDescriptor({ command: 'x-acme.notes', version: 1, label: 'My notes', results: ['text'], sideEffect: false, params: { page: { type: 'integer', min: 1, max: 99 } } });
    expect(c.builtin).toBe(false);
  });
  it('validates params strictly and boundedly', () => {
    const spec = resolveDescriptor({ command: 'SIMILAR_PROBLEMS', version: 1 }).params;
    expect(checkParams({ problemId: 'p7', difficulty: 'same', count: 3 }, spec)).toEqual([]);
    expect(checkParams({ problemId: 'p7', difficulty: 'same', count: 11 }, spec)).toHaveLength(1);
    expect(checkParams({ problemId: 'p7', difficulty: 'hardest', count: 1 }, spec)).toHaveLength(1);
    expect(checkParams({ problemId: 'p7', difficulty: 'same', count: 1, extra: 1 }, spec)).toHaveLength(1);
    const check = resolveDescriptor({ command: 'CHECK_ANSWER', version: 1 }).params;
    expect(checkParams({ problemId: 'p', answer: { kind: 'numeric', value: 3, unit: 'D' } }, check)).toEqual([]);
    expect(checkParams({ problemId: 'p', answer: { kind: 'numeric', value: 'x' } }, check)).toHaveLength(1);
  });
});

describe('command broker', () => {
  const setup = (handler: CommandHandler, timeoutMs?: number) => {
    const b = createCommandBroker({ newId: ids(), ...(timeoutMs ? { timeoutMs } : {}) });
    b.registerCommands([{ command: 'SIMILAR_PROBLEMS', version: 1 }, { command: 'NOTIFY_TUTOR', version: 1 }, { command: 'EXPLAIN_AGAIN', version: 1 }]);
    b.setHandler(handler);
    return b;
  };

  it('shows only registered commands whose context is known, and nothing without a handler', () => {
    const b = setup(async () => ok({ questions: [question] }));
    expect(b.available(ctx).map((c) => c.command)).toEqual(['SIMILAR_PROBLEMS', 'NOTIFY_TUTOR', 'EXPLAIN_AGAIN']);
    const noScene: CommandContext = { ...ctx }; delete noScene.sceneId;
    expect(b.available(noScene).map((c) => c.command)).not.toContain('EXPLAIN_AGAIN');
    b.setHandler(null);
    expect(b.available(ctx)).toEqual([]);
  });

  it('sends a typed, cleaned request and accepts a valid reply', async () => {
    const seen: unknown[] = [];
    const b = setup(async (req) => { seen.push(req); return ok({ questions: [question] }); });
    b.setHostContext({ courseId: 'c-11' });
    const res = await b.request('SIMILAR_PROBLEMS', { problemId: 'p7', difficulty: 'same', count: 1 }, { ...ctx, courseId: 'forged' } as CommandContext);
    expect(res).toMatchObject({ version: 1, requestId: 'r1', status: 'ok', kind: 'questions' });
    expect(seen[0]).toMatchObject({ version: 1, requestId: 'r1', idempotencyKey: 'r1', command: 'SIMILAR_PROBLEMS', context: { lessonId: 'eye', courseId: 'c-11' } });
  });

  it('refuses unregistered commands, bad params and malformed or mismatched replies', async () => {
    const b = setup(async () => ok({ questions: [{ ...question, answer: { index: 5 } }] }));
    expect(await b.request('BOOK_SESSION', {}, ctx)).toMatchObject({ status: 'unavailable', code: 'UNREGISTERED' });
    expect(await b.request('SIMILAR_PROBLEMS', { problemId: 'p7' }, ctx)).toMatchObject({ status: 'error', code: 'INVALID_PARAMS' });
    expect(await b.request('SIMILAR_PROBLEMS', { problemId: 'p7', difficulty: 'same', count: 1 }, ctx)).toMatchObject({ code: 'INVALID_RESPONSE' });
    const c = setup(async (req) => ({ ...ok({ text: 'x' }, 'text'), requestId: `${req.requestId}-other` }));
    expect(await c.request('EXPLAIN_AGAIN', {}, ctx)).toMatchObject({ code: 'INVALID_RESPONSE' });
    const d = setup(async () => ok({ text: '<script>x</script>'.repeat(1) }, 'html'));
    expect(await d.request('EXPLAIN_AGAIN', {}, ctx)).toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('maps host errors without leaking them', async () => {
    const b = setup(async () => { throw Object.assign(new Error('stack at db.query'), { code: 'PERMISSION_DENIED' }); });
    const res = await b.request('EXPLAIN_AGAIN', {}, ctx);
    expect(res).toEqual({ version: 1, requestId: 'r1', status: 'error', code: 'PERMISSION_DENIED' });
  });

  it('times out, and cancellation ignores the late reply', async () => {
    vi.useFakeTimers();
    try {
      let release!: (v: unknown) => void;
      const b = setup(() => new Promise((r) => { release = r; }), 1000);
      const p = b.request('EXPLAIN_AGAIN', {}, ctx);
      await vi.advanceTimersByTimeAsync(1001);
      expect(await p).toMatchObject({ status: 'error', code: 'TIMEOUT' });
      const q = b.request('EXPLAIN_AGAIN', {}, ctx);
      b.cancelAll();
      release(ok({ text: 'late' }, 'text'));
      expect(await q).toMatchObject({ status: 'cancelled', code: 'CANCELLED' });
    } finally { vi.useRealTimers(); }
  });

  it('sends one side effect per student action, even on a double tap', async () => {
    const handler = vi.fn(async () => ok({ delivery: 'delivered' }, 'acknowledgement'));
    const b = setup(handler);
    const params = { message: 'I am stuck on the sign convention.' };
    const [a, c] = await Promise.all([b.request('NOTIFY_TUTOR', params, ctx, { idempotencyKey: 'tap-1' }), b.request('NOTIFY_TUTOR', params, ctx, { idempotencyKey: 'tap-1' })]);
    expect(a).toBe(c);
    expect(await b.request('NOTIFY_TUTOR', params, ctx, { idempotencyKey: 'tap-1' })).toBe(a);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('refuses everything after dispose', async () => {
    const b = setup(async () => ok({ text: 'x' }, 'text'));
    b.dispose();
    expect(await b.request('EXPLAIN_AGAIN', {}, ctx)).toMatchObject({ status: 'unavailable', code: 'DISPOSED' });
    expect(b.available(ctx)).toEqual([]);
  });
});
