import { describe, expect, it } from 'vitest';
import { compileSemantic } from '@vession/authoring';
import { spatialObjectShown, stateAtTick } from '@vession/runtime';
import { spatialPlan } from '@vession/runtime/spatial';

const make = (view: string) => compileSemantic([
  'VSI/1',
  `L {"title":"Projection test","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"${view}"}`,
  'S {"id":"scene","dur":10}',
  'O {"id":"box","kind":"BOX","p":{"size":[1,1,1]}}',
  'B {"id":"box","text":"Box label","start":0,"dur":5}', 'E', 'END',
].join('\n'));

describe('spatial projection', () => {
  it.each(['PERSPECTIVE_3D', 'ORTHOGRAPHIC_25D'])('draws finite deterministic %s frames with readable labels', (view) => {
    const compiled = make(view);
    expect(compiled.ok).toBe(true);
    const state = stateAtTick(compiled.lesson!, 1, 0);
    const options = { width: 1000, height: 750, tick: 0, strings: compiled.lesson!.strings };
    const first = spatialPlan(state.spatial!, options);
    expect(first).toEqual(spatialPlan(state.spatial!, options));
    expect(first.labels).toEqual(['Box label']);
    const serialized = JSON.stringify(first.nodes);
    expect(serialized).not.toMatch(/NaN|Infinity/);
    expect(serialized).toContain('polygon');
  });
  it('changes the projected view without mutating authored spatial state', () => {
    const compiled = make('PERSPECTIVE_3D');
    const spatial = stateAtTick(compiled.lesson!, 1, 0).spatial!;
    const options = { width: 1000, height: 750, tick: 0, strings: compiled.lesson!.strings };
    const before = JSON.stringify(spatial, (_key, value) => value instanceof Map ? [...value] : value);
    const original = spatialPlan(spatial, options);
    const turned = spatialPlan(spatial, { ...options, view: { yawTenths: 450, pitchTenths: 100 } });
    expect(turned.nodes).not.toEqual(original.nodes);
    expect(JSON.stringify(spatial, (_key, value) => value instanceof Map ? [...value] : value)).toBe(before);
  });
  it('keeps a long label within a narrow board while retaining its full reading text', () => {
    const compiled = make('PERSPECTIVE_3D');
    expect(compiled.ok).toBe(true);
    const strings = compiled.lesson!.strings.map(s => s === 'Box label' ? 'A long label for a spatial object' : s);
    const spatial = stateAtTick(compiled.lesson!, 1, 0).spatial!;
    const result = spatialPlan(spatial, { width: 120, height: 750, tick: 0, strings });
    expect(result.labels).toEqual(['A long label for a spatial object']);
    const labels = result.nodes.flatMap(node => node.element?.children ?? []).filter(child => child.tag === 'text');
    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) {
      const x = Number(label.attrs.x);
      const width = Number(label.attrs.textLength);
      expect(Number.isFinite(width)).toBe(true);
      expect(x - width / 2).toBeGreaterThanOrEqual(0);
      expect(x + width / 2).toBeLessThanOrEqual(120);
    }
  });
  it('orders two separated objects from far to near', () => {
    const compiled = compileSemantic([
      'VSI/1',
      'L {"title":"Depth test","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
      'S {"id":"scene","dur":10}', 'C {"eye":[0,0,5],"target":[0,0,0],"fov":45}',
      'O {"id":"near","kind":"BOX","p":{"size":[1,1,1]},"pos":[0,0,1]}',
      'O {"id":"far","kind":"BOX","p":{"size":[1,1,1]},"pos":[0,0,-1]}', 'E', 'END',
    ].join('\n'));
    expect(compiled.ok).toBe(true);
    const state = stateAtTick(compiled.lesson!, 1, 0);
    const result = spatialPlan(state.spatial!, { width: 1000, height: 750, tick: 0, strings: compiled.lesson!.strings });
    expect(result.nodes.filter(node => node.id < 1000).map(node => node.id)).toEqual([2, 1]);
  });
  it('does not expose a child of a hidden parent as selectable', () => {
    const compiled = compileSemantic([
      'VSI/1',
      'L {"title":"Parent visibility","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
      'S {"id":"scene","dur":10}',
      'O {"id":"group","kind":"GROUP","p":{}}',
      'O {"id":"box","kind":"BOX","p":{"size":[1,1,1]},"parent":"group"}',
      'T {"id":"group","op":"hide","start":1,"dur":0,"p":{}}', 'E', 'END',
    ].join('\n'));
    expect(compiled.ok).toBe(true);
    expect(spatialObjectShown(stateAtTick(compiled.lesson!, 1, 0).spatial, 2)).toBe(true);
    expect(spatialObjectShown(stateAtTick(compiled.lesson!, 1, 10).spatial, 2)).toBe(false);
  });
  it('clips a box that crosses the near plane without invalid coordinates', () => {
    const compiled = compileSemantic([
      'VSI/1',
      'L {"title":"Near plane","mode":"PURE_3D","audience":"GENERAL_ADULT","theme":"WHITEBOARD","lang":"en-IN","view":"PERSPECTIVE_3D"}',
      'S {"id":"scene","dur":10}', 'C {"eye":[0,0,1],"target":[0,0,0],"fov":45}',
      'O {"id":"box","kind":"BOX","p":{"size":[1,1,2]},"pos":[0.6,0,0]}', 'E', 'END',
    ].join('\n'));
    expect(compiled.ok).toBe(true);
    const state = stateAtTick(compiled.lesson!, 1, 0);
    const output = JSON.stringify(spatialPlan(state.spatial!, { width: 1000, height: 750, tick: 0, strings: compiled.lesson!.strings }));
    expect(output).not.toMatch(/NaN|Infinity/);
    expect(output).toContain('polygon');
  });
});
