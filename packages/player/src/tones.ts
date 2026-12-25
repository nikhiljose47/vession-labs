/** Two short synthesised tones, so there is no sound file to load. The audio context is made on the first answer, which is a user gesture. */
export class AnswerTones {
  private context: AudioContext | null = null;
  constructor(private readonly window: Window) {}

  play(correct: boolean): void {
    const Context = (this.window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Context) return;
    try {
      const context = (this.context ??= new Context());
      void context.resume();
      const notes: [number, number][] = correct ? [[660, 0], [880, 0.12]] : [[220, 0]];
      for (const [frequency, delay] of notes) {
        const at = context.currentTime + delay, oscillator = context.createOscillator(), gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(at);
        oscillator.stop(at + 0.24);
      }
    } catch { /* a device without audio output: feedback is always on screen as well */ }
  }

  destroy(): void { void this.context?.close().catch(() => undefined); this.context = null; }
}
