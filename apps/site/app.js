/* global document, window, history, location, sessionStorage, navigator, queueMicrotask, URLSearchParams, setTimeout, Blob, URL, IntersectionObserver */
// Vession public site: router, home, category and use-case pages, role pages and the guided creation wizard.
// All content comes from registry.mjs; all visitor and AI text is written with textContent only.
import { AUDIENCES, AUDIENCE_ENTRIES, CATEGORIES, DURATIONS, FAMILIES, LANGUAGES, NARRATIONS, OUTPUTS, ROLES, THEMES, allUses, findCategory, findUse, pathFor, searchCategories } from './registry.mjs';
import { LIMITS, SOURCE_FILE_MAX_BYTES, SOURCE_FILE_TYPES, newDraft, outlineChecks, outlineIsReady, outlineTotal, sanitizeDraft, sanitizeOutline, starterOutline, stepErrors } from './brief.mjs';
import { PROVIDERS, api, providerById } from './generation.js';
import { playBundle, playBytes, stopPlayer } from './player.js';
import { chordIllustration, h, icon, mark, toast } from './ui.js';

const $ = (id) => document.getElementById(id);
const main = $('main');
const STEP_NAMES = ['Your idea', 'Audience and look', 'Scene plan', 'Create', 'Preview and export'];
const SHELL_PATHS = /^\/(?:create(?:\/|$)|for\/|$)/;

// ---- legacy links: the Console now lives at /console ---------------------------------------------------
(() => {
  const legacyHash = ['#drop', '#lessons', '#create-box'].includes(location.hash);
  const legacyQuery = location.pathname === '/' && /[?&](?:demo|bundle)=/.test(location.search);
  if (legacyHash || legacyQuery) location.replace(`/console${location.search}${location.hash}`);
})();
window.addEventListener('hashchange', () => { if (location.pathname === '/' && ['#drop', '#lessons', '#create-box'].includes(location.hash)) location.replace(`/console${location.hash}`); });

// ---- draft storage: text fields survive back/refresh in this tab only; pasted source text is never stored -----
const DRAFT_KEY = 'vession.site.drafts.v1';
const drafts = new Map(); const results = new Map(); const memory = new Map(); // memory: per-draft source file name
try { for (const [k, v] of Object.entries(JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}'))) { const d = sanitizeDraft(v); if (d) drafts.set(k, d); } } catch { /* storage optional */ }
function persist() {
  try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(Object.fromEntries([...drafts].map(([k, d]) => [k, { ...d, source: '' }])))); } catch { /* storage optional */ }
}
const draftFor = (cat, use) => { const key = `${cat}/${use}`; if (!drafts.has(key)) drafts.set(key, newDraft(cat, use)); return drafts.get(key); };

// ---- examples (workspace API; absent on a public deployment, then shown honestly) --------------------------
let examplesPromise = null;
const loadExamples = () => (examplesPromise ??= api('/api/showcase').then((r) => r.items ?? []).catch(() => null));
const usesForExample = (bundle) => allUses().filter(({ use }) => (use.exampleIds ?? []).includes(bundle));

// ---- shell -----------------------------------------------------------------------------------------------
const NAV = [['Explore use cases', '/create'], ['Examples', '/#examples'], ['How it works', '/#how'], ['For teams', '/for/team']];
// Everything that is not public marketing lives in one menu: workspace, developer and private tools (local server only).
const TOOLS = [['Console (workspace)', '/console', 'Compile, check and export lessons'], ['Dev mode', '/dev', 'Full-tools layout'], ['Intelligence Studio', '/intelligence', 'Private knowledge workflow'],
  ['Showcase', '/showcase/', 'Review page for built demonstrations'], ['Release log', '/about#log', 'What shipped and its limits'], ['About the engine', '/about', 'How Vession works']];
function toolsMenu() {
  return h('details', { class: 'tools' }, h('summary', { class: 'btn sm quiet' }, 'Workspace'),
    h('div', { class: 'tools-pop', role: 'group', 'aria-label': 'Workspace and developer tools' },
      TOOLS.map(([t, href, d]) => h('a', { href }, h('strong', { text: t }), h('span', { text: d }))),
      h('p', { class: 'small muted', text: 'Local tools: they open only on the computer running Vession and are access-controlled by it.' })));
}
function renderShell() {
  const nav = h('nav', { class: 'nav', id: 'nav', 'aria-label': 'Primary' }, NAV.map(([t, href]) => h('a', { href, text: t })));
  $('top').replaceChildren(h('div', { class: 'wrap' },
    h('a', { class: 'brand', href: '/', 'aria-label': 'Vession home' }, mark(), 'Vession'), nav,
    toolsMenu(), h('a', { class: 'devsw', href: '/dev', 'aria-label': 'Dev mode is off. Turn on' }, 'Dev mode', h('span', { class: 'track', 'aria-hidden': 'true' })), h('a', { class: 'btn primary sm', href: '/create', text: 'Create with Vession' }),
    h('button', { class: 'btn sm menu-btn', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'nav', onclick: (e) => { const open = nav.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(open)); } }, 'Menu')));
  $('foot').replaceChildren(h('div', { class: 'wrap' }, h('div', { class: 'row' },
    h('div', {}, h('strong', { text: 'Vession' }), h('p', { class: 'small', text: 'A visual creation engine for lessons, explainers, stories and demonstrations.' })),
    h('ul', {}, [['Use cases', '/create'], ['Examples', '/#examples'], ['How it works', '/#how'], ['Workspace (Console)', '/console'], ['Dev mode', '/dev'], ['About the engine', '/about']].map(([t, href]) => h('li', {}, h('a', { href, text: t })))))));
}

// ---- router ----------------------------------------------------------------------------------------------
function parse(path) {
  const p = path.replace(/\/+$/, '') || '/';
  if (p === '/') return { view: 'home' };
  const m = p.split('/').filter(Boolean);
  if (m[0] === 'for' && m.length === 2) return { view: 'role', role: m[1] };
  if (m[0] === 'create') {
    if (m.length === 1) return { view: 'index' };
    if (m[1] === 'brief' && m.length === 2) return { view: 'picker' };
    if (m.length === 2) return { view: 'category', cat: m[1] };
    if (m.length === 3) return { view: 'use', cat: m[1], use: m[2] };
    if (m.length === 4 && m[3] === 'brief') return { view: 'wizard', cat: m[1], use: m[2] };
  }
  return { view: 'notfound' };
}
let renderToken = 0;
export function go(url, { replace = false } = {}) {
  const target = new URL(url, location.origin);
  history[replace ? 'replaceState' : 'pushState']({}, '', target.pathname + target.search + target.hash);
  return render();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  const u = new URL(a.href, location.origin);
  if (u.origin !== location.origin || !SHELL_PATHS.test(u.pathname)) return;
  e.preventDefault(); $('nav')?.classList.remove('open');
  go(u.pathname + u.search + u.hash);
});
window.addEventListener('popstate', () => render({ keepScroll: true }));

