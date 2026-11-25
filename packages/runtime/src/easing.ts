/** Easing ids (spec 02 section 6). */
export const Easing = { LINEAR: 0, EASE_IN: 1, EASE_OUT: 2, EASE_IN_OUT: 3 } as const;

/**
 * The fixed cubic easing functions of spec 04 section 3, with `p` clamped to [0, 1]:
 * linear `p`; ease-in `p^3`; ease-out `1-(1-p)^3`; ease-in-out `4p^3` below 0.5,
 * else `1-(-2p+2)^3/2`.
 */
export function ease(kind: number, p: number): number {
  const t = p <= 0 ? 0 : p >= 1 ? 1 : p;
  switch (kind) {
    case Easing.EASE_IN: return t * t * t;
    case Easing.EASE_OUT: return 1 - (1 - t) ** 3;
    case Easing.EASE_IN_OUT: return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    default: return t;
  }
}

/** Progress of a change started at `startTick` lasting `durationTicks`, at (possibly fractional) `tick`. */
export function progress(startTick: number, durationTicks: number, tick: number): number {
  if (durationTicks <= 0) return tick >= startTick ? 1 : 0;
  return Math.min(1, Math.max(0, (tick - startTick) / durationTicks));
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
