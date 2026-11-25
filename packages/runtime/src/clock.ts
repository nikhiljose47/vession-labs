import { VessionError } from '@vession/protocol';

/** Lesson time is authored in 100 ms ticks (spec 05 section 1). */
export const TICK_MILLISECONDS = 100;

/** Playback speeds allowed by the player specification. */
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackRate = typeof PLAYBACK_RATES[number];

/**
 * A drift-free monotonic visual clock. It stores one base tick and one wall-clock anchor;
 * frame times are always derived from those anchors instead of accumulated deltas.
 */
export class VisualClock {
  private baseTicks = 0;
  private anchorMs: number | null = null;
  private currentRate: PlaybackRate = 1;
  private lastNowMs = -Infinity;

  get rate(): PlaybackRate { return this.currentRate; }
  get running(): boolean { return this.anchorMs !== null; }

  elapsedTicks(nowMs: number): number {
    this.checkNow(nowMs);
    if (this.anchorMs === null) return this.baseTicks;
    return this.baseTicks + ((nowMs - this.anchorMs) / TICK_MILLISECONDS) * this.currentRate;
  }

  /** Anchor progression at `nowMs`, preserving the current elapsed position. */
  start(nowMs: number): void {
    this.checkNow(nowMs);
    if (this.anchorMs === null) this.anchorMs = nowMs;
  }

  /** Freeze at the time represented by `nowMs`. */
  pause(nowMs: number): number {
    const elapsed = this.elapsedTicks(nowMs);
    this.baseTicks = elapsed;
    this.anchorMs = null;
    return elapsed;
  }

  /** Move the clock without changing whether it is currently running. */
  seek(tick: number, nowMs: number): void {
    this.checkNow(nowMs);
    if (!Number.isFinite(tick) || tick < 0) throw new VessionError('SEMANTIC_INVALID', '', 'clock seek tick must be finite and non-negative');
    this.baseTicks = tick;
    if (this.anchorMs !== null) this.anchorMs = nowMs;
  }

  /** Change speed at the current position, re-anchoring without a time jump. */
  setRate(rate: number, nowMs: number): void {
    this.checkNow(nowMs);
    if (!(PLAYBACK_RATES as readonly number[]).includes(rate)) {
      throw new VessionError('SEMANTIC_INVALID', '', `unsupported playback rate ${String(rate)}`);
    }
    if (this.anchorMs !== null) {
      this.baseTicks = this.elapsedTicks(nowMs);
      this.anchorMs = nowMs;
    }
    this.currentRate = rate as PlaybackRate;
  }

  /** Freeze and return to the beginning. */
  reset(nowMs: number): void {
    this.checkNow(nowMs);
    this.baseTicks = 0;
    this.anchorMs = null;
    this.currentRate = 1;
  }

  private checkNow(nowMs: number): void {
    if (!Number.isFinite(nowMs) || nowMs < 0) throw new VessionError('SEMANTIC_INVALID', '', 'clock time must be finite and non-negative');
    if (nowMs < this.lastNowMs) throw new VessionError('SEMANTIC_INVALID', '', 'clock source moved backwards');
    this.lastNowMs = nowMs;
  }
}
