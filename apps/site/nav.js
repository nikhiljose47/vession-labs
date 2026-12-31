/* global document, window, fetch, location */
// The one workspace shell: compact header, breadcrumbs and grouped sidebar. The site mounts it from app.js; server pages (Curriculum, Workshop,
// About, Intelligence) opt in with <body data-shell>. If this file cannot load (the standalone review Studio), those pages work without it.
import { KINDS, activeNav, crumbsFor, kindById, navFor, navForKind } from './workspace.mjs';
import { KIND_INFO } from './kind-info.mjs';
import { h, mark, svg } from './ui.js';

const NARROW = '(max-width: 900px)', KEY = 'vession.nav.off', KIND_KEY = 'vession.nav.kind';
const narrow = () => window.matchMedia?.(NARROW).matches ?? false;
const saved = () => { try { return window.localStorage.getItem(KEY) === '1'; } catch { return false; } };
const save = (off) => { try { window.localStorage.setItem(KEY, off ? '1' : '0'); } catch { /* storage optional */ } };

/** The roles the server reports for this identity. Any failure means no role (fail closed). */
async function workspaceRoles() {
  try {
    const token = document.querySelector('meta[name="vession-api-token"], meta[name="console-token"]')?.getAttribute('content') ?? document.body.dataset.token ?? '';
    const headers = { 'x-console-token': token };
    let who = ''; try { who = window.localStorage.getItem('ws-identity') || ''; } catch { /* optional */ }
    if (who) headers['x-dev-actor'] = `${who}:owner,contributor,reviewer,publisher,evaluator`; // the server roster decides the real roles
    const r = await fetch('/api/intel/workshop/me', { headers });
    return r.ok ? ((await r.json()).roles ?? []) : [];
  } catch { return []; }
}

/** True in the packaged Native 2D copy (the server adds the tag): the other kinds of picture are not offered there. */
export const nativeOnly = () => !!document.querySelector('meta[name="vession-only"][content="native"]');

