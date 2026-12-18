/**
 * Host command adapter for a native WebView (Flutter `webview_flutter`, Android WebView, WKWebView), Teacher V4, TV4-03.
 *
 * One fixed channel in each direction, JSON strings only:
 *  - page -> app: `channel.postMessage(json)` (a Flutter `JavaScriptChannel`, or the equivalent your platform provides).
 *  - app -> page: the app calls `window.vessionBridge.reply(json)` with ONE JSON-encoded string argument.
 *
 * In Dart, build that call from `jsonEncode(jsonEncode(replyMap))`: the outer encode makes a safe JavaScript string literal, so reply
 * text is never interpolated as code. The app must also allow-list navigation, authenticate the user itself, and never inject secrets.
 * An unknown, oversized or malformed reply is ignored; a late reply after cancel or timeout is ignored.
 */
import { MAX_REPLY_BYTES, type CommandHandler, type CommandRequest } from './commands.js';

export const WEBVIEW_TAG = 'vession.command/1' as const;
export interface WebViewChannel { postMessage(message: string): void }
interface BridgeWindow { vessionBridge?: { reply(json: unknown): void } }

export interface WebViewBridge {
  /** Pass to `player.commands.setHandler`. */
  handler: CommandHandler;
  /** Remove the bridge and reject pending requests. Call it when the player is destroyed. */
  dispose(): void;
}

/** Install `window.vessionBridge` (once; it cannot be replaced by page script) and return the handler. */
export function installWebViewBridge(channel: WebViewChannel, win: object = window): WebViewBridge {
  const bridgeWin = win as BridgeWindow;
  const pending = new Map<string, (payload: unknown) => void>();
  const reply = (json: unknown): void => {
    if (typeof json !== 'string' || json.length > MAX_REPLY_BYTES) return;
    let msg: unknown; try { msg = JSON.parse(json); } catch { return; }
    if (msg === null || typeof msg !== 'object') return;
    const m = msg as { vession?: unknown; kind?: unknown; id?: unknown; payload?: unknown };
    if (m.vession !== WEBVIEW_TAG || m.kind !== 'reply' || typeof m.id !== 'string') return;
    const settle = pending.get(m.id); if (!settle) return;
    pending.delete(m.id); settle(m.payload);
  };
  Object.defineProperty(win, 'vessionBridge', { value: Object.freeze({ reply }), configurable: true, writable: false, enumerable: false });
  const handler: CommandHandler = (request: Readonly<CommandRequest>, signal: AbortSignal) => new Promise((resolve, reject) => {
    const id = request.requestId;
    const onAbort = (): void => { pending.delete(id); channel.postMessage(JSON.stringify({ vession: WEBVIEW_TAG, kind: 'cancel', id })); reject(new DOMException('Cancelled', 'AbortError')); };
    if (signal.aborted) { onAbort(); return; }
    pending.set(id, (payload) => { signal.removeEventListener('abort', onAbort); resolve(payload); });
    signal.addEventListener('abort', onAbort, { once: true });
    channel.postMessage(JSON.stringify({ vession: WEBVIEW_TAG, kind: 'request', id, payload: request }));
  });
  return { handler, dispose() { delete bridgeWin.vessionBridge; for (const settle of pending.values()) settle({ status: 'unavailable', code: 'DISPOSED' }); pending.clear(); } };
}
