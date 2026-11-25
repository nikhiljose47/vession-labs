import { VessionError, type IrLesson, type IrScene } from '@vession/protocol';
import { applyEvent, createSceneState } from './reducer.js';
import { cloneSceneState, type SceneState } from './state.js';
import { MainTimelineIndex, type TimelinePosition } from './timeline.js';
import type { TimelineEntry } from './timeline.js';

export const DEFAULT_SNAPSHOT_BUDGET_BYTES = 16 * 1024 * 1024;
const SNAPSHOT_INTERVAL_TICKS = 300;
const SNAPSHOT_INTERVAL_EVENTS = 100;
const REPLAY_CHUNK_EVENTS = 100;

export interface SeekResult extends TimelinePosition {
  state: SceneState;
}

interface Snapshot {
  sceneId: number;
  tick: number;
  state: SceneState;
  bytes: number;
}

/** Conservative clone-size estimate for plain scene state, maps, sets and typed arrays. */
export function estimateSnapshotBytes(value: unknown): number {
  const seen = new Set<object>();
  const encoder = new TextEncoder();
  const visit = (item: unknown): number => {
    if (item === null || item === undefined) return 8;
    if (typeof item === 'boolean' || typeof item === 'number') return 8;
    if (typeof item === 'string') return 8 + encoder.encode(item).byteLength;
    if (typeof item !== 'object') return 8;
    if (seen.has(item)) return 0;
    seen.add(item);
    if (ArrayBuffer.isView(item)) return 32 + item.byteLength;
    if (item instanceof Map) {
      let bytes = 64;
      for (const [key, entry] of item) bytes += visit(key) + visit(entry) + 16;
      return bytes;
    }
    if (item instanceof Set) {
      let bytes = 64;
      for (const entry of item) bytes += visit(entry) + 8;
      return bytes;
    }
    if (Array.isArray(item)) return 32 + item.reduce((sum, entry) => sum + visit(entry) + 8, 0);
    let bytes = 64;
    for (const [key, entry] of Object.entries(item)) bytes += visit(key) + visit(entry) + 8;
    return bytes;
  };
  return visit(value);
}

/** Byte-bounded LRU cache of cloneable semantic scene snapshots (never DOM/audio nodes). */
export class SceneSnapshotCache {
  private readonly entries = new Map<string, Snapshot>();
  private usedBytes = 0;

  constructor(readonly maxBytes = DEFAULT_SNAPSHOT_BUDGET_BYTES) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new VessionError('SEMANTIC_INVALID', '', 'snapshot cache budget must be a positive safe integer');
  }

  get bytesUsed(): number { return this.usedBytes; }
  get size(): number { return this.entries.size; }

  getNearest(sceneId: number, targetTick: number): SceneState | null {
    let bestKey: string | null = null;
    let best: Snapshot | null = null;
    for (const [key, snapshot] of this.entries) {
      if (snapshot.sceneId === sceneId && snapshot.tick <= targetTick && (!best || snapshot.tick > best.tick)) {
        bestKey = key;
        best = snapshot;
      }
    }
    if (!best || bestKey === null) return null;
    this.entries.delete(bestKey);
    this.entries.set(bestKey, best); // most recently used
    return cloneSceneState(best.state);
  }

  put(state: SceneState): void {
    const saved = cloneSceneState(state);
    const bytes = estimateSnapshotBytes(saved);
    if (bytes > this.maxBytes) return;
    const key = this.key(state.sceneId, state.tick);
    const previous = this.entries.get(key);
    if (previous) {
      this.usedBytes -= previous.bytes;
      this.entries.delete(key);
    }
    while (this.usedBytes + bytes > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.usedBytes -= this.entries.get(oldestKey)!.bytes;
      this.entries.delete(oldestKey);
    }
    this.entries.set(key, { sceneId: state.sceneId, tick: state.tick, state: saved, bytes });
    this.usedBytes += bytes;
  }

  clear(): void {
    this.entries.clear();
    this.usedBytes = 0;
  }

  private key(sceneId: number, tick: number): string { return `${sceneId}:${tick}`; }
}

function abortError(): Error {
  const error = new Error('seek was cancelled');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortError();
}

/**
 * Indexed, cancellable replay for the main playlist. Snapshots are built lazily at scene starts
 * and roughly every 300 ticks or 100 events, whichever comes first.
 */
export class SeekEngine {
  readonly timeline: MainTimelineIndex;
  readonly snapshots: SceneSnapshotCache;
  private activeRequest: AbortController | null = null;
  private readonly markers = new Map<number, { tick: number; nextEvent: number }>();

