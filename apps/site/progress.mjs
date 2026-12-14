// Create progress: four named stages, derived from what a person has actually accepted (never from elapsed time).
// Pure: no DOM, no storage. Stage content lives in the project; this only records acceptance, staleness, the active stage and notes.
export const STEP_NAMES = Object.freeze(['Story', 'Look & Sound', 'Scenes', 'Review & Create']);
const DEPENDENTS = Object.freeze({ 1: [3, 4], 2: [3, 4], 3: [4], 4: [] });
const flags = (v) => { const o = {}; for (const n of [1, 2, 3, 4]) if (v && v[n] === true) o[n] = true; return o; };

export const blankProgress = () => ({ done: {}, stale: {}, notes: {}, active: 1 });
export function sanitizeProgress(input) {
  const v = input && typeof input === 'object' ? input : {};
  const notes = {}; for (const n of [1, 2, 3, 4]) if (typeof v.notes?.[n] === 'string') notes[n] = v.notes[n].slice(0, 1500);
  return { done: flags(v.done), stale: flags(v.stale), notes, active: Number.isInteger(v.active) && v.active >= 1 && v.active <= 4 ? v.active : 1 };
}
/** A stage was edited: it is no longer accepted until confirmed again, and accepted stages after it need review. */
export function touchStage(p, n) {
  const stale = { ...p.stale }; for (const d of DEPENDENTS[n] ?? []) if (p.done[d]) stale[d] = true;
  return { ...p, done: { ...p.done, [n]: false }, stale };
}
/** exportInfo: { file, revision } of the last real export, or null. Review counts only for a current, playable export. */
export function progressOf(p, current, exportInfo, revision) {
  const exportCurrent = !!exportInfo?.file && exportInfo.revision === revision;
  const steps = STEP_NAMES.map((name, i) => {
    const id = i + 1;
    const accepted = id === 4 ? exportCurrent : !!p.done[id];
    const stale = id === 4 ? !!exportInfo?.file && !exportCurrent : !!p.stale[id] && !!p.done[id];
    return { id, name, state: id === current ? 'active' : stale ? 'stale' : accepted ? 'accepted' : 'pending', accepted: accepted && !stale };
  });
  const missing = (id) => steps.slice(0, id - 1).find((s) => !p.done[s.id]);
  return { steps, accepted: steps.filter((s) => s.accepted).length, canOpen: (id) => !missing(id), reason: (id) => { const m = missing(id); return m ? `Finish ${m.name} first.` : ''; } };
}
