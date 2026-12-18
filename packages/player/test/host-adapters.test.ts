// @vitest-environment jsdom
// TV4-03 host adapters: iframe postMessage and native WebView bridge. Fake windows; no network, no real iframe.
import { describe, expect, it, vi } from 'vitest';
import { createCommandBroker, type CommandContext, type CommandHandler, type CommandRequest } from '../src/commands.js';
import { createIframeHandler, IFRAME_TAG, serveIframeCommands } from '../src/host-iframe.js';
import { installWebViewBridge, WEBVIEW_TAG } from '../src/host-webview.js';

const ctx: CommandContext = { lessonId: 'eye', revision: 1, sceneId: 2, tick: 450 };
const req = (over: Partial<CommandRequest> = {}): CommandRequest => ({ version: 1, requestId: 'r1', idempotencyKey: 'k1', command: 'NOTIFY_TUTOR', params: { message: 'hi' }, context: ctx, ...over });
const ack = { status: 'ok', kind: 'acknowledgement', data: { delivery: 'delivered' } };
const flush = () => new Promise((r) => setTimeout(r, 0));

/** Two fake windows that deliver postMessage to each other, with the origin the receiver should see. */
function pair(playerOrigin = 'https://cdn.example', hostOrigin = 'https://school.example') {
  const listeners = { host: new Set<(e: MessageEvent) => void>(), frame: new Set<(e: MessageEvent) => void>() };
  const sent: { to: string; data: unknown; targetOrigin: string }[] = [];
  const make = (me: 'host' | 'frame') => {
    const w = { addEventListener: (_: string, f: (e: MessageEvent) => void) => listeners[me].add(f), removeEventListener: (_: string, f: (e: MessageEvent) => void) => listeners[me].delete(f) } as unknown as Window;
    return w;
  };
  const host = make('host'), frame = make('frame');
  const deliver = (to: 'host' | 'frame', data: unknown, source: Window, origin: string) => { for (const f of [...listeners[to]]) f({ data, source, origin } as MessageEvent); };
  // postMessage is called ON the receiving window: the iframe calls parent.postMessage (delivered to the host, sent by the frame), and the host calls frame.postMessage.
  (host as unknown as { postMessage: Window['postMessage'] }).postMessage = ((data: unknown, targetOrigin: string) => { sent.push({ to: 'host', data, targetOrigin }); deliver('host', data, frame, playerOrigin); }) as Window['postMessage'];
  (frame as unknown as { postMessage: Window['postMessage'] }).postMessage = ((data: unknown, targetOrigin: string) => { sent.push({ to: 'frame', data, targetOrigin }); deliver('frame', data, host, hostOrigin); }) as Window['postMessage'];
  return { host, frame, sent, deliver, hostOrigin, playerOrigin };
}

describe('iframe adapter', () => {
  it('round-trips a request with an explicit targetOrigin and a correlated reply', async () => {
    const p = pair(); const handler = vi.fn<CommandHandler>(async () => ack);
    const stop = serveIframeCommands({ frame: () => p.frame, allowedOrigin: p.playerOrigin, handler, self: p.host });
    const h = createIframeHandler({ parent: p.host, self: p.frame, targetOrigin: p.hostOrigin });
    const out = await h(req(), new AbortController().signal);
    expect(out).toEqual(ack); expect(handler).toHaveBeenCalledTimes(1);
    expect(p.sent.every((m) => m.targetOrigin !== '*')).toBe(true);
    expect(p.sent[0]).toMatchObject({ to: 'host', targetOrigin: 'https://school.example', data: { vession: IFRAME_TAG, kind: 'request', id: 'r1' } });
    stop();
  });
  it('refuses a wildcard or malformed origin at setup', () => {
    for (const bad of ['*', 'school.example', 'https://school.example/path', 'javascript:alert(1)', '']) {
      expect(() => createIframeHandler({ parent: {} as Window, self: {} as Window, targetOrigin: bad })).toThrow(/explicit origin/);
      expect(() => serveIframeCommands({ frame: () => null, allowedOrigin: bad, handler: async () => ack, self: {} as Window })).toThrow(/explicit origin/);
    }
  });
  it('ignores messages from another origin, another window, another tag or the wrong id', async () => {
    const p = pair(); const handler = vi.fn<CommandHandler>(async () => ack);
    const stop = serveIframeCommands({ frame: () => p.frame, allowedOrigin: p.playerOrigin, handler, self: p.host });
    const evil = {} as Window, body = { vession: IFRAME_TAG, kind: 'request', id: 'x', payload: req() };
    p.deliver('host', body, p.frame, 'https://evil.example');       // right window, wrong origin
    p.deliver('host', body, evil, p.playerOrigin);                  // right origin, wrong window
    p.deliver('host', { ...body, vession: 'other' }, p.frame, p.playerOrigin);
    p.deliver('host', 'not an object', p.frame, p.playerOrigin);
    p.deliver('host', { ...body, payload: { notACommand: 1 } }, p.frame, p.playerOrigin);
    await flush(); expect(handler).not.toHaveBeenCalled();
    // player side: a forged reply is not accepted
    const h = createIframeHandler({ parent: p.host, self: p.frame, targetOrigin: p.hostOrigin });
    const ac = new AbortController(); const pending = h(req({ requestId: 'r9' }), ac.signal).catch((e: Error) => e.name);
    p.deliver('frame', { vession: IFRAME_TAG, kind: 'reply', id: 'r9', payload: ack }, evil, p.hostOrigin);
    p.deliver('frame', { vession: IFRAME_TAG, kind: 'reply', id: 'r9', payload: ack }, p.host, 'https://evil.example');
    p.deliver('frame', { vession: IFRAME_TAG, kind: 'reply', id: 'other', payload: ack }, p.host, p.hostOrigin);
    ac.abort();
    expect(await pending).toBe('AbortError');
    stop();
  });
  it('cancel reaches the host handler and a thrown host error is never forwarded', async () => {
    const p = pair(); let seen: AbortSignal | undefined;
    const handler: CommandHandler = (_r, signal) => { seen = signal; return new Promise(() => undefined); };
    const stop = serveIframeCommands({ frame: () => p.frame, allowedOrigin: p.playerOrigin, handler, self: p.host });
    const h = createIframeHandler({ parent: p.host, self: p.frame, targetOrigin: p.hostOrigin });
    const ac = new AbortController(); const pending = h(req(), ac.signal).catch(() => 'cancelled');
    await flush(); ac.abort(); expect(await pending).toBe('cancelled'); expect(seen?.aborted).toBe(true);
    stop();
    const p2 = pair(); const stop2 = serveIframeCommands({ frame: () => p2.frame, allowedOrigin: p2.playerOrigin, handler: async () => { throw new Error('db password=hunter2 at x.ts:1'); }, self: p2.host });
    const out = await createIframeHandler({ parent: p2.host, self: p2.frame, targetOrigin: p2.hostOrigin })(req(), new AbortController().signal);
    expect(out).toEqual({ status: 'error', code: 'HOST_ERROR' }); expect(JSON.stringify(p2.sent)).not.toMatch(/hunter2|x\.ts/);
    stop2();
  });
  it('works end to end through the broker, which validates the reply', async () => {
    const p = pair(); const stop = serveIframeCommands({ frame: () => p.frame, allowedOrigin: p.playerOrigin, handler: async () => ({ status: 'ok', kind: 'text', data: { text: 'wrong kind for this command' } }), self: p.host });
    const broker = createCommandBroker({ newId: () => 'r1' });
    broker.registerCommands([{ command: 'NOTIFY_TUTOR', version: 1 }]); broker.setHandler(createIframeHandler({ parent: p.host, self: p.frame, targetOrigin: p.hostOrigin }));
    const r = await broker.request('NOTIFY_TUTOR', { message: 'hi' }, ctx);
    expect(r).toMatchObject({ status: 'error', code: 'INVALID_RESPONSE' }); stop();
  });
});

