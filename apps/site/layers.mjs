// P05 — layered 2.5D on the native 2D compositor. Objects carry a depth (0 far .. 1 near); one shared camera (pan and bounded zoom) is lowered
// to ordinary per-object x/y/scale tracks, so each plane moves by its own amount and nearer planes cover farther ones by draw order and alpha.
// Nothing here is a mesh, a rotation around objects or view synthesis. Fixed objects (captions, titles) stay in screen space.
//   plane multiplier  m(d)  = 0.2 + 0.8 d                 (pan shift = camera pan * m)
//   plane zoom        zd(d) = 1 + (zoom - 1) * m(d)       (zoom 1..1.5, about camera.anchor, default the frame centre)
import { valueAt } from './motion.mjs';
import { E, R, finish, fail, num, hexc, moveTrack } from './diagrams.mjs';

/** What each environment really contains, so a story's place or prop is covered only when it is drawn. */
export const ENV_FEATURES = Object.freeze({ garden: ['garden', 'field', 'tree', 'bush', 'bench', 'path', 'sky', 'hills'], classroom: ['classroom', 'room', 'desk', 'board', 'window', 'floor'], 'mountain-path': ['mountain', 'path', 'sky', 'hills', 'rock'] });
export const ENV_ANCHORS = Object.freeze({ garden: { bench: { x: 0.62, seatTopY: 0.704 }, walkLaneY: 0.82 }, classroom: { walkLaneY: 0.84 }, 'mountain-path': { walkLaneY: 0.82 } });
export const LAYER_LIMITS = Object.freeze({ panMax: 1, zoomMin: 1, zoomMax: 1.5, maxKeys: 24, maxObjectKeys: 120, multiplier: '0.2 + 0.8 * depth' });
const mult = (d) => 0.2 + 0.8 * d;
const hold = (c, id, prop, v) => ({ target: `${c.id}-${id}`, property: prop, interpolation: 'hold', keys: [{ frame: c.start, value: v }, { frame: c.end - 1, value: v }] });
const plane = (o, depth, span = 'x') => ({ ...o, depth, ...(span ? { span } : {}) });