function announce(title, { focus = true } = {}) {
  document.title = `${title} — Vession`;
  $('live').textContent = title;
  if (focus) main.focus({ preventScroll: true });
}

async function render({ keepScroll = false } = {}) {
  const token = ++renderToken; stopPlayer();
  const route = parse(location.pathname);
  main.replaceChildren();
  const views = { home: viewHome, index: viewIndex, picker: viewPicker, category: viewCategory, use: viewUse, role: viewRole, wizard: viewWizard, notfound: viewNotFound };
  const node = await views[route.view](route, token);
  if (token !== renderToken || !node) return;
  main.replaceChildren(node);
  if (!keepScroll) window.scrollTo(0, 0);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  if (route.view === 'wizard' && node.dataset.after) { /* wizard handles its own focus */ }
}

// ---- shared pieces -------------------------------------------------------------------------------------------
const crumbs = (items) => h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, items.map((it, i) => [i ? ' / ' : '', it.href ? h('a', { href: it.href, text: it.text }) : h('span', { 'aria-current': 'page', text: it.text })]));
const pageHead = (title, lead) => h('div', { class: 'page-head' }, h('h1', { text: title }), lead ? h('p', { text: lead }) : null);

function categoryCard(c) {
  return h('li', {}, h('div', { class: 'card' }, icon(c.icon),
    h('h3', {}, h('a', { href: pathFor(c.id), text: c.title })), h('p', { text: c.card }),
    h('ul', { class: 'chips', 'aria-label': 'Example ideas' }, c.uses[0].intents.slice(0, 1).concat(c.uses[1]?.intents.slice(0, 1) ?? []).map((t) => h('li', { text: t }))),
    h('span', { class: 'go', 'aria-hidden': 'true', text: `Explore ${c.title} →` })));
}
function useCard(c, u) {
  return h('li', {}, h('div', { class: 'card' }, h('h3', {}, h('a', { href: pathFor(c.id, u.id), text: u.title })), h('p', { text: u.description }),
    h('ul', { class: 'chips', 'aria-label': 'Suggested ideas' }, u.intents.slice(0, 2).map((t) => h('li', { text: t }))),
    h('span', { class: 'go', 'aria-hidden': 'true', text: 'Use this template →' })));
}

// Stretch a card's main link over the whole card (one link per card, no nested controls).
const style = document.createElement('style');
style.textContent = '.card h3 a{text-decoration:none}.card h3 a::after{content:"";position:absolute;inset:0;border-radius:var(--radius)}';
document.head.append(style);

function exampleCard(ex, { onPlay }) {
  const uses = usesForExample(ex.bundle);
  return h('li', { class: 'example' }, h('div', { class: 'thumb' }, icon('screen')),
    h('div', { class: 'body' }, h('span', { class: 'badge', text: ex.group }), h('h3', { text: ex.title }),
      h('p', { class: 'small muted', text: `Native Vession playback${ex.video ? ' · MP4 preview built locally' : ''}. A Vession demonstration, not a customer result.` }),
      h('div', { class: 'row' }, h('button', { class: 'btn sm primary', type: 'button', onclick: (e) => onPlay(ex, e.currentTarget) }, 'Play example'),
        uses[0] ? h('a', { class: 'btn sm', href: `${pathFor(uses[0].category.id, uses[0].use.id)}/brief`, text: 'Create something like this' }) : null)));
}

function examplesSection({ filterable = true, limit = 6, use = null } = {}) {
  const host = h('div', {}); const status = h('p', { class: 'muted', role: 'status', text: 'Loading examples…' });
  host.append(status);
  loadExamples().then((items) => {
    status.remove();
    if (!items) { host.append(h('div', { class: 'empty' }, h('p', { text: 'Playable examples are not available in this deployment.' }), h('p', { class: 'small', text: 'Examples play from demonstrations built on the workspace computer. Nothing is shown rather than a fake preview.' }))); return; }
    let list = use ? items.filter((i) => (use.exampleIds ?? []).includes(i.bundle)) : items;
    if (list.length === 0) { host.append(h('div', { class: 'empty' }, h('p', { text: 'No demonstration has been built for this use case yet.' }), h('p', { class: 'small', text: 'You can still create one: the guided brief below works without an example.' }))); return; }
    const viewer = h('div', { class: 'viewer', hidden: true }); const grid = h('ul', { class: 'examples' });
    const filters = h('div', { class: 'filters', role: 'group', 'aria-label': 'Filter examples by use case' });
    const draw = (cat) => {
      const shown = (cat ? list.filter((i) => usesForExample(i.bundle).some(({ category }) => category.id === cat)) : list).slice(0, limit);
      grid.replaceChildren(...(shown.length ? shown.map((ex) => exampleCard(ex, { onPlay: play })) : [h('li', { class: 'empty', text: 'No example for this filter yet.' })]));
      for (const b of filters.children) b.setAttribute('aria-pressed', String((b.dataset.cat ?? '') === (cat ?? '')));
    };
    async function play(ex, btn) {
      viewer.hidden = false; viewer.replaceChildren(h('header', {}, h('strong', { text: ex.title }), h('button', { class: 'btn sm', type: 'button', onclick: () => { stopPlayer(); viewer.hidden = true; btn?.focus(); } }, 'Close')), h('div', { class: 'player-host', role: 'region', 'aria-label': `Player: ${ex.title}`, text: 'Loading player…' }));
      viewer.scrollIntoView({ block: 'nearest' });
      try { await playBundle(viewer.querySelector('.player-host'), ex.bundle); } catch (error) { viewer.querySelector('.player-host').textContent = `This example could not be played: ${error.message}`; }
    }
    if (filterable && !use) {
      const cats = [...new Set(list.flatMap((i) => usesForExample(i.bundle).map(({ category }) => category.id)))];
      filters.append(h('button', { class: 'pill', type: 'button', 'aria-pressed': 'true', 'data-cat': '', onclick: () => draw(null) }, 'All'),
        ...cats.map((id) => h('button', { class: 'pill', type: 'button', 'aria-pressed': 'false', 'data-cat': id, onclick: () => draw(id) }, findCategory(id).title)));
      host.append(filters);
    }
    host.append(viewer, grid); draw(null);
  });
  return host;
}

