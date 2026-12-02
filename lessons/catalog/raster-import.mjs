// Offline authoring helper for a deliberately narrow, static PNG subset. It accepts bytes,
// never paths or URLs, and emits only the existing schemaVersion 1 asset descriptor.
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_BYTES = 5_000_000, MAX_PIXELS = 16_000_000, MAX_SIDE = 16_384, MAX_CHUNKS = 512;
const fail = (message) => { throw new Error(`PNG import refused: ${message}`); };
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Validates a static, non-interlaced 8-bit RGB/RGBA PNG and its bounded scanlines.
 * Rights and provenance are caller declarations, not a legal or expert review.
 */
export function importRasterPng(input, { id, alt, provenance, rights } = {}) {
  if (!(input instanceof Uint8Array) || input.byteLength > MAX_BYTES || input.byteLength < 45) fail('invalid or oversized bytes');
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) fail('invalid asset id');
  for (const [name, value] of Object.entries({ alt, provenance, rights })) {
    if (typeof value !== 'string' || !value.trim() || value.length > 1000) fail(`${name} is required`);
  }
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) fail('not a PNG');
  let offset = 8, count = 0, width = 0, height = 0, channels = 0, seenData = false, closedData = false, ended = false;
  const data = [], retained = [SIGNATURE];
  while (offset < bytes.length) {
    if (++count > MAX_CHUNKS || offset + 12 > bytes.length) fail('truncated or too many chunks');
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) fail('truncated chunk');
    const typeBytes = bytes.subarray(offset + 4, offset + 8);
    const type = typeBytes.toString('ascii');
    if (![...typeBytes].every((n) => (n >= 65 && n <= 90) || (n >= 97 && n <= 122)) || typeBytes[2] >= 97 ||
        crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) fail('invalid chunk type or checksum');
    const payload = bytes.subarray(offset + 8, end - 4);
    if (count === 1) {
      if (type !== 'IHDR' || length !== 13) fail('missing IHDR');
      width = payload.readUInt32BE(0); height = payload.readUInt32BE(4);
      if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) fail('dimensions exceed limits');
      if (payload[8] !== 8 || ![2, 6].includes(payload[9]) || payload[10] !== 0 || payload[11] !== 0 || payload[12] !== 0) fail('only non-interlaced 8-bit RGB/RGBA is supported');
      channels = payload[9] === 2 ? 3 : 4;
      retained.push(bytes.subarray(offset, end));
    } else if (type === 'IDAT') {
      if (closedData) fail('IDAT chunks must be consecutive');
      seenData = true; data.push(payload); retained.push(bytes.subarray(offset, end));
    } else {
      if (seenData) closedData = true;
      if (type === 'IEND') {
        if (!seenData || length !== 0 || end !== bytes.length) fail('invalid IEND');
        retained.push(bytes.subarray(offset, end)); ended = true; break;
      }
      if (['acTL', 'fcTL', 'fdAT'].includes(type)) fail('animated PNG is unsupported');
      if (type === 'tRNS') fail('transparent RGB requires conversion to RGBA');
      if (type === 'IHDR' || (typeBytes[0] & 32) === 0) fail('unsupported critical chunk');
    }
    offset = end;
  }
  if (!ended) fail('missing IEND');
  const row = width * channels + 1, expected = row * height;
  let decoded, consumed;
  const compressed = Buffer.concat(data);
  try { const result = inflateSync(compressed, { maxOutputLength: expected, info: true }); decoded = result.buffer; consumed = result.engine.bytesWritten; }
  catch { fail('invalid or oversized compressed data'); }
  if (consumed !== compressed.length) fail('trailing compressed data');
  if (decoded.length !== expected) fail('scanline length mismatch');
  for (let y = 0; y < height; y++) if (decoded[y * row] > 4) fail('invalid PNG filter');
  // Strip all ancillary metadata before a browser sees it; preserve the original hash separately.
  const sanitized = Buffer.concat(retained);
  return {
    bytes: sanitized,
    asset: { id, kind: 1, sha256: createHash('sha256').update(sanitized).digest('hex'), sizeBytes: sanitized.length,
      mime: 'image/png', width, height, durationTicks: 0, alt },
    provenance: { source: provenance, rights, originalSha256: createHash('sha256').update(bytes).digest('hex'), reviewStatus: 'not reviewed' },
  };
}
