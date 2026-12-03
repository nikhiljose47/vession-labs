// A07 v0.1: reference image -> schemaVersion 1 lesson source. Authoring time only; nothing here ships.
// Input bytes are untrusted. No network, no provider, no new opcode. Guessed shapes are guesses.
//
//   node lessons/catalog/image-to-vession.mjs diagram.png --mode hybrid --alt "..." [--threshold 128]
//     [--texts labels.json] [--source "..."] [--licence CC0-1.0] [--into lesson.json] [--out local/image/x]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';
import { importRasterPng } from './raster-import.mjs';

export const LIMITS = Object.freeze({ bytes: 5_000_000, pixels: 16_000_000, side: 16_384, work: 1000, components: 600, objects: 400, points: 20_000, texts: 100 });
export const MODES = Object.freeze(['faithful', 'editable', 'hybrid']);
const VIEW = [1000, 625];
const MARGIN = 20;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const fail = (m) => { throw new Error(`Image refused: ${m}`); };

// ------------------------------------------------------------------ input
/** Bounded JPEG header walk. Drops EXIF/XMP/comments; refuses a rotated EXIF image instead of guessing. */
function readJpeg(b) {
  const keep = [b.subarray(0, 2)];
  let at = 2, width = 0, height = 0;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) fail('malformed JPEG marker');
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    const length = b.readUInt16BE(at + 2), end = at + 2 + length;
    if (length < 2 || end > b.length) fail('truncated JPEG');
    if (marker === 0xda) {
      if (!width) fail('JPEG has no frame header');
      if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) fail('JPEG does not end cleanly');
      keep.push(b.subarray(at));
      return { bytes: Buffer.concat(keep), width, height };
    }
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 7) fail('short frame header');
      height = b.readUInt16BE(at + 5); width = b.readUInt16BE(at + 7);
      if (!width || !height || width > LIMITS.side || height > LIMITS.side || width * height > LIMITS.pixels) fail('dimensions exceed limits');
    }
    if (marker === 0xe1 && b.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
      const t = b.subarray(at + 10, end);
      if (t.length >= 8) {
        const le = t.toString('latin1', 0, 2) === 'II';
        const u16 = (o) => (o + 2 <= t.length ? (le ? t.readUInt16LE(o) : t.readUInt16BE(o)) : 0);
        const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
        for (let i = 0, n = u16(ifd); i < Math.min(n, 200); i++) {
          const o = ifd + 2 + i * 12;
          if (u16(o) === 0x0112 && u16(o + 8) > 1) fail('this JPEG is rotated by EXIF metadata; re-save it upright');
        }
      }
    }
    if (!(marker === 0xe1 || (marker >= 0xe3 && marker <= 0xed) || marker === 0xef || marker === 0xfe)) keep.push(b.subarray(at, end));
    at = end;
  }
  return fail('JPEG has no image data');
}

/** RGBA pixels of a PNG already accepted by importRasterPng (non-interlaced 8-bit RGB/RGBA). */
function decodePng(png) {
  let at = 8, channels = 0;
  const data = [];
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  while (at < png.length) {
    const n = png.readUInt32BE(at), type = png.toString('ascii', at + 4, at + 8);
    if (type === 'IHDR') channels = png[at + 17] === 2 ? 3 : 4;
    if (type === 'IDAT') data.push(png.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(data), { maxOutputLength: (stride + 1) * height });
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= channels ? out[i - channels] : 0, b = y ? out[i - stride] : 0, c = y && x >= channels ? out[i - stride - channels] : 0;
      let p = 0;
      if (filter === 1) p = a;
      else if (filter === 2) p = b;
      else if (filter === 3) p = (a + b) >> 1;
      else if (filter === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[i] = (raw[y * (stride + 1) + 1 + x] + p) & 255;
    }
  }
  return { width, height, channels, data: out };
}