// ---- views -----------------------------------------------------------------------------------------------
function viewHome() {
  announce('Turn ideas into visual experiences', { focus: false });
  const intent = h('input', { type: 'search', id: 'intent', placeholder: 'e.g. Explain how a gearbox works', maxlength: '160', autocomplete: 'off' });
  const stage = h('div', { class: 'stage' },
    h('div', { class: 'stage-bar' }, h('span', { text: 'Vession example' }), h('span', { class: 'badge', text: 'Native playback' })),
    h('div', { class: 'stage-body', id: 'hero-stage' }, chordIllustration()),
    h('div', { class: 'stage-foot' }, h('span', { id: 'hero-cap', text: 'Illustration: a chord of a circle. Press play to open a real Vession example.' }),
      h('button', { class: 'btn sm', type: 'button', id: 'hero-play', onclick: () => startHero() }, 'Play a real example')));
  async function startHero() {
    const btn = $('hero-play'); const body = $('hero-stage'); if (!btn || btn.disabled) return;
    const items = await loadExamples();
    const pick = items?.find((i) => i.bundle === 'i15-1-theorem-2d') ?? items?.[0];
    if (!pick) { $('hero-cap').textContent = 'Examples are not available in this deployment, so none is shown.'; btn.disabled = true; return; }
    btn.disabled = true; $('hero-cap').textContent = `Loading “${pick.title}”…`;
    const host = h('div', { class: 'player-host', role: 'region', 'aria-label': `Player: ${pick.title}` }); body.replaceChildren(host);
    try { await playBundle(host, pick.bundle); $('hero-cap').textContent = `Now playing: ${pick.title} · ${pick.group} demonstration. Use the player controls to pause or seek.`; btn.textContent = 'Play again'; btn.disabled = false; }
    catch (error) { $('hero-cap').textContent = `Could not play: ${error.message}`; btn.disabled = false; }
  }
  // Autoplay the featured example once the page is up, unless the visitor prefers reduced motion.
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setTimeout(startHero, 400);
  const hero = h('section', { class: 'hero' }, h('div', { class: 'wrap grid' }, h('div', {},
    h('p', { class: 'eyebrow', text: 'A visual creation engine' }), h('h1', { text: 'Turn ideas into visual experiences.' }),
    h('p', { class: 'lead', text: 'Create animated explanations, interactive lessons, stories and simulations — guided from your first idea to a visual result.' }),
    h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '#categories', onclick: (e) => { e.preventDefault(); $('categories').scrollIntoView(); $('cat-h').focus(); } }, 'Choose what to create'), h('a', { class: 'btn', href: '#examples', text: 'Watch examples' })),
    h('form', { class: 'intent', role: 'search', onsubmit: (e) => { e.preventDefault(); const q = intent.value.trim(); go(q ? `/create?q=${encodeURIComponent(q)}` : '/create'); } },
      h('label', { class: 'sr', for: 'intent', text: 'What would you like to create?' }), intent, h('button', { class: 'btn primary', type: 'submit' }, 'Find a starting point'))), stage));
  const cats = h('section', { class: 'block', id: 'categories' }, h('div', { class: 'wrap' },
    h('div', { class: 'section-head' }, h('h2', { id: 'cat-h', tabindex: '-1', text: 'What are you creating today?' }), h('p', { text: 'Choose a use case. We’ll guide you through the details.' })),
    h('ul', { class: 'cards' }, CATEGORIES.map(categoryCard))));
  const roles = h('section', { class: 'block' }, h('div', { class: 'wrap' },
    h('div', { class: 'section-head' }, h('h2', { text: 'Made for the way you work.' }), h('p', { text: 'Shortcuts into the same use cases. Pick whichever fits; you can always switch.' })),
    h('div', { class: 'roles' }, ROLES.map((r) => h('a', { class: 'role', href: `/for/${r.id}` }, h('strong', { text: r.label }), h('span', { text: r.blurb }))))));
  const ex = h('section', { class: 'block', id: 'examples' }, h('div', { class: 'wrap' },
    h('div', { class: 'section-head' }, h('h2', { text: 'See what an idea can become.' }), h('p', { text: 'Real demonstrations that play in the browser. Each opens only when you press play.' })), h('div', { id: 'ex-host' })));
  const how = h('section', { class: 'block', id: 'how' }, h('div', { class: 'wrap' },
    h('div', { class: 'section-head' }, h('h2', { text: 'From idea to result in four steps.' })),
    h('ol', { class: 'steps' }, [['Choose a use case', 'Start from a template that fits what you are making.'], ['Describe your goal', 'Answer a few plain questions. No technical knowledge needed.'],
      ['Review the scene plan', 'See and edit the scenes, timing and visuals before anything is made.'], ['Generate and refine', 'Vession writes a ready request for the AI assistant you already use, checks its reply and plays the result.']].map(([t, d]) => h('li', {}, h('strong', { text: t }), h('span', { class: 'muted', text: d })))),
    h('p', { class: 'muted', style: 'margin-top:28px', text: 'Today you copy the request into an AI assistant and paste its reply back; Vession does not call an AI service for you yet. Experienced authors can open the workspace directly.' }),
    h('a', { href: '/console', text: 'Open the workspace (Console)' })));
  const teams = h('section', { class: 'block', id: 'teams' }, h('div', { class: 'wrap' }, h('div', { class: 'teams' }, h('div', {},
    h('h2', { text: 'Visual content for your classroom, course or business.' }),
    h('p', { text: 'Coaching institutes, technical course teams, EdTech and training companies start from the same guided templates, with team-friendly questions about internal or public use and source approval.' }),
    h('a', { class: 'btn', href: '/for/team', text: 'Explore team workflows' })),
    h('ul', {}, ['Exam preparation and course modules', 'Equipment and process training (simulated, not certified)', 'Product demonstrations and explainers']
      .map((t) => h('li', { text: t }))))));
  const final = h('section', { class: 'block final' }, h('div', { class: 'wrap' }, h('h2', { text: 'What will you explain, teach or create next?' }),
    h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '/create', text: 'Choose a use case' }), h('a', { class: 'btn', href: '/create/brief', text: 'Start from a blank brief' }))));
  const root = h('div', {}, hero, cats, roles, ex, how, teams, final);
  // Examples load only when the section is near the viewport.
  const mountExamples = async () => $('ex-host')?.replaceChildren(await examplesSection());
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); mountExamples(); } }, { rootMargin: '300px' }); queueMicrotask(() => io.observe(ex)); }
  else queueMicrotask(mountExamples);
  return root;
}

