// @vitest-environment jsdom
import { compileSemantic } from '@vession/authoring';
import { afterEach, expect, it, vi } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

it('exposes timed spatial labels in the reading panel and updates them on seek', async () => {
  const source = [
    'VSI/1',
    'L {"title":"Gear","mode":"PURE_3D","audience":"WORKING_PROFESSIONAL","theme":"TECHNICAL_CUTAWAY","lang":"en-IN","view":"PERSPECTIVE_3D"}',
    'S {"id":"gears","dur":20}',
    'O {"id":"gear","kind":"GEAR","p":{"teeth":12,"module":0.05,"depth":0.12},"pos":[0,0,0]}',
    'B {"id":"gear","text":"Twelve teeth","start":2,"dur":5}',
    'E', 'END',
  ].join('\n');
  const result = compileSemantic(source);
  expect(result.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const host = document.createElement('div');
  document.body.append(host);
  player = mountPlayer(host, result.lesson!);
  const reading = (): string => host.querySelector('.vp-reading')?.textContent ?? '';
  // the camera panel is loaded on demand (I03), so wait for it
  const yaw = await vi.waitFor(() => { const input = host.querySelector<HTMLInputElement>('[aria-label="Spatial camera controls"] input'); expect(input).not.toBeNull(); return input!; }, { timeout: 20000 });
  yaw.value = '30'; yaw.dispatchEvent(new Event('input'));
  expect(reading()).not.toContain('Twelve teeth');
  await player.seek(3);
  expect(yaw.value).toBe('30');
  expect(reading()).toContain('Twelve teeth');
  await player.seek(9);
  expect(reading()).not.toContain('Twelve teeth');
  await player.seek(3);
  expect(reading()).toContain('Twelve teeth');
  player.restart();
  expect(yaw.value).toBe('0');
});
