/** AD14 — lexical/graph baseline vs. the same retrieval with local embeddings, on a few held-out paraphrases over the SYNTHETIC seed graph.
 *  A smoke measurement on this machine, not evidence of quality on real contributions. */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { groundRequest, type GraphRequest, type GroundResult } from './graph-retrieval.js';
import { buildSeedStore } from './graph-seed.js';
import { EMBEDDING_MODEL, groundSemantic, loadEmbedder, VectorIndex, type Embedder } from './embedding.js';
import type { IntelligenceStore } from './store.js';

const base = { mode: 'auto' as const, profile: 'mechanism3d', provider: 'manual-copy', purpose: 'local-generation' as const };
/** Wording deliberately avoids most record names; written before the run and not tuned against it. */
export const HELD_OUT: { text: string; expect: string[]; exclude: string[] }[] = [
  { text: 'shut off the water pipe with the hand wheel', expect: ['syn-valve'], exclude: ['syn-valve-decoy', 'syn-brake-assembly'] },
  { text: 'make the automobile move ahead', expect: ['syn-vehicle'], exclude: ['syn-brake-assembly'] },
  { text: 'rotate one side of the puzzle block', expect: ['syn-cube'], exclude: ['syn-brake-assembly'] },
  { text: 'explain to a student how flow is stopped', expect: ['syn-teach-valve'], exclude: ['syn-valve-decoy'] },
  { text: 'a recipe for baking sourdough bread', expect: [], exclude: ['syn-valve', 'syn-vehicle', 'syn-cube'] },
];
export interface Score { found: number; wanted: number; violations: number; falseMatches: number; errors: number; avgMs: number }
export interface Comparison { model: string; queries: number; baseline: Score; embedding: Score; note: string }

export async function runEmbeddingEval(embedder: Embedder): Promise<Comparison> {
  const { store } = buildSeedStore();
  const q = (x: Parameters<IntelligenceStore['queryApproved']>[0]) => store.queryApproved(x);
  const vectors = new VectorIndex();
  const score = async (run: (r: GraphRequest) => Promise<GroundResult>): Promise<Score> => {
    const s: Score = { found: 0, wanted: 0, violations: 0, falseMatches: 0, errors: 0, avgMs: 0 };
    for (const c of HELD_OUT) {
      const t = performance.now();
      try {
        const got = (await run({ ...base, text: c.text })).items.map((i) => i.key.split('@')[0] as string);
        s.wanted += c.expect.length; s.found += c.expect.filter((e) => got.includes(e)).length; s.violations += c.exclude.filter((e) => got.includes(e)).length;
        if (!c.expect.length && got.length) s.falseMatches++;
      } catch { s.errors++; }
      s.avgMs += (performance.now() - t) / HELD_OUT.length;
    }
    s.avgMs = +s.avgMs.toFixed(2); return s;
  };
  const baseline = await score(async (r) => groundRequest(q, r));
  const embedding = await score((r) => groundSemantic(q, r, embedder, vectors, { baselineMeasured: true }));
  return { model: `${EMBEDDING_MODEL.id}@${EMBEDDING_MODEL.revision} (${EMBEDDING_MODEL.license})`, queries: HELD_OUT.length, baseline, embedding, note: 'Synthetic records and 5 held-out queries; the first embedding query includes indexing time. Not a quality claim about real data.' };
}

/** CLI: `fetch` downloads the pinned model once; `eval <dir>` measures and records the baseline the service requires before it enables embeddings. */
export async function embeddingCli(args: string[], print: (s: string) => void): Promise<boolean> {
  const [cmd, dir = 'local/intelligence'] = args;
  if (cmd === 'fetch') { const e = await loadEmbedder({ download: true }); await e.embed(['ready']); print(`model ready: ${e.id}`); return true; }
  if (cmd !== 'eval') { print('usage: embedding-eval.js fetch | eval [intelligence-dir]'); return false; }
  const r = await runEmbeddingEval(await loadEmbedder());
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'retrieval-baseline.json'), JSON.stringify({ at: new Date().toISOString(), ...r }, null, 1));
  print(JSON.stringify(r, null, 1));
  return r.embedding.violations === 0 && r.embedding.errors === 0;
}
if (process.argv[1]?.endsWith('embedding-eval.js')) void embeddingCli(process.argv.slice(2), (s) => process.stdout.write(s + '\n')).then((ok) => { process.exitCode = ok ? 0 : 1; });
