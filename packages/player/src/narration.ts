import type { IrLesson } from '@vession/protocol';
import { PlayerStatus, type PlaybackFrame } from '@vession/runtime';
import { localVoice } from './local-voice.js';

export type VoiceMode = 'none' | 'recorded' | 'tts';
export type AudioResolver = (assetId: number) => Promise<Uint8Array | null>;

/** One owned media element and at most one local utterance. */
export class Narration {
  mode: VoiceMode = 'none';
  private readonly audio: HTMLAudioElement;
  private url: string | null = null;
  private key = '';
  private generation = 0;
  private disposed = false;
  private playing = false;
  private speech: SpeechSynthesisUtterance | null = null;
  private muted = false;
  private volume = 1;
  private notice = '';
  private cancelMetadata: (() => void) | null = null;
  /** At most one prefetched recording (the next cue's); verified like any other when used. */
  private pre: { id: number; done: boolean; promise: Promise<Uint8Array | null> } | null = null;

  constructor(private readonly doc: Document, private readonly lesson: IrLesson,
    private readonly resolve: AudioResolver | undefined, private readonly report: (message: string) => void,
    private readonly buffer: (active: boolean) => void, private readonly interrupted: () => void = () => undefined) {
    this.audio = doc.createElement('audio');
    this.audio.preload = 'metadata';
    this.audio.addEventListener('waiting', () => {
      if (!this.key) return;
      this.buffer(true);
      this.showNotice('Narration is buffering. Choose Text only to continue without audio.');
    });
    this.audio.addEventListener('playing', () => {
      if (!this.key) return;
      this.buffer(false);
      this.showNotice('');
    });
    // Not our own pause (stop() clears `playing` first) and not the end of the recording: a call, unplugged headphones or the system took the sound.
    this.audio.addEventListener('pause', () => { if (this.playing && this.audio.paused && !this.audio.ended) this.interrupted(); });
    this.audio.addEventListener('error', () => {
      if (!this.key) return;
      this.buffer(true);
      this.showNotice('Recording unavailable. Choose Text only to continue.');
    });
  }

