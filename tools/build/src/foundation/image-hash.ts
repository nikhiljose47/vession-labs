/** I14 â€” 64-bit difference hash of a PNG for near-duplicate SUGGESTIONS to a reviewer. Never a decision.
 *  Catches resizes and small edits; not rotations, crops or new viewpoints. Local only, no dependency. */
import { inflateSync } from 'node:zlib';

export const NEAR_IMAGE_BITS = 6;
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Undefined for anything that cannot be hashed meaningfully (not PNG, interlaced, damaged, tiny or a flat picture). */
export function dHash(png: Uint8Array): bigint | undefined {
  try {
    const buf = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
    if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return undefined;
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), depth = buf[24] ?? 0, type = buf[25] ?? 0, channels = CHANNELS[type];
    if (!channels || buf[28] !== 0 || w < 9 || h < 8 || w > 4096 || h > 4096 || ![1, 2, 4, 8, 16].includes(depth)) return undefined;
    const data: Buffer[] = [];
    let palette: Buffer = Buffer.alloc(0), alpha: Buffer = Buffer.alloc(0);
    for (let at = 8; at + 8 <= buf.length;) {
      const len = buf.readUInt32BE(at), name = buf.toString('latin1', at + 4, at + 8), body = buf.subarray(at + 8, at + 8 + len);
      if (name === 'IDAT') data.push(body);
      else if (name === 'PLTE') palette = body;
      else if (name === 'tRNS') alpha = body;
      else if (name === 'IEND') break;
      at += 12 + len;
    }
    const stride = Math.ceil((w * channels * depth) / 8), bpp = Math.max(1, (channels * depth) >> 3);
    const raw = inflateSync(Buffer.concat(data), { maxOutputLength: h * (stride + 1) });
    if (raw.length < h * (stride + 1)) return undefined;
    const sum = new Float64Array(72), count = new Float64Array(72);
    let prev = new Uint8Array(stride), line = new Uint8Array(stride);
    for (let y = 0; y < h; y++) {
      const filter = raw[y * (stride + 1)] ?? 0, from = y * (stride + 1) + 1;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp]! : 0, b = prev[i]!, c = i >= bpp ? prev[i - bpp]! : 0;
        let p = 0;
        if (filter === 1) p = a;
        else if (filter === 2) p = b;
        else if (filter === 3) p = (a + b) >> 1;
        else if (filter === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        line[i] = (raw[from + i]! + p) & 255;
      }
      const row = Math.floor((y * 8) / h);
      for (let x = 0; x < w; x++) {
        const sample = (n: number): number => {
          const index = x * channels + n;
          if (depth === 8) return line[index]!;
          if (depth === 16) return line[index * 2]!;
          const bit = index * depth;
          return (line[bit >> 3]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        };
        let grey: number, opacity = 255;
        if (type === 3) {
          const i = sample(0);
          grey = 0.299 * (palette[i * 3] ?? 0) + 0.587 * (palette[i * 3 + 1] ?? 0) + 0.114 * (palette[i * 3 + 2] ?? 0);
          opacity = alpha[i] ?? 255;
        } else if (type === 2 || type === 6) {
          grey = 0.299 * sample(0) + 0.587 * sample(1) + 0.114 * sample(2);
          if (type === 6) opacity = sample(3);
        } else {
          grey = sample(0) * (depth < 8 ? 255 / ((1 << depth) - 1) : 1);
          if (type === 4) opacity = sample(1);
        }
        const cell = row * 9 + Math.floor((x * 9) / w);
        sum[cell] = sum[cell]! + (grey * opacity + 255 * (255 - opacity)) / 255;
        count[cell] = count[cell]! + 1;
      }
      [prev, line] = [line, prev];
    }
    const cells = Array.from(sum, (s, i) => s / count[i]!);
    if (Math.max(...cells) - Math.min(...cells) < 2) return undefined;
    let hash = 0n;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) hash = (hash << 1n) | (cells[y * 9 + x]! > cells[y * 9 + x + 1]! ? 1n : 0n);
    return hash;
  } catch {
    return undefined;
  }
}

export function hamming(a: bigint, b: bigint): number {
  let x = a ^ b, n = 0;
  while (x) { x &= x - 1n; n++; }
  return n;
}