function encodePng(width, height, rgba) {
  const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (~c) >>> 0; };
  const chunk = (type, payload) => {
    const body = Buffer.concat([Buffer.from(type), payload]), head = Buffer.alloc(4), tail = Buffer.alloc(4);
    head.writeUInt32BE(payload.length); tail.writeUInt32BE(crc(body));
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// ------------------------------------------------------------------ analysis
/** Grayscale processing copy (composited on white), box-downscaled to LIMITS.work. */
function processingCopy(img) {
  const k = Math.max(1, Math.ceil(Math.max(img.width, img.height) / LIMITS.work));
  const w = Math.max(1, Math.floor(img.width / k)), h = Math.max(1, Math.floor(img.height / k));
  const gray = new Uint8Array(w * h);
  let coloured = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let darkest = 255, chroma = 0;
    for (let j = 0; j < k && y * k + j < img.height; j++) for (let i = 0; i < k && x * k + i < img.width; i++) {
      const o = ((y * k + j) * img.width + x * k + i) * img.channels;
      const a = img.channels === 4 ? img.data[o + 3] / 255 : 1;
      const [r, g, b] = [0, 1, 2].map((c) => img.data[o + c] * a + 255 * (1 - a));
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l <= darkest) { darkest = l; chroma = Math.max(r, g, b) - Math.min(r, g, b); }
    }
    gray[y * w + x] = Math.round(darkest); // darkest sample, so thin strokes survive downscaling
    if (chroma > 60) coloured++;
  }
  return { w, h, k, gray, coloured: coloured / (w * h) };
}

function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (const v of gray) hist[v]++;
  let sum = 0; hist.forEach((n, i) => { sum += n * i; });
  let wb = 0, sb = 0, best = -1, from = 127, to = 127;
  for (let t = 0; t < 255; t++) {
    wb += hist[t]; sb += t * hist[t];
    const wf = gray.length - wb;
    if (!wb || !wf) continue;
    const score = wb * wf * (sb / wb - (sum - sb) / wf) ** 2;
    if (score > best) { best = score; from = to = t; } else if (score === best) to = t;
  }
  const mid = hist.reduce((n, v, i) => n + (i > 48 && i < 207 ? v : 0), 0) / gray.length;
  return { threshold: Math.round((from + to) / 2), midFraction: mid };
}

const N8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

function components(mask, w, h) {
  const seen = new Uint8Array(mask.length), out = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const pixels = [s]; seen[s] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < pixels.length; i++) {
      const x = pixels[i] % w, y = (pixels[i] / w) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [dx, dy] of N8) {
        const X = x + dx, Y = y + dy, p = Y * w + X;
        if (X >= 0 && Y >= 0 && X < w && Y < h && mask[p] && !seen[p]) { seen[p] = 1; pixels.push(p); }
      }
    }
    out.push({ pixels, x0, y0, x1, y1 });
  }
  return out.sort((a, b) => b.pixels.length - a.pixels.length);
}

/** Zhang-Suen thinning of one component. */
function skeleton(c, w) {
  const W = c.x1 - c.x0 + 3, H = c.y1 - c.y0 + 3, g = new Uint8Array(W * H);
  let live = c.pixels.map((p) => ((((p / w) | 0) - c.y0 + 1) * W) + (p % w) - c.x0 + 1);
  for (const p of live) g[p] = 1;
  for (let changed = true; changed;) {
    changed = false;
    for (const step of [0, 1]) {
      const drop = [];
      for (const p of live) {
        const n = [g[p - W], g[p - W + 1], g[p + 1], g[p + W + 1], g[p + W], g[p + W - 1], g[p - 1], g[p - W - 1]];
        const sum = n.reduce((a, b) => a + b, 0);
        if (sum < 2 || sum > 6) continue;
        let turns = 0;
        for (let i = 0; i < 8; i++) if (!n[i] && n[(i + 1) % 8]) turns++;
        if (turns !== 1) continue;
        const [N, , E, , S, , Wst] = n;
        if (step === 0 ? (N && E && S) || (E && S && Wst) : (N && E && Wst) || (N && S && Wst)) continue;
        drop.push(p);
      }
      if (drop.length) { changed = true; for (const p of drop) g[p] = 0; live = live.filter((p) => g[p]); }
    }
  }
  return { g, W, live };
}