function viewIndex() {
  const q = new URLSearchParams(location.search).get('q') ?? '';
  announce('Choose a use case');
  const list = h('ul', { class: 'cards' }); const info = h('p', { class: 'muted', role: 'status' });
  const input = h('input', { type: 'search', id: 'q', value: q, maxlength: '160', placeholder: 'Search use cases, e.g. “reel”, “circuit”, “onboarding”' });
  const draw = () => {
    const hits = searchCategories(input.value); const none = input.value.trim() && hits.length === 0;
    list.replaceChildren(...(none ? CATEGORIES : hits).map(categoryCard));
    info.textContent = none ? `No use case matches “${input.value.trim().slice(0, 60)}”. Here is every category, or start from a blank brief.` : input.value.trim() ? `${hits.length} matching categor${hits.length === 1 ? 'y' : 'ies'}.` : '';
  };
  input.addEventListener('input', () => { history.replaceState({}, '', input.value.trim() ? `/create?q=${encodeURIComponent(input.value.trim())}` : '/create'); draw(); });
  draw();
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, crumbs([{ text: 'Home', href: '/' }, { text: 'Use cases' }]), pageHead('What are you creating today?', 'Choose a use case. We’ll guide you through the details.'),
    h('label', { for: 'q', class: 'sr', text: 'Search use cases' }), input, info, h('div', { style: 'height:20px' }), list,
    h('p', { style: 'margin-top:28px' }, h('a', { class: 'btn', href: '/create/brief', text: 'Start from a blank brief' }))));
}

function viewPicker() {
  announce('Start from a blank brief');
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, crumbs([{ text: 'Home', href: '/' }, { text: 'Use cases', href: '/create' }, { text: 'Blank brief' }]),
    pageHead('Start from a blank brief', 'Pick the closest starting point. Every field stays editable, so nothing is locked in.'),
    CATEGORIES.map((c) => h('section', { class: 'panel', 'aria-labelledby': `h-${c.id}` }, h('h3', { id: `h-${c.id}`, text: c.title }),
      h('ul', { class: 'switcher' }, c.uses.map((u) => h('li', {}, h('a', { href: `${pathFor(c.id, u.id)}/brief`, text: u.title }))))))));
}

function categorySwitcher(active) {
  return h('ul', { class: 'switcher', 'aria-label': 'Switch category' }, CATEGORIES.map((c) => h('li', {}, h('a', { href: pathFor(c.id), 'aria-current': c.id === active ? 'page' : false, text: c.title }))));
}

function viewCategory({ cat }) {
  const c = findCategory(cat); if (!c) return viewNotFound({}, 0, `There is no use case category called “${cat.slice(0, 40)}”.`);
  announce(c.h1);
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, crumbs([{ text: 'Home', href: '/' }, { text: c.title }]), categorySwitcher(c.id), pageHead(c.h1, c.card),
    h('h2', { style: 'font-size:1.5rem', text: 'Choose a template' }), h('ul', { class: 'cards' }, c.uses.map((u) => useCard(c, u))),
    h('div', { class: 'cols', style: 'margin-top:56px' }, h('div', {}, h('h2', { style: 'font-size:1.5rem', text: 'Start with an example' }), examplesSectionFor(c)),
      h('div', { class: 'panel' }, h('h3', { text: 'What you’ll need' }), h('ul', { class: 'list' }, ['A topic or idea (a sentence is enough)', 'Your audience', 'How long it should be', 'Source material, if facts must be exact']
        .map((t) => h('li', { text: t }))), h('p', { class: 'small muted', text: 'No account is needed to explore or draft.' }),
      h('a', { class: 'btn primary', href: '/create/brief', text: 'Create your own' })))));
}
function examplesSectionFor(c) {
  const host = h('div', {});
  loadExamples().then(async (items) => {
    const ids = new Set(c.uses.flatMap((u) => u.exampleIds ?? [])); const any = items?.some((i) => ids.has(i.bundle));
    if (!items) host.append(h('p', { class: 'muted', text: 'Playable examples are not available in this deployment.' }));
    else if (!any) host.append(h('div', { class: 'empty' }, h('p', { text: 'No demonstration has been built for this category yet.' }), h('p', { class: 'small', text: `Each template below shows suggested prompts instead. Example idea: “${c.uses[0].intents[0]}”. This is an idea, not something Vession has generated.` })));
    else { const pseudo = { exampleIds: [...ids] }; host.append(await examplesSection({ filterable: false, use: pseudo, limit: 4 })); }
  });
  return host;
}

function viewUse({ cat, use }) {
  const c = findCategory(cat); const u = findUse(cat, use);
  if (!c || !u) return viewNotFound({}, 0, 'That template does not exist.');
  announce(u.title);
  const fam = FAMILIES[u.family]; const aud = AUDIENCES.find((a) => a.id === u.audience); const theme = THEMES.find((t) => t.id === u.theme);
  const brief = `${pathFor(cat, use)}/brief`;
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, crumbs([{ text: 'Home', href: '/' }, { text: c.title, href: pathFor(cat) }, { text: u.title }]),
    pageHead(u.title, u.description),
    h('div', { class: 'cols' }, h('div', {},
      u.note ? h('p', { class: 'note warn', text: u.note }) : null,
      h('h2', { style: 'font-size:1.4rem', text: 'Example' }), examplesSection({ filterable: false, use: u, limit: 3 }),
      h('h2', { style: 'font-size:1.4rem;margin-top:32px', text: 'Suggested prompts' }), h('p', { class: 'small muted', text: 'Ideas to start from, not claims about what Vession has generated.' }),
      h('ul', { class: 'cards', style: 'grid-template-columns:1fr' }, u.intents.map((t, i) => h('li', {}, h('div', { class: 'card' }, h('p', { text: t }), h('a', { class: 'btn sm', href: `${brief}?prompt=${i}`, text: 'Start with this idea' })))))),
    h('aside', {}, h('div', { class: 'panel' }, h('h3', { text: 'Recommended setup' }), h('ul', { class: 'list' }, [
      `Audience: ${aud?.label ?? 'General audience'}`, `Length: ${DURATIONS.find((d) => d.id === u.minutes)?.label ?? '2 minutes'}`, `Look: ${theme?.label ?? 'Automatic'}`,
      `Output: ${OUTPUTS.find((o) => o.id === (u.output ?? 'lesson')).label}`].map((t) => h('li', { text: t }))), h('p', { class: 'small muted', text: 'You can change everything before anything is made.' })),
    h('div', { class: 'panel' }, h('h3', { text: 'What you’ll need' }), h('ul', { class: 'list' }, ['A title and your goal', ...fam.questions.map((q) => q.label.replace(/\s*\(.*\)$/, '')), ...(fam.needsSource ? ['Source text you supply (required)'] : ['Source material (optional)'])].map((t) => h('li', { text: t })))),
    h('div', { class: 'panel' }, h('h3', { text: 'Supported formats' }), h('ul', { class: 'list' }, OUTPUTS.map((o) => h('li', { text: `${o.label}${o.native ? '' : ' (via workspace)'}` })))),
    h('a', { class: 'btn primary', style: 'width:100%', href: brief, text: 'Use this template' })))));
}
function viewRole({ role }) {
  const r = ROLES.find((x) => x.id === role); if (!r) return viewNotFound({}, 0, 'That role page does not exist.');
  announce(r.label);
  const picks = r.picks.map((p) => { const [cat, use] = p.split('/'); return [findCategory(cat), findUse(cat, use)]; });
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, crumbs([{ text: 'Home', href: '/' }, { text: r.label }]), pageHead(r.heading, r.blurb),
    role === 'team' ? h('div', { class: 'note' }, h('p', { style: 'margin:0', text: 'A team is a way of working, not a separate product. Use the same templates; answer the questions about internal or public use, source approval and brand, and have a colleague review before sharing. Vession does not provide shared accounts, billing or bulk generation in this release.' })) : null,
    h('h2', { style: 'font-size:1.5rem', text: 'Recommended templates' }), h('ul', { class: 'cards' }, picks.map(([c, u]) => useCard(c, u))),
    h('h2', { style: 'font-size:1.5rem;margin-top:48px', text: 'Common starting points' }),
    h('ul', { class: 'switcher' }, AUDIENCE_ENTRIES.map(([t, p]) => { const [cat, use] = p.split('/'); return h('li', {}, h('a', { href: pathFor(cat, use), text: t })); })),
    h('h2', { style: 'font-size:1.5rem;margin-top:48px', text: 'Examples' }), examplesSection({ filterable: false, use: { exampleIds: picks.flatMap(([, u]) => u.exampleIds ?? []) }, limit: 3 }), h('p', {}, h('a', { class: 'btn primary', href: '/create', text: 'Create with Vession' }))));
}

