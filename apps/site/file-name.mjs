// Names for files a person downloads: readable words first, then short codes. Pure; no DOM. Files kept on the server are not renamed.
//   Chord-and-radius-of-a-circle_C10-MAT-EN_16x9_4m12s_MAIN_7f3a9c.ves
//   title                        class-subject-language  shape  length  part  code
const words = (v, max) => {
  const s = String(v ?? '').normalize('NFC').replace(/['’]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  if (s.length <= max) return s;
  const cut = s.slice(0, max), at = cut.lastIndexOf('-');
  return (at > max / 2 ? cut.slice(0, at) : cut).replace(/-+$/, '');
};

/** "Class 10" -> C10, "Undergraduate, year 2" -> UG2. Unknown text gives no code. */
export function levelCode(text) {
  const t = String(text ?? '').toLowerCase(), school = /\b(class|level)\s*(\d{1,2})\b/.exec(t), year = /\byear\s*(\d)\b/.exec(t)?.[1] ?? '';
  if (school) return `${school[1] === 'class' ? 'C' : 'L'}${school[2]}`;
  if (/postgraduate/.test(t)) return `PG${year}`;
  if (/undergraduate|degree|engineering/.test(t)) return `UG${year}`;
  return /research/.test(t) ? 'RES' : /professional/.test(t) ? 'PRO' : '';
}
/** "Mathematics" -> MAT, "Social Science" -> SS. */
export function subjectCode(text) {
  const w = String(text ?? '').toLowerCase() === 'not given' ? [] : String(text ?? '').match(/[A-Za-z]+/g)?.filter((x) => !/^(and|of|the)$/i.test(x)) ?? [];
  return (w.length > 1 ? w.slice(0, 4).map((x) => x[0]).join('') : (w[0] ?? '').slice(0, 3)).toUpperCase();
}
export const lengthCode = (seconds) => { const s = Math.round(Number(seconds)); return s > 0 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : ''; };
/** Six characters that stay the same for the same text (FNV-1a). A label that tells files apart, not a checksum. */
export function shortCode(text) {
  let n = 0x811c9dc5; for (const c of String(text ?? '')) n = Math.imul(n ^ c.codePointAt(0), 0x01000193) >>> 0;
  return n.toString(16).padStart(8, '0').slice(-6);
}

/** Anything unknown is left out, never guessed. `code` is used as it is; otherwise it is made from `id`. */
export function downloadName({ title, level, subject, locale, aspect, seconds, part, id, code, ext }) {
  const about = [levelCode(level), subjectCode(subject), String(locale ?? '').split('-')[0].toUpperCase()].filter(Boolean).join('-');
  return [words(title, 60) || 'Vession-lesson', about, String(aspect ?? '').replace(':', 'x'), lengthCode(seconds), words(part, 24), code ?? (id ? shortCode(id) : '')].filter(Boolean).join('_') + `.${ext}`;
}
/** An exported video: its size comes from the exporter's own file name, which also makes the code. */
export const videoName = (title, file, more = {}) => downloadName({ ...more, title, part: /(?:720|1080)p/.exec(file)?.[0], id: file, ext: 'mp4' });
