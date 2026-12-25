/* global URLSearchParams */
// The workspace navigation, grouped by what a person wants to do. What is SHOWN depends on the role the server reports for this identity; it is a
// convenience. Every Workshop and API route is still authorised by the server (token, roster role, 403), never by this list.
// There is no separate review page, Settings, Help or Sign out in this build, so none is listed.
const STAFF = ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator'];
export const hasTeamRole = (roles) => Array.isArray(roles) && roles.some((r) => STAFF.includes(r));

/** The three sections of the Teacher Studio, in order. The first one is the landing page. Older addresses open the section that took them over. */
export const STUDIO_ROUTE = '/create/bulk';
export const STUDIO_SECTIONS = Object.freeze([['create', 'Create'], ['library', 'Library'], ['export', 'Export']]);
export const STUDIO_ALIASES = Object.freeze({ collections: 'create', batches: 'create', audio: 'library', exports: 'export' });
export const studioPath = (id) => (id === 'create' ? STUDIO_ROUTE : `${STUDIO_ROUTE}/${id}`);

/** Grouped entries `{ label, href, children? }` for a set of roles. Unknown or empty roles get the public entries only (fail closed). */
export function navFor(roles) {
  const has = (...r) => Array.isArray(roles) && roles.some((x) => r.includes(x));
  const item = (label, href, more) => ({ label, href, ...more });
  return [
    { group: 'Create', items: [item('New video', '/'), item('My videos', '/create/video'), item('Templates & styles', '/create/brief')] },
    { group: 'Teaching', items: [item('Quick Teacher', '/create/explanation/teacher'), item('Curriculum', '/curriculum'),
      item('Teacher Studio', STUDIO_ROUTE, { children: STUDIO_SECTIONS.map(([id, label]) => item(label, studioPath(id))) })] },
    { group: 'Tools', items: [item('Quick Explanation', '/create/explanation'), item('Shot editor', '/create/shots'), item('Story production (street scene)', '/create/directed')] },
    { group: 'Other', items: [
      ...(has(...STAFF) ? [item('Improve Vession', '/workshop')] : []),
      ...(has('owner', 'reviewer', 'publisher', 'evaluator') ? [item('Examples', '/showcase/')] : []),
      ...(has('owner') ? [item('Advanced tools', '/dev')] : []),
      item('Release log', '/about#log'), item('About', '/about')] },
  ];
}

const trim = (p) => p.replace(/\/+$/, '') || '/';
/** The entry (and Studio section) a page belongs to. Purpose pages such as /create/education belong to "New video"; the lesson workspace (?teacher=) to Quick Teacher. */
export function activeNav(pathname, search = '') {
  const p = trim(pathname);
  if (p === STUDIO_ROUTE || p.startsWith(`${STUDIO_ROUTE}/`)) { const id = p.slice(STUDIO_ROUTE.length + 1) || 'create'; return { href: STUDIO_ROUTE, child: studioPath(STUDIO_ALIASES[id] ?? id) }; }
  if (p === '/create/explanation' && new URLSearchParams(search).has('teacher')) return { href: '/create/explanation/teacher', child: null };
  const exact = navFor(STAFF).flatMap((g) => g.items).find((i) => trim(i.href) === p);
  if (exact) return { href: exact.href, child: null };
  if (p.startsWith('/intelligence')) return { href: '/workshop', child: null };
  return { href: p === '/create' || p.startsWith('/create/') || p.startsWith('/for/') ? '/' : null, child: null };
}

/** Default breadcrumb: the group, the entry and the Studio section. A page may replace it with its own. */
export function crumbsFor(pathname, search = '') {
  const a = activeNav(pathname, search);
  for (const g of navFor(STAFF)) for (const i of g.items) {
    if (i.href !== a.href) continue;
    const child = a.child && i.children?.find((c) => c.href === a.child);
    return [{ text: g.group }, ...(child ? [{ text: i.label, href: i.href }, { text: child.label }] : [{ text: i.label }])];
  }
  return [];
}
