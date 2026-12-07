import { decodePlaybackBytes, LessonLoader } from '@vession/runtime';
import { PROTOCOL_SUPPORT } from '@vession/protocol';
import { mountPlayer, type VessionPlayer } from './player.js';
import type { ClientEventType, ClientHandle, ClientOptions, ClientSource, ClientState } from './client-api.js';
export type * from './client-api.js';

export const CLIENT_VERSION = '0.9.0';
/** Protocol metadata comes from the existing registry; it is not a browser/device certification. */
export const CLIENT_PROTOCOL = Object.freeze({
  major: PROTOCOL_SUPPORT.major, maxMinor: PROTOCOL_SUPPORT.maxMinor,
  capabilities: Object.freeze([...PROTOCOL_SUPPORT.capabilities]),
});

/** Thin owner of the existing player, delivery loader and cancellation lifecycle. No second clock. */
export function createPlayer(host: HTMLElement, options: ClientOptions): ClientHandle {
  const mount = host.ownerDocument.createElement('div');
  host.append(mount);
  const listeners = new Set<Parameters<ClientHandle['subscribe']>[0]>();
  let player: VessionPlayer | null = null;
  let abort: AbortController | null = null;
  let destroyed = false;
  let loading = false;
  let failed = false;
  let generation = 0;
  let muted = false;
  let voiceMode = options.voiceMode ?? 'none';
  const loader = new LessonLoader(options);
  const getState = (): Readonly<ClientState> => Object.freeze({
    ...(player?.getState() ?? { status: 'idle', currentSeconds: 0, durationSeconds: 0, sceneId: null, rate: 1, muted, voiceMode }),
    ...(loading ? { status: 'loading' } : {}), ...(failed ? { status: 'error' } : {}),
    ...(destroyed ? { status: 'destroyed' } : {}),
  });
  const emit = (type: ClientEventType, detail: unknown = null): void => {
    const event = Object.freeze({ type, state: getState(), detail });
    for (const listener of listeners) {
      // A host subscriber must not interrupt the playback loop or turn a successful load into a failure.
      try { listener(event); } catch { /* Host owns its subscriber errors. */ }
    }
  };
  const events: ClientEventType[] = ['statechange', 'ready', 'play', 'pause', 'timeupdate', 'progress',
    'scenechange', 'interaction', 'complete', 'narrationstatus', 'asseterror', 'couplingrelease', 'coupledready', 'error'];
  const forward = (event: Event): void => {
    if (player) emit(event.type as ClientEventType, (event as CustomEvent<unknown>).detail);
  };
  for (const name of events) mount.addEventListener(name, forward);
  const requirePlayer = (): VessionPlayer => {
    if (destroyed) throw new Error('Player is destroyed');
    if (!player) throw new Error('Load a lesson before controlling playback');
    return player;
  };
  return {
    async load(source: ClientSource): Promise<void> {
      if (destroyed) throw new Error('Player is destroyed');
      const request = ++generation;
      abort?.abort();
      player?.destroy();
      player = null;
      const pending = new AbortController();
      abort = pending;
      loading = true;
      failed = false;
      emit('loading');
      try {
        const loaded = 'manifestUrl' in source
          ? await loader.load(new URL(source.manifestUrl, options.baseUrl ?? host.ownerDocument.baseURI).href, pending.signal)
          : null;
        const lesson = loaded?.lesson ?? await decodePlaybackBytes((source as { bytes: Uint8Array }).bytes);
        pending.signal.throwIfAborted();
        if (destroyed || request !== generation) return;
        const resolve = (id: number): Promise<Uint8Array | null> => loaded
          ? loaded.resolveAsset(id, pending.signal)
          : options.resolveAsset?.(id, pending.signal) ?? Promise.resolve(null);
        // Constructor events occur before assignment. Publish ready once configuration is complete below.
        mount.removeEventListener('ready', forward);
        player = mountPlayer(mount, lesson, {
          reducedMotion: options.reducedMotion,
          annotation: options.annotation,
          resolveImageAsset: resolve, resolveAudioAsset: resolve, resolveModelAsset: resolve,
        });
        mount.addEventListener('ready', forward);
        player.setMuted(muted);
        player.setVoiceMode(voiceMode);
        loading = false;
        emit('ready', { lessonId: lesson.metadata.lessonId, revision: lesson.metadata.revision });
        emit('statechange');
      } catch (error) {
        mount.addEventListener('ready', forward);
        if (pending.signal.aborted || destroyed || request !== generation) return;
        pending.abort();
        player?.destroy();
        player = null;
        loading = false;
        failed = true;
        emit('error', { message: error instanceof Error ? error.message : 'Lesson could not be loaded' });
        throw error;
      }
    },
    play: () => requirePlayer().play(),
    pause: () => requirePlayer().pause(),
    seek: seconds => requirePlayer().seek(seconds),
    async restart() { requirePlayer().restart(); },
    setRate: rate => requirePlayer().setRate(rate),
    setMuted(value) { requirePlayer().setMuted(value); muted = value; },
    setVoiceMode(value) { requirePlayer().setVoiceMode(value); voiceMode = value; },
    getState,
    subscribe(listener) {
      if (destroyed) throw new Error('Player is destroyed');
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      generation++;
      abort?.abort();
      player?.destroy();
      player = null;
      loading = false;
      emit('statechange');
      for (const name of events) mount.removeEventListener(name, forward);
      listeners.clear();
      mount.remove();
    },
  };
}
