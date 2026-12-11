import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * A minimal Chrome DevTools Protocol driver for an installed Chrome or Edge, so review capture
 * needs no extra dependency. It launches a private headless browser, connects over a loopback
 * WebSocket, and offers only what review needs: navigate, resize, evaluate and screenshot.
 *
 * The browser may reach loopback and nothing else (a host-resolver rule maps every other name to
 * nothing), so a lesson under review cannot make a network request even if it tried.
 */

const CANDIDATES: readonly string[] = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
];

/** The browser to use: `VESSION_BROWSER` if it names an existing file, else the first one found. */
export function findBrowser(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const chosen = env['VESSION_BROWSER'];
  if (chosen) return existsSync(chosen) ? chosen : undefined;
  return CANDIDATES.find((path) => existsSync(path));
}

interface Pending { resolve(value: unknown): void; reject(error: Error): void }
const COMMAND_TIMEOUT_MS = 30_000;

export class BrowserSession {
  private socket: WebSocket | null = null;
  private child: ChildProcess | null = null;
  private profile = '';
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private sessionId = '';
  /** Console errors and uncaught exceptions seen since the last `drainErrors`. */
  private errors: string[] = [];

  constructor(private readonly executable: string, private readonly options: { gpu?: boolean; commandTimeoutMs?: number; fastCapture?: boolean } = {}) {}