  constructor(readonly lesson: IrLesson, snapshotBudgetBytes = DEFAULT_SNAPSHOT_BUDGET_BYTES) {
    this.timeline = new MainTimelineIndex(lesson);
    this.snapshots = new SceneSnapshotCache(snapshotBudgetBytes);
    for (const entry of this.timeline.entries) {
      this.saveSnapshot(this.sceneStart(entry));
    }
  }

  /** Cancel currently pending replay. */
  cancel(): void {
    this.activeRequest?.abort();
    this.activeRequest = null;
  }

  async seek(globalTick: number, externalSignal?: AbortSignal): Promise<SeekResult> {
    this.cancel();
    const controller = new AbortController();
    this.activeRequest = controller;
    const forwardAbort = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', forwardAbort, { once: true });
    try {
      const position = this.timeline.locate(globalTick);
      const scene = position.entry.scene;
      const targetTick = position.sceneTick;
      let state = this.snapshots.getNearest(scene.id, targetTick) ?? this.sceneStart(position.entry);
      this.saveSnapshot(state);
      state = await this.replayTo(state, scene, targetTick, controller.signal);
      this.saveSnapshot(state);
      return { ...position, state };
    } finally {
      externalSignal?.removeEventListener('abort', forwardAbort);
      if (this.activeRequest === controller) this.activeRequest = null;
    }
  }

  /** A fresh semantic state at scene tick zero, also available when the cache budget is tight. */
  sceneStartState(sceneId: number): SceneState {
    const entry = this.timeline.entries.find((candidate) => candidate.scene.id === sceneId);
    if (!entry) throw new VessionError('REFERENCE_INVALID', '', `scene ${sceneId} is not in the main playlist`);
    return this.snapshots.getNearest(sceneId, 0) ?? cloneSceneState(this.sceneStart(entry));
  }

  /** Add a playback snapshot after either configured interval has elapsed. */
  recordProgress(state: SceneState): void {
    let marker = this.markers.get(state.sceneId);
    if (!marker || state.tick < marker.tick || state.nextEvent < marker.nextEvent) {
      marker = { tick: state.tick, nextEvent: state.nextEvent };
      this.markers.set(state.sceneId, marker);
      return;
    }
    if (state.tick - marker.tick >= SNAPSHOT_INTERVAL_TICKS
      || state.nextEvent - marker.nextEvent >= SNAPSHOT_INTERVAL_EVENTS) {
      this.saveSnapshot(state);
    }
  }

  private sceneStart(entry: TimelineEntry): SceneState {
    const state = createSceneState(entry.scene);
    return this.replaySynchronously(state, entry.scene, 0);
  }

  private replaySynchronously(state: SceneState, scene: IrScene, targetTick: number): SceneState {
    const ctx = { lesson: this.lesson };
    while (state.nextEvent < scene.events.length && scene.events[state.nextEvent]!.tick <= targetTick) {
      applyEvent(state, scene.events[state.nextEvent]!, ctx);
      state.nextEvent++;
    }
    state.tick = targetTick;
    return state;
  }

  private async replayTo(state: SceneState, scene: IrScene, targetTick: number, signal: AbortSignal): Promise<SceneState> {
    const ctx = { lesson: this.lesson };
    while (state.tick < targetTick) {
      throwIfAborted(signal);
      const timeThreshold = state.tick + SNAPSHOT_INTERVAL_TICKS;
      const eventThreshold = scene.events[state.nextEvent + SNAPSHOT_INTERVAL_EVENTS - 1]?.tick ?? Infinity;
      const checkpointTick = Math.min(targetTick, timeThreshold, eventThreshold);
      let processed = 0;
      while (state.nextEvent < scene.events.length && scene.events[state.nextEvent]!.tick <= checkpointTick) {
        throwIfAborted(signal);
        applyEvent(state, scene.events[state.nextEvent]!, ctx);
        state.nextEvent++;
        processed++;
        if (processed >= REPLAY_CHUNK_EVENTS) {
          processed = 0;
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          throwIfAborted(signal);
        }
      }
      state.tick = checkpointTick;
      if (checkpointTick < targetTick) this.saveSnapshot(state);
      if (checkpointTick === targetTick) break;
    }
    throwIfAborted(signal);
    return state;
  }

  private saveSnapshot(state: SceneState): void {
    this.snapshots.put(state);
    this.markers.set(state.sceneId, { tick: state.tick, nextEvent: state.nextEvent });
  }
}
