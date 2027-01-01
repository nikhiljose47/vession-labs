import { createLocalProgressStore as localProgressStore } from './learning.js';
import type { ProgressStore } from './learning-api.js';
import { decodePlaybackBytes, LessonLoader } from '@vession/runtime';
import { PROTOCOL_SUPPORT } from '@vession/protocol';
import { mountPlayer, type VessionPlayer } from './player.js';
import { createCommandBroker } from './commands.js';
import { friendlyLoadError } from './friendly-error.js';
import type { ClientEventType, ClientHandle, ClientOptions, ClientSource, ClientState } from './client-api.js';
export type * from './client-api.js';
/** Progress in this browser's localStorage; give each learner on a shared device their own key. */
export const createLocalProgressStore: (learner?: string) => ProgressStore = localProgressStore;

export const CLIENT_VERSION = '0.13.1';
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
  let advancedControls = options.showAdvancedControls;
  // The portable chrome (and its short loading/error line) is used only when the host chose a mode on purpose.
  const note = (text: string, detail?: string, retry?: () => void): void => {
    if (advancedControls === undefined) return;
    status?.remove();
    status = host.ownerDocument.createElement('div');
    status.setAttribute('role', 'status');
    const title = host.ownerDocument.createElement('strong');
    title.textContent = text;
    status.append(title);
    if (detail) {
      const more = host.ownerDocument.createElement('p');
      more.textContent = detail;
      more.style.margin = '4px 0 0';
      status.append(more);
    }
    if (retry) {
      const button = host.ownerDocument.createElement('button');
      button.type = 'button';
      button.textContent = 'Try again';
      Object.assign(button.style, { display: 'block', height: '48px', margin: '16px 0 0', padding: '0 20px', border: '0', borderRadius: '12px', background: '#1d4ed8', color: '#fff', font: '600 16px/1 system-ui,sans-serif', cursor: 'pointer' });
      button.addEventListener('click', retry);
      status.append(button);
    }
    Object.assign(status.style, { padding: detail ? '24px' : '12px 16px', border: '1px solid #e4e4e4', borderRadius: '12px', background: '#fff', color: '#000', font: '16px/1.5 system-ui,sans-serif', minHeight: '44px', boxSizing: 'border-box' });
    mount.append(status);
  };
  let status: HTMLElement | null = null;
  const clearNote = (): void => { status?.remove(); status = null; };
  const loader = new LessonLoader(options);
  // ADR 0145: one broker per player handle; pending host requests are cancelled on every lesson change and on destroy.
  const commands = createCommandBroker(options.commands);
  const getState = (): Readonly<ClientState> => Object.freeze({
    ...(player?.getState() ?? { status: 'idle', currentSeconds: 0, durationSeconds: 0, sceneId: null, rate: 1, muted, voiceMode: voiceMode === 'auto' ? 'none' : voiceMode }),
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
  const events: ClientEventType[] = ['statechange', 'ready', 'play', 'pause', 'timeupdate', 'progress', 'learning',
    'scenechange', 'interaction', 'offer', 'complete', 'narrationstatus', 'asseterror', 'couplingrelease', 'coupledready', 'error'];
  const forward = (event: Event): void => {
    if (player) emit(event.type as ClientEventType, (event as CustomEvent<unknown>).detail);
  };
  for (const name of events) mount.addEventListener(name, forward);
  const requirePlayer = (): VessionPlayer => {
    if (destroyed) throw new Error('Player is destroyed');
    if (!player) throw new Error('Load a lesson before controlling playback');
    return player;
  };
  const handle: ClientHandle = {
    async load(source: ClientSource): Promise<void> {
      if (destroyed) throw new Error('Player is destroyed');
      const request = ++generation;
      abort?.abort();
      commands.cancelAll();
      player?.destroy();
      player = null;
      const pending = new AbortController();
      abort = pending;
      loading = true;
      failed = false;
      emit('loading');
      note('Loading lesson…');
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
          showAdvancedControls: advancedControls,
          autoVoice: voiceMode === 'auto',
          questionPopup: options.questionPopup,
          autoContinue: options.autoContinue, sounds: options.sounds, theme: options.theme, progress: options.progress, nextLesson: options.nextLesson,
          ...(options.tutorHelp ? { tutorHelp: { broker: commands } } : {}),
          resolveImageAsset: resolve, resolveAudioAsset: loaded || options.resolveAsset ? resolve : undefined, resolveModelAsset: resolve,
        });
        mount.addEventListener('ready', forward);
        player.setMuted(muted);
        if (voiceMode !== 'auto') player.setVoiceMode(voiceMode);
        loading = false;
        clearNote();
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
        // Plain words for the learner; the host's error event below keeps the original message.
        const friendly = friendlyLoadError(error, host.ownerDocument.defaultView?.navigator.onLine !== false);
        note(friendly.title, friendly.message, friendly.retry ? () => { handle.load(source).catch(() => undefined); } : undefined);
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
    setAdvancedControls(enabled) {
      if (destroyed) throw new Error('Player is destroyed');
      if (typeof enabled !== 'boolean') throw new TypeError('setAdvancedControls needs true or false');
      advancedControls = enabled;
      player?.setAdvancedControls(enabled);
    },
    commands,
    getState,
    getProgress: () => player?.getProgress() ?? null,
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
      commands.dispose();
      player?.destroy();
      player = null;
      loading = false;
      clearNote();
      emit('statechange');
      for (const name of events) mount.removeEventListener(name, forward);
      listeners.clear();
      mount.remove();
    },
  };
  return handle;
}
