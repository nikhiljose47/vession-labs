/** AD14 — optional local sentence embeddings for the I13 retrieval (development tooling; never shipped, never part of playback).
 *  One pinned model (Apache-2.0), loaded from a local directory only: no text leaves this machine and nothing is downloaded at request time.
 *  Only the documents groundRequest has already cleared for the purpose are ever embedded; the vector file is derived data and is deleted on revocation. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { groundRequest, type RetrievalIndex, type EmbeddingAdapter, type GraphRequest, type GroundResult } from './graph-retrieval.js';
import type { QueryFn } from './retrieval.js';

export const EMBEDDING_MODEL = { id: 'Xenova/all-MiniLM-L6-v2', revision: '751bff37182d3f1213fa05d7196b954e230abad9', license: 'Apache-2.0', dtype: 'q8' } as const;
/** Cosine below this adds nothing, so an unrelated request still ends as "none". Chosen on the synthetic set, not validated on real data. */
export const MIN_SIMILARITY = 0.35;
const BATCH = 16, MAX_DOCS = 500, MAX_VECTORS = 2000;
export const modelDir = (): string => resolve(process.env.VESSION_MODEL_DIR ?? 'local/models');

export type Embed = (texts: string[]) => Promise<Float32Array[]>;
export interface Embedder { id: string; embed: Embed }

/** `download` is true only in the explicit fetch command. */
export async function loadEmbedder(opts: { dir?: string; download?: boolean } = {}): Promise<Embedder> {
  const { pipeline, env } = await import('@huggingface/transformers');
  const dir = opts.dir ?? modelDir();
  env.cacheDir = dir;
  env.allowRemoteModels = opts.download === true;
  // The library's tokenizer lookup ignores `revision`, so offline loading points straight at the pinned revision folder.
  env.localModelPath = join(dir, EMBEDDING_MODEL.id);
  const run = opts.download
    ? await pipeline('feature-extraction', EMBEDDING_MODEL.id, { revision: EMBEDDING_MODEL.revision, dtype: EMBEDDING_MODEL.dtype })
    : await pipeline('feature-extraction', EMBEDDING_MODEL.revision, { dtype: EMBEDDING_MODEL.dtype });
  return {
    id: `${EMBEDDING_MODEL.id}@${EMBEDDING_MODEL.revision.slice(0, 8)}`,
    embed: async (texts) => {
      const out = await run(texts, { pooling: 'mean', normalize: true });
      const data = out.data as Float32Array, n = data.length / texts.length;
      return texts.map((_, i) => Float32Array.from(data.subarray(i * n, (i + 1) * n)));
    },
  };
}

/** Versioned by model; keyed by the SHA-256 of the exact embedded text, so a changed revision is a new entry. */
export class VectorIndex {
  private m = new Map<string, Float32Array>();
  constructor(private readonly file?: string, private readonly model = '') {
    if (!file || !existsSync(file)) return;
    try {
      const j = JSON.parse(readFileSync(file, 'utf8')) as { model: string; vectors: Record<string, string> };
      if (j.model === model) for (const [k, v] of Object.entries(j.vectors)) { const b = Buffer.from(v, 'base64'); this.m.set(k, new Float32Array(Uint8Array.from(b).buffer)); }
    } catch { /* damaged derived data is rebuilt */ }
  }
  static key(text: string): string { return createHash('sha256').update(text, 'utf8').digest('hex'); }
  get(text: string): Float32Array | undefined { return this.m.get(VectorIndex.key(text)); }
  async fill(texts: string[], embed: Embed): Promise<void> {
    const missing = [...new Set(texts)].filter((t) => !this.get(t)).slice(0, MAX_DOCS);
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH), vectors = await embed(batch);
      batch.forEach((t, k) => { const v = vectors[k]; if (v) this.m.set(VectorIndex.key(t), v); });
    }
    while (this.m.size > MAX_VECTORS) this.m.delete(this.m.keys().next().value as string);
    if (!this.file || !missing.length) return;
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify({ model: this.model, vectors: Object.fromEntries([...this.m].map(([k, v]) => [k, Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64')])) }));
  }
}
export const vectorFile = (dir: string): string => join(dir, 'embedding-index.json');
export const dropVectors = (dir: string): void => rmSync(vectorFile(dir), { force: true });

const dot = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] as number) * (b[i] ?? 0); return s; };

/** Two passes over the same filters: the first only collects the cleared documents, the second ranks with their vectors. */
export async function groundSemantic(query: QueryFn, req: GraphRequest, embedder: Embedder, vectors: VectorIndex, opts: { index?: RetrievalIndex; excludeSynthetic?: boolean; baselineMeasured: boolean }): Promise<GroundResult> {
  const { baselineMeasured, index, ...rest } = opts;
  let docs: { key: string; text: string }[] = [];
  const collect: EmbeddingAdapter = { id: embedder.id, local: true, rank: (_t, d) => { docs = d; return new Map(); } };
  const probe = groundRequest(query, req, { ...rest, embedding: { enabled: true, baselineMeasured, adapter: collect } });
  if (!docs.length) { probe.trace.embedding = { used: false, reason: baselineMeasured ? 'no cleared document to compare: the model was not called' : probe.trace.embedding.reason }; probe.trace.activation.embeddingsUsed = false; return probe; }
  const question = req.text.slice(0, 500);
  await vectors.fill(docs.map((d) => d.text), embedder.embed);
  const [q] = await embedder.embed([question]);
  const adapter: EmbeddingAdapter = {
    id: embedder.id, local: true,
    rank: (_t, d) => new Map(d.flatMap((x) => { const v = vectors.get(x.text); const s = v && q ? dot(q, v) : 0; return s >= MIN_SIMILARITY ? [[x.key, s] as [string, number]] : []; })),
  };
  return groundRequest(query, req, { ...rest, ...(index ? { index } : {}), embedding: { enabled: true, baselineMeasured, adapter } });
}
