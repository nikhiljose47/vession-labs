// CF03 soundtrack mixer (authoring time only; Node + local FFmpeg; no TTS, no paid service).
// Mixes recorded CC0 sources into ONE continuous mono WAV for a film: looped ambience beds with fades, contact cues placed so the
// loudest point of the sound lands on the authored action event, and ducking while speech is active. The result becomes one
// ordinary lesson AUDIO asset, sliced per scene by `narrationCues`, so ambience is never restarted at a shot boundary.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const RATE = 32000;

/** Decode `len` seconds of a file from `from`, mono float samples at RATE. */
export function decode(file, from = 0, len = 0) {
  const args = ['-nostdin', '-v', 'error', ...(from ? ['-ss', String(from)] : []), ...(len ? ['-t', String(len)] : []), '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'];
  const run = spawnSync('ffmpeg', args, { maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error(`cannot decode ${file}: ${run.stderr}`);
  const b = run.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength - (b.byteLength % 4)));
}

const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / Math.max(1, a.length));
const peakAt = (a) => { let k = 0, m = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i]) > m) { m = Math.abs(a[i]); k = i; } return { index: k, value: m }; };
const dB = (v) => 10 ** (v / 20);
const ramp = (t, a, b) => Math.max(0, Math.min(1, (t - a) / Math.max(1e-6, b - a)));

/** A seamless loop source: the tail is cross-faded into the head so the seam cannot be heard. */
function loopOf(src, fade = 2 * RATE) {
  const n = src.length - fade, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = src[i];
  for (let i = 0; i < fade; i++) {
    const w = i / fade; // head fades in over the tail's fade-out
    out[i] = src[i] * Math.sin((w * Math.PI) / 2) + src[n + i] * Math.cos((w * Math.PI) / 2);
  }
  return out;
}

/**
 * spec = { seconds, beds:[{file, from, len, level, start, end, fadeIn, fadeOut}], cues:[{id, file, from, len, at, level, align}],
 *          duck:[{start, end, by}] }   level in dBFS (RMS for beds, peak for cues). `at` is the film time of the event.
 * Returns { samples, events } where events lists what was placed, for the manifest.
 */
export function mix(spec) {
  const total = Math.round(spec.seconds * RATE), out = new Float32Array(total), events = [];
  const ducking = (t) => (spec.duck ?? []).reduce((g, d) => g * (1 - (1 - dB(-d.by)) * Math.min(ramp(t, d.start - 0.2, d.start), 1 - ramp(t, d.end, d.end + 0.4))), 1);
  for (const bed of spec.beds ?? []) {
    const loop = loopOf(decode(bed.file, bed.from ?? 0, bed.len ?? 0));
    const gain = dB(bed.level) / Math.max(1e-6, rms(loop));
    const a = Math.round(bed.start * RATE), b = Math.min(total, Math.round(bed.end * RATE));
    for (let i = a; i < b; i++) {
      const t = i / RATE;
      out[i] += loop[(i - a) % loop.length] * gain * Math.min(ramp(t, bed.start, bed.start + (bed.fadeIn ?? 1)), 1 - ramp(t, bed.end - (bed.fadeOut ?? 1), bed.end)) * ducking(t);
    }
    events.push({ kind: 'bed', file: bed.file, start: bed.start, end: bed.end, levelDb: bed.level });
  }
  for (const cue of spec.cues ?? []) {
    const clip = decode(cue.file, cue.from ?? 0, cue.len ?? 0);
    const peak = peakAt(clip);
    const gain = dB(cue.level) / Math.max(1e-6, peak.value);
    // The loudest point of the sound lands on the action event; a cue without align starts on it.
    const start = Math.round(cue.at * RATE) - (cue.align === 'peak' ? peak.index : 0);
    const fade = Math.round(RATE * 0.012);
    for (let i = 0; i < clip.length; i++) {
      const j = start + i;
      if (j < 0 || j >= total) continue;
      out[j] += clip[i] * gain * Math.min(1, i / fade, (clip.length - 1 - i) / fade) * (cue.noDuck ? 1 : 1);
    }
    events.push({ kind: 'cue', id: cue.id, file: cue.file, eventAt: cue.at, peakAt: +((start + peak.index) / RATE).toFixed(4), levelDb: cue.level });
  }
  // soft ceiling, never a hard clip
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  if (m > 0.89) for (let i = 0; i < out.length; i++) out[i] *= 0.89 / m;
  return { samples: out, events, peak: Math.min(m, 0.89) };
}

export function wavBytes(samples) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return b;
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** One narration cue per lesson scene, each pointing into the single mixed asset at that scene's start. */
export function narrationCues(assetId, scenes, captions = []) {
  const cues = [];
  scenes.forEach((scene, i) => {
    cues.push({ id: `sound-${scene.id}`, scene: scene.id, startTick: 0, durationTicks: scene.durationTicks, text: i === 0 ? 'Recorded room sound (CC0).' : 'Room sound continues.', audio: assetId, offsetTicks: scene.startTick });
  });
  for (const c of captions) cues.push(c);
  return cues;
}

/** Integrated loudness (LUFS, EBU R128) of a mono sample buffer, measured by FFmpeg. */
export function lufs(samples) {
  const run = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-f', 'wav', '-i', 'pipe:0', '-af', 'ebur128', '-f', 'null', '-'], { input: wavBytes(samples), maxBuffer: 1 << 26 });
  const m = /Integrated loudness:\s+I:\s+(-?[0-9.]+) LUFS/.exec(run.stderr.toString());
  return m ? Number(m[1]) : null;
}

/** Scale the mix so its integrated loudness is `target` LUFS, never letting the peak pass -1.5 dBFS (so no export-time normalizing is needed). */
export function levelTo(result, target) {
  const now = lufs(result.samples);
  if (now === null) return result;
  // gain to the target, then a look-ahead peak limiter (5 ms attack, 80 ms release) holds sample peaks at -2 dBFS (AAC encoding adds up to ~0.6 dB), so sparse
  // loud transients (a knock) no longer cap the whole mix's loudness. Two passes: the limiter lowers loudness a little.
  const ceil = dB(-2), sr = RATE, la = Math.round(0.005 * sr), rel = Math.exp(-1 / (0.08 * sr));
  const limit = (x) => {
    const n = x.length, need = new Float32Array(n);
    for (let i = 0; i < n; i++) need[i] = Math.min(1, ceil / Math.max(Math.abs(x[i]), 1e-9));
    const out = new Float32Array(n); let env = 1;
    for (let i = 0; i < n; i++) { let m = 1; for (let k = i; k < Math.min(n, i + la); k += 8) m = Math.min(m, need[k]); m = Math.min(m, need[Math.min(n - 1, i + la - 1)]); env = m < env ? m : 1 - (1 - env) * rel; env = Math.min(env, need[i]); out[i] = x[i] * env; }
    return out;
  };
  let samples = result.samples;
  for (let pass = 0; pass < 2; pass++) { const l = lufs(samples); if (l === null) break; const g = dB(target - l); samples = limit(Float32Array.from(samples, (v) => v * g)); }
  const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return { ...result, samples, peak, loudnessLufs: +(lufs(samples) ?? now).toFixed(1) };
}