/** Three original layered environments: distinct sky / far / middle / ground / foreground planes, a named walk lane and its anchors. */
const LANES = Object.freeze({ garden: { y: 0.82, depth: 0.55 }, classroom: { y: 0.84, depth: 0.55 }, 'mountain-path': { y: 0.82, depth: 0.55 } });
function environment(c, p) {
  const kind = p.kind ?? 'garden'; if (!LANES[kind]) fail('params.kind', Object.keys(LANES).join(' | '), kind, 'Choose a listed environment.');
  const o = [], tr = [], w = (px) => px / c.W, H = c.H, W = c.W;
  const rect = (id, x, y, ww, hh, fill, depth, span, line) => o.push(plane(R(c, id, x, y, ww, hh, fill, line ?? fill, line ? 3 : 1), depth, span));
  const ell = (id, x, y, wp, hp, fill, depth, line) => o.push(plane(E(c, id, x, y, wp, hp, fill, line ?? fill, line ? 3 : 1), depth, null));
  if (kind === 'garden') {
    rect('sky', 0.5, 0.3, 1.9, 0.62, '#BFE3F5', 0.02, 'x'); ell('sun', 0.8, 0.14, 0.12 * H, 0.12 * H, '#F9E79F', 0.05);
    [[0.05, 0.62], [0.5, 0.6], [0.95, 0.63]].forEach(([x, y], i) => ell(`hill${i}`, x, y, 0.8 * W, 0.34 * H, '#9BCB9B', 0.15));
    [0.2, 0.55, 0.85].forEach((x, i) => { rect(`trunk${i}`, x, 0.64, w(0.025 * H), 0.16, '#7B5B3A', 0.35, null); ell(`crown${i}`, x, 0.5, 0.2 * H, 0.2 * H, '#3E9B52', 0.35); });
    rect('ground', 0.5, 0.82, 1.95, 0.4, '#7DBE6A', 0.45, 'x'); rect('path', 0.5, 0.82, 1.95, 0.08, '#C9A86A', 0.5, 'x');
    [0.4, 0.88].forEach((x, i) => ell(`bush${i}`, x, 0.97, 0.3 * H * 1.1, 0.36 * H, '#2E7D32', 0.9, '#1B5E20'));
    rect('bseat', 0.62, 0.715, 0.17, 0.022, '#8D5B3A', 0.5, null, '#5D3A22'); rect('bback', 0.62, 0.64, 0.17, 0.02, '#8D5B3A', 0.48, null, '#5D3A22');
    [0.55, 0.69].forEach((x, i) => rect(`bleg${i}`, x, 0.77, 0.012, 0.09, '#5D3A22', 0.5, null));
  } else if (kind === 'classroom') {
    rect('wall', 0.5, 0.4, 1.9, 0.82, '#F5E6C8', 0.02, 'x'); rect('board', 0.3, 0.33, 0.32, 0.24, '#2E5D4B', 0.1, null, '#8D6E63');
    [0.7, 0.9].forEach((x, i) => rect(`win${i}`, x, 0.3, 0.12, 0.22, '#AED6F1', 0.12, null, '#FFFFFF'));
    rect('floor', 0.5, 0.85, 1.95, 0.4, '#B08D57', 0.3, 'x');
    [0.15, 0.45, 0.75].forEach((x, i) => rect(`desk${i}`, x, 0.7, 0.2, 0.07, '#8D6E63', 0.38, null));
    rect('front', 0.62, 1.0, 0.5, 0.4, '#6D4C41', 0.9, null, '#4E342E');
  } else {
    rect('sky', 0.5, 0.3, 1.9, 0.62, '#D6EAF8', 0.02, 'x');
    [0.1, 0.55, 1.0].forEach((x, i) => { o.push(plane(R(c, `peak${i}`, x, 0.55, (0.5 * H) / W, 0.5, '#8E9EAB', '#8E9EAB'), 0.1, null)); tr.push(hold(c, `peak${i}`, 'rotation', 45)); });
    [0.2, 0.8].forEach((x, i) => ell(`hill${i}`, x, 0.68, 0.7 * W, 0.28 * H, '#6B8E5A', 0.3));
    rect('ground', 0.5, 0.82, 1.95, 0.4, '#8DB580', 0.45, 'x'); rect('path', 0.5, 0.82, 1.95, 0.07, '#D2B48C', 0.5, 'x');
    [0.3, 0.85].forEach((x, i) => ell(`rock${i}`, x, 0.97, 0.28 * H, 0.34 * H, '#6D6D6D', 0.9, '#4A4A4A'));
  }
  return finish(c, o, tr, { kind, lane: LANES[kind], features: ENV_FEATURES[kind], anchors: { ...ENV_ANCHORS[kind], walkLane: LANES[kind].y, planes: [...new Set(o.map((x) => x.depth))].sort((a, b) => a - b) } });
}

/** A simple original figure that walks along a lane at one constant depth (no sudden draw-order change). Not a rigged actor. */
function walker(c, p) {
  const lane = LANES[p.environment ?? 'garden']; if (!lane) fail('params.environment', Object.keys(LANES).join(' | '), p.environment, 'Choose a listed environment.');
  const from = num(p.from, 'from', -0.5, 1.5), to = num(p.to, 'to', -0.5, 1.5), colour = hexc(p.color, 'color', '#2471A3'), hp = 0.22 * c.H, y = lane.y, d = p.depth === undefined ? lane.depth : num(p.depth, 'depth', 0.05, 0.85);
  const w0 = c.at(0.05), w1 = c.at(0.95), parts = [E(c, 'head', from, y - (0.88 * hp) / c.H, 0.2 * hp, 0.2 * hp, '#F5CBA7', '#6E4B2B', 2), R(c, 'torso', from, y - (0.55 * hp) / c.H, (0.26 * hp) / c.W, (0.38 * hp) / c.H, colour, '#1B2A41', 2, 0.3), R(c, 'legs', from, y - (0.17 * hp) / c.H, (0.2 * hp) / c.W, (0.34 * hp) / c.H, '#34495E', '#1B2A41', 2, 0.2)].map((x) => ({ ...x, depth: d }));
  return finish(c, parts, parts.map((x) => moveTrack(x.id, 'x', [{ frame: w0, value: from }, { frame: w1, value: to }])), { lane: y, depth: d, from, to });
}

