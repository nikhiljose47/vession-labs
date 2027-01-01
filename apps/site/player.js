/* global window */
// Lazy native playback. Nothing here loads until a visitor presses Play: the player, codec and any optional solver modules are
// dynamic imports, so browsing the homepage and the category pages never fetches an engine runtime.
import { api } from './generation.js';

let current = null;
export function stopPlayer() { try { current?.destroy?.(); } catch { /* already gone */ } current = null; }

const runtimeModule = (name) => () => import(/* @vite-ignore */ `@vession/runtime/${name}`);
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Decode and play compiled lesson bytes inside `host`. Replaces any player already running. */
/** A chosen GPU look: a lighting preset, or the photographed profile built from the local surface files. */
async function gpuLook(look) {
  const gpu = await import('@vession/gpu3d');
  if (!look) return gpu;
  const realism = look.lighting === 'realism' ? await gpu.loadRealism((file) => api(`/api/surface/${file}`)) : undefined;
  const lighting = realism ? 'studio' : look.lighting;
  return { gpuAvailable: gpu.gpuAvailable, GpuSpatialRenderer: class extends gpu.GpuSpatialRenderer { constructor(el, options) { super(el, { ...options, lighting, realism }); } } };
}

/** `advanced` is a deliberate choice: creator previews (default) show the optional tools; visitor-facing pages pass false for the clean player. */
export async function playBytes(host, bytes, look = null, { advanced = true, questionPopup = false, tutorHelp = false, assetUrl = null, autoVoice = true } = {}) {
  stopPlayer();
  const [{ decodeLessonStrict }, player] = await Promise.all([import('@vession/codec'), import('@vession/player')]);
  const lesson = decodeLessonStrict(bytes);
  await player.ensureSimulationModule();
  await player.prepareLesson(lesson);
  const asset = async (id) => {
    const a = lesson.assets.find((x) => x.id === id);
    if (!a) return null;
    try { return new Uint8Array(await api(assetUrl ? assetUrl(hex(a.sha256)) : `/api/image-asset?sha=${hex(a.sha256)}`)); } catch { return null; }
  };
  const needs = new Set(lesson.metadata?.requiredCapabilities ?? []);
  const modules = {
    ...(needs.has('deformcache1') ? { loadDeform: runtimeModule('deform') } : {}),
    ...(needs.has('cloth1') ? { loadCloth: runtimeModule('cloth'), ...(window.innerWidth >= 1024 ? { clothProfile: 'desktop' } : {}) } : {}),
    ...(needs.has('particles1') ? { loadParticles: runtimeModule('particles') } : {}),
    ...(needs.has('coupling1') ? { loadCoupling: runtimeModule('coupling') } : {}),
    ...(needs.has('regions1') ? { loadRegions: runtimeModule('regions') } : {}),
    ...(needs.has('physics1') ? { loadPhysics: runtimeModule('physics'), loadRapier: () => import('@dimforge/rapier3d-deterministic-compat') } : {}),
    ...(needs.has('meshopt1') ? { loadMeshopt: async () => (await import('meshoptimizer')).MeshoptDecoder } : {}),
    ...(lesson.assets.some((a) => a.kind === 2) ? { resolveAudioAsset: asset } : {}),
  };
  host.replaceChildren();
  current = player.mountPlayer(host, lesson, { ...modules, showAdvancedControls: advanced, autoVoice, questionPopup, ...(tutorHelp ? { tutorHelp: {} } : {}), resolveImageAsset: asset, resolveModelAsset: asset, loadGpu: () => gpuLook(look) });
  return { lesson, controller: current };
}

/** Play a locally built demonstration by bundle name (a bare folder name; the server checks it again). */
export async function playBundle(host, name, options = {}) {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(name)) throw new Error('Unknown example.');
  const bytes = new Uint8Array(await api(`/api/bundle?name=${encodeURIComponent(name)}`));
  const out = await playBytes(host, bytes, null, options);
  out.controller.play?.();
  return out;
}
