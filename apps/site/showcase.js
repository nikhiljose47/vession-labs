/* global window, IntersectionObserver */
// Home-page showcase: one embedded Vession player (the shared @vession/player, via player.js) and a horizontally
// scrolling row of sample cards. Choosing a card switches the player in place; nothing navigates. Card text is
// written with textContent only (h()); sample data comes from /api/showcase, never from authored lesson text.
import { playBundle, stopPlayer } from './player.js';
import { h, icon } from './ui.js';

const fmt = (s) => { if (!Number.isFinite(s) || s <= 0) return ''; const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const featuredTitles = new Map([
  ['i15-1-theorem-2d', 'Explore the chords of a circle'],
  ['ad07-cube', 'Watch a cube puzzle being solved'],
  ['pa03-handover', 'See a person hand an object to a robot'],
  ['cloth-and-effects', 'Compare cloth, water, smoke and fire'],
]);
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * @param {Promise<Array<{group:string,bundle:string,title:string,video:string|null,seconds?:number}>|null>} itemsPromise
 * @param {(bundle:string) => string|null} categoryOf  use-case category title for a sample, if one is mapped
 */
export function showcaseSection(itemsPromise, categoryOf = () => null) {
  const host = h('div', { class: 'sc' }, h('p', { class: 'muted', role: 'status', text: 'Loading samples…' }));
  itemsPromise.then((items) => {
    if (!items?.length) {
      host.replaceChildren(h('div', { class: 'empty' }, h('p', { text: 'Playable samples are not available in this deployment.' }),
        h('p', { class: 'small', text: 'Samples play from demonstrations built on the workspace computer. Nothing is shown rather than a fake preview.' })));
      return;
    }
    const all = items.map((i) => ({ ...i, category: categoryOf(i.bundle) ?? i.group }));
    const featured = [...featuredTitles.keys()].map((id) => all.find((item) => item.bundle === id)).filter(Boolean);
    let filter = null; let active = null; let expanded = false; let token = 0;

    // ---- player frame ----
    const title = h('h3', { class: 'sc-title', id: 'sc-title' });
    const meta = h('p', { class: 'sc-meta' });
    const state = h('span', { class: 'sc-state', role: 'status' });
    const stage = h('div', { class: 'sc-stage player-host', role: 'region', 'aria-labelledby': 'sc-title' });
    const frame = h('div', { class: 'sc-frame' }, stage,
      h('div', { class: 'sc-info' }, h('div', {}, title, meta), state));

    // ---- filters, carousel, library ----
    const filters = h('div', { class: 'sc-filters', role: 'group', 'aria-label': 'Filter samples by category' });
    const track = h('ul', { class: 'sc-track', 'aria-label': 'Samples' });
    const prev = h('button', { class: 'sc-arrow', type: 'button', 'aria-label': 'Scroll samples left' }, '‹');
    const next = h('button', { class: 'sc-arrow', type: 'button', 'aria-label': 'Scroll samples right' }, '›');
    const page = (dir) => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: reduced() ? 'auto' : 'smooth' });
    prev.addEventListener('click', () => page(-1)); next.addEventListener('click', () => page(1));
    const arrows = () => { prev.disabled = track.scrollLeft <= 2; next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2; };
    track.addEventListener('scroll', arrows, { passive: true });
    window.addEventListener('resize', arrows);
    const more = h('button', { class: 'sc-more', type: 'button', 'aria-expanded': 'false' }, 'Show all samples');
    more.addEventListener('click', () => { expanded = !expanded; draw(); });

    const card = (s) => {
      const thumb = h('div', { class: 'sc-thumb' });
      if (s.video) {
        // preload=metadata plus a #t= fragment paints one still frame as the thumbnail without downloading the clip.
        const v = h('video', { muted: '', loop: '', playsinline: '', preload: 'metadata', 'aria-hidden': 'true', tabindex: '-1' });
        v.muted = true; v.src = `${s.video}#t=1`;
        thumb.append(v);
        if (!reduced()) { // preview moves only while the pointer is on the card
          thumb.addEventListener('pointerenter', () => { void v.play().catch(() => {}); });
          thumb.addEventListener('pointerleave', () => { v.pause(); });
        }
      } else thumb.append(icon('screen'));
      const playing = active?.bundle === s.bundle;
      const button = h('button', { class: 'sc-card', type: 'button', 'aria-pressed': String(playing), 'aria-label': `Play ${featuredTitles.get(s.bundle) ?? s.title}, ${s.category}${s.seconds ? `, ${fmt(s.seconds)}` : ''}` },
        thumb, h('span', { class: 'sc-badge', 'aria-hidden': 'true', text: playing ? 'Now playing' : '' }),
        s.seconds ? h('span', { class: 'sc-dur', 'aria-hidden': 'true', text: fmt(s.seconds) }) : null,
        h('span', { class: 'sc-cat', text: s.category }), h('span', { class: 'sc-name', text: featuredTitles.get(s.bundle) ?? s.title }));
      button.addEventListener('click', () => { void select(s, true); });
      return h('li', {}, button);
    };

    function draw() {
      const matches = filter ? all.filter((s) => s.category === filter) : all;
      const list = expanded ? matches : (filter || !featured.length ? matches : featured).slice(0, 4);
      track.classList.toggle('is-grid', expanded);
      track.replaceChildren(...list.map(card));
      more.textContent = expanded ? 'Show fewer' : `Show all samples (${matches.length})`;
      more.hidden = !expanded && matches.length <= list.length;
      more.setAttribute('aria-expanded', String(expanded));
      for (const b of filters.children) b.setAttribute('aria-pressed', String((b.dataset.cat || null) === filter));
      prev.hidden = next.hidden = expanded;
      // Keep the playing card in view inside the row (horizontal only, so the page itself never jumps).
      const on = track.querySelector('[aria-pressed="true"]')?.parentElement;
      if (on && !expanded && (on.offsetLeft < track.scrollLeft || on.offsetLeft + on.offsetWidth > track.scrollLeft + track.clientWidth)) track.scrollLeft = on.offsetLeft - 2;
      arrows();
    }

    async function select(s, user) {
      const mine = ++token; active = s;
      title.textContent = featuredTitles.get(s.bundle) ?? s.title;
      meta.textContent = [s.category, s.group !== s.category ? s.group : '', fmt(s.seconds)].filter(Boolean).join(' · ');
      state.textContent = 'Loading…';
      draw();
      stage.classList.add('is-loading');
      try {
        const { lesson } = await playBundle(stage, s.bundle, { advanced: false });
        if (mine !== token) return;
        if (!s.seconds && lesson?.metadata?.durationTicks) { s.seconds = lesson.metadata.durationTicks / 10; draw(); meta.textContent = [s.category, fmt(s.seconds)].join(' · '); }
        state.textContent = 'Playing';
        if (user) frame.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      } catch (error) {
        if (mine !== token) return;
        stopPlayer();
        stage.replaceChildren(h('p', { class: 'sc-error', text: `This sample could not be played: ${error.message}` }));
        state.textContent = '';
      } finally { if (mine === token) stage.classList.remove('is-loading'); }
    }

    const cats = [...new Set(all.map((s) => s.category))];
    filters.append(h('button', { class: 'pill', type: 'button', 'data-cat': '', onclick: () => { filter = null; draw(); } }, 'All'),
      ...cats.map((c) => h('button', { class: 'pill', type: 'button', 'data-cat': c, onclick: () => { filter = c; draw(); } }, c)));

    host.replaceChildren(frame,
      h('div', { class: 'sc-bar' }, filters, h('div', { class: 'sc-nav' }, prev, next)),
      track, h('div', { class: 'sc-foot' }, more));
    draw();
    // The first sample loads when the showcase comes near the viewport; it starts paused under reduced motion.
    const first = featured[0] ?? all[0];
    const start = () => { void select(first, false).then(() => { if (reduced()) stopAutoplay(stage); }); };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: '200px' });
      io.observe(frame);
    } else start();
  });
  return host;
}

function stopAutoplay(stage) {
  stage.querySelector('button[aria-label="Pause lesson"]')?.click();
}
