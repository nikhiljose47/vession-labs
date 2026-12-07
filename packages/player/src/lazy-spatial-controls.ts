import type { PlaybackFrame, SpatialViewOffset } from '@vession/runtime';
import type { SpatialControls } from './spatial-controls.js';

type GpuState = Parameters<SpatialControls['setGpuState']>[0];

/** I03: the camera panel belongs to Pure 3D, so its module is fetched when a spatial scene is first on screen and never for a 2D lesson. */
export class LazySpatialControls {
  readonly node: HTMLElement;
  private inst: SpatialControls | null = null;
  private pending = false;
  private disposed = false;
  private last: PlaybackFrame | null = null;
  private gpuState: GpuState | null = null;
  private choice: { fidelity: 'standard' | 'high'; useGpu: boolean } = { fidelity: 'high', useGpu: true };
  constructor(private readonly doc: Document, private readonly redraw: () => void) {
    this.node = doc.createElement('div');
  }
  get view(): SpatialViewOffset | null { return this.inst?.view ?? null; }
  get useGpu(): boolean { return this.inst ? this.inst.useGpu : this.choice.useGpu; }
  get fidelity(): 'standard' | 'high' { return this.inst ? this.inst.fidelity : this.choice.fidelity; }
  applyQuality(fidelity: 'standard' | 'high', useGpu: boolean): void {
    this.choice = { fidelity, useGpu };
    this.inst?.applyQuality(fidelity, useGpu);
  }
  setGpuState(state: GpuState): void { this.gpuState = state; this.inst?.setGpuState(state); }
  clear(): void { this.last = null; this.inst?.clear(); }
  destroy(): void { this.disposed = true; this.inst?.clear(); }
  update(frame: PlaybackFrame): void {
    if (this.inst) { this.inst.update(frame); return; }
    if (!frame.state.spatial?.objects.size) { this.last = null; return; }
    this.last = frame;
    if (this.pending || this.disposed) return;
    this.pending = true;
    void import('./spatial-controls.js').then(({ SpatialControls }) => {
      if (this.disposed) return;
      const inst = new SpatialControls(this.doc, this.redraw);
      inst.applyQuality(this.choice.fidelity, this.choice.useGpu);
      if (this.gpuState) inst.setGpuState(this.gpuState);
      this.inst = inst;
      this.node.append(inst.node);
      if (this.last) inst.update(this.last);
    }).catch(() => undefined).finally(() => { this.pending = false; });
  }
}
