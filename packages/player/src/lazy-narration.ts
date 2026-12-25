import type { IrLesson } from '@vession/protocol';
import type { PlaybackFrame } from '@vession/runtime';
import type { Narration, AudioResolver, VoiceMode } from './narration.js';

/** Keep native audio and speech initialization behind an explicit voice selection. */
export class LazyNarration {
  private instance: Narration | null = null;
  private pending: Promise<void> | null = null;
  private mode: VoiceMode = 'none';
  private volume = 1;
  private muted = false;
  private frame: { value: PlaybackFrame; rate: number } | null = null;
  private disposed = false;
  constructor(private readonly doc: Document, private readonly lesson: IrLesson,
    private readonly resolver: AudioResolver | undefined, private readonly report: (text: string) => void,
    private readonly buffer: (active: boolean) => void, private readonly interrupted?: () => void) {}
  setMode(mode: VoiceMode): void {
    this.stop();
    this.mode = mode;
    this.instance?.setMode(mode);
    if (mode !== 'none') this.ensureLoaded();
  }
  setVolume(value: number): void { this.volume = value; this.instance?.setVolume(value); }
  setMuted(value: boolean): void { this.muted = value; this.instance?.setMuted(value); }
  stop(): void { this.frame = null; this.instance?.stop(); }
  destroy(): void { this.disposed = true; this.frame = null; this.instance?.destroy(); this.instance = null; }
  update(frame: PlaybackFrame, rate: number): void {
    if (this.disposed || this.mode === 'none') return;
    this.frame = { value: frame, rate };
    if (this.instance) this.instance.update(frame, rate);
    else this.ensureLoaded();
  }
  private ensureLoaded(): void {
    if (this.instance || this.pending || this.disposed) return;
    this.pending = import('./narration.js').then(({ Narration }) => {
      if (this.disposed) return;
      this.instance = new Narration(this.doc, this.lesson, this.resolver, this.report, this.buffer, this.interrupted);
      this.instance.setVolume(this.volume);
      this.instance.setMuted(this.muted);
      this.instance.setMode(this.mode);
      if (this.frame && this.mode !== 'none') this.instance.update(this.frame.value, this.frame.rate);
    }).catch(() => this.report('Voice adapter unavailable. Choose Text only.')).finally(() => { this.pending = null; });
  }
}
