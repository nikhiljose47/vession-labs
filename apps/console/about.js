/* global document, window, fetch, location, setTimeout, clearTimeout, addEventListener, IntersectionObserver */
// About Vession: small enhancements. The page is complete without this script.
// No innerHTML; text from the server is written with textContent.
const doc = document;
const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const token = doc.querySelector('meta[name="console-token"]')?.content ?? '';

// Release facts come from the local Console server, which reads package.json and the capability registry.
fetch('/api/about', { headers: { 'x-console-token': token } })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error('about unavailable'))))
  .then((meta) => {
    const parts = [];
    if (meta.runtime) parts.push(`runtime ${meta.runtime}`);
    if (meta.player) parts.push(`player ${meta.player}`);
    if (meta.wire) parts.push(`wire ${meta.wire}${meta.capability ? ` + ${meta.capability}` : ''}`);
    if (parts.length) doc.getElementById('meta-line').textContent = `Packages: ${parts.join(' · ')}.`;
    // A CTA that cannot work is removed rather than left as a dead link.
    if (!meta.demo) for (const a of doc.querySelectorAll('a[href="/dev?demo=1"]')) a.remove();
  })
  .catch(() => { /* version line is optional; omit it */ });

// Tabs: one section at a time, chosen by the address (#log), so links and Back keep working. Without this script the page is one long page.
const tabs = [...doc.querySelectorAll('.top nav a[href^="#"]')], parts = [...doc.querySelectorAll('main > section, body > section')];
const tabOf = (el) => el?.dataset.tab ?? el?.id;
function showTab() {
  const target = doc.getElementById(location.hash.slice(1)), asked = tabOf(target?.closest('main > section, body > section')), id = tabs.some((a) => a.hash === `#${asked}`) ? asked : tabs[0].hash.slice(1);
  for (const s of parts) { s.hidden = tabOf(s) !== id; if (!s.hidden) s.classList.add('in'); } // shown at once: a very long section never reaches the reveal threshold
  for (const a of tabs) { if (a.hash === `#${id}`) { a.setAttribute('aria-current', 'true'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else a.removeAttribute('aria-current'); }
  if (target && !parts.includes(target)) target.scrollIntoView(); else window.scrollTo(0, 0);
}
if (tabs.length) { addEventListener('hashchange', showTab); addEventListener('load', showTab); showTab(); }

// One-time reveal on entering the viewport. Skipped for reduced motion or without IntersectionObserver.
if (!reduce && 'IntersectionObserver' in window) {
  const sections = [...doc.querySelectorAll('main section.reveal')];
  doc.documentElement.classList.add('js-reveal');
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
  }, { threshold: 0.08 });
  for (const s of sections) seen.observe(s);
  // A section addressed by a link or already past must never stay hidden.
  addEventListener('hashchange', () => doc.getElementById(location.hash.slice(1))?.classList.add('in'));
}

// Animated preview: finite, user-controlled, never audio.
const svg = doc.getElementById('preview-svg');
const replay = doc.getElementById('pv-replay');
const pause = doc.getElementById('pv-pause');
const note = doc.getElementById('pv-note');
if (svg && replay && pause) {
  const setPaused = (on) => {
    svg.classList.toggle('paused', on);
    pause.setAttribute('aria-pressed', String(on));
    pause.textContent = on ? 'Resume' : 'Pause';
    pause.setAttribute('aria-label', on ? 'Resume the animation' : 'Pause the animation');
  };
  const play = () => {
    setPaused(false);
    svg.classList.remove('run');
    void svg.getBoundingClientRect(); // restart the CSS animations
    svg.classList.add('run');
    note.textContent = 'Playing…';
    clearTimeout(play.timer);
    play.timer = setTimeout(() => { note.textContent = 'Finished. Press Replay to watch again.'; }, 5000);
  };
  if (reduce) {
    replay.disabled = true;
    pause.disabled = true;
    note.textContent = 'Reduced motion is on, so this is a still frame.';
  } else {
    replay.addEventListener('click', play);
    pause.addEventListener('click', () => setPaused(!svg.classList.contains('paused')));
    // Starts once when first seen; it never starts audio or the demo.
    if ('IntersectionObserver' in window) {
      const once = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { once.disconnect(); play(); }
      }, { threshold: 0.6 });
      once.observe(svg);
    }
  }
}