function viewNotFound(_r, _t, message = 'We could not find that page.') {
  announce('Page not found');
  return h('div', { class: 'page' }, h('div', { class: 'wrap' }, pageHead('We couldn’t find that', message),
    h('div', { class: 'row' }, h('a', { class: 'btn primary', href: '/create', text: 'Choose a use case' }), h('a', { class: 'btn', href: '/create/brief', text: 'Start from a blank brief' }), h('a', { class: 'btn', href: '/', text: 'Back to home' })),
    h('h2', { style: 'margin-top:40px;font-size:1.4rem', text: 'All categories' }), h('ul', { class: 'cards' }, CATEGORIES.map(categoryCard))));
}

// ---- guided creation wizard -----------------------------------------------------------------------------------
function viewWizard({ cat, use }) {
  const c = findCategory(cat); const u = findUse(cat, use);
  if (!c || !u) return viewNotFound({}, 0, 'That template does not exist, so a brief cannot be started.');
  const params = new URLSearchParams(location.search);
  const step = Math.max(1, Math.min(5, Number(params.get('step')) || 1));
  const key = `${cat}/${use}`; const draft = draftFor(cat, use); const fam = FAMILIES[u.family];
  const prompt = params.get('prompt');
  if (prompt !== null && !draft.title && u.intents[Number(prompt)]) { draft.title = u.intents[Number(prompt)]; persist(); }
  announce(`${u.title}: ${STEP_NAMES[step - 1]}`);
  const url = (n, extra = '') => `${pathFor(cat, use)}/brief?step=${n}${extra}`;
  const stepper = h('ol', { class: 'stepper', 'aria-label': 'Progress' }, STEP_NAMES.map((n, i) => h('li', { class: i + 1 < step ? 'done' : '', 'aria-current': i + 1 === step ? 'step' : false }, i + 1 < step ? h('a', { href: url(i + 1), text: n }) : n)));
  const save = () => persist();
  const body = [viewStep1, viewStep2, viewStep3, viewStep4, viewStep5][step - 1]({ c, u, fam, draft, key, url, save, step });
  return h('div', { class: 'page' }, h('div', { class: 'wrap', style: 'max-width:860px' }, crumbs([{ text: 'Home', href: '/' }, { text: c.title, href: pathFor(cat) }, { text: u.title, href: pathFor(cat, use) }, { text: 'Brief' }]), stepper, body));
}

const field = (label, control, hint, id) => [h('label', { for: id, text: label }), control, hint ? h('p', { class: 'hint', text: hint }) : null];
const bind = (el, draft, k, save, after) => { el.value = draft[k] ?? ''; el.addEventListener('input', () => { draft[k] = el.value; save(); after?.(); }); return el; };
const actions = (...kids) => h('div', { class: 'actions' }, ...kids);