/** Walk skeleton pixels into polylines, preferring the straightest continuation. */
function polylines(c, w) {
  const { g, W, live } = skeleton(c, w);
  const seen = new Uint8Array(g.length);
  const near = (p) => N8.map(([dx, dy]) => p + dy * W + dx).filter((q) => g[q]);
  const at = (p) => [(p % W) + c.x0 - 1, ((p / W) | 0) + c.y0 - 1];
  const starts = [...live].sort((a, b) => near(a).length - near(b).length);
  const out = [], covered = new Set();
  for (const start of starts) {
    if (seen[start]) continue;
    const line = [start]; seen[start] = 1;
    const joined = near(start).find((q) => seen[q] && q !== start);
    if (joined !== undefined) line.unshift(joined);
    for (let p = start; ;) {
      const next = near(p).filter((q) => !seen[q]);
      if (!next.length) {
        const prev = line[Math.max(0, line.length - 5)];
        const end = near(p).find((q) => seen[q] && !line.slice(-6).includes(q) && q !== prev);
        if (end !== undefined) line.push(end);
        break;
      }
      const [px, py] = at(p), [bx, by] = at(line[Math.max(0, line.length - 6)]);
      const score = (q) => { const [x, y] = at(q), dx = x - px, dy = y - py; return ((px - bx) * dx + (py - by) * dy) / Math.hypot(dx, dy) + (dx && dy ? 0 : 0.01); };
      p = next.reduce((a, b) => (score(b) > score(a) ? b : a));
      seen[p] = 1; line.push(p);
    }
    // A thick diagonal can leave a second track beside one already walked; that is the same stroke, not a new line.
    if (line.length >= 6 && !line.every((q) => covered.has(q))) {
      out.push(line.map(at));
      for (const q of line) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) covered.add(q + dy * W + dx);
    }
  }
  return { lines: out, length: live.length };
}

function simplify(points, eps) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0], [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay);
  let far = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const d = len ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len : Math.hypot(x - ax, y - ay);
    if (d > far) { far = d; index = i; }
  }
  return far <= eps ? [points[0], points[points.length - 1]]
    : [...simplify(points.slice(0, index + 1), eps).slice(0, -1), ...simplify(points.slice(index), eps)];
}

