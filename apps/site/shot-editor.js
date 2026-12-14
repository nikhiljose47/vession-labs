/* global document, Blob, URL */
// Essential 3D shot editing for a production (ADR 0128): camera position, target, angle, lens, movement, length, lighting and
// preview. The picture comes from the ordinary compiler and player. The complete editor belongs to CF04.
import { api, compileLessonText } from './generation.js';
import { playBytes } from './player.js';
import { composeProduction, editShot, validateProduction } from './production.mjs';
import { h, toast } from './ui.js';

const LIGHTS = [['studio', 'Studio'], ['technical', 'Technical (flat, clear)'], ['explainer', 'Explainer'], ['realism', 'Photographed environment and materials (needs local assets)']];
const MOVES = [['still', 'Hold still'], ['move', 'Move to an end pose'], ['orbit', 'Orbit around the target'], ['follow', 'Track an object']];
const round = (v) => Math.round(v * 1000) / 1000;
const DEG = Math.PI / 180;

const angles = ({ eye, target }) => {
  const [x, y, z] = eye.map((v, i) => v - target[i]);
  const distance = Math.hypot(x, y, z);
  return [round(Math.atan2(x, z) / DEG), round(Math.asin(y / distance) / DEG), round(distance)];
};
const fromAngles = (target, [turn, tilt, distance]) => [
  target[0] + distance * Math.cos(tilt * DEG) * Math.sin(turn * DEG),
  target[1] + distance * Math.sin(tilt * DEG),
  target[2] + distance * Math.cos(tilt * DEG) * Math.cos(turn * DEG),
].map(round);

// The open production and its history outlive a redraw and a visit to another page.
const state = { production: null, history: [], shot: null };