  setMode(mode: VoiceMode): void { this.stop(); this.mode = mode; }
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.audio.volume = this.volume;
    if (this.speech) this.stop();
  }
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.muted = muted;
    if (this.speech || this.mode === 'tts') this.stop(); // after unmuting, the caption on screen is spoken again
  }
  stop(): void {
    this.generation++;
    this.cancelMetadata?.();
    this.cancelMetadata = null;
    this.key = '';
    this.playing = false;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    if (this.url) this.doc.defaultView?.URL.revokeObjectURL(this.url);
    this.url = null;
    if (this.speech) this.doc.defaultView?.speechSynthesis?.cancel();
    this.speech = null;
    this.showNotice('');
  }
  destroy(): void { this.stop(); this.disposed = true; this.pre = null; }

  update(frame: PlaybackFrame, rate: number): void {
    if (this.disposed || this.mode === 'none') return;
    if (frame.status === PlayerStatus.BUFFERING) return;
    const playing = frame.status === PlayerStatus.PLAYING || frame.status === PlayerStatus.BRANCH_PLAYING;
    const cue = this.lesson.narration.find(item => item.sceneId === frame.sceneId &&
      item.startTick <= frame.sceneTick && frame.sceneTick < item.startTick + item.durationTicks);
    if (!playing || !cue) { if (this.key) this.stop(); return; }
    const key = `${this.mode}:${cue.sceneId}:${cue.cueId}:${rate}`;
    if (this.mode === 'recorded' && cue.audioAssetId === null) {
      // A cue without a recording is silent, never a stall; the lesson clock keeps running.
      if (key !== this.key) { this.stop(); this.key = key; }
      this.prefetchAfter(cue.cueId);
      return;
    }
    const offset = (cue.offsetTicks + frame.sceneTick - cue.startTick) / 10;
    if (key !== this.key) {
      this.stop();
      this.key = key;
      if (this.mode === 'recorded') {
        this.buffer(true);
        void this.loadRecorded(cue.audioAssetId, offset, rate, this.generation);
      }
      else this.speak(cue.textStringId, rate, frame.sceneTick > cue.startTick + 2);
    }
    if (this.mode === 'recorded' && this.playing) this.prefetchAfter(cue.cueId);
  }
  /** Fetch the next cue's bytes once the current cue is playing; never a second media element. */
  private prefetchAfter(cueId: number): void {
    if (!this.resolve) return;
    const list = this.lesson.narration;
    const at = list.findIndex(item => item.cueId === cueId);
    const id = list[at + 1]?.audioAssetId ?? null;
    if (this.pre && this.pre.done && this.pre.id !== id) this.pre = null;
    if (id === null || this.pre || id === list[at]?.audioAssetId) return;
    const entry = { id, done: false, promise: Promise.resolve(this.resolve(id)).catch(() => null) as Promise<Uint8Array | null> };
    entry.promise = entry.promise.then(bytes => { entry.done = true; return bytes; });
    this.pre = entry;
  }
  private async takeBytes(assetId: number): Promise<Uint8Array | null> {
    const pre = this.pre?.id === assetId ? this.pre : null;
    if (pre) this.pre = null;
    const early = pre ? await pre.promise : null;
    return early ?? this.resolve!(assetId);
  }

  private showNotice(message: string): void {
    if (message === this.notice) return;
    this.notice = message;
    this.report(message);
  }
  private async loadRecorded(assetId: number | null, offset: number, rate: number, generation: number): Promise<void> {
    try {
      const asset = this.lesson.assets.find(item => item.id === assetId && item.kind === 2);
      if (!asset || !this.resolve) throw new Error('Recorded narration is unavailable. Choose text mode.');
      const mime = this.lesson.strings[asset.mimeStringId] ?? '';
      if (!['audio/ogg', 'audio/opus', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/webm'].includes(mime) ||
        asset.sizeBytes > 10000000 || !this.audio.canPlayType(mime)) throw new Error('This recording format is unavailable on this device.');
      const bytes = await this.takeBytes(asset.id);
      if (generation !== this.generation || this.disposed) return;
      if (!bytes || bytes.byteLength !== asset.sizeBytes) throw new Error('Recording size does not match its descriptor.');
      if (!matchesAudioSignature(bytes, mime)) throw new Error('Recording signature does not match its MIME type.');
      const win = this.doc.defaultView!;
      const digest = new Uint8Array(await win.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
      if (generation !== this.generation || this.disposed) return;
      if (digest.length !== asset.sha256.length || digest.some((value, index) => value !== asset.sha256[index])) throw new Error('Recording integrity check failed.');
      this.url = win.URL.createObjectURL(new Blob([bytes.slice().buffer], { type: mime }));
      this.audio.src = this.url;
      this.audio.playbackRate = rate;
      this.audio.volume = this.volume;
      this.audio.muted = this.muted;
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          this.audio.removeEventListener('loadedmetadata', ready);
          this.audio.removeEventListener('error', failed);
          this.cancelMetadata = null;
        };
        const ready = () => { cleanup(); resolve(); };
        const failed = () => { cleanup(); reject(new Error('Recording metadata unavailable.')); };
        this.cancelMetadata = () => { cleanup(); reject(new Error('Recording cancelled.')); };
        this.audio.addEventListener('loadedmetadata', ready);
        this.audio.addEventListener('error', failed);
        if (this.audio.readyState >= 1) ready();
      });
      if (generation !== this.generation || this.disposed) return;
      if (!Number.isFinite(this.audio.duration) || Math.abs(this.audio.duration - asset.durationTicks / 10) > .15) throw new Error('Recording duration does not match its descriptor.');
      if (offset >= this.audio.duration) throw new Error('Narration offset exceeds recording duration.');
      // A new cue may be sampled just past its start. Leave that small offset alone;
      // seeking a newly started decoder can repeatedly interrupt audio playback.
      if (offset >= .05) this.audio.currentTime = offset;
      await this.audio.play();
      if (generation === this.generation) {
        this.playing = true;
        this.buffer(false);
        this.showNotice('');
      }
    } catch (error) {
      if (generation === this.generation && !this.disposed) {
        this.buffer(true);
        this.showNotice(`${error instanceof Error ? error.message : 'Narration unavailable.'} Choose Text only to continue.`);
      }
    }
  }
  private speak(textId: number, rate: number, resumed: boolean): void {
    const win = this.doc.defaultView;
    const engine = win?.speechSynthesis;
    const voice = localVoice(engine, this.lesson.metadata.locale);
    if (!win || !engine || !voice) { this.report('A local voice is unavailable. Choose text mode.'); return; }
    if (this.muted || this.volume === 0) return;
    const Utterance = (win as Window & { SpeechSynthesisUtterance: typeof SpeechSynthesisUtterance }).SpeechSynthesisUtterance;
    const speech = new Utterance(this.lesson.strings[textId] ?? '');
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.rate = rate;
    speech.volume = this.volume;
    this.speech = speech;
    this.report(resumed ? 'Local voice restarts this caption after seeking. Speech stops at the caption boundary.' :
      'Local voice stops at each caption boundary.');
    engine.speak(speech);
  }
}

export function matchesAudioSignature(bytes: Uint8Array, mime: string): boolean {
  const at = (offset: number, value: string) => value.split('').every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  if (mime === 'audio/wav') return at(0, 'RIFF') && at(8, 'WAVE');
  if (mime === 'audio/ogg' || mime === 'audio/opus') return at(0, 'OggS');
  if (mime === 'audio/mp4') return bytes.length >= 12 && at(4, 'ftyp');
  if (mime === 'audio/webm') return [0x1a, 0x45, 0xdf, 0xa3].every((n, i) => bytes[i] === n);
  if (mime === 'audio/mpeg') return at(0, 'ID3') || (bytes[0] === 255 && ((bytes[1] ?? 0) & 0xe0) === 0xe0);
  return false;
}