function viewStep1({ u, fam, draft, url, save }) {
  const errors = h('div', { role: 'alert' });
  const pointsHost = h('ol', { class: 'points', 'aria-label': 'Main points, in order' });
  const drawPoints = (focusIdx = null) => {
    pointsHost.replaceChildren(...draft.points.map((val, i) => {
      const input = h('input', { type: 'text', id: `pt${i}`, value: val, maxlength: String(LIMITS.point), 'aria-label': `Point ${i + 1}`, placeholder: i === 0 ? 'e.g. What it is and why it matters' : '' });
      input.addEventListener('input', () => { draft.points[i] = input.value; save(); });
      const mv = (d) => { const j = i + d; [draft.points[i], draft.points[j]] = [draft.points[j], draft.points[i]]; save(); drawPoints(j); };
      return h('li', {}, h('span', { class: 'n', 'aria-hidden': 'true', text: `${i + 1}.` }), input,
        h('button', { class: 'iconbtn mv', type: 'button', 'aria-label': `Move point ${i + 1} up`, disabled: i === 0, onclick: () => mv(-1) }, '↑'),
        h('button', { class: 'iconbtn mv', type: 'button', 'aria-label': `Move point ${i + 1} down`, disabled: i === draft.points.length - 1, onclick: () => mv(1) }, '↓'),
        h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Remove point ${i + 1}`, onclick: () => { draft.points.splice(i, 1); if (!draft.points.length) draft.points.push(''); save(); drawPoints(Math.max(0, i - 1)); } }, '×'));
    }));
    if (focusIdx !== null) $(`pt${focusIdx}`)?.focus();
  };
  drawPoints();
  const sourceInfo = h('p', { class: 'hint', role: 'status' });
  const sourceBox = h('textarea', { id: 'source', maxlength: String(LIMITS.source), placeholder: fam.needsSource ? 'Required for this use case: paste your evidence or approved procedure.' : 'Optional: paste notes, a syllabus section or an article’s text.' }); sourceBox.value = draft.source;
  const showSource = () => { sourceInfo.textContent = draft.source ? `${memory.get(`${draft.category}/${draft.useCase}`) ?? 'Pasted text'}: ${draft.source.length.toLocaleString()} characters accepted. This text is kept in this tab’s memory only, not saved, and is included in the request you copy.` : 'Only pasted text and .txt, .md or .csv files up to 200 KB are read. PDFs, images and links are not read.'; };
  sourceBox.addEventListener('input', () => { draft.source = sourceBox.value.slice(0, LIMITS.source); showSource(); });
  const file = h('input', { type: 'file', id: 'srcfile', accept: SOURCE_FILE_TYPES.join(','), 'aria-label': 'Add a text file as source material', onchange: async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const ext = `.${f.name.split('.').pop().toLowerCase()}`;
    if (!SOURCE_FILE_TYPES.includes(ext)) { sourceInfo.textContent = `“${f.name.slice(0, 60)}” is not a supported type. Use .txt, .md or .csv, or paste the text.`; return; }
    if (f.size > SOURCE_FILE_MAX_BYTES) { sourceInfo.textContent = 'That file is larger than 200 KB. Paste the relevant part instead.'; return; }
    draft.source = (await f.text()).slice(0, LIMITS.source); sourceBox.value = draft.source; memory.set(`${draft.category}/${draft.useCase}`, f.name.slice(0, 60)); showSource();
  } });
  showSource();
  const answers = fam.questions.map((q) => {
    const id = `q-${q.id}`; const val = draft.answers[q.id] ?? '';
    const control = q.kind === 'area' ? h('textarea', { id, maxlength: String(LIMITS.answer) }) : q.kind === 'choice' ? h('select', { id }, h('option', { value: '', text: 'Choose…' }), q.options.map((o) => h('option', { value: o, text: o }))) : h('input', { type: 'text', id, maxlength: '300' });
    control.value = val; control.addEventListener('input', () => { draft.answers[q.id] = control.value; save(); });
    return field(q.label, control, null, id);
  });
  const suggest = h('button', { class: 'btn sm quiet', type: 'button', onclick: () => {
    const base = ['What it is and why it matters', 'How it works, step by step', 'A worked example', 'Common mistakes', 'Summary']; const have = new Set(draft.points.map((p) => p.trim()));
    draft.points = [...draft.points.filter((p) => p.trim()), ...base.filter((b) => !have.has(b))].slice(0, LIMITS.points); save(); drawPoints();
  } }, 'Add structure prompts');
  const next = () => { const errs = stepErrors(draft, 1); errors.replaceChildren(...errs.map((t) => h('p', { class: 'note bad', text: t }))); if (!errs.length) { if (!draft.outlineEdited) draft.outline = null; save(); go(url(2)); } else $('title')?.focus(); };
  return h('form', { onsubmit: (e) => { e.preventDefault(); next(); } },
    h('h1', { style: 'font-size:2rem', text: 'Tell us what you want' }), h('p', { class: 'muted', text: `Template: ${u.title}. Everything is editable.` }),
    field('Title or topic (required)', bind(h('input', { type: 'text', id: 'title', value: draft.title, maxlength: String(LIMITS.title), required: true }), draft, 'title', save), null, 'title'),
    h('div', { class: 'row', style: 'margin-top:8px' }, u.intents.map((t) => h('button', { class: 'pill', type: 'button', onclick: () => { draft.title = t; $('title').value = t; save(); } }, t))),
    field('Your goal in plain words', bind(h('textarea', { id: 'goal', maxlength: String(LIMITS.goal), placeholder: 'What should the viewer understand or be able to do afterwards?' }), draft, 'goal', save), null, 'goal'),
    h('div', { class: 'lab', text: 'Main points, in order' }), h('p', { class: 'hint', text: 'Detailed lessons work best with 6–10 points; a Reel can use just one. Use your own facts: Vession will not invent them.' }),
    pointsHost, h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn sm', type: 'button', disabled: draft.points.length >= LIMITS.points, onclick: () => { draft.points.push(''); save(); drawPoints(draft.points.length - 1); } }, 'Add a point'), suggest),
    ...answers,
    field(fam.needsSource ? 'Source material (required)' : 'Source material (optional)', sourceBox, null, 'source'), file, sourceInfo,
    field('Source references (optional; nothing is fetched)', bind(h('textarea', { id: 'refs', style: 'min-height:70px' }), draft, 'refs', save), null, 'refs'),
    errors, actions(h('a', { class: 'btn', href: pathFor(draft.category, draft.useCase), text: 'Back' }), h('button', { class: 'btn primary', type: 'submit' }, 'Continue')));
}
function viewStep2({ draft, url, save }) {
  const sel = (id, list, key, labelOf = (x) => x.label, valueOf = (x) => x.id) => {
    const el = h('select', { id }, list.map((o) => h('option', { value: String(valueOf(o)), text: labelOf(o) })));
    el.value = String(draft[key]); el.addEventListener('change', () => { draft[key] = typeof valueOf(list[0]) === 'number' ? Number(el.value) : el.value; save(); after(); }); return el;
  };
  const themeHint = h('p', { class: 'hint' }); const outNote = h('p', { class: 'note' });
  const after = () => { themeHint.textContent = THEMES.find((t) => t.id === draft.theme)?.hint || 'Default: white board with black text and drawings.'; const o = OUTPUTS.find((x) => x.id === draft.output); outNote.textContent = o.note; outNote.className = `note${o.native ? ' ok' : ' warn'}`; };
  const outputs = h('fieldset', { style: 'border:0;padding:0;margin:0' }, h('legend', { class: 'lab', text: 'What do you want to end up with?' }), OUTPUTS.map((o) => h('label', { style: 'font-weight:500;display:flex;gap:10px;align-items:center;margin:8px 0;min-height:44px' },
    h('input', { type: 'radio', name: 'output', value: o.id, checked: draft.output === o.id, style: 'width:20px;height:20px', onchange: () => { draft.output = o.id; save(); after(); } }), o.label)));
  const body = h('form', { onsubmit: (e) => { e.preventDefault(); if (!draft.outlineEdited) draft.outline = null; save(); go(url(3)); } },
    h('h1', { style: 'font-size:2rem', text: 'Who is it for, and what should it look like?' }), h('p', { class: 'muted', text: 'Audience means the viewers you intend to reach, not anyone’s account.' }),
    field('Audience', sel('aud', AUDIENCES, 'audience'), null, 'aud'), field('Length', sel('dur', DURATIONS, 'minutes'), 'Under a minute is guidance for the outline; the generator works in whole minutes from 1 to 15.', 'dur'),
    field('Theme', sel('theme', THEMES, 'theme'), null, 'theme'), themeHint, outputs, outNote,
    field('Narration', sel('narr', NARRATIONS, 'narration'), 'A narration script is text only. Vession does not produce a voice here.', 'narr'), field('Language', sel('lang', LANGUAGES, 'locale'), 'The lesson text is requested in this language. Voice availability is not implied.', 'lang'),
    actions(h('a', { class: 'btn', href: url(1), text: 'Back' }), h('button', { class: 'btn primary', type: 'submit' }, 'Continue')));
  after(); return body;
}

function viewStep3({ draft, url, save }) {
  if (stepErrors(draft, 1).length) { queueMicrotask(() => go(url(1), { replace: true })); return h('p', { text: 'Please complete step 1 first…' }); }
  if (!draft.outline) { draft.outline = starterOutline(draft); draft.outlineEdited = false; save(); }
  const list = h('div', {}); const checks = h('div', { 'aria-live': 'polite' }); const total = h('p', { class: 'muted' });
  const refresh = () => {
    total.textContent = `Total ${outlineTotal(draft.outline)} s · target ${Math.round(draft.minutes * 60)} s`;
    checks.replaceChildren(...outlineChecks(draft).map((c) => h('p', { class: `note ${c.kind === 'problem' ? 'bad' : c.kind === 'warning' ? 'warn' : ''}`, text: `${c.kind === 'problem' ? 'Fix: ' : c.kind === 'warning' ? 'Check: ' : 'Note: '}${c.text}` })));
    if ($('confirm')) $('confirm').disabled = !outlineIsReady(draft);
  };
  const edit = () => { draft.outlineEdited = true; save(); refresh(); };
  const draw = (focus = null) => {
    list.replaceChildren(...draft.outline.map((s, i) => {
      const t = h('input', { type: 'text', id: `st${i}`, value: s.title, maxlength: String(LIMITS.sectionTitle) }); t.addEventListener('input', () => { s.title = t.value; edit(); });
      const n = h('input', { type: 'number', id: `ss${i}`, value: String(s.seconds), min: '5', max: '900', step: '1' }); n.addEventListener('input', () => { s.seconds = Math.max(5, Math.min(900, Math.round(Number(n.value) || 5))); edit(); });
      const f = (k, label) => { const el = h('input', { type: 'text', id: `s${k}${i}`, value: s[k], maxlength: '300' }); el.addEventListener('input', () => { s[k] = el.value; edit(); }); return [h('label', { for: `s${k}${i}`, text: label }), el]; };
      const mv = (d) => { const j = i + d; [draft.outline[i], draft.outline[j]] = [draft.outline[j], draft.outline[i]]; edit(); draw(`st${j}`); };
      return h('div', { class: 'section-card' }, h('div', { class: 'head' }, h('div', {}, h('label', { for: `st${i}`, text: `Section ${i + 1} title` }), t), h('div', {}, h('label', { for: `ss${i}`, text: 'Seconds' }), n),
        h('button', { class: 'iconbtn mv', type: 'button', 'aria-label': `Move section ${i + 1} up`, disabled: i === 0, onclick: () => mv(-1) }, '↑'),
        h('button', { class: 'iconbtn mv', type: 'button', 'aria-label': `Move section ${i + 1} down`, disabled: i === draft.outline.length - 1, onclick: () => mv(1) }, '↓'),
        h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Delete section ${i + 1}`, onclick: () => { draft.outline.splice(i, 1); edit(); draw(); } }, '×')),
        s.points.length ? h('p', { class: 'small muted', text: `Points: ${s.points.join(' · ')}` }) : null, f('visual', 'Suggested visual'), f('narration', 'Narration intent'), f('interaction', 'Interaction (optional)'));
    }));
    if (focus) $(focus)?.focus();
  };
  draw(); refresh();
  return h('div', {}, h('h1', { style: 'font-size:2rem', text: 'Review the scene plan' }),
    h('p', { class: 'note', text: 'This is a template draft built from your points, not AI-generated. Edit, reorder or delete anything; nothing is made until you confirm and create.' }),
    h('div', { class: 'row', style: 'margin-bottom:16px' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { draft.outline.push(...sanitizeOutline([{ id: `n${Date.now() % 1e6}`, title: 'New section', seconds: 20 }])); edit(); draw(`st${draft.outline.length - 1}`); } }, 'Add a section'),
      h('button', { class: 'btn sm quiet', type: 'button', onclick: () => { draft.outline = starterOutline(draft); draft.outlineEdited = false; save(); draw(); refresh(); toast('Outline reset to the template draft'); } }, 'Reset to template draft')),
    list, total, checks,
    actions(h('a', { class: 'btn', href: url(2), text: 'Back' }), h('button', { class: 'btn primary', id: 'confirm', type: 'button', onclick: () => go(url(4)) }, 'Confirm plan and continue')));
}

