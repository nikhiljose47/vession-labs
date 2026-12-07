import { describe, expect, it } from 'vitest';
import { compileSemantic } from '@vession/authoring';
import { PlaybackController, stateAtTick } from '@vession/runtime';
import { sampleSpatial } from '@vession/runtime/spatial';
import { quatRotate } from '../src/spatial/math.js';

const source = [
  'VSI/1',
  'L {"title":"Spatial playback","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
  'S {"id":"scene","dur":10}',
  'O {"id":"gear","kind":"GEAR","p":{"teeth":12,"module":0.05,"depth":0.12}}',
  'T {"id":"gear","op":"spin","start":0,"dur":4,"p":{"axis":[0,0,1],"rpm":30}}',
  'B {"id":"gear","text":"Turning gear","start":1,"dur":2}', 'E', 'END',
].join('\n');

describe('spatial playback', () => {
  const compiled = compileSemantic(source);
  it('samples spin from authored time and honors the label window', () => {
    expect(compiled.ok).toBe(true);
    const lesson = compiled.lesson!;
    const state = stateAtTick(lesson, 1, 10);
    const frame = sampleSpatial(state.spatial!, 10);
    const direction = quatRotate(frame.objects[0]!.quaternion, [1, 0, 0]);
    // Thirty RPM turns half a revolution in one second.
    expect(direction[0]).toBeCloseTo(-1, 6);
    expect(direction[1]).toBeCloseTo(0, 6);
    expect(frame.labels).toHaveLength(1);
    expect(sampleSpatial(stateAtTick(lesson, 1, 30).spatial!, 30).labels).toHaveLength(0);
  });
  it('produces the same frame after playback or a direct seek', async () => {
    const lesson = compiled.lesson!;
    const player = new PlaybackController(lesson);
    player.play(0);
    player.frame(1000);
    const played = player.frame(2000);
    player.pause(2000);
    const sought = await player.seek(20, () => 2000);
    expect(sampleSpatial(played.state.spatial!, 20)).toEqual(sampleSpatial(sought.state.spatial!, 20));
  });
  it('uses the resting end pose for a started track under reduced motion', () => {
    const state = stateAtTick(compiled.lesson!, 1, 10);
    const reduced = sampleSpatial(state.spatial!, 10, true);
    const end = sampleSpatial(stateAtTick(compiled.lesson!, 1, 40).spatial!, 40);
    expect(reduced.objects[0]!.quaternion).toEqual(end.objects[0]!.quaternion);
  });
});
