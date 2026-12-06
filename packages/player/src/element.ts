import type { IrLesson } from '@vession/protocol';
import type { PlayerOptions, VessionPlayer } from './player.js';

export interface VessionPlayerElement extends HTMLElement {
  configure(options: PlayerOptions): void;
  load(lesson: IrLesson): Promise<void>;
  play(): void;
  pause(): void;
  seek(seconds: number): Promise<void>;
  setRate(rate: number): void;
  destroy(): void;
}

export type VessionElementConstructor = CustomElementConstructor & { new(): VessionPlayerElement };

/** Explicit registration is safe to import on a server. Each DOM realm gets its own class. */
export function registerVessionPlayer(target?: Window): VessionElementConstructor | undefined {
  const win = target ?? (typeof window === 'undefined' ? undefined : window);
  if (!win?.customElements) return undefined;
  const existing = win.customElements.get('vession-player');
  if (existing) return existing as VessionElementConstructor;
  const Base = (win as Window & typeof globalThis).HTMLElement;
  class PlayerElement extends Base implements VessionPlayerElement {
    private player: VessionPlayer | null = null;
    private options: PlayerOptions = {};
    private lesson: IrLesson | null = null;
    private generation = 0;
    private readonly mount: HTMLDivElement;

    constructor() {
      super();
      const shadow = this.attachShadow({ mode: 'open' });
      this.mount = this.ownerDocument.createElement('div');
      shadow.append(this.mount);
    }
    connectedCallback(): void {
      if (this.lesson && !this.player) void this.load(this.lesson).catch(error => {
        this.dispatchEvent(new (win as Window & typeof globalThis).CustomEvent('error',
          { detail: { message: error instanceof Error ? error.message : 'Player load failed' } }));
      });
    }
    disconnectedCallback(): void {
      this.generation++;
      this.player?.destroy();
      this.player = null;
    }
    configure(options: PlayerOptions): void {
      if (this.player) throw new Error('Configure the player before loading a lesson');
      this.options = { ...options };
    }
    async load(lesson: IrLesson): Promise<void> {
      const generation = ++this.generation;
      this.player?.destroy();
      this.player = null;
      this.lesson = lesson;
      if (!this.isConnected) return;
      const { mountPlayer, prepareLesson } = await import('./player.js');
      await prepareLesson(lesson);
      if (generation !== this.generation || !this.isConnected) return;
      this.player = mountPlayer(this.mount, lesson, this.options);
    }
    play(): void { this.requirePlayer().play(); }
    pause(): void { this.requirePlayer().pause(); }
    async seek(seconds: number): Promise<void> {
      if (!Number.isFinite(seconds)) throw new RangeError('Seek seconds must be finite');
      const player = this.requirePlayer();
      // The controller's public interface uses ticks. Refresh the mounted UI after it settles.
      await player.seek(seconds);
    }
    setRate(rate: number): void { this.requirePlayer().setRate(rate); }
    destroy(): void {
      this.generation++;
      this.lesson = null;
      this.player?.destroy();
      this.player = null;
    }
    private requirePlayer(): VessionPlayer {
      if (!this.player) throw new Error('Load a lesson before controlling playback');
      return this.player;
    }
  }
  win.customElements.define('vession-player', PlayerElement);
  return PlayerElement;
}

declare global {
  interface HTMLElementTagNameMap { 'vession-player': VessionPlayerElement }
}
