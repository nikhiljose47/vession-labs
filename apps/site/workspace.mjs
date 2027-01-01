/* global URLSearchParams */
// The workspace navigation, grouped by what a person wants to do. What is SHOWN depends on the role the server reports for this identity; it is a
// convenience. Every Workshop and API route is still authorised by the server (token, roster role, 403), never by this list.
// There is no separate review page, Settings, Help or Sign out in this build, so none is listed.
const STAFF = ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator'];
export const hasTeamRole = (roles) => Array.isArray(roles) && roles.some((r) => STAFF.includes(r));

/** The sections of the Teacher Studio, in order. The first one is the landing page. Older addresses open the section that took them over. */
export const STUDIO_ROUTE = '/create/bulk';
export const STUDIO_SECTIONS = Object.freeze([['create', 'Create'], ['library', 'Library'], ['edit', 'Edit'], ['export', 'Export']]);
export const STUDIO_ALIASES = Object.freeze({ collections: 'create', batches: 'create', audio: 'library', exports: 'export' });
export const studioPath = (id) => (id === 'create' ? STUDIO_ROUTE : `${STUDIO_ROUTE}/${id}`);

/** Grouped entries `{ label, href, children? }` for a set of roles. Unknown or empty roles get the public entries only (fail closed). */
export function navFor(roles) { // `top`: shown at the right of the header; on a small screen, in the menu
  const has = (...r) => Array.isArray(roles) && roles.some((x) => r.includes(x));
  const item = (label, href, more) => ({ label, href, ...more });
  return [
    { group: 'Create', items: [item('New video', '/'), item('My videos', '/create/video'), item('Templates & styles', '/create/brief')] },
    { group: 'Teaching', items: [item('Quick Teacher', '/create/explanation/teacher'), item('Quick Experiment', '/create/experiment'), item('Curriculum', '/curriculum'),
      item('Teacher Studio', STUDIO_ROUTE, { children: STUDIO_SECTIONS.map(([id, label]) => item(label, studioPath(id))) })] },
    { group: 'Tools', items: [item('Quick Explanation', '/create/explanation'), item('Shot editor', '/create/shots'), item('Story production (street scene)', '/create/directed')] },
    { group: 'Other', items: [
      ...(has(...STAFF) ? [item('Improve Vession', '/workshop', { top: true })] : []),
      ...(has('owner', 'reviewer', 'publisher', 'evaluator') ? [item('Examples', '/showcase/', { top: true })] : []),
      ...(has('owner') ? [item('Advanced tools', '/dev', { top: true })] : []),
      item('About & releases', '/about', { top: true })] },
  ];
}

/** The three kinds of picture: Native and 2.5D are chosen at the top of the sidebar, 3D at the top right of the header. `omit` lists tools that cannot make that kind; tools that can make several appear under each. */
const TEACH_2D = ['/curriculum', '/create/experiment', '/create/explanation'], TOOLS_3D = ['/create/shots', '/create/directed'];
export const KINDS = Object.freeze([
  { id: 'native', label: 'Native', title: 'Native 2D', omit: TOOLS_3D, what: 'Flat drawings, diagrams and a tutor on a board.', engine: 'Drawn by Vession. Blender is not used.', video: 'In step 2, choose “Simple 2D slides” or “Animated diagrams”.' },
  { id: 'layered', label: '2.5D', title: '2.5D', omit: [...TEACH_2D, ...TOOLS_3D], what: 'Flat pictures placed at different depths. When the camera moves, near things move more than far things, so the scene looks deep.', engine: 'Drawn by Vession. Blender is not used, and there are no 3D models.', video: 'In step 2, choose the card that includes “Layered 2.5D”, then choose it under Picture style.' },
  { id: 'solid', label: '3D', title: '3D', omit: TEACH_2D, what: 'Real 3D shapes, objects and people, seen by a moving camera.', engine: 'Drawn by Vession. Blender is an optional, slower renderer for some object videos, and it prepares some of the 3D people and places.', video: 'In step 2, choose “Existing 3D”. It is offered only when the 3D files are on this computer.' },
]);
export const kindById = (id) => KINDS.find((k) => k.id === id) ?? KINDS[0];
/** The sidebar for one kind: the same entries as navFor, without the tools that cannot make it. The open page (`here`) is always listed: opening a page never changes the chosen kind. */
export const navForKind = (id, roles, here = null) => navFor(roles).map((g) => ({ ...g, items: g.items.filter((i) => i.href === here || !kindById(id).omit.includes(i.href)) })).filter((g) => g.items.length);

const trim = (p) => p.replace(/\/+$/, '') || '/';
/** The entry (and Studio section) a page belongs to. Purpose pages such as /create/education belong to "New video"; the lesson workspace (?teacher=) to Quick Teacher. */
export function activeNav(pathname, search = '') {
  const p = trim(pathname);
  if (p === STUDIO_ROUTE || p.startsWith(`${STUDIO_ROUTE}/`)) { const id = p.slice(STUDIO_ROUTE.length + 1) || 'create'; return { href: STUDIO_ROUTE, child: studioPath(STUDIO_ALIASES[id] ?? id) }; }
  if (p === '/create/explanation' && new URLSearchParams(search).has('teacher')) return { href: new URLSearchParams(search).get('from') === 'experiment' ? '/create/experiment' : '/create/explanation/teacher', child: null };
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
    return [...(i.top ? [] : [{ text: g.group }]), ...(child ? [{ text: i.label, href: i.href }, { text: child.label }] : [{ text: i.label }])];
  }
  return [];
}
