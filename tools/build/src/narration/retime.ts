import type { SourceEvent, SourceLesson, SourceNarration, SourceScene } from '@vession/authoring';
import { AudioError, type AudioPlan, type PlanCue } from './types.js';

export interface CueTiming { durationTicks: number; assetSlug: string }

interface Segment { oldStart: number; oldEnd: number; newStart: number; newEnd: number; cue?: PlanCue }

/** Ops whose `duration` field is a temporal value in scene ticks. */
const DURATION_OPS = new Set(['ANIMATE', 'REVEAL', 'MORPH', 'FOCUS', 'CAMERA', 'HIGHLIGHT']);
const NARRATION_OPS = new Set(['NARRATE', 'STOP_NARRATION']);

/** Build the monotonic mapping for one scene: alternating gaps and cue windows. */
export function buildSegments(sceneDuration: number, cues: readonly PlanCue[], timings: ReadonlyMap<string, CueTiming>, minGapTicks = 0): Segment[] {
  const segs: Segment[] = [];
  let oldPos = 0;
  let newPos = 0;
  const push = (oldStart: number, oldEnd: number, cue?: PlanCue): void => {
    const oldLen = oldEnd - oldStart;
    if (oldLen === 0) return;
    const timing = cue ? timings.get(cue.id) : undefined;
    const newLen = timing ? timing.durationTicks : cue ? oldLen : Math.max(oldLen, minGapTicks && oldStart > 0 && oldEnd < sceneDuration ? minGapTicks : 0);
    segs.push({ oldStart, oldEnd, newStart: newPos, newEnd: newPos + newLen, ...(cue ? { cue } : {}) });
    newPos += newLen;
  };
  for (const cue of cues) {
    push(oldPos, cue.fromTick);
    push(cue.fromTick, cue.toTick, cue);
    oldPos = cue.toTick;
  }
  push(oldPos, sceneDuration);
  return segs;
}

export function makeMapper(segs: readonly Segment[], sceneDuration: number): (t: number) => number {
  const newTotal = segs.length === 0 ? sceneDuration : segs[segs.length - 1]!.newEnd;
  return (t: number): number => {
    if (t < 0) throw new AudioError(`negative tick ${t}`);
    if (t >= sceneDuration) return newTotal + (t - sceneDuration);
    const s = segs.find((x) => t >= x.oldStart && t < x.oldEnd)!;
    if (t === s.oldStart) return s.newStart;
    return s.newStart + Math.round(((t - s.oldStart) * (s.newEnd - s.newStart)) / (s.oldEnd - s.oldStart));
  };
}

/**
 * Retime managed scenes from the original lesson. Unmanaged scenes and their narration are
 * untouched. Asset entries are the caller's job. Never mutates the input.
 */
export function retime(original: SourceLesson, plan: AudioPlan, timings: ReadonlyMap<string, CueTiming>, minGapTicks = 0): SourceLesson {
  const lesson = structuredClone(original);
  const managed = new Map(plan.scenes.filter((s) => s.cues.length > 0).map((s) => [s.sceneId, s] as const));
  const narrationByScene = new Map<string, SourceNarration[]>();

  const scenes: SourceScene[] = lesson.scenes.map((scene) => {
    const planScene = managed.get(scene.id);
    if (!planScene) return scene;
    const segs = buildSegments(scene.durationTicks, planScene.cues, timings, minGapTicks);
    const map = makeMapper(segs, scene.durationTicks);
    const fail = (i: number, field: string, why: string): never => {
      throw new AudioError(`scene "${scene.id}" event ${i} (${scene.events[i]?.op}) field ${field}: ${why}; widen or split the cue anchor`);
    };

    const events: SourceEvent[] = [];
    scene.events.forEach((e, i) => {
      if (NARRATION_OPS.has(e.op)) return; // regenerated from the plan below
      const next: SourceEvent = { ...e, tick: map(e.tick) };
      if ('duration' in e) {
        if (!DURATION_OPS.has(e.op)) fail(i, 'duration', 'unknown temporal field');
        const d = e['duration'] as number;
        const end = map(e.tick + d);
        let nd = end - next.tick;
        // A very short recording can squeeze an entrance or a small movement to nothing. It then takes one tick; only other events refuse.
        if (nd === 0 && d > 0 && (e.op === 'REVEAL' || e.op === 'ANIMATE')) nd = 1;
        if (nd < 0 || (d > 0 && nd === 0)) fail(i, 'duration', 'mapped duration collapses');
        next['duration'] = nd;
      }
      events.push(next);
    });

    const cues: SourceNarration[] = planScene.cues.map((cue) => {
      const seg = segs.find((s) => s.cue?.id === cue.id)!;
      const t = timings.get(cue.id);
      const n: SourceNarration = {
        id: cue.id, scene: scene.id, startTick: seg.newStart, durationTicks: seg.newEnd - seg.newStart,
        text: cue.text, audio: t ? t.assetSlug : null, offsetTicks: 0,
      };
      const at = events.findIndex((e) => e.tick >= n.startTick);
      events.splice(at < 0 ? events.length : at, 0, { tick: n.startTick, op: 'NARRATE', cue: n.id });
      return n;
    });
    narrationByScene.set(scene.id, cues);

    const newDuration = segs.length === 0 ? scene.durationTicks : segs[segs.length - 1]!.newEnd;
    return { ...scene, durationTicks: newDuration, events };
  });

  // Narration is emitted in scene order (cue ids and per-scene ticks must ascend).
  const narration: SourceNarration[] = [];
  const old = original.narration ?? [];
  for (const scene of scenes) {
    narration.push(...(narrationByScene.get(scene.id) ?? old.filter((n) => n.scene === scene.id).sort((a, b) => a.startTick - b.startTick)));
  }
  lesson.scenes = scenes;
  lesson.narration = narration;
  return lesson;
}
