// V03 — one generic attachment for any object of a scene plan: a balloon string, a kite string, a bag handle, a ball, a book. It replaces the old
// "only a notebook or a book" rule. An object (or a whole recipe component, through its `attach` parameter) follows a named point of a parent
// object between two explicit frames; before `from` it sits where it was authored, after `until` it stays where it was released. Nothing snaps
// silently: a parent that does not exist, a missing anchor, a parent that scales or turns, a cycle or a plane mismatch is a structured refusal.
// It lowers to ordinary x / y tracks before the layered 2.5D camera runs, so 2D and 2.5D share it. No skeleton, no physics, no new opcode.
import { valueAt } from './motion.mjs';
import { fail } from './diagrams.mjs';

export const COMPOSE_LIMITS = Object.freeze({ piecesPerRecipe: 40, maxKeys: 120 });
/** Named points of any rect / ellipse / text / image box as fractions of its width and height. */
export const ANCHOR_POINTS = Object.freeze({ center: [0.5, 0.5], top: [0.5, 0], bottom: [0.5, 1], left: [0, 0.5], right: [1, 0.5], 'top-left': [0, 0], 'top-right': [1, 0], 'bottom-left': [0, 1], 'bottom-right': [1, 1] });
const NAME = /^[a-z][a-z0-9-]{0,38}$/;

/** The `attach` value of a recipe parameter or an object: { to, anchor, dx?, dy?, from?, until? }. Throws a recipe refusal. */
export function checkAttachSpec(a, field = 'attach') {
  if (!a || typeof a !== 'object' || Array.isArray(a)) fail(`params.${field}`, '{ to, anchor, dx?, dy?, from?, until? }', typeof a, 'Give the attachment as an object.');
  for (const k of Object.keys(a)) if (!['to', 'anchor', 'dx', 'dy', 'from', 'until'].includes(k)) fail(`params.${field}.${k}`, 'to | anchor | dx | dy | from | until', 'unknown field', 'Remove the field; unknown fields are never ignored.');
  if (!NAME.test(a.to ?? '')) fail(`params.${field}.to`, 'the id of an object in this scene', a.to, 'Name the parent object by its id.');
  if (!NAME.test(a.anchor ?? '')) fail(`params.${field}.anchor`, `one of ${Object.keys(ANCHOR_POINTS).join(', ')} or a point the parent picture declares`, a.anchor, 'Name the parent point.');
  const dx = a.dx ?? 0, dy = a.dy ?? 0;
  for (const [n, v] of [['dx', dx], ['dy', dy]]) if (!(typeof v === 'number' && Number.isFinite(v) && v >= -1 && v <= 1)) fail(`params.${field}.${n}`, 'number -1..1', v, 'Give a small normalized offset.');
  for (const n of ['from', 'until']) if (a[n] !== undefined && !Number.isInteger(a[n])) fail(`params.${field}.${n}`, 'a whole frame number', a[n], 'Give frames as whole numbers.');
  return { to: a.to, anchor: a.anchor, dx, dy, ...(a.from !== undefined ? { from: a.from } : {}), ...(a.until !== undefined ? { until: a.until } : {}) };
}

/**
 * Resolve every `attach` of one scene in place. `bad(object, field, expected, actual, remedy)` records a refusal; an object that cannot be
 * resolved keeps no attach field and the plan is refused by the caller.
 */
