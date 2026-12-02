// @vitest-environment jsdom
import { ObjectType, Op } from '@vession/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ev, oneScene } from '../../test-fixtures/src/builders.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup(resolveImageAsset: () => Promise<Uint8Array | Blob | null>) {
  const image = (id: number, x: number) => ev(0, Op.ADD, [id, ObjectType.IMAGE, 0, 0, [1, x, 10, 50, 50, 0], []], 0);
  const lesson = oneScene([image(1, 10), image(2, 80)]);
  lesson.strings.push('image/png');
  lesson.assets = [{ id: 1, kind: 1, sha256: new Uint8Array(32), sizeBytes: 8, mimeStringId: 2,
    width: 2, height: 2, durationTicks: 0, altStringId: null }];
  const host = document.createElement('div'); document.body.append(host);
  Object.defineProperty(window.crypto, 'subtle', { configurable: true, value: { digest: vi.fn() } });
  Object.defineProperty(window.URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:test') });
  Object.defineProperty(window.URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  player = mountPlayer(host, lesson, { resolveImageAsset, environment: { now: () => 0,
    requestFrame: () => 1, cancelFrame: () => undefined } });
  return { player, host };
}

describe('shared image loading', () => {
  it('requests one asset only once across objects and redraws while its resolver is pending', async () => {
    let finish!: (value: null) => void;
    const resolve = vi.fn(() => new Promise<null>((done) => { finish = done; }));
    const { player: p, host } = setup(resolve);
    await p.seek(1); await p.seek(2);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Image unavailable');
    finish(null);
    await Promise.resolve();
    await p.seek(0);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('rejects an oversized resolver Blob before reading it', async () => {
    const blob = new Blob([new Uint8Array(5_000_001)], { type: 'image/png' });
    const read = vi.fn();
    Object.defineProperty(blob, 'arrayBuffer', { value: read });
    const { host } = setup(async () => blob);
    const error = vi.fn(); host.addEventListener('asseterror', error);
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(read).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Image unavailable');
  });
});
