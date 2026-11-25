import { VessionError, type IrLesson, type IrScene } from '@vession/protocol';
import { findScene } from './replay.js';

export interface TimelineEntry {
  scene: IrScene;
  index: number;
  startTick: number;
  endTick: number;
}

export interface TimelinePosition {
  entry: TimelineEntry;
  /** Fractional tick within the selected scene. */
  sceneTick: number;
  globalTick: number;
}

/** Main-playlist index shared by playback and seek. */
export class MainTimelineIndex {
  readonly entries: readonly TimelineEntry[];
  readonly totalTicks: number;

  constructor(lesson: IrLesson) {
    if (lesson.metadata.main.length === 0) throw new VessionError('SEMANTIC_INVALID', '', 'lesson main playlist is empty');
    let startTick = 0;
    this.entries = lesson.metadata.main.map((sceneId, index) => {
      const scene = findScene(lesson, sceneId);
      const entry = { scene, index, startTick, endTick: startTick + scene.durationTicks };
      startTick = entry.endTick;
      return entry;
    });
    this.totalTicks = startTick;
  }

  /** Clamp a requested global tick and resolve the exact scene boundary deterministically. */
  locate(requestedTick: number): TimelinePosition {
    if (!Number.isFinite(requestedTick)) throw new VessionError('SEMANTIC_INVALID', '', 'timeline tick must be finite');
    const globalTick = Math.max(0, Math.min(this.totalTicks, requestedTick));
    for (const entry of this.entries) {
      if (globalTick < entry.endTick) return { entry, sceneTick: globalTick - entry.startTick, globalTick };
      if (globalTick === entry.endTick && entry.index + 1 < this.entries.length) {
        return { entry: this.entries[entry.index + 1]!, sceneTick: 0, globalTick };
      }
    }
    const entry = this.entries[this.entries.length - 1]!;
    return { entry, sceneTick: entry.scene.durationTicks, globalTick };
  }
}
