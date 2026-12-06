// AM06 focused checks. Run after `npm run build`:  node docs/amateur/examples/am06-check.mjs
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { parseDeformCache, encodeDeformCache, DeformSampler, deformCacheAdapter, sha256Hex } from '../../../packages/runtime/dist/deform/index.js';
import { bakeFlag, bakeFoam } from './deform-bake.mjs';
let ok = 0, bad = 0; const c = (n, v) => { console.log((v ? 'PASS ' : 'FAIL ') + n); v ? ok++ : bad++; };
const thr = (f) => { try { f(); return false; } catch { return true; } };
for (const [name, b] of [['flag', bakeFlag()], ['foam', bakeFoam()]]) {
  const cache = parseDeformCache(b.bytes); const h = cache.header; const raw = b.bytes.length;
  c(`${name}: ${b.vertices} vertices, ${b.frames} frames, raw ${raw} B, gzip ${gzipSync(b.bytes).length} B`, raw < 4 * 1048576);
  const s = new DeformSampler(cache); const dur = s.durationTicks;
  const a1 = Float32Array.from(s.sample(7.3).positions); s.sample(dur); s.sample(0); const a2 = Float32Array.from(s.sample(7.3).positions);
  c(`${name}: same tick after seek/restart is bit-identical`, a1.every((v, i) => v === a2[i]));
  const n = h.vertexCount * 3, per = 10 / h.sampleRateHz; // ticks per frame
  const k = 3; const exact = s.sample(k * per).positions; c(`${name}: on-frame sample equals the stored frame`, exact.every((v, i) => v === cache.positions[k * n + i]));
  const mid = s.sample((k + 0.5) * per).positions; c(`${name}: mid-frame is the exact average`, mid.every((v, i) => Math.abs(v - (cache.positions[k * n + i] + cache.positions[(k + 1) * n + i]) / 2) < 1e-6));
  c(`${name}: no extrapolation (before 0, after end)`, thr(() => s.sample(-0.1)) && thr(() => s.sample(dur + 0.1)));
  const nm = s.sample(dur / 2).normals; c(`${name}: normals unit length`, Array.from({ length: h.vertexCount }, (_, v) => Math.hypot(nm[v * 3], nm[v * 3 + 1], nm[v * 3 + 2])).every((l) => Math.abs(l - 1) < 1e-4));
  const t0 = performance.now(); for (let i = 0; i < 2000; i++) s.sample((i % 100) * dur / 100); const ms = (performance.now() - t0) / 2000;
  console.log(`  ${name}: sample+normals ${(ms * 1000).toFixed(1)} us/call (node, this machine)`);
  const ad = deformCacheAdapter('def.' + name, cache); ad.prepare(10); ad.initialize({}); ad.sample(5); ad.dispose();
  c(`${name}: adapter dispose releases buffers`, ad.sampler.released && thr(() => ad.sample(5)));
  c(`${name}: SHA-256 helper matches node`, (await sha256Hex(b.bytes)) === createHash('sha256').update(b.bytes).digest('hex'));
}
// rejections (before allocation)
const good = bakeFoam().bytes; const mut = (f) => { const x = good.slice(); f(x); return x; };
c('reject bad magic', thr(() => parseDeformCache(mut((x) => { x[0] = 0x58; }))));
c('reject truncated / extended data', thr(() => parseDeformCache(good.slice(0, good.length - 4))) && thr(() => parseDeformCache(Uint8Array.from([...good, 0, 0, 0, 0]))));
c('reject NaN position', thr(() => { const x = good.slice(); new DataView(x.buffer).setFloat32(x.length - 4, NaN, true); parseDeformCache(x); }));
c('reject position outside bounds', thr(() => { const x = good.slice(); new DataView(x.buffer).setFloat32(x.length - 4, 99, true); parseDeformCache(x); }));
c('reject index out of range (topology mismatch)', thr(() => { const x = good.slice(); const hl = new DataView(x.buffer).getUint32(4, true); new DataView(x.buffer).setUint16(8 + ((hl + 3) & ~3), 60000, true); parseDeformCache(x); }));
const hdr = parseDeformCache(good).header;
c('reject oversize vertex count / rate / duration', [{ vertexCount: 5000 }, { sampleRateHz: 60 }, { frameCount: 400 }].every((o) => thr(() => encodeDeformCache({ ...hdr, ...o }, new Uint16Array(hdr.indexCount), new Float32Array(1)))));
c('reject missing approximate flag', thr(() => encodeDeformCache({ ...hdr, physical: { approximate: false, note: 'x' } }, new Uint16Array(hdr.indexCount), new Float32Array(hdr.frameCount * hdr.vertexCount * 3))));
console.log(ok, 'pass', bad, 'fail'); process.exit(bad ? 1 : 0);
