// Shared by the scene adapter (P01) and its expanders (P03 recipes, P05 camera): one definition of how a keyframe track is sampled.
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** The value of one track at `frame` (hold before the first and after the last key). */
export function valueAt(track, frame) {
  const k = track.keys, interp = track.interpolation ?? 'linear';
  if (frame <= k[0].frame) return k[0].value;
  if (frame >= k[k.length - 1].frame) return k[k.length - 1].value;
  let i = 0; while (k[i + 1].frame <= frame) i += 1;
  if (interp === 'hold' || typeof k[i].value === 'boolean') return k[i].value;
  const t = (frame - k[i].frame) / (k[i + 1].frame - k[i].frame), e = interp === 'ease-in-out' ? easeInOut(t) : t;
  return k[i].value + (k[i + 1].value - k[i].value) * e;
}
