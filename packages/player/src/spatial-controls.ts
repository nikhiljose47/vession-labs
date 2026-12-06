import type { PlaybackFrame, SpatialViewOffset } from '@vession/runtime';

/** A transient camera offset, independent of the authored scene and playback clock. */
export class SpatialControls {
  readonly node: HTMLElement;
  view: SpatialViewOffset | null = null;
  /** The learner's choice: draw with the graphics card when it is available. A preference, never lesson state. */
  useGpu = true;
  /** Rendering fidelity only: render scale, shadow detail and particle density. High is the default. */
  fidelity: 'standard' | 'high' = 'high';
  private readonly quality: HTMLInputElement;
  private readonly qualityNote: HTMLElement;
  private fidelitySelect: HTMLSelectElement | null = null;
  private sceneId: number | null = null;
  private readonly yaw: HTMLInputElement;
  private readonly pitch: HTMLInputElement;

  /** AM12: apply a runtime quality choice (rendering fidelity and GPU use only; never lesson state). The learner may still change it. */
  applyQuality(fidelity: 'standard' | 'high', useGpu: boolean): void {
    this.fidelity = fidelity; this.useGpu = useGpu;
    if (this.fidelitySelect) this.fidelitySelect.value = fidelity;
    this.quality.checked = useGpu;
  }

  constructor(doc: Document, private readonly redraw: () => void) {
    this.node = doc.createElement('section');
    this.node.setAttribute('aria-label', 'Spatial camera controls');
    const range = (labelText: string, limit: number): HTMLInputElement => {
      const label = doc.createElement('label');
      label.textContent = labelText;
      const input = doc.createElement('input');
      input.type = 'range'; input.min = String(-limit); input.max = String(limit); input.step = '1'; input.value = '0';
      input.addEventListener('input', () => this.change());
      label.append(input);
      this.node.append(label);
      return input;
    };
    const choice = doc.createElement('label');
    this.quality = doc.createElement('input');
    this.quality.type = 'checkbox'; this.quality.checked = true;
    this.quality.addEventListener('change', () => { this.useGpu = this.quality.checked; this.redraw(); });
    this.qualityNote = doc.createElement('span');
    choice.append(this.quality, ' High-quality 3D (graphics card) ', this.qualityNote);
    const level = doc.createElement('label');
    const select = doc.createElement('select');
    for (const [value, text] of [['high', 'High'], ['standard', 'Standard (lighter on this device)']] as const) {
      const option = doc.createElement('option');
      option.value = value; option.textContent = text;
      select.append(option);
    }
    this.fidelitySelect = select;
    select.addEventListener('change', () => { this.fidelity = select.value === 'standard' ? 'standard' : 'high'; this.redraw(); });
    level.append('3D detail ', select);
    this.yaw = range('Turn left and right', 180);
    this.pitch = range('Tilt up and down', 85);
    const pad = doc.createElement('div');
    pad.textContent = 'Drag to orbit. Use the sliders for keyboard control.';
    pad.style.cssText = 'touch-action:none;user-select:none;padding:16px;border:1px solid #777';
    let drag: { id: number; x: number; y: number; yaw: number; pitch: number } | null = null;
    pad.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: Number(this.yaw.value), pitch: Number(this.pitch.value) };
      pad.setPointerCapture(event.pointerId);
    });
    pad.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      this.yaw.value = String(Math.max(-180, Math.min(180, drag.yaw + event.clientX - drag.x)));
      this.pitch.value = String(Math.max(-85, Math.min(85, drag.pitch + event.clientY - drag.y)));
      this.change();
    });
    pad.addEventListener('lostpointercapture', () => { drag = null; });
    pad.addEventListener('pointercancel', () => { drag = null; });
    const reset = doc.createElement('button');
    reset.type = 'button'; reset.textContent = 'Reset camera';
    reset.addEventListener('click', () => { this.resetView(); this.redraw(); });
    this.node.append(pad, reset, choice, level); // after the sliders, which stay the first two inputs
    this.node.hidden = true;
  }

  private change(): void {
    this.view = { yawTenths: Number(this.yaw.value) * 10, pitchTenths: Number(this.pitch.value) * 10 };
    this.redraw();
  }
  private resetView(): void { this.view = null; this.yaw.value = '0'; this.pitch.value = '0'; }
  /** Tell the learner when the graphics card cannot be used, so the switch is not a silent no-op. */
  setGpuState(state: 'available' | 'unavailable' | 'loading'): void {
    this.quality.disabled = state === 'unavailable';
    this.qualityNote.textContent = state === 'unavailable' ? '(not available here; using the standard view)' : state === 'loading' ? '(loading)' : '';
  }
  clear(): void { this.sceneId = null; this.resetView(); this.node.hidden = true; }
  update(frame: PlaybackFrame): void {
    if (this.sceneId !== frame.sceneId) { this.sceneId = frame.sceneId; this.resetView(); }
    this.node.hidden = !frame.state.spatial?.objects.size;
  }
}
