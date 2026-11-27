// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { IrLesson } from '@vession/protocol';
import { Narration } from '../src/narration.js';

const cue = (cueId: number, audioAssetId: number | null) =>
  ({ cueId, sceneId: 1, startTick: cueId * 10, durationTicks: 10, textStringId: 0, audioAssetId, offsetTicks: 0 });
const lesson = { narration: [cue(1, 1), cue(2, 2), cue(3, null)], assets: [], strings: [''], metadata: { locale: 'en-IN' } } as unknown as IrLesson;

function make(resolve: (id: number) => Promise<Uint8Array | null>) {
  const n = new Narration(document, lesson, resolve, () => undefined, () => undefined);
  return n as unknown as { prefetchAfter(id: number): void; takeBytes(id: number): Promise<Uint8Array | null>; destroy(): void };
}

describe('next-cue prefetch', () => {
  it('fetches the next cue once and hands the same bytes to the loader', async () => {
    const bytes = new Uint8Array([1]);
    const resolve = vi.fn(async () => bytes);
    const n = make(resolve);
    n.prefetchAfter(1);
    n.prefetchAfter(1);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith(2);
    expect(await n.takeBytes(2)).toBe(bytes);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('skips cues without audio and falls back to a normal fetch when prefetch failed', async () => {
    const resolve = vi.fn(async (id: number) => (resolve.mock.calls.length === 1 ? null : new Uint8Array([id])));
    const n = make(resolve);
    n.prefetchAfter(2);
    expect(resolve).not.toHaveBeenCalled();
    n.prefetchAfter(1);
    expect(await n.takeBytes(2)).toEqual(new Uint8Array([2]));
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('drops the prefetched bytes on destroy', async () => {
    const resolve = vi.fn(async () => new Uint8Array([9]));
    const n = make(resolve);
    n.prefetchAfter(1);
    n.destroy();
    await n.takeBytes(2);
    expect(resolve).toHaveBeenCalledTimes(2);
  });
});

describe('cue without a recording', () => {
  it('plays silently in recorded mode instead of buffering', async () => {
    const { PlayerStatus } = await import('@vession/runtime');
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const buffer = vi.fn();
    const report = vi.fn();
    const resolve = vi.fn(async () => new Uint8Array([1]));
    const n = new Narration(document, lesson, resolve, report, buffer);
    n.setMode('recorded');
    n.update({ status: PlayerStatus.PLAYING, sceneId: 1, sceneTick: 31 } as never, 1);
    n.update({ status: PlayerStatus.PLAYING, sceneId: 1, sceneTick: 33 } as never, 1);
    expect(buffer).not.toHaveBeenCalledWith(true);
    expect(report).not.toHaveBeenCalled();
  });
});
