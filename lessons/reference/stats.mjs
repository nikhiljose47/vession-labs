// Reference statistics with explicit definitions (authoring time; used to VERIFY lesson expressions).
// Conventions are stated, never implied:
//   quartiles: Tukey's hinges. For odd n the median belongs to both halves; for even n it belongs to neither.
//   variance:  "sample" divides by n-1 (data are a sample of a larger group), "population" divides by n.
export const sum = (xs) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs) => sum(xs) / xs.length;
export const sorted = (xs) => [...xs].sort((a, b) => a - b);

export function medianOfSorted(s) {
  const n = s.length;
  if (n === 0) throw new RangeError('median of an empty list');
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
export const median = (xs) => medianOfSorted(sorted(xs));

/** Tukey hinges: [Q1, median, Q3]. */
export function quartiles(xs) {
  const s = sorted(xs), n = s.length;
  if (n < 2) throw new RangeError('quartiles need at least 2 values');
  const half = Math.ceil(n / 2);            // odd n: halves include the median
  return [medianOfSorted(s.slice(0, half)), medianOfSorted(s), medianOfSorted(s.slice(n - half))];
}

export function variance(xs, kind) {
  const n = xs.length, m = mean(xs);
  const ss = sum(xs.map((x) => (x - m) ** 2));
  if (kind === 'sample') { if (n < 2) throw new RangeError('sample variance needs n >= 2 (divides by n-1)'); return ss / (n - 1); }
  if (kind === 'population') return ss / n;
  throw new RangeError('kind must be "sample" or "population"');
}
export const sd = (xs, kind) => Math.sqrt(variance(xs, kind));

/** Count of values in [lo, hi). */
export const binCount = (xs, lo, hi) => xs.filter((x) => x >= lo && x < hi).length;
