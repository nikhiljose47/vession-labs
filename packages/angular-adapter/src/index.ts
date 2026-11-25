import type { PlayerOptions, VessionPlayerElement } from '@vession/player';

/** The decoded, validated lesson the element accepts. */
export type PlayerLesson = Parameters<VessionPlayerElement['load']>[0];

export interface LessonPlayerControllerOptions {
  /** Player configuration: locale, voice, asset resolvers. Applied once, before load. */
  options?: PlayerOptions;
  /**
   * Fetch, verify and decode the lesson. The host supplies this (typically `LessonLoader.load`
   * from `@vession/runtime`), so transport and trust policy stay with the host. The signal is
   * aborted on destroy or when a newer `mount` supersedes this one.
   */
  loadLesson(signal: AbortSignal): Promise<PlayerLesson>;
  /** Called with a safe message when loading fails. Never receives lesson content. */
  onError?(message: string): void;
}

/** True where DOM, custom elements and Shadow DOM exist; false during server rendering. */
export const isBrowser = (): boolean =>
  typeof window !== 'undefined' && typeof document !== 'undefined' && !!window.customElements;

/**
 * Owns one `vession-player` element's lifecycle for a host framework (spec 06 section 2):
 * lazy-load the player, await element definition, configure, load, and on destroy abort the
 * request, discard the lesson and release the player. Each `mount` supersedes the previous one,
 * and a superseded mount can never configure or load into the element.
 *
 * Angular zones: run `mount` outside the zone (`NgZone.runOutsideAngular`) so the player's frame
 * loop does not trigger change detection. Re-enter the zone only inside `onError` or your own
 * event handlers.
 */
export class LessonPlayerController {
  private abort: AbortController | null = null;
  private element: VessionPlayerElement | null = null;

  constructor(private readonly config: LessonPlayerControllerOptions) {}

  /** Does nothing on the server, which should render a stable placeholder instead. */
  async mount(host: HTMLElement): Promise<void> {
    if (!isBrowser()) return;
    this.release();
    const abort = new AbortController();
    this.abort = abort;
    try {
      await import('@vession/player/register');
      await customElements.whenDefined('vession-player');
      if (abort.signal.aborted) return;
      const element = document.createElement('vession-player');
      element.configure({ ...this.config.options });
      host.append(element);
      this.element = element;
      const lesson = await this.config.loadLesson(abort.signal);
      if (abort.signal.aborted) return;
      await element.load(lesson);
    } catch (error) {
      if (abort.signal.aborted || (error as { name?: string } | null)?.name === 'AbortError') return;
      this.config.onError?.(error instanceof Error ? error.message : 'The lesson could not be loaded');
    }
  }

  /** The mounted element, for the host to attach event listeners to. */
  get player(): VessionPlayerElement | null { return this.element; }

  /** Call from the host's destroy hook (Angular `ngOnDestroy`). Safe to call repeatedly. */
  destroy(): void { this.release(); }

  private release(): void {
    this.abort?.abort();
    this.abort = null;
    if (this.element) {
      this.element.destroy();
      this.element.remove();
      this.element = null;
    }
  }
}
