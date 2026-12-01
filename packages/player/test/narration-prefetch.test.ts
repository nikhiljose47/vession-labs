// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';
import { AssetKind, type IrLesson } from '@vession/protocol';
import { PlayerStatus, type PlaybackFrame } from '@vession/runtime';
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

describe('recorded cue playback', () => {
  it('plays from the cue boundary without seeking an audio clock that has yet to advance', async () => {
    const bytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    const recorded = {
      ...lesson, narration: [cue(1, 1)], strings: ['audio/ogg'],
      assets: [{ id: 1, kind: AssetKind.AUDIO, mimeStringId: 0, sizeBytes: bytes.length, durationTicks: 10,
        sha256: new Uint8Array(createHash('sha256').update(bytes).digest()), width: 0, height: 0, altStringId: null }],
    } satisfies IrLesson;
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL(): string { return 'blob:test-narration'; }
      static override revokeObjectURL(): void { /* no native URL was created */ }
    });
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
    vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(1);
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const seek = vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'set');
    const report = vi.fn();
    const buffer = vi.fn();
    const n = new Narration(document, recorded, async () => bytes, report, buffer);
    const render = (sceneTick: number): void => n.update({ status: PlayerStatus.PLAYING, sceneId: 1, sceneTick } as PlaybackFrame, 1);
    try {
      n.setMode('recorded');
      render(10.12);
      await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
      render(12.5);
      render(15);
      expect(seek).not.toHaveBeenCalled();

      const audio = play.mock.contexts[0] as HTMLAudioElement;
      audio.dispatchEvent(new Event('waiting'));
      expect(buffer).toHaveBeenLastCalledWith(true);
      expect(report).toHaveBeenLastCalledWith(expect.stringContaining('buffering'));
      audio.dispatchEvent(new Event('playing'));
      expect(buffer).toHaveBeenLastCalledWith(false);
      expect(report).toHaveBeenLastCalledWith('');

      n.stop();
      render(15);
      await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(2));
      expect(seek).toHaveBeenCalledExactlyOnceWith(.5);
    } finally {
      n.destroy();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