export function viewShots({ announce }) {
  const root = h('div', { class: 'wrap' });
  const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Shot preview' });
  const status = h('p', { class: 'small', role: 'status' });
  const form = h('div', { class: 'panel' });

  const all = () => state.production.scenes.flatMap((scene) => scene.shots.map((shot) => ({ scene, shot, world: state.production.worlds.find((w) => w.id === scene.worldId) })));
  const lighting = () => state.production.look?.lighting ?? 'studio';

  async function preview() {
    status.textContent = 'Building the preview…';
    const made = composeProduction(state.production);
    if (!made.ok) { status.textContent = made.diagnostics.map((d) => d.message).join(' '); return; }
    try {
      const compiled = await compileLessonText(JSON.stringify(made.lesson));
      if (!compiled.ok) { status.textContent = compiled.errors.slice(0, 4).join(' '); return; }
      const { controller } = await playBytes(host, compiled.bytes, { lighting: lighting() });
      const at = made.sourceMap.find((m) => m.shot === state.shot);
      if (at) await controller.seek(at.screen[0] / 10 + 0.05);
      status.textContent = 'Preview is up to date. Press play to see the shot move.';
    } catch (error) { status.textContent = `The preview could not be built: ${error.message}`; }
  }

  function apply(changes) {
    const result = editShot(state.production, state.shot, changes);
    if (!result.ok) { status.textContent = `Not changed: ${result.diagnostics.map((d) => d.message).join(' ')}`; return false; }
    state.history.push(state.production);
    state.production = result.production;
    draw();
    return true;
  }

  const number = (id, label, value) => h('label', { for: id }, label, h('input', { type: 'number', id, step: 'any', value: String(round(value)) }));
  const read = (...ids) => ids.map((id) => Number(form.querySelector(`#${id}`).value));
  const point = (prefix, label, [x, y, z]) => h('fieldset', {}, h('legend', { text: label }), h('div', { class: 'row' }, number(`${prefix}x`, 'X (m)', x), number(`${prefix}y`, 'Y up (m)', y), number(`${prefix}z`, 'Z (m)', z)));
  const select = (id, label, options, value) => {
    const el = h('select', { id }, options.map(([v, t]) => h('option', { value: v, text: t })));
    el.value = value;
    return [h('label', { for: id, text: label }), el];
  };

  function draw() {
    if (!state.production) { form.replaceChildren(h('p', { class: 'muted', text: 'Open a production file to start.' })); return; }
    const shots = all().filter((s) => s.world.mode === '3d');
    if (!shots.length) { form.replaceChildren(h('p', { text: 'This production has no 3D shot.' })); return; }
    const current = shots.find((s) => s.shot.id === state.shot) ?? shots[0];
    state.shot = current.shot.id;
    const camera = current.shot.camera;
    const move = camera.to ? 'move' : camera.orbit ? 'orbit' : camera.follow ? 'follow' : 'still';
    const objects = current.world.events.filter((e) => e.op === 'SPATIAL_OBJECT').map((e) => [e.id, e.id]);
    const end = camera.to ?? camera;
    const [turn, tilt, distance] = angles(camera);
    const pick = select('shot', 'Shot', shots.map((s, i) => [s.shot.id, `${i + 1}. ${s.shot.id} (${(s.shot.source[1] - s.shot.source[0]) / 10} s)`]), state.shot);
    pick[1].addEventListener('change', () => { state.shot = pick[1].value; draw(); preview(); });
    const how = select('move', 'Camera movement', MOVES, move);
    const endFields = h('div', {}, point('endeye', 'End position', end.eye), point('endtarget', 'End target', end.target), number('endfov', 'End field of view (degrees)', end.fov));
    const orbitFields = number('orbit', 'Orbit (degrees, negative turns the other way)', camera.orbit ?? 20);
    const followFields = h('div', {}, select('follow', 'Object to track', objects, camera.follow ?? objects[0]?.[0] ?? ''));
    const showMove = () => { endFields.hidden = how[1].value !== 'move'; orbitFields.hidden = how[1].value !== 'orbit'; followFields.hidden = how[1].value !== 'follow'; };
    how[1].addEventListener('change', showMove);
    const submit = () => {
      const kind = how[1].value;
      const base = { eye: read('eyex', 'eyey', 'eyez'), target: read('targetx', 'targety', 'targetz'), fov: read('fov')[0] };
      const next = {
        ...base,
        ...(kind === 'move' ? { to: { eye: read('endeyex', 'endeyey', 'endeyez'), target: read('endtargetx', 'endtargety', 'endtargetz'), fov: read('endfov')[0] } } : {}),
        ...(kind === 'orbit' ? { orbit: read('orbit')[0] } : {}),
        ...(kind === 'follow' ? { follow: form.querySelector('#follow').value } : {}),
      };
      if (apply({ camera: next, ticks: Math.round(read('length')[0] * 10), lighting: form.querySelector('#light').value })) preview();
    };
    form.replaceChildren(...[
      pick, point('eye', 'Camera position', camera.eye), point('target', 'Camera target', camera.target),
      h('fieldset', {}, h('legend', { text: 'Angle around the target' }), h('div', { class: 'row' }, number('turn', 'Turn (degrees)', turn), number('tilt', 'Tilt (degrees)', tilt), number('distance', 'Distance (m)', distance)),
        h('button', { class: 'btn sm', type: 'button', onclick: () => {
          const eye = fromAngles(read('targetx', 'targety', 'targetz'), read('turn', 'tilt', 'distance'));
          eye.forEach((v, i) => { form.querySelector(`#eye${'xyz'[i]}`).value = String(v); });
        } }, 'Set position from this angle')),
      number('fov', 'Field of view (degrees, 15 to 90)', camera.fov),
      how, endFields, orbitFields, followFields,
      number('length', 'Shot length (seconds)', (current.shot.source[1] - current.shot.source[0]) / 10),
      select('light', 'Lighting (all shots)', LIGHTS, lighting()),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: submit }, 'Apply and preview'),
        h('button', { class: 'btn sm quiet', type: 'button', disabled: !state.history.length, onclick: () => { state.production = state.history.pop(); draw(); preview(); } }, 'Undo'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => {
          const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state.production, null, 1)], { type: 'application/json' })), download: `${state.production.id}.production.json` });
          document.body.append(a); a.click(); a.remove();
        } }, 'Save production file')),
    ].flat());
    showMove();
  }

  // Choose a licensed 3D asset (Pack 01). Only approved assets are offered for production; others are listed with their state.
  const assets = h('div', { class: 'panel', 'aria-label': 'Licensed 3D assets' });
  const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
  async function drawAssets() {
    let list = [];
    try { ({ assets: list } = await api('/api/external-assets')); } catch (error) { assets.replaceChildren(h('p', { class: 'muted', text: `The asset library is not available: ${error.message}` })); return; }
    const rows = list.filter((a) => a.kind !== 'motion' && a.kind !== 'material').map((a) => h('li', {},
      h('strong', { text: a.assetId.replaceAll('-', ' ') }), h('span', { class: 'muted', text: ` · ${a.kind}, ${a.triangles.toLocaleString()} triangles, ${mb(a.bytes)}${a.clips?.length ? `, ${a.clips.length} clips` : ''} · ${a.license} · ${a.selectable ? 'approved' : `not usable yet (${a.state})`}` }),
      a.knownLimits?.length ? h('div', { class: 'small muted', text: `Limits: ${a.knownLimits.join('; ')}` }) : '',
      h('button', { class: 'btn sm', type: 'button', disabled: !a.selectable || !state.production, onclick: async () => {
        try {
          const r = await api('/api/external-pin', { production: state.production, choice: { assetId: a.assetId, revision: a.revision, sha256: a.sha256 } });
          state.history.push(state.production); state.production = r.production; draw(); preview(); toast(`Added ${a.assetId}.`);
        } catch (error) { toast(error.message); }
      } }, 'Add to this production')));
    assets.replaceChildren(h('h2', { text: 'Licensed 3D assets' }), rows.length ? h('ul', {}, rows) : h('p', { class: 'muted', text: 'No assets yet.' }),
      h('p', { class: 'small muted', text: 'A production uses only approved assets. Approval is decided by the owner in Workshop, not here.' }));
  }
  drawAssets();
  const file = h('input', { type: 'file', id: 'production-file', accept: 'application/json,.json' });
  file.addEventListener('change', async () => {
    try {
      if (file.files[0].size > 2_000_000) throw new Error('The file is too large.');
      const production = JSON.parse(await file.files[0].text());
      const checked = validateProduction(production);
      if (!checked.ok) throw new Error(checked.diagnostics.slice(0, 3).map((d) => d.message).join(' '));
      // Model files the production names are served from local asset folders by their content hash.
      for (const a of production.assets ?? []) if (!/^[0-9a-f]{64}$/.test(a.sha256)) throw new Error('An asset has no content hash.');
      Object.assign(state, { production, history: [], shot: null });
      draw(); preview();
    } catch (error) { toast(`That file could not be opened: ${error.message}`); }
  });
  root.append(h('h1', { text: '3D shots' }), h('p', { class: 'muted', text: 'Open a production file, adjust one shot at a time, and preview it. Your file stays on this computer.' }),
    h('label', { for: 'production-file', text: 'Production file (.json)' }), file, status, h('div', { class: 'editor' }, h('div', {}, host), form), assets);
  draw();
  if (state.production) preview();
  announce('3D shots', { focus: false });
  return root;
}
