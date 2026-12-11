// Shot cameras for a Create scene (ADR 0128). A camera only frames what is drawn: it never moves or rebuilds an object.
// Pure and deterministic. Emits the existing CAMERA event: a duration of 0 is a hard cut, so a cut never swoops.

/** The recipes the existing 2D camera can really do. There is no orbit, turn or depth of field. */
export const CAMERAS = Object.freeze({
  wide: 'Wide (whole picture)',
  push: 'Slow push in',
  detail: 'Detail of the main picture',
  left: 'Pan left to right',
  right: 'Pan right to left',
});
export const MAX_SCENE_SHOTS = 4;
export const MIN_SHOT_TICKS = 5;

export const sanitizeShots = (input) => (Array.isArray(input) ? input : []).filter((c) => Object.hasOwn(CAMERAS, c)).slice(0, MAX_SCENE_SHOTS);

/** `focus` is [x, y] of the main picture in board units. */
function framing(camera, W, H, [fx, fy]) {
  const mid = { cx: Math.round(W / 2), cy: Math.round(H / 2), zoom: 1000 };
  // The centre is kept far enough inside the board that no edge shows.
  const at = (x, y, zoom) => {
    const mx = (W * 500) / zoom; const my = (H * 500) / zoom;
    return { cx: Math.round(Math.max(mx, Math.min(W - mx, x))), cy: Math.round(Math.max(my, Math.min(H - my, y))), zoom };
  };
  if (camera === 'push') return [mid, at(W / 2 + (fx - W / 2) * 0.3, H / 2, 1200)];
  if (camera === 'detail') return [at(fx, fy, 1700), null];
  if (camera === 'left') return [at(0, H / 2, 1250), at(W, H / 2, 1250)];
  if (camera === 'right') return [at(W, H / 2, 1250), at(0, H / 2, 1250)];
  return [mid, null];
}

/** The camera events of one scene: its shots share the scene's time equally, each starting with a hard cut. */
export function shotEvents(shots, ticks, [W, H], focus) {
  const list = sanitizeShots(shots).slice(0, Math.max(1, Math.floor(ticks / MIN_SHOT_TICKS)));
  return list.flatMap((camera, i) => {
    const start = Math.round((i * ticks) / list.length);
    const length = Math.round(((i + 1) * ticks) / list.length) - start;
    const [from, to] = framing(camera, W, H, focus);
    const event = (f, duration) => ({ tick: start, op: 'CAMERA', region: 0, ...f, duration, easing: duration ? 3 : 0 });
    return to ? [event(from, 0), event(to, length - 1)] : [event(from, 0)];
  });
}