function viewStep4({ draft, key, url }) {
  if (stepErrors(draft, 1).length || !draft.outline) { queueMicrotask(() => go(url(stepErrors(draft, 1).length ? 1 : 3), { replace: true })); return h('p', { text: 'Please complete the earlier steps first…' }); }
  let provider = providerById('manual'); const state = { prompt: null };
  const out = h('div', {}); const status = h('p', { role: 'status', 'aria-live': 'polite', class: 'muted' }); const errorBox = h('div', { role: 'alert' });
  const providers = h('div', { role: 'radiogroup', 'aria-label': 'How should this be created?' }, PROVIDERS.map((p) => { const d = p.describe();
    return h('label', { class: `provider${p === provider ? ' on' : ''}`, 'aria-disabled': String(!d.available) }, h('input', { type: 'radio', name: 'provider', value: d.id, checked: p === provider, disabled: !d.available, onchange: () => { provider = p; } }),
      h('div', {}, h('strong', { text: d.label }), d.available ? null : h('span', { class: 'badge', style: 'margin-left:8px', text: 'Not available yet' }), h('p', { class: 'small muted', style: 'margin:4px 0 0', text: d.available ? d.summary : `${d.summary} ${d.reason}` }))); }));
  const reply = h('textarea', { id: 'reply', class: 'mono', style: 'min-height:200px', placeholder: 'Paste the AI’s full reply here.' });
  const build = h('button', { class: 'btn primary', type: 'button', onclick: async (e) => {
    e.currentTarget.disabled = true; status.textContent = 'Building your request…'; errorBox.replaceChildren();
    try {
      const r = await provider.request(draft); state.prompt = r;
      status.textContent = `Request ready (${Math.round(r.bytes / 1024)} KB). ${r.warnings.length ? 'See the notes below.' : ''}`;
      out.replaceChildren(
        r.warnings.length ? h('div', {}, r.warnings.map((w) => h('p', { class: 'note warn', text: w }))) : null,
        h('p', { class: 'note', text: 'This request contains the source text you supplied. Paste it only into an assistant you trust with that material.' }),
        h('label', { for: 'prompt', text: 'Step A — copy this request into your AI assistant' }), h('textarea', { id: 'prompt', class: 'mono', readonly: true, style: 'min-height:160px', 'aria-describedby': 'pnote' }),
        h('p', { class: 'hint', id: 'pnote', text: 'The request includes Vession’s rules and what it can currently show, so the reply fits.' }),
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(r.text); toast('Request copied'); } catch { $('prompt').select(); toast('Press Ctrl+C to copy'); } } }, 'Copy request'),
          h('button', { class: 'btn quiet', type: 'button', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([r.text], { type: 'text/markdown' })), download: 'vession-request.md' }); a.click(); URL.revokeObjectURL(a.href); } }, 'Download as file')),
        h('label', { for: 'reply', text: 'Step B — paste the AI’s reply' }), reply,
        h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn primary', id: 'accept', type: 'button', onclick: accept }, 'Check and build my lesson')));
      $('prompt').value = r.text;
    } catch (error) { status.textContent = ''; errorBox.replaceChildren(h('p', { class: 'note bad', text: `Could not build the request: ${error.message}` }), h('p', { class: 'small', text: 'The workspace service may be offline. Your brief is kept; you can try again.' })); }
    finally { e.currentTarget.disabled = false; }
  } }, 'Build my request');
  async function accept(e) {
    const btn = e.currentTarget; btn.disabled = true; errorBox.replaceChildren(); status.textContent = 'Checking the reply, then building your lesson…';
    try {
      const r = await provider.accept(reply.value);
      if (!r.ok) {
        status.textContent = '';
        errorBox.replaceChildren(h('p', { class: 'note bad', text: 'That reply is not a usable lesson yet. Nothing was lost; you can ask the AI to fix it.' }), h('ul', { class: 'list' }, r.errors.map((t) => h('li', { text: t }))),
          r.repair ? h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(r.repair); toast('Correction request copied'); } catch { toast('Copy failed: select the text in Details'); } } }, 'Copy a correction request for the AI')) : null,
          r.raw ? h('details', { class: 'adv' }, h('summary', { text: 'Technical details' }), h('pre', { class: 'out', text: String(r.raw).slice(0, 4000) })) : null);
        return;
      }
      results.set(key, { ref: r.ref, bytes: r.bytes }); try { sessionStorage.setItem(`vession.site.result.${key}`, r.ref); } catch { /* optional */ }
      go(url(5, '&play=1'));
    } catch (error) { status.textContent = ''; errorBox.replaceChildren(h('p', { class: 'note bad', text: error.message })); }
    finally { btn.disabled = false; }
  }
  return h('div', {}, h('h1', { style: 'font-size:2rem', text: 'Create your lesson' }), h('p', { class: 'muted', text: 'Choose how to create it, build your request, then bring the reply back. Vession checks it and plays the result.' }),
    providers, build, status, errorBox, out,
    actions(h('a', { class: 'btn', href: url(3), text: 'Back to the scene plan' }), results.has(key) ? h('a', { class: 'btn', href: url(5), text: 'See my last result' }) : null));
}