export const LAYER_RECIPES = Object.freeze({
  'layered-environment': { title: 'Original layered environment: sky, far, middle, ground and foreground planes', build: environment, params: [{ name: 'kind', type: 'enum', note: 'garden | classroom | mountain-path' }], example: { recipeId: 'layered-environment', params: { kind: 'garden' } } },
  walker: { title: 'A simple original figure walking a lane at constant depth', build: walker, params: [{ name: 'environment', type: 'enum', note: 'garden | classroom | mountain-path' }, { name: 'from', type: 'number', required: true, note: 'world x, -0.5..1.5' }, { name: 'to', type: 'number', required: true, note: 'world x, -0.5..1.5' }, { name: 'color', type: 'colour', note: '#RRGGBB' }, { name: 'depth', type: 'number', note: '0.05..0.85; default the lane depth' }], example: { recipeId: 'walker', params: { environment: 'garden', from: 0.1, to: 0.9 } } },
});

const FRAME_OK = (f, sc) => Number.isInteger(f) && f >= sc.start && f < sc.end;
function camTrack(sc, list, name, lo, hi, interp, err) {
  if (list === undefined) return null;
  if (!Array.isArray(list) || list.length < 2 || list.length > LAYER_LIMITS.maxKeys) { err(`camera.${name}`, '2-24 keyframes', Array.isArray(list) ? list.length : typeof list, 'Give 2 to 24 keyframes.'); return null; }
  let last = -1, ok = true;
  list.forEach((k, i) => { if (!FRAME_OK(k?.frame, sc) || k.frame <= last) { err(`camera.${name}[${i}].frame`, `increasing integer in [${sc.start},${sc.end})`, k?.frame, 'Keep camera frames inside the scene, in order.'); ok = false; } else last = k.frame; if (!(typeof k?.value === 'number' && k.value >= lo && k.value <= hi)) { err(`camera.${name}[${i}].value`, `number ${lo}..${hi}`, k?.value, 'Keep the camera inside its bounds.'); ok = false; } });
  return ok ? { keys: list.map((k) => ({ frame: k.frame, value: k.value })), interpolation: interp } : null;
}

