/** Pinch zoom and, while zoomed in, drag pan. No clock, lesson writes, or interaction completion. */
export function installPinch(host: HTMLElement, zoom: (ratio: number) => void, enabled: () => boolean,
  pan?: { by: (dx: number, dy: number) => void; available: () => boolean }): () => void {
  const points = new Map<number, { x: number; y: number }>();
  let previous = 0;
  const distance = (): number => { const p = [...points.values()]; return p.length === 2 ? Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) : 0; };
  const down = (e: PointerEvent): void => {
    // A mouse or pen can only pan, so it is tracked only while there is something to pan, and alone.
    const panOnly = e.pointerType !== 'touch';
    if (panOnly && (e.button !== 0 || points.size > 0 || !pan?.available())) return;
    if (!enabled() || points.size >= 2 || (e.target as Element | null)?.closest('[data-vp-interactive]')) return;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    previous = distance();
    try { host.setPointerCapture(e.pointerId); } catch { /* device may not support capture */ }
  };
  const move = (e: PointerEvent): void => {
    const last = points.get(e.pointerId);
    if (!last) return;
    if (!enabled()) { points.clear(); previous = 0; return; }
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pan?.available()) {
      // One finger moves the view fully; each of two fingers moves it by half (their midpoint).
      e.preventDefault();
      pan.by((e.clientX - last.x) / points.size, (e.clientY - last.y) / points.size);
    }
    const current = distance();
    if (previous > 5 && current > 5) { e.preventDefault(); zoom(current / previous); }
    previous = current;
  };
  const up = (e: PointerEvent): void => { points.delete(e.pointerId); previous = 0; };
  const touchAction = host.style.touchAction;
  host.style.touchAction = 'none';
  host.addEventListener('pointerdown', down);
  host.addEventListener('pointermove', move, { passive: false });
  host.addEventListener('pointerup', up);
  host.addEventListener('pointercancel', up);
  host.addEventListener('lostpointercapture', up);
  return () => {
    host.style.touchAction = touchAction; points.clear();
    host.removeEventListener('pointerdown', down); host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerup', up); host.removeEventListener('pointercancel', up); host.removeEventListener('lostpointercapture', up);
  };
}
