// P02 import checks (Node only; the browser never imports this): SVG sanitiser, PNG/JPEG header check and the content digest.
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';

/** SVG import: only plain shapes survive. Anything that can run code, load something or hide text is refused, never silently cleaned. */
export function sanitizeSvg(text, { maxBytes = 200_000, maxShapes = 500 } = {}) {
  const errors = [];
  if (typeof text !== 'string' || text.length > maxBytes) return { ok: false, errors: [`the SVG is larger than ${maxBytes} bytes`] };
  for (const [re, why] of [[/<\s*script/i, 'a script element'], [/<\s*foreignObject/i, 'a foreignObject'], [/\son[a-z]+\s*=/i, 'an event handler'], [/javascript:/i, 'a javascript: link'], [/<\s*(image|use|a|iframe|object|embed|link|style)\b/i, 'an element that loads or restyles content'], [/(href|src)\s*=\s*["'](?!#)/i, 'an external reference'], [/url\(\s*["']?(?!#)/i, 'an external url()'], [/<!ENTITY|<!DOCTYPE/i, 'a DOCTYPE or entity']]) if (re.test(text)) errors.push(`contains ${why}`);
  const shapes = (text.match(/<\s*(path|rect|circle|ellipse|line|polyline|polygon|g|text)\b/gi) ?? []).length;
  if (shapes > maxShapes) errors.push(`${shapes} shapes (limit ${maxShapes})`);
  if (!/<\s*svg\b/i.test(text)) errors.push('not an SVG');
  const vb = text.match(/viewBox\s*=\s*["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/i);
  if (!vb) errors.push('no viewBox'); else if (Number(vb[1]) > 4096 || Number(vb[2]) > 4096) errors.push('viewBox larger than 4096');
  return { ok: errors.length === 0, errors, shapes, ...(vb ? { width: Number(vb[1]), height: Number(vb[2]) } : {}) };
}
/** PNG or JPEG: signature, declared size and a sane pixel count. The picture is never re-encoded. */
export function checkRaster(bytes, { maxBytes = 8_000_000, maxSide = 4096 } = {}) {
  const b = Buffer.from(bytes);
  if (b.length > maxBytes) return { ok: false, errors: [`larger than ${maxBytes} bytes`] };
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('ascii', 12, 16) === 'IHDR') { const w = b.readUInt32BE(16), h = b.readUInt32BE(20), alpha = [4, 6].includes(b[25]); return w && h && w <= maxSide && h <= maxSide ? { ok: true, errors: [], mime: 'image/png', width: w, height: h, alpha } : { ok: false, errors: [`size ${w}x${h} is outside 1..${maxSide}`] }; }
  if (b[0] === 0xff && b[1] === 0xd8) { for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7); return w && h && w <= maxSide && h <= maxSide ? { ok: true, errors: [], mime: 'image/jpeg', width: w, height: h, alpha: false } : { ok: false, errors: [`size ${w}x${h} is outside 1..${maxSide}`] }; } i += 2 + len; } return { ok: false, errors: ['no JPEG frame header'] }; }
  return { ok: false, errors: ['not a PNG or JPEG'] };
}
export const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
