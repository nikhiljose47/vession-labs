// @vitest-environment jsdom
import { compileSemantic } from '@vession/authoring';
import { expect, it, vi } from 'vitest';
import { mountPlayer } from '../src/player.js';

it('offers an authored spatial selection and resolves it once by keyboard', () => {
  const source = [
    'VSI/1',
    'L {"title":"Gear","mode":"PURE_3D","audience":"WORKING_PROFESSIONAL","theme":"TECHNICAL_CUTAWAY","lang":"en-IN","view":"PERSPECTIVE_3D"}',
    'S {"id":"gears","dur":20}',
    'O {"id":"gear","kind":"GEAR","p":{"teeth":12,"module":0.05,"depth":0.12},"pos":[0,0,0]}',
    'I {"id":"gear","op":"SELECT"}', 'E', 'END',
  ].join('\n');
  const compiled = compileSemantic(source);
  expect(compiled.ok).toBe(true);
  const host = document.createElement('div'); document.body.append(host);
  const resolved = vi.fn(); host.addEventListener('interaction', resolved);
  const player = mountPlayer(host, compiled.lesson!);
  const target = host.querySelector('[data-vp-interactive="object"]');
  expect(target).not.toBeNull();
  expect(target?.querySelector('.vp-spatial-ring')).not.toBeNull();
  target!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  target!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(resolved).toHaveBeenCalledTimes(1);
  player.destroy(); host.remove();
});
