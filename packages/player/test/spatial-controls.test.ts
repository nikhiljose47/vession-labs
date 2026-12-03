// @vitest-environment jsdom
import type { PlaybackFrame } from '@vession/runtime';
import { expect, it, vi } from 'vitest';
import { SpatialControls } from '../src/spatial-controls.js';

it('keeps view offsets within a scene and resets them on scene change and restart', () => {
  const redraw = vi.fn();
  const controls = new SpatialControls(document, redraw);
  const frame = (sceneId: number, objects: number): PlaybackFrame => ({
    sceneId, state: { spatial: { objects: new Map(Array.from({ length: objects }, (_, i) => [i, {}])) } },
  }) as unknown as PlaybackFrame;
  controls.update(frame(1, 1));
  expect(controls.node.hidden).toBe(false);
  const sliders = controls.node.querySelectorAll('input');
  sliders[0]!.value = '40'; sliders[0]!.dispatchEvent(new Event('input'));
  sliders[1]!.value = '-20'; sliders[1]!.dispatchEvent(new Event('input'));
  expect(controls.view).toEqual({ yawTenths: 400, pitchTenths: -200 });
  expect(redraw).toHaveBeenCalledTimes(2);
  controls.update(frame(1, 1));
  expect(controls.view?.yawTenths).toBe(400);
  controls.node.querySelector('button')!.click();
  expect(controls.view).toBeNull();
  sliders[0]!.value = '20'; sliders[0]!.dispatchEvent(new Event('input'));
  controls.update(frame(2, 0));
  expect(controls.view).toBeNull();
  expect(controls.node.hidden).toBe(true);
  controls.clear();
  expect(sliders[0]!.value).toBe('0');
});
