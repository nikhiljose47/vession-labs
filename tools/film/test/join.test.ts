// The film joiner must never drop or add a picture frame, with or without sound (regression: -shortest clipped the last frame).
// Uses real ffmpeg on three one-second clips; skipped where ffmpeg is not installed. Writes under local/film/ (git-ignored) and removes it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const ROOT = resolve(__dirname, '..', '..', '..');
const modPath = resolve(ROOT, 'tools/film/film-run.mjs');

describe.skipIf(!hasFfmpeg)('film join keeps every frame', () => {
  for (const withAudio of [false, true]) {
    it(withAudio ? 'with sound' : 'without sound', async () => {
      const { assemble, probe } = (await import(/* @vite-ignore */ `file:///${modPath.split('\\').join('/')}`)) as { assemble: (...a: unknown[]) => { ok: boolean; errors?: string[] }; probe: (f: string) => { frames: number | null; seconds: number } };
      const filmId = `jointest-${withAudio ? 'a' : 'v'}`, dir = join(ROOT, 'local', 'film', filmId);
      mkdirSync(join(dir, 'seq'), { recursive: true });
      const state = { sequences: {} as Record<string, unknown> }, seqs = [];
      for (const id of ['p1', 'p2', 'p3']) {
        const file = join(dir, 'seq', `${id}.mp4`);
        const args = ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=30:duration=1', ...(withAudio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1'] : []), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...(withAudio ? ['-c:a', 'aac'] : []), file];
        expect(spawnSync('ffmpeg', args).status).toBe(0);
        state.sequences[id] = { file, probe: probe(file) }; seqs.push({ id });
      }
      const out = `local/film/${filmId}/out.mp4`, res = assemble({ filmId, out, sequences: seqs }, state, () => undefined, () => undefined);
      expect(res.ok, JSON.stringify(res.errors)).toBe(true);
      const joined = probe(join(ROOT, out));
      expect(joined.frames).toBe(90);
      expect(Math.abs(joined.seconds - 3)).toBeLessThan(0.05);
      expect(existsSync(join(ROOT, out))).toBe(true);
      rmSync(dir, { recursive: true, force: true });
    }, 60000);
  }
});