function viewStep5({ draft, key, url }) {
  const host = h('div', { class: 'player-host', role: 'region', 'aria-label': 'Lesson preview' }); const msg = h('p', { role: 'status', class: 'muted' });
  const info = h('div', {}); const params = new URLSearchParams(location.search);
  const ref = results.get(key)?.ref ?? (() => { try { return sessionStorage.getItem(`vession.site.result.${key}`); } catch { return null; } })();
  const getBytes = async () => { let r = results.get(key); if (r?.bytes) return r.bytes; if (!ref) return null; r = { ref, bytes: new Uint8Array(await api(`/api/output?ref=${encodeURIComponent(ref)}&kind=ves`)) }; results.set(key, r); return r.bytes; };
  const play = async (btn) => {
    if (btn) btn.disabled = true; msg.textContent = 'Opening the player…';
    try { const bytes = await getBytes(); if (!bytes) throw new Error('No lesson yet.'); const { lesson } = await playBytes(host, bytes); msg.textContent = `Ready. ${Math.round(bytes.length / 1024)} KB, ${lesson.scenes?.length ?? '?'} scene(s). Use the player controls to play, pause and seek.`; }
    catch (error) { msg.textContent = `The preview could not open: ${error.message}. Your lesson is saved; try again or open the workspace.`; } finally { if (btn) btn.disabled = false; }
  };
  const download = (blobParts, name) => { const a = h('a', { href: URL.createObjectURL(new Blob(blobParts)), download: name }); a.click(); URL.revokeObjectURL(a.href); };
  const empty = !ref && !results.has(key);
  if (!empty) {
    info.append(h('div', { class: 'row' },
      h('button', { class: 'btn primary', type: 'button', onclick: (e) => play(e.currentTarget) }, 'Play preview'),
      h('button', { class: 'btn', type: 'button', onclick: async () => { const b = await getBytes(); download([b], `${(ref ?? 'lesson').split('/').pop()}.ves`); } }, 'Download lesson (.ves)'),
      h('button', { class: 'btn', type: 'button', onclick: async () => { try { download([await api(`/api/output?ref=${encodeURIComponent(ref)}&kind=manifest`)], `${ref.split('/').pop()}.manifest.json`); } catch (e) { toast(e.message); } } }, 'Download manifest')),
      h('div', { class: 'panel', style: 'margin-top:20px' }, h('h3', { text: 'Video and sharing' }), h('p', { class: 'small', text: `MP4 export is done in the Console workspace on a computer with FFmpeg (${OUTPUTS.find((o) => o.id === draft.output).native ? 'you chose a native lesson' : 'you chose a video format'}). Nothing is published or uploaded from this page, and sharing follows your own rules.` }), h('a', { href: '/console', text: 'Open the workspace to export MP4 or edit in detail' })));
    if (params.get('play') === '1') queueMicrotask(() => { history.replaceState({}, '', url(5)); play(null); });
  }
  return h('div', {}, h('h1', { style: 'font-size:2rem', text: 'Preview and export' }),
    empty ? h('div', { class: 'empty' }, h('p', { text: 'There is no result to show yet.' }), h('a', { class: 'btn primary', href: url(4), text: 'Go to Create' })) : [h('p', { class: 'note', text: 'Checks passed: the reply is a valid Vession lesson and compiled. That does not review teaching quality or accuracy: a person should watch it before using it.' }), h('div', { class: 'viewer' }, host), msg, info],
    h('div', { class: 'row', style: 'margin-top:24px' }, h('a', { class: 'btn', href: url(1), text: 'Edit brief' }), h('a', { class: 'btn', href: url(3), text: 'Edit scene plan' }), h('a', { class: 'btn', href: url(4), text: 'Try again' }), h('a', { class: 'btn', href: '/console', text: 'Open advanced editor' })));
}

// ---- start -----------------------------------------------------------------------------------------------------
renderShell();
render({ keepScroll: true });
