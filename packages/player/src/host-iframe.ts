/**
 * Host command adapter for an embedded player (Teacher V4, TV4-03): a `CommandHandler` for the player that runs INSIDE an iframe, and
 * `serveIframeCommands` for the page that owns the iframe. Both sides use one tagged envelope over `postMessage`.
 *
 * Security rules, all enforced here and tested:
 *  - `targetOrigin` is an explicit origin. `'*'`, paths and anything that is not `http(s)://host[:port]` are refused at setup.
 *  - Every incoming message must come from the expected window (`event.source`) AND the expected origin (`event.origin`).
 *  - Messages are plain JSON objects with the tag below, a known kind, a short id and a bounded size; anything else is ignored silently.
 *  - The host page authenticates the user and authorises each request in its own handler; nothing in a request is trusted for identity.
 *  - An error thrown by the host handler is never forwarded to the player: only a fixed `HOST_ERROR` reply is sent.
 */
import { MAX_REPLY_BYTES, type CommandHandler, type CommandRequest } from './commands.js';

export const IFRAME_TAG = 'vession.command/1' as const;
interface Envelope { vession: typeof IFRAME_TAG; kind: 'request' | 'reply' | 'cancel'; id: string; payload?: unknown }

const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const sizeOk = (v: unknown): boolean => { try { return JSON.stringify(v).length <= MAX_REPLY_BYTES; } catch { return false; } };
function envelope(data: unknown): Envelope | null {
  if (!isObj(data) || data.vession !== IFRAME_TAG || !['request', 'reply', 'cancel'].includes(data.kind as string)) return null;
  if (typeof data.id !== 'string' || data.id.length < 1 || data.id.length > 80) return null;
  if (data.payload !== undefined && !sizeOk(data.payload)) return null;
  return data as unknown as Envelope;
}
function checkOrigin(origin: string): string {
  if (origin === '*' || !ORIGIN.test(origin)) throw new TypeError('targetOrigin must be an explicit origin such as https://school.example (never "*")');
  return origin;
}

export interface IframeHandlerOptions {
  /** The window that owns the iframe; defaults to `window.parent`. */
  parent?: Window;
  /** This (the iframe's) window; defaults to `window`. */
  self?: Window;
  /** The exact origin of the host page. */
  targetOrigin: string;
}

/**
 * Player side: forward each command request to the host page and wait for its correlated reply.
 * `player.commands.setHandler(createIframeHandler({ targetOrigin: 'https://school.example' }))`.
 * Aborting (cancel, timeout, lesson change) tells the host to cancel too and rejects here; a late reply is ignored.
 */
export function createIframeHandler(options: IframeHandlerOptions): CommandHandler {
  const targetOrigin = checkOrigin(options.targetOrigin);
  const self = options.self ?? window, parent = options.parent ?? window.parent;
  return (request: Readonly<CommandRequest>, signal: AbortSignal) => new Promise((resolve, reject) => {
    const id = request.requestId;
    const done = (): void => { self.removeEventListener('message', onMessage); signal.removeEventListener('abort', onAbort); };
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== parent || event.origin !== targetOrigin) return;
      const env = envelope(event.data);
      if (!env || env.kind !== 'reply' || env.id !== id) return;
      done(); resolve(env.payload);
    };
    const onAbort = (): void => { done(); parent.postMessage({ vession: IFRAME_TAG, kind: 'cancel', id }, targetOrigin); reject(new DOMException('Cancelled', 'AbortError')); };
    if (signal.aborted) { onAbort(); return; }
    self.addEventListener('message', onMessage); signal.addEventListener('abort', onAbort, { once: true });
    parent.postMessage({ vession: IFRAME_TAG, kind: 'request', id, payload: request }, targetOrigin);
  });
}

export interface ServeIframeOptions {
  /** The iframe's window (`iframe.contentWindow`). Read on every message, so it may be set after mounting. */
  frame: () => Window | null;
  /** The exact origin the player page is served from. */
  allowedOrigin: string;
  /** Your implementation: authenticate the user, authorise, validate params, deduplicate on `request.idempotencyKey`. */
  handler: CommandHandler;
  /** Defaults to `window`. */
  self?: Window;
}

/** Host page side. Returns a function that stops listening and cancels pending requests (call it when the iframe is removed). */
export function serveIframeCommands(options: ServeIframeOptions): () => void {
  const allowed = checkOrigin(options.allowedOrigin), self = options.self ?? window;
  const pending = new Map<string, AbortController>();
  const reply = (target: Window, id: string, payload: unknown): void => { target.postMessage({ vession: IFRAME_TAG, kind: 'reply', id, payload }, allowed); };
  const onMessage = (event: MessageEvent): void => {
    const frame = options.frame();
    if (!frame || event.source !== frame || event.origin !== allowed) return;
    const env = envelope(event.data);
    if (!env) return;
    if (env.kind === 'cancel') { pending.get(env.id)?.abort(); return; }
    if (env.kind !== 'request' || pending.has(env.id) || !isObj(env.payload) || typeof env.payload.command !== 'string') return;
    const ac = new AbortController(); pending.set(env.id, ac);
    options.handler(env.payload as unknown as CommandRequest, ac.signal)
      .then((out) => { if (!ac.signal.aborted) reply(frame, env.id, out); })
      .catch(() => { if (!ac.signal.aborted) reply(frame, env.id, { status: 'error', code: 'HOST_ERROR' }); })
      .finally(() => { pending.delete(env.id); });
  };
  self.addEventListener('message', onMessage);
  return () => { self.removeEventListener('message', onMessage); for (const ac of pending.values()) ac.abort(); pending.clear(); };
}
