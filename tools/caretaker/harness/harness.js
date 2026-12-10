// Review harness: mounts one lesson and exposes exact-tick seeking and objective measurements.
// Runs only in the headless review browser, which can reach loopback and nothing else.
import { decodeLessonStrict } from '@vession/codec';
import { ensureSimulationModule, mountPlayer, prepareLesson } from '@vession/player';

const errors = [];
window.addEventListener('error', (event) => errors.push(`error: ${event.message}`));
window.addEventListener('unhandledrejection', () => errors.push('unhandled rejection'));

const frames = (n) => new Promise((resolve) => { const step = (left) => (left <= 0 ? resolve() : requestAnimationFrame(() => step(left - 1))); step(n); });
const luminance = ([r, g, b]) => {
  const channel = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const parseColor = (text) => { const m = /rgba?\(([^)]+)\)/.exec(text); return m ? m[1].split(',').slice(0, 3).map((v) => Number(v.trim())) : null; };
const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none' && el.getAttribute('display') !== 'none';

let player = null;
let sceneIndex = 0;

async function ready() {
  await ensureSimulationModule(); // review harness: any lesson may be loaded (ADR 0070 phase A); not top-level, so window.__ready stays synchronous
  const bytes = new Uint8Array(await (await fetch('/lesson.ves')).arrayBuffer());
  const lesson = decodeLessonStrict(bytes);
  await prepareLesson(lesson);
  const host = document.getElementById('player');
  player = mountPlayer(host, lesson, { reducedMotion: false, loadGpu: () => import('@vession/gpu3d') });
  host.addEventListener('scenechange', (event) => { sceneIndex = event.detail.sceneIndex; });
  host.addEventListener('error', (event) => errors.push(`player: ${event.detail?.message ?? 'error'}`));
  await frames(2);
  return true;
}

async function seek(tick) {
  await player.seek(tick / 10); // the player works in seconds; one tick is 100 ms
  await frames(3);
  return true;
}

/** The semantic state at this moment: objects present and the text shown. Machine readable evidence. */
function snapshot(tick) {
  const objects = [...document.querySelectorAll('#player [data-object-id]')].map((el) => {
    const rect = el.getBoundingClientRect();
    return { id: Number(el.getAttribute('data-object-id')), tag: el.tagName.toLowerCase(), visible: visible(el),
      text: el.namespaceURI.includes('svg') ? (el.tagName === 'text' ? el.textContent : undefined) : el.textContent?.slice(0, 300),
      rect: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)] };
  });
  return { tick, sceneIndex, viewport: [innerWidth, innerHeight], objects };
}

/** Objective layout, readability and contrast measurements (spec 04 section 5, spec 08 budgets). */
function measure() {
  const out = { overflow: null, circles: [], smallDiagramText: [], smallBodyText: [], contrast: [], clipped: [], errors: errors.splice(0) };
  if (document.documentElement.scrollWidth > innerWidth + 1) out.overflow = { scrollWidth: document.documentElement.scrollWidth, innerWidth };
  const svg = document.querySelector('#player svg');
  const svgRect = svg?.getBoundingClientRect();
  for (const el of document.querySelectorAll('#player [data-object-id]')) {
    if (!visible(el)) continue;
    const id = Number(el.getAttribute('data-object-id'));
    const rect = el.getBoundingClientRect();
    const svgShape = el.namespaceURI.includes('svg');
    if (svgShape && el.tagName === 'circle' && rect.width > 0 && rect.height > 0) {
      const off = Math.abs(rect.width - rect.height) / Math.max(rect.width, rect.height);
      if (off > 0.01) out.circles.push({ id, widthPx: +rect.width.toFixed(2), heightPx: +rect.height.toFixed(2) });
    }
    if (svgShape && svgRect && rect.width > 0 && (rect.left < svgRect.left - 2 || rect.top < svgRect.top - 2 || rect.right > svgRect.right + 2 || rect.bottom > svgRect.bottom + 2)) {
      out.clipped.push({ id, tag: el.tagName });
    }
    const isText = svgShape ? el.tagName === 'text' : true;
    if (!isText || !(el.textContent ?? '').trim()) continue;
    const style = getComputedStyle(el);
    let sizePx = parseFloat(style.fontSize);
    if (svgShape) sizePx *= el.getScreenCTM()?.a ?? 1;
    const label = (el.textContent ?? '').trim().slice(0, 40);
    if (svgShape && sizePx < 12) out.smallDiagramText.push({ id, sizePx: +sizePx.toFixed(1), label });
    if (!svgShape && sizePx < 14) out.smallBodyText.push({ id, sizePx: +sizePx.toFixed(1), label });
    const rgb = parseColor(svgShape ? style.fill : style.color);
    if (rgb) {
      const ratio = 1.05 / (luminance(rgb) + 0.05);
      const bold = Number(style.fontWeight) >= 700;
      const large = sizePx >= 24 || (bold && sizePx >= 18.66);
      if (ratio < (large ? 3 : 4.5)) out.contrast.push({ id, ratio: +ratio.toFixed(2), label });
    }
  }
  return out;
}

window.__review = { ready, seek, snapshot, measure };
window.__ready = ready().then(() => true, (error) => { errors.push(`load: ${error.message}`); return false; });