describe('WebView bridge', () => {
  const setup = () => { const win = {} as Record<string, unknown>; const posted: string[] = []; const b = installWebViewBridge({ postMessage: (m) => posted.push(m) }, win); return { win, posted, ...b, reply: (json: unknown) => (win.vessionBridge as { reply(j: unknown): void }).reply(json) }; };
  it('posts one JSON string per request and resolves on the matching reply', async () => {
    const s = setup(); const pending = s.handler(req(), new AbortController().signal);
    expect(typeof s.posted[0]).toBe('string');
    expect(JSON.parse(s.posted[0]!)).toMatchObject({ vession: WEBVIEW_TAG, kind: 'request', id: 'r1', payload: { command: 'NOTIFY_TUTOR' } });
    s.reply(JSON.stringify({ vession: WEBVIEW_TAG, kind: 'reply', id: 'r1', payload: ack }));
    expect(await pending).toEqual(ack);
  });
  it('ignores malformed, oversized, wrongly tagged and unknown replies, and non-string arguments', async () => {
    const s = setup(); let settled = false; const pending = s.handler(req(), new AbortController().signal).then(() => { settled = true; });
    for (const bad of ['{', 'null', '[]', 5, { id: 'r1' }, JSON.stringify({ vession: 'x', kind: 'reply', id: 'r1', payload: ack }), JSON.stringify({ vession: WEBVIEW_TAG, kind: 'reply', id: 'zzz', payload: ack }), JSON.stringify({ vession: WEBVIEW_TAG, kind: 'reply', id: 'r1', payload: 'x'.repeat(70_000) })]) s.reply(bad);
    await flush(); expect(settled).toBe(false);
    s.reply(JSON.stringify({ vession: WEBVIEW_TAG, kind: 'reply', id: 'r1', payload: ack })); await pending; expect(settled).toBe(true);
  });
  it('cancels both ways, ignores a late reply, and cannot be overwritten by page script', async () => {
    const s = setup(); const ac = new AbortController(); const pending = s.handler(req(), ac.signal).catch((e: Error) => e.name);
    ac.abort(); expect(await pending).toBe('AbortError'); expect(JSON.parse(s.posted[1]!)).toMatchObject({ kind: 'cancel', id: 'r1' });
    expect(() => s.reply(JSON.stringify({ vession: WEBVIEW_TAG, kind: 'reply', id: 'r1', payload: ack }))).not.toThrow();
    expect(Object.getOwnPropertyDescriptor(s.win, 'vessionBridge')?.writable).toBe(false);
    s.dispose(); expect(s.win.vessionBridge).toBeUndefined();
  });
  it('uses only strings across the channel, so values are never interpolated as code', () => {
    const s = setup(); void s.handler(req({ params: { message: '"); alert(1); //' } }), new AbortController().signal);
    expect(JSON.parse(s.posted[0]!).payload.params.message).toBe('"); alert(1); //');
  });
});
