import { ObjectType } from '@vession/protocol';
import { sampleObject, type PlaybackFrame } from '@vession/runtime';

export class ThreeControls {
  readonly node: HTMLElement;
  readonly orientations = new Map<number, readonly [number, number]>();
  private signature = '';
  private readonly inputs = new Map<number, HTMLInputElement[]>();
  constructor(private readonly doc: Document, private readonly redraw: () => void) {
    this.node = doc.createElement('section');
    this.node.setAttribute('aria-label', '3D orientation controls');
  }
  clear(): void { this.orientations.clear(); this.signature = ''; this.inputs.clear(); this.node.replaceChildren(); }
  update(frame: PlaybackFrame): void {
    const objects = [...frame.state.objects.values()].filter(o => o.type === ObjectType.PRIMITIVE_3D && o.visible);
    const ids = new Set(objects.map(o => o.id));
    for (const id of this.orientations.keys()) if (!ids.has(id)) this.orientations.delete(id);
    const signature = `${frame.sceneId}:${frame.branch}:${objects.map(o => o.id).join(',')}`;
    if (signature !== this.signature) {
      this.clear();
      this.signature = signature;
      for (const object of objects) {
        const card = this.doc.createElement('fieldset');
        const title = this.doc.createElement('legend');
        title.textContent = `3D object ${object.id}`;
        card.append(title);
        const inputs = ['Yaw', 'Pitch'].map((name) => {
          const label = this.doc.createElement('label');
          label.textContent = name;
          const input = this.doc.createElement('input');
          input.type = 'range'; input.min = '-180'; input.max = '180'; input.step = '1';
          const output = this.doc.createElement('output');
          input.addEventListener('input', () => {
            const values = this.inputs.get(object.id)!;
            this.orientations.set(object.id, [Number(values[0]!.value) * 10, Number(values[1]!.value) * 10]);
            this.redraw();
          });
          label.append(input, output);
          card.append(label);
          return input;
        });
        this.inputs.set(object.id, inputs);
        const pad = this.doc.createElement('div');
        pad.textContent = 'Drag to rotate. Yaw and pitch sliders provide keyboard controls.';
        pad.style.cssText = 'touch-action:none;padding:16px;border:1px solid #777';
        let drag: { id: number; x: number; y: number; yaw: number; pitch: number } | null = null;
        pad.addEventListener('pointerdown', event => {
          if (event.button !== 0 || drag) return;
          drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: Number(inputs[0]!.value), pitch: Number(inputs[1]!.value) };
          pad.setPointerCapture(event.pointerId);
        });
        pad.addEventListener('pointermove', event => {
          if (drag?.id !== event.pointerId) return;
          const yaw = Math.max(-180, Math.min(180, drag.yaw + event.clientX - drag.x));
          const pitch = Math.max(-180, Math.min(180, drag.pitch + event.clientY - drag.y));
          this.orientations.set(object.id, [yaw * 10, pitch * 10]);
          this.redraw();
        });
        pad.addEventListener('lostpointercapture', () => { drag = null; });
        const reset = this.doc.createElement('button');
        reset.type = 'button'; reset.textContent = 'Reset orientation';
        reset.addEventListener('click', () => { this.orientations.delete(object.id); this.redraw(); });
        card.append(pad, reset);
        this.node.append(card);
      }
    }
    this.node.hidden = objects.length === 0;
    for (const object of objects) {
      const values = this.orientations.get(object.id) ?? sampleObject(frame.state, object, frame.sceneTick).motion.orientation;
      this.inputs.get(object.id)?.forEach((input, axis) => {
        input.value = String(values[axis]! / 10);
        const output = input.parentElement?.querySelector('output');
        if (output) output.textContent = `${Math.round(values[axis]! / 10)}°`;
      });
    }
  }
}
