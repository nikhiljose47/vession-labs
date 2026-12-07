// @vitest-environment jsdom
import { createHash, webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { compile } from '../../authoring/src/index.js';
import { decodeLessonStrict } from '../../codec/src/index.js';
import { bakeClothCache, clothConfigFor, parseClothSpec } from '../../runtime/src/cloth/index.js';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

// ADR 0090: a host without the live-cloth module shows the lesson's own recording, and says so.
let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const spec = (extra: Record<string, unknown>) => new TextEncoder().encode(JSON.stringify({
  format: 'vession.cloth1', version: 1, meshId: 'cloth.test', width: 1, depth: 1, origin: [0, 1.2, 0], material: 'cotton', thickness: 0.01,
  pins: [{ id: 'l', u: 0, v: 0 }, { id: 'r', u: 1, v: 0 }], colliders: [], durationTicks: 10, tracks: [], interactive: [], ...extra,
}));

async function messages(withFallback: boolean): Promise<string[]> {
  const cache = bakeClothCache(clothConfigFor(parseClothSpec(spec({})), 8, 2, 4), { seconds: 1, rateHz: 10 });
  const files = [spec(withFallback ? { fallback: sha(cache) } : {}), cache];
  const asset = (id: string, kind: number, bytes: Uint8Array) => ({ id, kind, sha256: sha(bytes), sizeBytes: bytes.length, mime: 'application/octet-stream', width: 0, height: 0, durationTicks: 10, alt: 'cloth.test' });
  const out = compile(JSON.stringify({
    schemaVersion: 1, metadata: { lessonId: 'cloth-fallback', revision: 1, title: 'Cloth', locale: 'en-IN', classLevel: 9, subject: 'Physics', chapter: 'Cloth', division: 'A', objectives: ['Watch a cloth'], sourceRefs: ['Original.'], layout: 0 },
    main: ['s'], questions: [], simulations: [], narration: [], assets: [asset('spec', 5, files[0]!), asset('cache', 4, files[1]!)],
    scenes: [{ id: 's', title: 'Cloth', durationTicks: 10, view: [1280, 720], events: [{ tick: 0, op: 'SPATIAL_OBJECT', id: 'cloth', generator: 'MODEL', version: 4, params: [1, 1_000_000, 450], parent: null, transform: [0, 0, 0, 0, 0, 0, 1000, 1000, 1000] }] }],
  }));
  if (!out.bytes) throw new Error(JSON.stringify(out.diagnostics));
  Object.defineProperty(window.crypto, 'subtle', { configurable: true, value: webcrypto.subtle });
  const host = document.createElement('div'); document.body.append(host);
  const seen: string[] = [];
  host.addEventListener('asseterror', (e) => seen.push((e as CustomEvent<{ message: string }>).detail.message));
  player = mountPlayer(host, decodeLessonStrict(out.bytes), { resolveModelAsset: async (id) => files[id - 1]!, loadDeform: () => import('../../runtime/src/deform/index.js'), environment: { now: () => 0, requestFrame: () => 1, cancelFrame: () => undefined } });
  for (let i = 0; i < 100 && !seen.some((m) => /cloth/i.test(m)); i++) await new Promise((r) => setTimeout(r, 20));
  return seen;
}

describe('live cloth recorded fallback', () => {
  it('shows the recording when the host has no live cloth', async () => {
    expect(await messages(true)).toContainEqual(expect.stringContaining('showing the lesson’s recording'));
  }, 30_000);
  it('reports the cloth as not shown when there is no recording', async () => {
    expect(await messages(false)).toContainEqual(expect.stringContaining('Live cloth not shown'));
  }, 30_000);
});