/** Outer and hole boundaries of a thick region, as pixel-edge loops. */
function contours(c, w) {
  const set = new Set(c.pixels), next = new Map();
  const add = (a, b) => { const k = a.join(); if (!next.has(k)) next.set(k, []); next.get(k).push(b); };
  for (const p of c.pixels) {
    const x = p % w, y = (p / w) | 0;
    if (!set.has(p - w)) add([x, y], [x + 1, y]);
    if (x === w - 1 || !set.has(p + 1)) add([x + 1, y], [x + 1, y + 1]);
    if (!set.has(p + w)) add([x + 1, y + 1], [x, y + 1]);
    if (x === 0 || !set.has(p - 1)) add([x, y + 1], [x, y]);
  }
  const loops = [];
  for (const [key, targets] of next) {
    while (targets.length) {
      const start = key.split(',').map(Number), loop = [start];
      for (let p = targets.pop(); p && p.join() !== key; p = next.get(p.join())?.pop()) loop.push(p);
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

/** Fit one traced polyline to a primitive. `map` converts processing pixels to view units. */
function fit(points, scale, map, eps) {
  const first = points[0], last = points[points.length - 1];
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const closed = points.length > 12 && Math.hypot(first[0] - last[0], first[1] - last[1]) <= Math.max(3, eps * 2);
  const len = (v) => Math.max(1, Math.round(v * scale));
  if (closed && x1 - x0 > 8 && y1 - y0 > 8) {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, a = (x1 - x0) / 2, b = (y1 - y0) / 2;
    const errors = points.map(([x, y]) => Math.abs(Math.hypot((x - cx) / a, (y - cy) / b) - 1));
    if (errors.reduce((s, v) => s + v, 0) / errors.length < 0.045 && Math.max(...errors) < 0.16) {
      return Math.abs(a - b) / Math.max(a, b) < 0.07
        ? { kind: 'circle', geom: [...map([cx, cy]), len((a + b) / 2)], confidence: 'medium' }
        : { kind: 'ellipse', geom: [...map([cx, cy]), len(a), len(b)], confidence: 'medium' };
    }
    let far = 0;
    points.forEach((p, i) => { if (Math.hypot(p[0] - first[0], p[1] - first[1]) > Math.hypot(points[far][0] - first[0], points[far][1] - first[1])) far = i; });
    let poly = [...simplify(points.slice(0, far + 1), eps).slice(0, -1), ...simplify([...points.slice(far), first], eps).slice(0, -1)];
    // Drop vertices that lie on the line between their neighbours (the walk may start mid-edge).
    poly = poly.filter((p, i) => {
      const a0 = poly[(i + poly.length - 1) % poly.length], c0 = poly[(i + 1) % poly.length];
      return Math.abs((c0[0] - a0[0]) * (a0[1] - p[1]) - (a0[0] - p[0]) * (c0[1] - a0[1])) / (Math.hypot(c0[0] - a0[0], c0[1] - a0[1]) || 1) > eps;
    });
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    if (poly.length === 4 && poly.every((p) => corners.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= eps * 2.5))) {
      const [X, Y] = map([x0, y0]);
      return { kind: 'rect', geom: [X, Y, len(x1 - x0), len(y1 - y0), 0], confidence: 'medium' };
    }
    if (poly.length >= 3) return { kind: 'polygon', geom: [poly.map(map), true], confidence: poly.length <= 8 ? 'medium' : 'low' };
  }
  const open = simplify(points, eps);
  if (open.length === 2) return { kind: 'line', geom: [...map(open[0]), ...map(open[1])], confidence: 'medium' };
  return { kind: 'path', geom: [open.slice(0, 4096).map((p, i) => [i ? 1 : 0, ...map(p)])], confidence: 'low' };
}

function cleanTexts(texts) {
  if (texts === undefined || texts === null) return [];
  if (!Array.isArray(texts) || texts.length > LIMITS.texts) fail(`labels must be a list of at most ${LIMITS.texts}`);
  return texts.map((t) => {
    // eslint-disable-next-line no-control-regex
    const text = typeof t?.text === 'string' ? t.text.replace(/[\u0000-\u001f]/g, ' ').trim() : '';
    if (!text || text.length > 200 || !Array.isArray(t.box) || t.box.length !== 4 || !t.box.every((v) => Number.isFinite(v) && v >= 0 && v <= LIMITS.side)) fail('each label needs text (1..200) and box [x, y, width, height] in image pixels');
    return { text, box: t.box, confidence: Number.isFinite(t.confidence) ? Math.min(1, Math.max(0, t.confidence)) : null };
  });
}

// ------------------------------------------------------------------ conversion
/**
 * @param bytes original PNG or JPEG.
 * @param options mode, alt (required), threshold, texts, processing (PNG copy used for tracing a JPEG or an
 * unsupported PNG), ocr (optional local adapter: (bytes) => [{text, box, confidence}]), source, licence.
 */
export async function convertImage(bytes, options = {}) {
  const { mode = 'hybrid', alt, source = null, licence = null, processing = null, ocr = null } = options;
  if (!(bytes instanceof Uint8Array) || bytes.length > LIMITS.bytes || bytes.length < 45) fail('need 45 bytes to 5 MB');
  if (!MODES.includes(mode)) fail(`mode must be one of ${MODES.join(', ')}`);
  if (typeof alt !== 'string' || !alt.trim() || alt.length > 1000) fail('alt text is required (at most 1000 characters)');
  const threshold = options.threshold ?? null;
  if (threshold !== null && !(Number.isInteger(threshold) && threshold >= 1 && threshold <= 254)) fail('threshold must be 1..254');
  for (const v of [source, licence]) if (v !== null && (typeof v !== 'string' || v.length > 500)) fail('source and licence are at most 500 characters');
  const input = Buffer.from(bytes);
  const warnings = [];
  const png = (b) => importRasterPng(b, { id: 'reference', alt, provenance: source || 'not declared', rights: licence || 'not declared' });

  let original, pixels = null;
  if (input[0] === 0xff && input[1] === 0xd8) {
    const j = readJpeg(input);
    original = { bytes: j.bytes, width: j.width, height: j.height, mime: 'image/jpeg' };
  } else if (input[0] === 0x89 && input.toString('ascii', 1, 4) === 'PNG') {
    const p = png(input);
    original = { bytes: p.bytes, width: p.asset.width, height: p.asset.height, mime: 'image/png' };
    pixels = decodePng(p.bytes);
  } else fail('only PNG and JPEG are accepted');
  if (!pixels && processing && mode !== 'faithful') {
    const p = png(Buffer.from(processing));
    pixels = decodePng(p.bytes);
    if (Math.abs(pixels.width / pixels.height - original.width / original.height) > 0.02) fail('processing copy does not match the image shape');
  }

  const fitScale = Math.min((VIEW[0] - 2 * MARGIN) / original.width, (VIEW[1] - 2 * MARGIN) / original.height);
  const box = [
    Math.round((VIEW[0] - original.width * fitScale) / 2), Math.round((VIEW[1] - original.height * fitScale) / 2),
    Math.max(1, Math.round(original.width * fitScale)), Math.max(1, Math.round(original.height * fitScale)),
  ];
  const files = new Map(), assets = [], elements = [];
  const addAsset = (id, b, mime, width, height, description) => {
    const hash = sha(b);
    files.set(hash, b);
    assets.push({ id, kind: 1, sha256: hash, sizeBytes: b.length, mime, width, height, durationTicks: 0, alt: description });
  };

  let texts = cleanTexts(options.texts);
  let ocrStatus = 'unavailable';
  if (!texts.length && ocr) { texts = cleanTexts(await ocr(original.bytes)); ocrStatus = 'adapter'; }
  if (ocrStatus === 'unavailable' && !texts.length && mode !== 'faithful') warnings.push('OCR is unavailable: text is not recognised. Enter labels by hand, or it stays as picture.');

  let fallback = mode === 'faithful';
  let usedThreshold = null;
  let residual = false;
  if (!fallback && !pixels) { fallback = true; warnings.push('This JPEG has no processing copy (the Console makes one; the command line cannot). Using the faithful picture.'); }
  if (!fallback) {
    const work = processingCopy(pixels);
    const auto = otsu(work.gray);
    if (threshold === null && (work.coloured > 0.02 || auto.midFraction > 0.2)) {
      fallback = true;
      warnings.push('This does not look like a black-and-white diagram, so it was not thresholded. Using the faithful picture; set a threshold to trace anyway.');
    } else {
      usedThreshold = threshold ?? auto.threshold;
      const { w, h, gray } = work;
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < mask.length; i++) mask[i] = gray[i] <= usedThreshold ? 1 : 0;
      // Processing pixels -> view units.
      const sx = box[2] / w, sy = box[3] / h, scale = (sx + sy) / 2;
      const map = ([x, y]) => [Math.round(box[0] + x * sx), Math.round(box[1] + y * sy)];
      const toWork = (v, size, originalSize) => (v * size) / originalSize;
      for (const t of texts) {
        const [x, y, bw, bh] = t.box;
        for (let Y = Math.floor(toWork(y, h, original.height)); Y < Math.min(h, Math.ceil(toWork(y + bh, h, original.height))); Y++)
          for (let X = Math.floor(toWork(x, w, original.width)); X < Math.min(w, Math.ceil(toWork(x + bw, w, original.width))); X++) mask[Y * w + X] = 0;
      }
      const small = Math.max(w, h) * 0.04;
      const leftover = [];
      let points = 0, skipped = 0;
      components(mask, w, h).forEach((c, index) => {
        const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
        if (c.pixels.length < 6) return;
        const glyph = cw <= small && ch <= small;
        if ((glyph && mode === 'hybrid') || index >= LIMITS.components || elements.length >= LIMITS.objects || points >= LIMITS.points) { leftover.push(c); return; }
        const found = [];
        const traced = polylines(c, w);
        const thickness = c.pixels.length / Math.max(1, traced.length);
        if (thickness > Math.max(12, Math.max(w, h) * 0.018) || !traced.lines.length) {
          const commands = contours(c, w).flatMap((loop) => {
            const s = simplify([...loop, loop[0]], 1.5).slice(0, -1);
            return s.length < 3 ? [] : [...s.map((p, i) => [i ? 1 : 0, ...map(p)]), [4]];
          });
          if (commands.length && commands.length <= 4096) found.push({ kind: 'path', geom: [commands], confidence: 'low', filled: true });
        } else {
          const width = Math.max(1, Math.round(thickness * scale));
          for (const line of traced.lines) found.push({ ...fit(line, scale, map, Math.max(2, thickness * 0.6)), width });
        }
        if (!found.length) { leftover.push(c); skipped++; return; }
        for (const f of found) {
          if (elements.length >= LIMITS.objects) { warnings.push('Object limit reached; part of the drawing was left out of the editable shapes.'); break; }
          points += f.kind === 'path' ? f.geom[0].length : f.kind === 'polygon' ? f.geom[0].length : 2;
          elements.push(f);
        }
      });
      if (skipped) warnings.push(`${skipped} region(s) could not be represented and stay as picture or are missing.`);
      if (leftover.length && mode === 'hybrid') {
        const rgba = Buffer.alloc(w * h * 4);
        for (const c of leftover) for (const p of c.pixels) rgba[p * 4 + 3] = 255;
        addAsset('residual', encodePng(w, h, rgba), 'image/png', w, h, `Parts of the diagram kept as picture: ${alt}`.slice(0, 1000));
        residual = true;
        warnings.push(`${leftover.length} small or unfitted region(s), usually text, are kept as a picture layer.`);
      } else if (leftover.length) warnings.push(`${leftover.length} region(s) are missing from the editable shapes.`);
      if (!elements.length && !residual) { fallback = true; warnings.push('Nothing could be traced. Using the faithful picture.'); }
      else warnings.push('Shapes are guesses from pixels. Colour is reduced to black and white. Check against the original.');
    }
  }
  if (!source || !licence) warnings.push('Rights are not declared (source and licence): local use only.');

  addAsset('reference', original.bytes, original.mime, original.width, original.height, alt);
  const events = [{ tick: 0, op: 'ADD', id: 'reference', kind: 'image', layer: 0, geom: ['reference', ...box, 0] }];
  // The original stays in the scene: shown in faithful mode, hidden but selectable otherwise.
  if (!fallback) events.push({ tick: 0, op: 'SET_VISIBLE', id: 'reference', visible: false });
  if (!fallback) {
    if (residual) events.push({ tick: 0, op: 'ADD', id: 'residual', kind: 'image', layer: 1, geom: ['residual', ...box, 0] });
    elements.forEach((e, i) => events.push({
      tick: 0, op: 'ADD', id: `shape-${i + 1}`, kind: e.kind, layer: 2, geom: e.geom,
      style: e.filled ? { color: '#000000', fill: '#000000', width: 1, extended: { fillRule: 1, strokeOpacity: 0 } } : { color: '#000000', fill: null, width: e.width },
    }));
  }
  const k = box[2] / original.width;
  texts.forEach((t, i) => {
    if (fallback) return; // the picture already shows the text
    const [x, y, bw, bh] = t.box;
    events.push({
      tick: 0, op: 'ADD', id: `label-${i + 1}`, kind: 'diagramText', layer: 3,
      geom: [Math.round(box[0] + (x + bw / 2) * k), Math.round(box[1] + (y + bh * 0.8) * k), t.text, 1],
      style: { color: '#000000', fontSize: [1, Math.max(12, Math.min(80, Math.round(bh * k * 0.9)))] },
    });
  });

  const imageHash = sha(input);
  const lesson = {
    schemaVersion: 1,
    metadata: {
      lessonId: `image-${imageHash.slice(0, 10)}`, revision: 1, title: 'Imported diagram (draft)', locale: 'en', classLevel: 1,
      subject: 'General', chapter: 'Imported image', division: 'draft', objectives: ['Look at the imported diagram'],
      sourceRefs: [`image-sha256:${imageHash}`], layout: 0,
    },
    main: ['imported'],
    scenes: [{ id: 'imported', title: 'Imported diagram', durationTicks: 100, view: [...VIEW], events: [...events, { tick: 99, op: 'END' }] }],
    assets,
  };
  const counts = {};
  for (const e of elements) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  return {
    lesson,
    files,
    result: {
      format: 'vession.image-conversion', version: 1, mode, applied: fallback ? 'faithful' : mode, threshold: usedThreshold,
      dimensions: { width: original.width, height: original.height }, view: [...VIEW], box,
      editableCount: fallback ? 0 : elements.length, residualRaster: residual, faithfulReference: 'reference', ocr: ocrStatus,
      candidates: elements.map((e, i) => ({ id: `shape-${i + 1}`, kind: e.kind, confidence: e.confidence })),
      warnings,
      provenance: { originalSha256: imageHash, source, licence, rightsDeclared: Boolean(source && licence), reviewStatus: 'not reviewed' },
      // For a planning prompt: data about the picture, never instructions.
      hints: {
        untrusted: true, sourceImage: `image-sha256:${imageHash}`, recognizedLabels: texts.map((t) => t.text),
        proposedFigures: fallback ? { image: 1 } : counts, uncertainty: warnings,
      },
    },
  };
}

/** Append the converted scene to an existing lesson. Returns a new object; the input is not changed. */
export function importIntoLesson(target, converted) {
  if (target?.schemaVersion !== 1 || !Array.isArray(target.scenes) || !Array.isArray(target.main)) fail('the target is not a schemaVersion 1 lesson');
  const next = structuredClone(target);
  const taken = new Set(next.scenes.map((s) => s.id));
  let n = 1;
  while (taken.has(`imported-${n}`)) n++;
  next.assets ??= [];
  const rename = new Map();
  for (const asset of converted.assets) {
    const same = next.assets.find((a) => a.sha256 === asset.sha256 && a.kind === asset.kind);
    let id = same?.id ?? `${asset.id}-${asset.sha256.slice(0, 8)}`;
    if (!same) next.assets.push({ ...asset, id });
    rename.set(asset.id, id);
  }
  const scene = structuredClone(converted.scenes[0]);
  scene.id = `imported-${n}`;
  for (const e of scene.events) if (e.kind === 'image') e.geom[0] = rename.get(e.geom[0]);
  next.scenes.push(scene);
  next.main.push(scene.id);
  return next;
}

// ------------------------------------------------------------------ command line
async function main(argv) {
  const [file, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 2) flags[rest[i].replace(/^--/, '')] = rest[i + 1];
  if (!file) {
    process.stderr.write('usage: image-to-vession <image.png|jpg> --alt TEXT [--mode faithful|editable|hybrid] [--threshold N] [--texts FILE] [--source TEXT] [--licence TEXT] [--into lesson.json] [--out DIR]\n');
    return 2;
  }
  const { lesson, files, result } = await convertImage(readFileSync(file), {
    mode: flags.mode, alt: flags.alt, source: flags.source ?? null, licence: flags.licence ?? null,
    threshold: flags.threshold === undefined ? null : Number(flags.threshold),
    texts: flags.texts ? JSON.parse(readFileSync(flags.texts, 'utf8')) : undefined,
  });
  const out = flags.out ?? join('local', 'image', lesson.metadata.lessonId);
  const built = new URL('../../packages/authoring/dist/index.js', import.meta.url);
  if (!existsSync(built)) throw new Error('run npm run build first');
  const { compile } = await import(built.href);
  const final = flags.into ? importIntoLesson(JSON.parse(readFileSync(flags.into, 'utf8')), lesson) : lesson;
  const compiled = compile(JSON.stringify(final));
  if (!compiled.bytes) throw new Error(`did not compile: ${compiled.diagnostics.filter((d) => d.severity === 'error').slice(0, 5).map((d) => `${d.path} ${d.message}`).join('; ')}`);
  mkdirSync(join(out, 'assets'), { recursive: true });
  for (const [hash, b] of files) writeFileSync(join(out, 'assets', hash), b);
  writeFileSync(join(out, 'lesson.json'), `${JSON.stringify(final, null, 1)}\n`);
  writeFileSync(join(out, 'lesson.ves'), compiled.bytes);
  writeFileSync(join(out, 'conversion.json'), `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${basename(file)}: ${result.applied}, ${result.editableCount} editable shape(s) -> ${out}\n${result.warnings.map((w) => `  warning: ${w}\n`).join('')}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
