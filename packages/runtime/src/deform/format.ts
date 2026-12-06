/** AM06 cached deformation asset (ADR 0080): VDC1 encode, decode and validation. Pure, DOM-free, no clock, no solver. */
export const VDC_MAGIC = 'VDC1';
export const VDC_COORDINATES = 'object-local-y-up-right-handed' as const;
export const VDC_LIMITS = { headerBytes: 4096, vertices: 2000, indices: 12000, rateHz: 30, maxSeconds: 10, totalBytes: 4 * 1024 * 1024, lessonHz: 10 } as const;
export interface DeformHeader {
  version: 1; meshId: string; assetRevision: string; vertexCount: number; indexCount: number; frameCount: number; sampleRateHz: number;
  units: 'm'; /** Positions are object-local, right-handed, +y up, in metres; the object's world transform applies on top. */ coordinateSystem: typeof VDC_COORDINATES; interpolation: 'linear'; bounds: [number, number, number, number, number, number];
  params: Record<string, [number, number]>;
  /** What it looks like (never physics). */ appearance: { material: string };
  /** What it approximates; always flagged approximate. */ physical: { approximate: true; note: string };
  recipe: string;
}
export interface DeformCache { header: DeformHeader; indices: Uint16Array; /** frameCount*vertexCount*3, shares the input buffer */ positions: Float32Array }

const pad4 = (n: number): number => (n + 3) & ~3;
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validate a header object before any buffer is created; returns the first problem or undefined. */
export function headerProblem(h: unknown): string | undefined {
  if (!h || typeof h !== 'object') return 'header is not an object';
  const x = h as Record<string, unknown>; const L = VDC_LIMITS;
  if (x.version !== 1) return 'unsupported version';
  if (typeof x.meshId !== 'string' || !/^[\w.@:-]{1,80}$/.test(x.meshId)) return 'bad meshId';
  if (typeof x.assetRevision !== 'string' || x.assetRevision.length < 1 || x.assetRevision.length > 64) return 'bad assetRevision';
  if (!isInt(x.vertexCount, 3, L.vertices)) return `vertexCount must be 3..${L.vertices}`;
  if (!isInt(x.indexCount, 3, L.indices) || (x.indexCount as number) % 3) return `indexCount must be a multiple of 3 up to ${L.indices}`;
  if (!isInt(x.sampleRateHz, 1, L.rateHz)) return `sampleRateHz must be 1..${L.rateHz}`;
  if (!isInt(x.frameCount, 2, L.rateHz * L.maxSeconds + 1)) return 'bad frameCount';
  if (((x.frameCount as number) - 1) / (x.sampleRateHz as number) > L.maxSeconds) return `longer than ${L.maxSeconds} s`;
  if (x.units !== 'm') return 'units must be m';
  if (x.coordinateSystem !== VDC_COORDINATES) return `coordinateSystem must be ${VDC_COORDINATES}`;
  if (x.interpolation !== 'linear') return 'interpolation must be linear';
  const b = x.bounds; if (!Array.isArray(b) || b.length !== 6 || !b.every(finite) || b[0]! > b[3]! || b[1]! > b[4]! || b[2]! > b[5]!) return 'bad bounds';
  if (!x.params || typeof x.params !== 'object') return 'bad params';
  for (const [k, r] of Object.entries(x.params)) if (!/^[\w.-]{1,40}$/.test(k) || !Array.isArray(r) || r.length !== 2 || !finite(r[0]) || !finite(r[1]) || r[0] > r[1]) return `bad param range ${k.slice(0, 20)}`;
  const a = x.appearance as { material?: unknown } | undefined; if (!a || typeof a.material !== 'string') return 'appearance.material required';
  const p = x.physical as { approximate?: unknown; note?: unknown } | undefined; if (!p || p.approximate !== true || typeof p.note !== 'string') return 'physical must declare approximate:true and a note';
  if (typeof x.recipe !== 'string' || !x.recipe) return 'recipe required';
  const bytes = expectedBytes(x as unknown as DeformHeader, 0); if (bytes > L.totalBytes) return 'cache larger than the byte budget';
  return undefined;
}
const expectedBytes = (h: DeformHeader, headerLen: number): number => 8 + pad4(headerLen) + pad4(h.indexCount * 2) + h.frameCount * h.vertexCount * 12;

/** Parse and validate; throws RangeError describing the first problem. Buffers are checked against the exact implied size before views are created. */
export function parseDeformCache(bytes: Uint8Array): DeformCache {
  if (bytes.byteLength > VDC_LIMITS.totalBytes) throw new RangeError('deform cache exceeds the byte budget');
  if (bytes.byteLength < 12 || String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!) !== VDC_MAGIC) throw new RangeError('not a VDC1 cache');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const hl = dv.getUint32(4, true);
  if (hl < 2 || hl > VDC_LIMITS.headerBytes || 8 + pad4(hl) > bytes.byteLength) throw new RangeError('bad header length');
  let h: DeformHeader; try { h = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(8, 8 + hl))) as DeformHeader; } catch { throw new RangeError('header is not valid JSON'); }
  const bad = headerProblem(h); if (bad) throw new RangeError(`deform cache header: ${bad}`);
  if (bytes.byteLength !== expectedBytes(h, hl)) throw new RangeError(`deform cache size ${bytes.byteLength} does not match the header (${expectedBytes(h, hl)})`);
  const copy = bytes.slice(); // own, 4-aligned buffer
  const io = 8 + pad4(hl); const po = io + pad4(h.indexCount * 2);
  const indices = new Uint16Array(copy.buffer, io, h.indexCount); const positions = new Float32Array(copy.buffer, po, h.frameCount * h.vertexCount * 3);
  for (let i = 0; i < indices.length; i++) if (indices[i]! >= h.vertexCount) throw new RangeError(`index ${i} out of range (topology mismatch)`);
  const [x0, y0, z0, x1, y1, z1] = h.bounds; const e = 1e-6;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    if (!Number.isFinite(x + y + z)) throw new RangeError(`non-finite position at ${i / 3}`);
    if (x < x0 - e || x > x1 + e || y < y0 - e || y > y1 + e || z < z0 - e || z > z1 + e) throw new RangeError(`position ${i / 3} outside declared bounds`);
  }
  return { header: h, indices, positions };
}
/** Encode (offline baker). Validates exactly as the reader does. */
export function encodeDeformCache(header: DeformHeader, indices: Uint16Array, positions: Float32Array): Uint8Array {
  const hj = new TextEncoder().encode(JSON.stringify(header)); const hl = hj.length;
  if (positions.length !== header.frameCount * header.vertexCount * 3 || indices.length !== header.indexCount) throw new RangeError('array sizes do not match the header');
  const out = new Uint8Array(expectedBytes(header, hl)); out.fill(0x20, 8, 8 + pad4(hl));
  out.set([0x56, 0x44, 0x43, 0x31]); new DataView(out.buffer).setUint32(4, hl, true); out.set(hj, 8);
  const io = 8 + pad4(hl); const po = io + pad4(header.indexCount * 2);
  new Uint8Array(out.buffer, io, indices.byteLength).set(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength));
  new Uint8Array(out.buffer, po, positions.byteLength).set(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength));
  parseDeformCache(out); return out;
}
/** Optional extra check for hosts that hold bytes outside the verified resolver. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer)); return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