  async start(): Promise<void> {
    this.profile = mkdtempSync(join(tmpdir(), 'vession-review-'));
    this.child = spawn(this.executable, [
      '--headless=new', ...(this.options.gpu ? ['--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] : ['--disable-gpu']), '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-background-networking', '--disable-sync', '--mute-audio', '--hide-scrollbars=false',
      // Everything except loopback resolves to nothing: review cannot reach the network.
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
      `--user-data-dir=${this.profile}`, '--remote-debugging-port=0', 'about:blank',
    ], { stdio: 'ignore', windowsHide: true });
    this.child.on('error', () => { /* surfaced as a failed start below */ });

    const portFile = join(this.profile, 'DevToolsActivePort');
    const deadline = Date.now() + 20_000;
    while (!existsSync(portFile)) {
      // Edge's launcher process exits (code 0) once it has handed off to the real browser, so the
      // port file, not the child's exit, is the signal that a browser is running.
      if (Date.now() > deadline) throw new Error('the browser did not start');
      await new Promise((r) => setTimeout(r, 100));
    }
    // The file is written in two steps; wait until the second line (the path) is there.
    let lines: string[] = [];
    while (lines.length < 2 || !lines[1]) {
      lines = readFileSync(portFile, 'utf8').split(/\r?\n/);
      if (Date.now() > deadline) throw new Error('the browser did not report its debugging address');
      if (lines.length < 2 || !lines[1]) await new Promise((r) => setTimeout(r, 50));
    }
    const port = Number(lines[0]);
    if (!Number.isInteger(port) || !/^\/devtools\/browser\/[\w-]+$/.test(lines[1] ?? '')) throw new Error('unexpected debugging address');

    const socket = new WebSocket(`ws://127.0.0.1:${port}${lines[1]}`);
    this.socket = socket;
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error('could not connect to the browser')), { once: true });
    });
    socket.addEventListener('message', (event) => this.onMessage(String(event.data)));

    const { targetId } = await this.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' }, false);
    const attached = await this.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true }, false);
    this.sessionId = attached.sessionId;
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }

  private onMessage(raw: string): void {
    let message: { id?: number; result?: unknown; error?: { message?: string }; method?: string; params?: Record<string, unknown> };
    try { message = JSON.parse(raw); } catch { return; }
    if (message.id !== undefined) {
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      this.pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message ?? 'browser command failed'));
      else waiter.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.['exceptionDetails'] as { text?: string; exception?: { description?: string } } | undefined;
      this.errors.push(`exception: ${(details?.exception?.description ?? details?.text ?? 'unknown').split('\n')[0]}`);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params?.['type'] === 'error') {
      const args = message.params['args'] as { value?: unknown; description?: string }[] | undefined;
      this.errors.push(`console.error: ${String(args?.[0]?.value ?? args?.[0]?.description ?? '').slice(0, 200)}`);
    }
  }

  private send<T = unknown>(method: string, params: Record<string, unknown> = {}, session = true): Promise<T> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('the browser connection is closed'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`browser command ${method} timed out`)); }, this.options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value as T); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      socket.send(JSON.stringify({ id, method, params, ...(session ? { sessionId: this.sessionId } : {}) }));
    });
  }

  /** Console errors and exceptions since the previous call. */
  drainErrors(): string[] { const out = this.errors; this.errors = []; return out; }

  async resize(width: number, height: number, deviceScaleFactor = 1): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: width < 768 });
  }

  async navigate(url: string): Promise<void> {
    const loaded = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 10_000);
      const socket = this.socket;
      const onMessage = (event: MessageEvent): void => {
        if (String(event.data).includes('"Page.loadEventFired"')) { clearTimeout(timer); socket?.removeEventListener('message', onMessage); resolve(); }
      };
      socket?.addEventListener('message', onMessage);
    });
    await this.send('Page.navigate', { url });
    await loaded;
  }

  /** Evaluate an expression in the page and return its JSON value. Awaits promises. */
  async evaluate<T>(expression: string): Promise<T> {
    const result = await this.send<{ result: { value?: T }; exceptionDetails?: { exception?: { description?: string }; text?: string } }>(
      'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`page error: ${(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'unknown').split('\n')[0]}`);
    return result.result.value as T;
  }

  /** A PNG of the whole page at its current size, with height capped so a runaway page cannot fill the disk. */
  async screenshot(maxHeight = 4000): Promise<Uint8Array> {
    const metrics = await this.send<{ cssContentSize: { width: number; height: number } }>('Page.getLayoutMetrics');
    const width = Math.ceil(metrics.cssContentSize.width);
    const height = Math.min(maxHeight, Math.ceil(metrics.cssContentSize.height));
    const shot = await this.send<{ data: string }>('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
    });
    return Uint8Array.from(Buffer.from(shot.data, 'base64'));
  }

  /** The visible viewport only, encoded for speed: used by video export, which takes thousands of these. */
  async capture(format: 'png' | 'jpeg'): Promise<Uint8Array> {
    const shot = await this.send<{ data: string }>('Page.captureScreenshot', { format, optimizeForSpeed: this.options.fastCapture !== false, ...(format === 'jpeg' ? { quality: 94 } : {}) });
    return Uint8Array.from(Buffer.from(shot.data, 'base64'));
  }

  async close(): Promise<void> {
    // Ask the browser to quit itself: the launcher process may already be gone, so killing it
    // would leave the real browser running.
    try { await Promise.race([this.send('Browser.close', {}, false), new Promise((r) => setTimeout(r, 3000))]); } catch { /* already closing */ }
    try { this.socket?.close(); } catch { /* already closed */ }
    for (const waiter of this.pending.values()) waiter.reject(new Error('closed'));
    this.pending.clear();
    const child = this.child;
    if (child && child.exitCode === null) {
      child.kill();
      await new Promise<void>((resolve) => { const t = setTimeout(resolve, 3000); child.once('exit', () => { clearTimeout(t); resolve(); }); });
    }
    // The real browser keeps its profile files open for a moment after Browser.close, and on
    // Windows that blocks deletion. Retry for a few seconds; a leftover temp folder is harmless.
    for (let attempt = 0; attempt < 20 && existsSync(this.profile); attempt++) {
      try { rmSync(this.profile, { recursive: true, force: true }); } catch { /* still in use */ }
      if (existsSync(this.profile)) await new Promise((r) => setTimeout(r, 500));
    }
  }
}