let crumbHost = null, navHost = null, kindHost = null, listHost = null, topHost = null, solidLink = null, roles = [], kind = KINDS[0].id;
const savedKind = () => { if (nativeOnly()) return 'native'; try { return window.localStorage.getItem(KIND_KEY); } catch { return null; } };
/** The kind of picture the sidebar shows now (native, layered or solid). */
export const currentKind = () => kind;
/** The page stays where it is; the home page listens for the event and shows the matching content. */
function setKind(id) { kind = id; try { window.localStorage.setItem(KIND_KEY, id); } catch { /* storage optional */ } }
function pickKind(id) {
  setKind(id); drawNav(); window.dispatchEvent(new window.Event('vession:kind'));
}
/** Replace the breadcrumb: items are { text, href? }; the last one is the current page. */
export function setCrumbs(items) {
  crumbHost?.replaceChildren(h('ol', {}, items.map((it, i) => h('li', {}, it.href && i < items.length - 1 ? h('a', { href: it.href, text: it.text }) : h('span', { 'aria-current': i === items.length - 1 ? 'page' : false, text: it.text })))));
}
/** What one kind of picture is, can do and cannot do. The three buttons only change what is read here, not the chosen section. */
export function openKindInfo(id = kind) {
  const from = document.activeElement, body = h('div', { class: 'vs-info-body' }), tabs = h('div', { class: 'vs-kinds', role: 'group', 'aria-label': 'Read about' }), title = h('h2', { id: 'vs-info-t' });
  const show = (now) => {
    const k = kindById(now), i = KIND_INFO[k.id], list = (head, items) => h('section', {}, h('h3', { text: head }), h('ul', {}, items.map((t) => h('li', { text: t }))));
    title.textContent = `About ${k.title}`; for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.kind === k.id));
    body.replaceChildren(h('p', { text: k.what }), h('dl', {}, [['Drawn by', k.engine.replace(/^Drawn by /, '')], ['Best for', i.best], ['State', i.state]].map(([t, d]) => h('div', {}, h('dt', { text: t }), h('dd', { text: d })))),
      h('div', { class: 'vs-info-two' }, list('What it can do', i.can.map(([t]) => t)), list('What it cannot do', i.cannot)), h('section', {}, h('h3', { text: 'Where to choose it' }), h('ul', {}, i.where.map(([t, d]) => h('li', {}, h('strong', { text: t }), `: ${d}`)))));
  };
  if (!nativeOnly()) tabs.append(...KINDS.map((k) => h('button', { type: 'button', 'data-kind': k.id, onclick: () => show(k.id) }, k.label)));
  const dlg = h('dialog', { class: 'vs-info', 'aria-labelledby': 'vs-info-t' }, h('header', {}, title, h('button', { type: 'button', onclick: () => dlg.close() }, 'Close')), nativeOnly() ? null : tabs, body);
  dlg.addEventListener('close', () => { dlg.remove(); if (from?.isConnected) from.focus(); }); show(id); document.body.append(dlg); dlg.showModal();
}
const infoButton = (cls) => h('button', { type: 'button', class: cls, 'aria-haspopup': 'dialog', onclick: () => openKindInfo() }, `About ${kindById(kind).label}`);
function drawNav() {
  if (!navHost) return;
  const at = activeNav(location.pathname, location.search);
  const link = (i, current, cls) => h('a', { href: i.href, class: cls, 'aria-current': current ? 'page' : false, text: i.label });
  for (const b of kindHost.children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
  if (kind === 'solid') solidLink.setAttribute('aria-current', 'true'); else solidLink.removeAttribute('aria-current');
  listHost.replaceChildren(infoButton('vs-ask vs-small'), ...navForKind(kind, roles, at.href).map((g, n) => h('div', { class: g.items.every((i) => i.top) ? 'vs-small' : false }, h('h2', { id: `vs-g${n}`, text: g.group }),
    h('ul', { 'aria-labelledby': `vs-g${n}` }, g.items.map((i) => {
      const here = i.href === at.href, kids = here && i.children;
      return h('li', { class: i.top ? 'vs-small' : false }, link(i, here && !kids, kids ? 'vs-open' : false), kids ? h('ul', { 'aria-label': `${i.label} sections` }, kids.map((c) => h('li', {}, link(c, c.href === at.child)))) : null);
    })))));
  topHost.replaceChildren(infoButton('vs-ask'), ...navFor(roles).flatMap((g) => g.items).filter((i) => i.top).map((i) => link(i, i.href === at.href, false)));
}
/** Call after every in-page navigation: marks the current entry, resets the breadcrumb and closes the small-screen drawer. */
export function updateNav() { kind = kindById(savedKind() ?? kind).id; drawNav(); setCrumbs(crumbsFor(location.pathname, location.search)); drawer(false); }

let toggle = null;
function drawer(open, focus = false) {
  document.body.classList.toggle('nav-open', open);
  if (narrow()) toggle?.setAttribute('aria-expanded', String(open));
  if (focus) (open ? navHost.querySelector('a[aria-current]') ?? navHost.querySelector('a') : toggle)?.focus();
}
function sync() { toggle.setAttribute('aria-expanded', String(narrow() ? document.body.classList.contains('nav-open') : !document.body.classList.contains('nav-off'))); }

/** Build the shell. `header` is an existing <header> to fill, or null to add one at the top of the page. */
export function mountShell(header = null) {
  const head = header ?? h('header', {});
  head.className = 'vs-head';
  crumbHost = h('nav', { class: 'vs-crumbs', 'aria-label': 'Breadcrumb' });
  topHost = h('nav', { class: 'vs-top', 'aria-label': 'Help and team' });
  navHost = h('nav', { class: 'vs-nav', id: 'vs-nav', 'aria-label': 'Workspace' });
  kindHost = h('div', { class: 'vs-kinds', role: 'group', 'aria-label': 'Kind of picture' }, KINDS.filter((k) => k.id !== 'solid').map((k) => h('button', { type: 'button', 'data-kind': k.id, 'aria-pressed': 'false', title: k.what, onclick: () => pickKind(k.id) }, k.label)));
  // 3D is a place of its own: the link opens the 3D home page, so pressing it never changes the lesson that is open.
  solidLink = h('a', { class: 'vs-solid', href: '/', 'data-kind': 'solid', title: kindById('solid').what, onclick: () => setKind('solid') }, '3D');
  listHost = h('div', {}); navHost.append(...(nativeOnly() ? [] : [kindHost]), listHost);
  toggle = h('button', { class: 'vs-toggle', type: 'button', 'aria-label': 'Menu', 'aria-controls': 'vs-nav', onclick: () => {
    if (narrow()) return drawer(!document.body.classList.contains('nav-open'), true);
    save(document.body.classList.toggle('nav-off')); sync();
  } }, svg([['path', { d: 'M3 5h14M3 10h14M3 15h14' }]], { viewBox: '0 0 20 20', sw: '1.6' }));
  head.replaceChildren(toggle, h('a', { class: 'vs-brand', href: '/', 'aria-label': 'Vession home' }, mark(), 'Vession'), crumbHost, topHost, ...(nativeOnly() ? [] : [solidLink]));
  if (!header) { const skip = document.querySelector('.skip'); if (skip) skip.after(head); else document.body.prepend(head); }
  head.after(navHost, h('div', { class: 'vs-shade', onclick: () => drawer(false, true) }));
  document.body.classList.add('has-nav'); document.body.classList.toggle('nav-off', saved());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) drawer(false, true); });
  navHost.addEventListener('click', (e) => { if (e.target.closest('a')) drawer(false); });
  window.matchMedia?.(NARROW).addEventListener?.('change', () => { drawer(false); sync(); });
  updateNav(); sync();
  workspaceRoles().then((r) => { roles = r; drawNav(); });
}
if (document.body?.hasAttribute('data-shell')) mountShell();
