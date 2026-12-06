// Minimal PNG pixel comparison (8-bit, non-interlaced) so browser evidence is measured, not eyeballed.
import { inflateSync } from 'node:zlib';
export function decodePng(input) {
  const buf = Buffer.from(input);
  let p = 8, w = 0, h = 0, ct = 0, idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12] !== 0) throw new Error('unsupported PNG'); } else if (type === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0; if (!bpp) throw new Error('unsupported colour type'); const raw = inflateSync(Buffer.concat(idat)); const stride = w * bpp; const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) { const f = raw[y * (stride + 1)]; for (let x = 0; x < stride; x++) { const r = raw[y * (stride + 1) + 1 + x]; const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
    const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); out[y * stride + x] = (r + (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (pa <= pb && pa <= pc ? a : pb <= pc ? b : c))) & 255; } }
  return { w, h, bpp, data: out };
}
/** Fraction of pixels whose largest channel difference exceeds `tol` (0..255). */
export function diffFraction(a, b, tol = 8, rect) { const A = decodePng(a), B = decodePng(b); if (A.w !== B.w || A.h !== B.h) return 1; const r = rect ?? { x: 0, y: 0, w: A.w, h: A.h }; let n = 0; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const i = (y * A.w + x) * A.bpp; let m = 0; for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(A.data[i + k] - B.data[i + k])); if (m > tol) n++; } return n / (r.w * r.h); }
