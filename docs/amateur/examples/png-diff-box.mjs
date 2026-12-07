// Where two screenshots differ: bounding box and count of pixels over a channel tolerance. node png-diff-box.mjs a.png b.png [tol]
import { readFileSync } from 'node:fs';
import { decodePng } from './png-diff.mjs';
const [a, b, tol = '8'] = process.argv.slice(2); const A = decodePng(readFileSync(a)), B = decodePng(readFileSync(b));
let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, max = 0;
for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(A.data[(y * A.w + x) * A.bpp + c] - B.data[(y * A.w + x) * A.bpp + c])); if (d > +tol) { n++; max = Math.max(max, d); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } }
console.log(`${n} px differ (max channel diff ${max}) in box x ${x0}..${x1}, y ${y0}..${y1}`);