export function resolveAttachments(sc, { assets = {}, bad }) {
  const objects = sc.objects ?? [], tracks = sc.tracks ?? [], byId = new Map(objects.map((o) => [o.id, o]));
  const todo = objects.filter((o) => o?.attach !== undefined);
  if (!todo.length) return;
  const trackOf = (id, prop) => tracks.find((t) => t.target === id && t.property === prop);
  const done = new Set(), failed = new Set(), start = sc.start, last = sc.end - 1;
  const guard = (o) => {
    const a = o.attach; let spec;
    try { spec = checkAttachSpec(a, 'attach'); } catch (e) { if (!e.rec) throw e; bad(o.id, e.rec.field, e.rec.expected, e.rec.actual, e.rec.remedy); return null; }
    const parent = byId.get(spec.to);
    if (!parent) { bad(o.id, 'attach.to', 'the id of an object in the same scene', spec.to, 'Attach to an object that is drawn in this scene.'); return null; }
    if (parent === o) { bad(o.id, 'attach.to', 'another object', 'itself', 'An object cannot follow itself.'); return null; }
    if (parent.type === 'line') { bad(o.id, 'attach.to', 'a rect, ellipse, text or image', 'line', 'A line has no box to hold; attach to the shape that owns it.'); return null; }
    const declared = parent.type === 'image' ? assets[parent.assetId]?.anchors?.[spec.anchor] : undefined;
    if (!ANCHOR_POINTS[spec.anchor] && !(Array.isArray(declared) && declared.length === 2)) { bad(o.id, 'attach.anchor', `one of ${Object.keys(ANCHOR_POINTS).join(', ')}${parent.type === 'image' ? ' or a point this picture declares' : ''}`, spec.anchor, parent.type === 'image' ? `The picture "${parent.assetId}" does not declare a "${spec.anchor}" point, so nothing can be held there. Use a listed point or a picture that shows it.` : 'Use a listed point.'); return null; }
    for (const prop of ['scale', 'rotation']) if (trackOf(parent.id, prop)) { bad(o.id, 'attach.to', 'a parent that only moves', `a ${prop} track on ${parent.id}`, 'Attachment follows position only; remove the parent\'s scale or rotation, or do not attach.'); return null; }
    const from = spec.from ?? start, until = spec.until ?? last;
    if (from < start || until > last || from > until) { bad(o.id, 'attach.from/until', `frames inside ${start}..${last}, from <= until`, `${from}..${until}`, 'Keep the attachment inside the scene.'); return null; }
    const cd = o.depth, pd = parent.depth;
    if (cd !== undefined && pd !== undefined && Math.abs(cd - pd) > 0.05) { bad(o.id, 'depth', `within 0.05 of the parent's depth ${pd}`, cd, 'An attached object shares its parent\'s plane, so both keep the same relative position when the camera moves.'); return null; }
    if (trackOf(o.id, 'x') || trackOf(o.id, 'y')) { bad(o.id, 'tracks', 'no own x or y track', 'an x or y track', 'An attached object takes its motion from the parent; remove its own movement tracks.'); return null; }
    return { spec, parent, from, until, declared };
  };
  let progress = true;
  while (progress && done.size + failed.size < todo.length) {
    progress = false;
    for (const o of todo) {
      if (done.has(o.id) || failed.has(o.id)) continue;
      const parentId = o.attach?.to, pending = todo.some((q) => q.id === parentId && !done.has(q.id));
      if (pending && !failed.has(parentId)) { const seenChain = new Set([o.id]); let q = byId.get(parentId), cyc = false; while (q?.attach) { if (seenChain.has(q.id)) { cyc = true; break; } seenChain.add(q.id); q = byId.get(q.attach.to); } if (cyc) { bad(o.id, 'attach.to', 'an acyclic chain', 'a cycle', 'Objects cannot follow each other in a loop.'); failed.add(o.id); progress = true; } continue; }
      const g = guard(o); if (!g) { failed.add(o.id); progress = true; continue; }
      const { spec, parent, from, until, declared } = g, [fx, fy] = ANCHOR_POINTS[spec.anchor] ?? declared, [aw, ah] = parent.anchor ?? [0.5, 0.5];
      const tx = trackOf(parent.id, 'x'), ty = trackOf(parent.id, 'y'), moves = Boolean(tx || ty) || spec.from !== undefined || spec.until !== undefined;
      const ap = (f) => { const px = tx ? valueAt(tx, f) : parent.x ?? 0, py = ty ? valueAt(ty, f) : parent.y ?? 0; return [px + (0.5 - aw) * parent.w + (fx - 0.5) * parent.w, py + (0.5 - ah) * parent.h + (fy - 0.5) * parent.h]; };
      const isLine = o.type === 'line', ox = isLine ? o.points[0][0] : 0, oy = isLine ? o.points[0][1] : 0;
      const place = (f) => { const [qx, qy] = ap(f); return [qx + spec.dx - ox, qy + spec.dy - oy]; };
      const authored = isLine ? [o.x ?? 0, o.y ?? 0] : [o.x, o.y];
      if (!moves) { [o.x, o.y] = place(start); }
      else {
        const interp = tx?.interpolation ?? ty?.interpolation ?? 'linear';
        let frames = new Set([from, until]); for (const t of [tx, ty]) for (const k of t?.keys ?? []) if (k.frame >= from && k.frame <= until) frames.add(k.frame);
        if (interp === 'ease-in-out' && until - from > 2) { const step = Math.max(1, Math.ceil((until - from) / 16)); for (let f = from; f <= until; f += step) frames.add(f); }
        frames = [...frames].sort((a, b) => a - b);
        if (frames.length > COMPOSE_LIMITS.maxKeys - 2) { // a long, finely keyed parent (a walking figure): follow it with evenly spaced keys, ends kept
          const keep = new Set([from, until]), want = COMPOSE_LIMITS.maxKeys - 4; for (let i = 0; i < want; i++) keep.add(frames[Math.round((i * (frames.length - 1)) / (want - 1))]);
          frames = frames.filter((f) => keep.has(f));
        }
        const xs = frames.map((f) => ({ frame: f, value: place(f)[0] })), ys = frames.map((f) => ({ frame: f, value: place(f)[1] }));
        if (from > start) { const pre = from - 1 > start ? [{ frame: start, authored: 0 }, { frame: from - 1, authored: 0 }] : [{ frame: start, authored: 0 }]; xs.unshift(...pre.map((k) => ({ frame: k.frame, value: authored[0] }))); ys.unshift(...pre.map((k) => ({ frame: k.frame, value: authored[1] }))); }
        if (xs.length < 2) { xs.push({ frame: last, value: xs[0].value }); ys.push({ frame: last, value: ys[0].value }); }
        if (xs.length > COMPOSE_LIMITS.maxKeys) { bad(o.id, 'attach', `at most ${COMPOSE_LIMITS.maxKeys} keyframes`, xs.length, 'Shorten the attachment or simplify the parent movement.'); failed.add(o.id); progress = true; continue; }
        o.x = xs[0].value; o.y = ys[0].value;
        const same = (k) => k.every((q) => q.value === k[0].value);
        const mk = (prop, keys) => ({ target: o.id, property: prop, interpolation: interp, keys });
        if (!same(xs)) tracks.push(mk('x', xs)); if (!same(ys)) tracks.push(mk('y', ys));
      }
      if (o.depth === undefined && parent.depth !== undefined) o.depth = Math.min(1, parent.depth + 0.002);
      else if (o.depth !== undefined && parent.depth !== undefined && o.depth < parent.depth) o.depth = Math.min(1, parent.depth + 0.0005);
      delete o.attach; done.add(o.id); progress = true;
    }
  }
  for (const o of todo) if (!done.has(o.id) && !failed.has(o.id)) { bad(o.id, 'attach', 'a resolvable parent', 'unresolved', 'Check the parent id.'); delete o.attach; }
  for (const o of todo) delete o.attach;
  sc.tracks = tracks;
}
