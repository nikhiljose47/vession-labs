// The Workspace menu: short labels only. What is SHOWN depends on the role the server reports for this identity; it is a
// convenience. Every Workshop and API route is still authorised by the server (token, roster role, 403), never by this list.
// There is no separate review page, Settings, Help or Sign out in this build, so none is listed.
const STAFF = ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator'];
export const hasTeamRole = (roles) => Array.isArray(roles) && roles.some((r) => STAFF.includes(r));

/** Menu entries [label, route] for a set of roles. Unknown or empty roles get the public menu (fail closed). */
export function menuFor(roles) {
  const has = (...r) => Array.isArray(roles) && roles.some((x) => r.includes(x));
  const out = [['My videos', '/create/video'], ['Templates & styles', '/create/brief']];
  if (has(...STAFF)) out.push(['Improve Vession', '/workshop']);
  if (has('owner', 'reviewer', 'publisher', 'evaluator')) out.push(['Examples', '/showcase/']);
  if (has('owner')) out.push(['Advanced tools', '/dev']);
  out.push(['Story production (street scene)', '/create/directed'], ['Shot editor', '/create/shots'], ['Release log', '/about#log'], ['About', '/about']);
  return out;
}
