import { ObjectType } from '@vession/protocol';
import type { PlaybackFrame } from '@vession/runtime';
import type { ThreeControls } from './three-controls.js';

/** AM12: the legacy 3D orientation sliders are spatial-only, so their module is fetched when a 3D primitive is first on screen. */
export class LazyThreeControls {
  readonly node: HTMLElement;
  private inst: ThreeControls | null = null;
  private pending = false;
  private disposed = false;
  private readonly early = new Map<number, readonly [number, number]>();
  private last: PlaybackFrame | null = null;
  constructor(private readonly doc: Document, private readonly redraw: () => void) {
    this.node = doc.createElement('div');
  }
  get orientations(): Map<number, readonly [number, number]> { return this.inst ? this.inst.orientations : this.early; }
  clear(): void { this.early.clear(); this.inst?.clear(); }
  destroy(): void { this.disposed = true; this.inst?.clear(); }
  update(frame: PlaybackFrame): void {
    if (this.inst) { this.inst.update(frame); return; }
    this.last = frame;
    if (this.pending || this.disposed) return;
    let has = false;
    for (const o of frame.state.objects.values()) if (o.type === ObjectType.PRIMITIVE_3D && o.visible) { has = true; break; }
    if (!has) return;
    this.pending = true;
    void import('./three-controls.js').then(({ ThreeControls }) => {
      if (this.disposed) return;
      const inst = new ThreeControls(this.doc, this.redraw);
      for (const [k, v] of this.early) inst.orientations.set(k, v);
      this.inst = inst;
      this.node.append(inst.node);
      if (this.last) inst.update(this.last);
    }).catch(() => undefined).finally(() => { this.pending = false; });
  }
}
