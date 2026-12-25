// Teacher Studio shell (experimental): what the five sections show, as plain data. Rows come from the existing Curriculum overview (/api/curriculum);
// nothing here stores, generates, approves or sends anything. Statuses are never guessed: approval exists only in the Content Factory, so a curriculum
// lesson marked "reviewed" is still a draft here, and a lesson whose files could not be read has unknown audio.

/** Actions that do not exist yet, each with the reason shown to the person. */
export const NOT_YET = Object.freeze({
  newBatch: 'Batches are not built yet. To make one lesson now, use Quick Teacher.',
  importContent: 'Importing course content is not built yet. Curriculum lists the chapters that are already set up.',
  regenerate: 'Regenerating several lessons is not built yet. Use Edit to redo one lesson.',
  variants: 'Making variants is not built yet.',
  theme: 'Changing the theme of saved lessons is not built yet. Use Edit and choose another style.',
  audio: 'Adding narration from this page is not built yet. It uses paid credits and always needs a separate approval.',
  export: 'Exporting a selection is not built yet. Save lesson.ves for one lesson from More.',
  approve: 'Approval is a person’s step in the Content Factory and is not available here.',
});

/** One Library row per curriculum item that has a saved lesson. */
export function libraryRows(data) {
  return (data?.chapters ?? []).flatMap((c) => c.items.filter((i) => i.location).map((i) => ({
    key: `${c.manifestId}/${i.id}`, manifestId: c.manifestId, itemId: i.id, title: i.title ?? i.id, collection: c.manifestId, chapter: c.title, classLevel: String(c.class), subject: c.subject,
    stale: i.state === 'stale', reviewed: i.review === 'reviewed' || i.review === 'released', audio: typeof i.recordedAudio === 'boolean' ? i.recordedAudio : null, seconds: i.durationTicks ? i.durationTicks / 10 : null,
  })));
}
export const stateText = (r) => (r.stale ? 'Draft, out of date' : r.reviewed ? 'Draft, reviewed' : 'Draft');
export const audioText = (r) => (r.audio === null ? 'Unknown' : r.audio ? 'Recorded' : 'None');
export const lengthText = (s) => (s === null ? '—' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);

/** Status tabs. Approved and Failed read the Content Factory, which this page does not list yet, so they carry a note and never a number. */
export const STATUS = Object.freeze([
  { id: 'all', label: 'All', test: () => true },
  { id: 'draft', label: 'Draft', test: () => true },
  { id: 'approved', label: 'Approved', test: () => false, note: 'No approved lessons are listed here. Approval happens in the Content Factory, which this page does not read yet. A review mark in Curriculum is not approval.' },
  { id: 'no-audio', label: 'No audio', test: (r) => r.audio === false },
  { id: 'failed', label: 'Failed', test: () => false, note: 'Failed lessons will be listed here once batches exist. Nothing is recorded yet.' },
]);
export function filterRows(rows, { status = 'all', query = '', classLevel = '', subject = '', collection = '' } = {}) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean), test = (STATUS.find((s) => s.id === status) ?? STATUS[0]).test;
  return rows.filter((r) => test(r) && (!classLevel || r.classLevel === classLevel) && (!subject || r.subject === subject) && (!collection || r.collection === collection)
    && words.every((w) => `${r.title} ${r.itemId} ${r.chapter} class ${r.classLevel} ${r.subject}`.toLowerCase().includes(w)));
}
/** Filter choices [value, label]. Two chapters may share a title (Probability), so a collection is chosen by its id and shown with its class. */
export function optionsOf(rows, key) {
  const label = (r) => (key === 'collection' ? `Class ${r.classLevel}: ${r.chapter}` : key === 'classLevel' ? `Class ${r.classLevel}` : r[key]);
  return [...new Map(rows.map((r) => [r[key], label(r)]))].sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true }));
}

/** Library actions for a selection size: `reason` is null when the action works now, otherwise the text shown to the person. */
export function actionsFor(count) {
  const one = count === 1 ? null : count === 0 ? 'Select a lesson first.' : 'Select just one lesson for this.';
  const later = (id, label) => ({ id, label, reason: NOT_YET[id] });
  return {
    bar: [{ id: 'preview', label: 'Preview', reason: one }, { id: 'edit', label: 'Edit', reason: one }, later('regenerate', 'Regenerate'), later('audio', 'Add audio'), later('export', 'Export')],
    more: [{ id: 'saveVes', label: 'Save lesson.ves', reason: one }, { id: 'saveManifest', label: 'Save manifest.json', reason: one }, later('variants', 'Make variants'), later('theme', 'Change theme'), later('approve', 'Approve')],
  };
}

/** Collections are the curriculum chapters; counts come from saved files. */
export const collectionRows = (data) => (data?.chapters ?? []).map((c) => ({ manifestId: c.manifestId, title: c.title, course: `Class ${c.class} ${c.subject}`, planned: c.items.length,
  saved: c.items.filter((i) => i.location).length, stale: c.items.filter((i) => i.state === 'stale').length, reviewed: c.items.filter((i) => i.location && (i.review === 'reviewed' || i.review === 'released')).length, location: c.location }));
