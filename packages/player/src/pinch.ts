/** Two-touch view gesture. No clock, lesson writes, or interaction completion. */
export function installPinch(host: HTMLElement, zoom: (ratio: number) => void, enabled: () => boolean): () => void {
  const points = new Map<number, { x: number; y: number }>();
  let previous = 0;
  const distance = (): number => { const p = [...points.values()]; return p.length === 2 ? Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) : 0; };
  const down = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' || !enabled() || points.size >= 2
      || (e.target as Element | null)?.closest('[data-vp-interactive]')) return;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    previous = distance();
    try { host.setPointerCapture(e.pointerId); } catch { /* device may not support capture */ }
  };
  const move = (e: PointerEvent): void => {
    if (!points.has(e.pointerId)) return;
    if (!enabled()) { points.clear(); previous = 0; return; }
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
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