/** Lower one 2.5D scene in place: camera + depth -> plain x/y/scale tracks. `err(object, field, expected, actual, remedy)` records a refusal. */
export function lowerLayeredScene(sc, W, H, err) {
  const cam = sc.camera, e0 = (field, expected, actual, remedy) => err(null, field, expected, actual, remedy);
  const interp = cam?.interpolation ?? 'linear';
  if (cam !== undefined) {
    for (const k of Object.keys(cam)) if (!['pan', 'zoom', 'interpolation', 'anchor'].includes(k)) e0(`camera.${k}`, 'pan | zoom | interpolation | anchor', 'unknown field', 'Only pan and bounded zoom exist; rotation and perspective do not.');
    if (!['linear', 'ease-in-out'].includes(interp)) e0('camera.interpolation', 'linear | ease-in-out', interp, 'Use a listed value.');
    if (cam.anchor !== undefined && !(Array.isArray(cam.anchor) && cam.anchor.length === 2 && cam.anchor.every((v) => typeof v === 'number' && v >= 0 && v <= 1))) e0('camera.anchor', '[ax, ay] each 0..1', JSON.stringify(cam.anchor), 'Use [0.5, 0.5] for the centre.');
  }
  const pan = camTrack(sc, cam?.pan, 'pan', -LAYER_LIMITS.panMax, LAYER_LIMITS.panMax, interp, e0), zoom = camTrack(sc, cam?.zoom, 'zoom', LAYER_LIMITS.zoomMin, LAYER_LIMITS.zoomMax, interp, e0), [ax, ay] = cam?.anchor ?? [0.5, 0.5];
  const objects = sc.objects ?? [], tracks = sc.tracks ?? [], out = [];
  for (const o of objects) {
    if (o.fixed !== undefined && typeof o.fixed !== 'boolean') err(o.id, 'fixed', 'true | false', o.fixed, 'Use a boolean.');
    const fixed = o.fixed === true, span = o.span; delete o.fixed; delete o.span;
    if (fixed || (!pan && !zoom && !span)) continue;
    const mine = (p) => tracks.find((t) => t.target === o.id && t.property === p), tx = mine('x'), ty = mine('y'), isLine = o.type === 'line', d = o.depth ?? 0.5, m = mult(d);
    if (zoom && isLine) { err(o.id, 'type', 'a rect, ellipse, text or image on a zoomed plane', 'line', 'Lines cannot be scaled; draw it as a thin rect.'); continue; }
    if (zoom && mine('scale')) { err(o.id, 'scale', 'no own scale track on a zoomed plane', 'a scale track', 'The camera zoom owns scale on layered planes.'); continue; }
    const easing = interp === 'ease-in-out' || tx?.interpolation === 'ease-in-out' || ty?.interpolation === 'ease-in-out';
    let frames = [...new Set([...(pan?.keys ?? []), ...(zoom?.keys ?? []), ...(tx?.keys ?? []), ...(ty?.keys ?? [])].map((k) => k.frame))].sort((a, b) => a - b);
    if (!frames.length) frames = [sc.start];
    if (frames.length === 1 || (span && frames.length < 2)) frames = [...new Set([frames[0], sc.end - 1])].sort((a, b) => a - b);
    const base = frames.slice();
    if (base.length > LAYER_LIMITS.maxObjectKeys) { err(o.id, 'keys', `at most ${LAYER_LIMITS.maxObjectKeys} distinct key frames`, base.length, 'Use fewer camera and object keyframes on this plane.'); continue; }
    if (easing || zoom) { const step = Math.max(1, Math.ceil((base.at(-1) - base[0]) / 12)); for (let f = base[0]; f <= base.at(-1); f += step) frames.push(f); frames = [...new Set(frames)].sort((a, b) => a - b); while (frames.length > LAYER_LIMITS.maxObjectKeys) { const i = frames.findIndex((f) => !base.includes(f)); if (i < 0) break; frames.splice(i, 1); } }
    const ox = o.x ?? 0, oy = o.y ?? 0, [aw, ah] = o.anchor ?? [0.5, 0.5], c0 = isLine ? [0, 0] : [ox + (0.5 - aw) * o.w, oy + (0.5 - ah) * o.h];
    const xs = [], ys = [], ss = [];
    for (const f of frames) {
      const P = pan ? valueAt(pan, f) : 0, Z = zoom ? valueAt(zoom, f) : 1, zd = 1 + (Z - 1) * m, own = [tx ? valueAt(tx, f) - ox : 0, ty ? valueAt(ty, f) - oy : 0];
      let cx = c0[0] + own[0] - P * m, cy = c0[1] + own[1];
      if (zoom) { cx = ax + (cx - ax) * zd; cy = ay + (cy - ay) * zd; ss.push({ frame: f, value: zd }); }
      xs.push({ frame: f, value: ox + (cx - c0[0]) }); ys.push({ frame: f, value: oy + (cy - c0[1]) });
      if (span && !isLine) {
        const hw = (o.w * zd) / 2, hh = (o.h * zd) / 2, left = cx - hw, right = cx + hw, top = cy - hh, bottom = cy + hh;
        if (left > 1e-6 || right < 1 - 1e-6) err(o.id, 'span', 'the plane covers the frame left to right', `left edge ${left.toFixed(3)}, right edge ${right.toFixed(3)} at frame ${f}`, 'Widen the plane (draw art past the frame) or reduce the pan or zoom; an empty margin would show.');
        if (span === 'xy' && (top > 1e-6 || bottom < 1 - 1e-6)) err(o.id, 'span', 'the plane covers the frame top to bottom', `top edge ${top.toFixed(3)}, bottom edge ${bottom.toFixed(3)} at frame ${f}`, 'Make the plane taller or reduce the zoom.');
      }
    }
    const strip = (p) => { const i = tracks.findIndex((t) => t.target === o.id && t.property === p); if (i >= 0) tracks.splice(i, 1); };
    if (frames.length < 2) frames.push(sc.end - 1);
    if (frames.length >= 2) { strip('x'); strip('y'); out.push(moveTrack(o.id, 'x', xs.length >= 2 ? xs : [...xs, { ...xs[0], frame: sc.end - 1 }])); if (zoom || ty) out.push(moveTrack(o.id, 'y', ys.length >= 2 ? ys : [...ys, { ...ys[0], frame: sc.end - 1 }])); if (zoom) out.push(moveTrack(o.id, 'scale', ss)); }
  }
  sc.tracks = [...tracks, ...out]; delete sc.camera;
}
