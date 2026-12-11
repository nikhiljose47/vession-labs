/** Shared browser harness HTML/JS used by both `tools/video/export.mjs` and `tools/assets/character-proof.mjs`. */

export function page(captions, [width, height], cinematic) {
  const caption = captions ? (height > width ? 150 : 64) : 0;
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>export</title>
<style>
html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:#fff;color:#000;font:16px/1.5 system-ui,sans-serif}
#player .vession-player{margin:0;padding:0;border:0;width:${width}px;max-width:none}
#player .vession-player>:not(.vp-stage):not(.vp-caption):not(style){display:none!important}
#player .vp-stage{height:${height - caption}px!important;min-height:0;border:0;margin:0}
#player .vp-caption{height:${caption}px;margin:0;padding:0 32px;overflow:hidden;display:${captions ? 'flex' : 'none'}!important;align-items:center;justify-content:center;text-align:center;font-size:20px;line-height:1.35}
#card{position:fixed;left:5%;right:5%;bottom:${caption + 16}px;max-height:60%;overflow:hidden;background:#fff;color:#000;border:2px solid #000;border-radius:8px;padding:14px 20px;font-size:20px;line-height:1.35;z-index:10}
#card[hidden],#pointer[hidden]{display:none}#card h2{font-size:22px;margin:0 0 8px}#card p{margin:4px 0}#card .right{font-weight:700;text-decoration:underline}
#pointer{position:fixed;width:36px;height:36px;margin:-18px 0 0 -18px;border:4px solid #0057b8;border-radius:50%;box-shadow:0 0 0 3px #fff;z-index:11;pointer-events:none}
*{transition:none!important;animation:none!important;caret-color:transparent}
${cinematic ? '[data-vp-interactive],#player :focus,#player :focus-visible{outline:none!important}#player .vp-spatial-ring{display:none!important}#player [data-vp-picked]:not(.vp-demo-pick){stroke:none!important}' : ''}
</style>
<script type="importmap">{"imports":{"katex":"/node_modules/katex/dist/katex.mjs","three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","@vession/codec":"/packages/codec/dist/index.js","@vession/player":"/packages/player/dist/index.js","@vession/runtime":"/packages/runtime/dist/index.js","@vession/runtime/spatial":"/packages/runtime/dist/spatial/index.js","@vession/runtime/deform":"/packages/runtime/dist/deform/index.js","@vession/runtime/cloth":"/packages/runtime/dist/cloth/index.js","@vession/runtime/particles":"/packages/runtime/dist/particles/index.js","@vession/runtime/regions":"/packages/runtime/dist/world/regions.js","@vession/runtime/world":"/packages/runtime/dist/world/index.js","@vession/runtime/coupling":"/packages/runtime/dist/coupling/index.js","@vession/runtime/physics":"/packages/runtime/dist/physics/index.js","@dimforge/rapier3d-deterministic-compat":"/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs","@vession/protocol":"/packages/protocol/dist/index.js","@vession/runtime/meshopt":"/packages/runtime/dist/spatial/meshopt.js","meshoptimizer":"/node_modules/meshoptimizer/meshopt_decoder.module.js","@vession/gpu3d":"/packages/gpu3d/dist/index.js"}}</script>
<div id="player"></div><div id="card" hidden></div><div id="pointer" hidden></div><script type="module" src="/page.js"></script>`;
}

export function pageScript({ skinProfile } = {}) {
  const skin = skinProfile ? `skinProfile: ${JSON.stringify(skinProfile)}, ` : '';
  return `import { decodeLessonStrict } from '@vession/codec';
import { mountPlayer, prepareLesson } from '@vession/player';
const errors = [];
const paint = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
window.addEventListener('error', (e) => errors.push(e.message));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
const card = document.getElementById('card');
const pointer = document.getElementById('pointer');
const line = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; card.append(el); };
async function start() {
  const lesson = decodeLessonStrict(new Uint8Array(await (await fetch('/lesson.ves')).arrayBuffer()));
  await prepareLesson(lesson);
  const host = document.getElementById('player');
  host.addEventListener('error', (e) => errors.push(e.detail?.message ?? 'player error'));
  host.addEventListener('asseterror', (e) => errors.push(e.detail?.message ?? 'asset error'));
  const asset = async (id) => { const r = await fetch('/asset/' + id); if (!r.ok) throw new Error('missing asset ' + id); return new Uint8Array(await r.arrayBuffer()); };
  const query = new URLSearchParams(location.search);
  const gpu = query.get('gpu') === '1';
  const ratio = Number(query.get('ratio')) || 2;
  const lighting = ['technical', 'explainer'].includes(query.get('lighting')) ? query.get('lighting') : 'studio';
  const loadGpu = async () => {
    const mod = await import('@vession/gpu3d');
    const realism = query.get('surfaces') === '1'
      ? await mod.loadRealism(async (file) => { const r = await fetch('/surfaces/' + file); if (!r.ok) throw new Error('missing surface file ' + file); return r.arrayBuffer(); })
      : undefined;
    class Native {
      constructor(host, options) {
        try { return new mod.GpuSpatialRenderer(host, { ...options, ${skin}maxPixelRatio: ratio, adaptive: false, lighting, realism }); }
        catch { return new mod.GpuSpatialRenderer(host, { ...options, ${skin}adaptive: false, lighting, realism }); }
      }
    }
    return { gpuAvailable: mod.gpuAvailable, GpuSpatialRenderer: Native };
  };
  const player = mountPlayer(host, lesson, { reducedMotion: false, resolveImageAsset: asset, resolveModelAsset: asset, ...(gpu ? { loadGpu } : {}),
    // Optional runtime modules: the player imports one only when this lesson names that kind of asset.
    loadDeform: () => import('@vession/runtime/deform'), loadCloth: () => import('@vession/runtime/cloth'), clothProfile: 'desktop', loadParticles: () => import('@vession/runtime/particles'), loadCoupling: () => import('@vession/runtime/coupling'), loadPhysics: () => import('@vession/runtime/physics'), loadRapier: () => import('@dimforge/rapier3d-deterministic-compat'), loadMeshopt: async () => (await import('meshoptimizer')).MeshoptDecoder, ktx2TranscoderPath: '/node_modules/three/examples/jsm/libs/basis/', loadRegions: () => import('@vession/runtime/regions'), regionProfile: 'desktop', ...(query.get('clip') === '1' ? { clipSpatialToBoard: true } : {}) });
  let completed = null;
  host.addEventListener('interaction', (e) => { if (e.detail.how === 'completed') completed = e.detail.interactionId; });
  await document.fonts.ready;
  const busy = () => player.pendingImageUrls.size + player.pendingModels.size > 0 || player.gpuState === 'loading' || player.regionState === 'loading'
    || [...player.deformState.values(), ...player.clothState.values(), ...player.particleState.values()].includes('loading')
    || [...(player.gpu?.models?.entries?.values() ?? [])].some((m) => m.state === 'loading')
    || (!!player.coupling && !player.coupling.world && !errors.length);
  const settle = async () => {
    await paint();
    // Images, models and the GPU adapter load on first sight; never record a half-drawn frame.
    for (let i = 0; busy(); i++) { if (i > 900) throw new Error('an asset did not finish loading'); await paint(); }
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
    if (errors.length) throw new Error(errors.join('; '));
  };
  // A demonstration may move the drawing; whatever it touched is put back before the lesson goes on.
  let demo = null;
  const restore = () => {
    if (!demo) return;
    delete player.interaction.update;
    player.interaction.reset();
    for (const [el, name, value] of demo.saved) { if (value === null) el.removeAttribute(name); else el.setAttribute(name, value); }
    demo = null;
  };
  const clear = () => { restore(); card.hidden = true; pointer.hidden = true; card.replaceChildren(); };
  const seek = async (seconds) => { clear(); await player.seek(seconds); if (cinematic) player.interaction.reset(); await settle(); };
  const cinematic = query.get('clean') === '1';
  window.__frame = async (seconds) => {
    await seek(seconds);
    const canvas = player.gpu?.canvas;
    return { state: player.gpuState, width: canvas?.width ?? 0, height: canvas?.height ?? 0 };
  };
  window.__question = (q, revealed, left) => {
    card.replaceChildren(); card.hidden = false;
    line('h2', q.prompt);
    q.choices.forEach((text, i) => {
      const right = revealed && q.right.includes(i);
      line('p', String.fromCharCode(65 + i) + '. ' + text + (right ? '  (correct)' : ''), right ? 'right' : '');
    });
    if (revealed) { line('p', 'Answer: ' + q.answer, 'right'); line('p', q.explanation); }
    else line('p', 'Pause and think: ' + left);
    return paint();
  };

  // Demonstrations drive the player's own interaction controller to the authored goal, so its own rule judges them.
  // Each pose is a function of progress alone. Only this export page does this; the player is unchanged.
  const element = (id) => player.stage.querySelector('[data-object-id="' + id + '"]');
  const mix = (a, b, t) => a + (b - a) * t;
  window.__demoStart = async (seconds, id, prompt) => {
    await seek(seconds);
    const frame = player.interactionFrame;
    const found = frame.state.interactions.find((item) => item.id === id);
    // The persist flag on this copy only keeps the reached pose on screen.
    const d = found ? { ...found, flags: found.flags | 8 } : null;
    demo = { d, prompt, message: '', done: false, saved: [], start: null };
    completed = null;
    if (!d) return;
    const controller = player.interaction;
    const original = Object.getPrototypeOf(controller).update;
    controller.update = (scene, list, blocking, exists) => original.call(controller, scene, [d], d.id, exists);
    controller.update(frame.sceneId, [d], d.id, () => true);
    const el = element(d.objectId);
    if (el) for (const name of ['transform', 'x1', 'y1', 'x2', 'y2']) demo.saved.push([el, name, el.getAttribute(name)]);
    if (d.mode === 5) demo.start = controller.startChordD();
    if (d.mode === 6) demo.start = [...player.three.orientations.get(d.objectId) ?? sampleOrientation(d.objectId)];
    if (d.mode === 8) demo.start = player.interaction.host.simVariable(d.targetId, d.snapRadius);
  };
  const sampleOrientation = (id) => player.interaction.host.orientation(id);
  const goalOffset = (d) => {
    const c = player.interaction;
    if (d.mode === 3) {
      const a = c.el.getBoundingClientRect(), b = c.targetEl.getBoundingClientRect(), scale = Math.abs(c.parentMatrix().a);
      return { x: (b.x + b.width / 2 - a.x - a.width / 2) / scale, y: (b.y + b.height / 2 - a.y - a.height / 2) / scale };
    }
    // A free move has no authored goal: take the longer way the bounds and axis allow.
    const tries = [[60, 0], [-60, 0], [0, 60], [0, -60]].map(([x, y]) => c.clamp(x, y));
    return tries.sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y))[0];
  };
  const pose = (d, t) => {
    const c = player.interaction;
    if (c.current?.id !== d.id) return;
    if ((d.mode === 2 || d.mode === 3) && c.el) {
      demo.goal ??= goalOffset(d);
      c.offset = { x: demo.goal.x * t, y: demo.goal.y * t };
      c.lastValid = { ...c.offset };
      c.applyOffset();
    } else if (d.mode === 5) c.setChord(mix(demo.start, 0, t));
    else if (d.mode === 6) c.rotateTo(demo.start[0] + (d.snapRadius * 10 || 900) * t + (t === 1 ? 10 : 0), demo.start[1]);
    else if (d.mode === 8 && demo.start) {
      const v = demo.start;
      const goal = v.maxMilli - v.valueMilli >= v.valueMilli - v.minMilli ? v.maxMilli : v.minMilli;
      c.host.setSimVariable(d.targetId, d.snapRadius, Math.round(mix(v.valueMilli, goal, t)));
    } else if (d.mode === 7 && t === 1) {
      // Turn the solid until the wanted face is visible, then choose it.
      const find = () => c.faceElements().find((f) => f.getAttribute('data-solid-face') === c.wantedFace());
      for (const [yaw, pitch] of [[null, null], [300, 300], [1200, 300], [2100, 300], [3000, 300], [300, -300], [2100, -300]]) {
        if (yaw !== null) c.host.setOrientation(d.objectId, [yaw, pitch]);
        const face = find();
        if (face) { c.highlightFace(face); face.classList.add('vp-demo-pick'); break; }
      }
    }
  };
  const conclude = (d) => {
    const c = player.interaction;
    if (c.current?.id !== d.id) return;
    if (d.mode === 1 || d.mode === 4) element(d.objectId)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    else if (d.mode === 2 || d.mode === 8) c.finish('completed', d.successStringId);
    else if (d.mode === 3) c.dropOnTarget();
    else if (d.mode === 5) c.evaluateChord();
    else if (d.mode === 6) c.evaluateSolid(true);
    else if (d.mode === 7) c.judgeFace();
  };
  window.__demo = async (progress) => {
    const d = demo.d;
    if (d && !demo.done) {
      if (progress >= 0.2) pose(d, Math.min(1, (progress - 0.2) / 0.45));
      if (progress >= 0.7) { pose(d, 1); conclude(d); demo.done = true; }
    }
    const bar = player.interaction.message?.textContent ?? '';
    if (demo.done && bar && bar !== demo.prompt) demo.message = bar;
    card.replaceChildren(); card.hidden = false;
    line('h2', 'Try it: ' + demo.prompt);
    if (demo.message) line('p', demo.message);
    const live = d && element(d.objectId);
    pointer.hidden = !live || demo.done;
    if (!pointer.hidden) {
      const r = live.getBoundingClientRect();
      pointer.style.left = (r.x + r.width / 2) + 'px';
      pointer.style.top = (r.y + r.height / 2) + 'px';
    }
    await settle();
    return !d ? 'missing' : !demo.done ? 'pending' : completed === d.id || d.mode === 4 ? 'reached' : 'not reached';
  };
}
window.__ready = start().then(() => '', (e) => String(e?.message ?? e));
`;
}

export const PAGE_JS = pageScript();
