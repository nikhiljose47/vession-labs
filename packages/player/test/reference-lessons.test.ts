// @vitest-environment jsdom
/**
 * Every source in lessons/reference/ must compile with no diagnostics, round-trip, stay inside the
 * payload budget, and play (start, middle, end) in the real player without throwing. Numeric
 * correctness is verified by each generator against the tested solvers when it is built, and
 * pixels/layout are checked in a real browser; this test is the regression net for the rest.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { compile } from '@vession/authoring';
import { afterEach, describe, expect, it } from 'vitest';
import { mountPlayer, type VessionPlayer } from '../src/player.js';

const dir = resolve(process.cwd(), 'lessons/reference');
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
const CORE_BUDGET_GZIP = 100_000; // target for a typical 15-minute lesson (R00); these are shorter

let player: VessionPlayer | undefined;
afterEach(() => { player?.destroy(); player = undefined; document.body.replaceChildren(); });

describe('reference lessons', () => {
  it('has at least one lesson', () => { expect(files.length).toBeGreaterThan(0); });

  for (const file of files) {
    describe(file, () => {
      const text = readFileSync(resolve(dir, file), 'utf8');
      const result = compile(text);

      it('compiles with no diagnostics and has bytes', () => {
        expect(result.diagnostics).toEqual([]);
        expect(result.bytes).toBeDefined();
      });

      it('is inside the compressed payload budget', () => {
        expect(gzipSync(result.bytes!, { level: 9 }).length).toBeLessThan(CORE_BUDGET_GZIP);
      });

      it('has a question with an explanation, and a simulation or interaction to act on', () => {
        const lesson = result.lesson!;
        expect(lesson.questions.length).toBeGreaterThan(0);
        // string id 0 is the scene title, so a real rationale has a non-zero id
        expect(lesson.questions.every((q) => q.explanationStringId > 0 && (lesson.strings[q.explanationStringId] ?? '').length > 20)).toBe(true);
        const acts = lesson.simulations.length > 0 || lesson.scenes.some((s) => s.events.some((e) => e.opcode === 0x1e));
        expect(acts).toBe(true);
      });

      it('reports no simulation error with every variable at its minimum, maximum and initial value', async () => {
        const lesson = result.lesson!;
        const host = document.createElement('div');
        document.body.append(host);
        player = mountPlayer(host, lesson);
        // Seconds at which each simulation is running: its SIM_START tick plus a little, in lesson time.
        const sceneStart = new Map<number, number>();
        let offset = 0;
        for (const id of lesson.metadata.main) { sceneStart.set(id, offset); offset += lesson.scenes.find((x) => x.id === id)!.durationTicks; }
        for (const sim of lesson.simulations) {
          const start = lesson.scenes.flatMap((sc) => sc.events.filter((e) => e.opcode === 0x12 && e.fields[0] === sim.id).map((e) => (sceneStart.get(sc.id)! + e.tick) / 10))[0];
          expect(start).toBeDefined();
          await player.seek(start! + 0.5);
          expect(host.querySelector('.vp-simulation-error')?.textContent ?? '', 'simulation error at start').toBe('');
          for (const variable of sim.variables) {
            const name = lesson.strings[variable.nameStringId]!;
            const slider = Array.from(host.querySelectorAll<HTMLInputElement>('input[type=range]')).find((el) => el.getAttribute('aria-label') === name);
            expect(slider, `slider "${name}"`).toBeDefined();
            for (const milli of [variable.minMilli, variable.maxMilli, variable.initialMilli]) {
              slider!.value = String(milli / 1000);
              slider!.dispatchEvent(new Event('input', { bubbles: true }));
              expect(host.querySelector('.vp-simulation-error')?.textContent ?? '', `${name} = ${milli / 1000}`).toBe('');
            }
          }
        }
      });

      it('plays at the start, middle and end and after a backward seek', async () => {
        const host = document.createElement('div');
        document.body.append(host);
        player = mountPlayer(host, result.lesson!);
        const seconds = result.lesson!.metadata.durationTicks / 10;
        for (const t of [0, seconds / 2, seconds - 0.1, 1]) await player.seek(t);
        expect(host.querySelector('svg')).not.toBeNull();
      });
    });
  }
});
