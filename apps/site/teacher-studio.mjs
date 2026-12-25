// Teacher Studio Library and Export (experimental): what they show, as plain data. Rows come from the Curriculum overview (/api/curriculum) and from the batches
// (/api/studio/lessons, whose status is the Content Factory's). Nothing here stores, generates, approves or sends anything. Statuses are never guessed: approval
// exists only in the Content Factory, so a curriculum lesson marked "reviewed" is still a draft here, and a lesson whose files could not be read has unknown audio.

/** Actions that do not exist yet, each with the reason shown to the person. */
export const NOT_YET = Object.freeze({
  regenerate: 'Regenerating a finished lesson is not built yet. Failed lessons can be retried in Create.',
  variants: 'Making variants from here is not built yet. In Create, choose more variants and include topics already in a batch.',
  theme: 'Changing the theme of saved lessons is not built yet.',
  audio: 'Adding narration from this page is not built yet. It uses paid credits and always needs a separate approval.',
  export: 'Exporting a selection is not built yet. Export copies the drafts of a whole batch; More saves one lesson.',
  approve: 'Approval is a person’s step in the Content Factory and is not available here.',
  exportApproved: 'The approved package is not built here yet. Approve and package with the Content Factory commands.',
});

/** One Library row per saved curriculum lesson and per batch lesson that was made or failed. */
export function libraryRows(data, batch = []) {
  const saved = (data?.chapters ?? []).flatMap((c) => c.items.filter((i) => i.location).map((i) => ({
    key: `${c.manifestId}/${i.id}`, manifestId: c.manifestId, itemId: i.id, title: i.title ?? i.id, collection: c.manifestId, collectionName: `Class ${c.class}: ${c.title}`, chapter: c.title, classLevel: `Class ${c.class}`, subject: c.subject,
    stale: i.state === 'stale', reviewed: i.review === 'reviewed' || i.review === 'released', approved: false, failed: false, audio: typeof i.recordedAudio === 'boolean' ? i.recordedAudio : null, seconds: i.durationTicks ? i.durationTicks / 10 : null,
  })));
  return [...batch.map((l) => ({ key: `${l.job}/${l.lessonId}`, job: l.job, lessonId: l.lessonId, itemId: l.lessonId, title: l.variant === 'v1' ? l.title : `${l.title} (${l.variant})`, collection: l.collectionId, collectionName: l.collection, chapter: l.chapter, classLevel: l.audience, subject: l.subject,
    stale: false, reviewed: false, approved: l.state === 'approved', failed: l.state === 'failed', error: l.error, audio: l.audio, seconds: l.seconds })), ...saved];
}
export const fileUrl = (r, name) => (r.job ? `/api/studio/file?job=${encodeURIComponent(r.job)}&lesson=${encodeURIComponent(r.lessonId)}&name=${name}` : `/api/curriculum/file?manifestId=${encodeURIComponent(r.manifestId)}&itemId=${encodeURIComponent(r.itemId)}&name=${name}`);
export const stateText = (r) => (r.failed ? 'Failed' : r.approved ? 'Approved' : r.stale ? 'Draft, out of date' : r.reviewed ? 'Draft, reviewed' : 'Draft');
export const audioText = (r) => (r.failed ? '—' : r.audio === null ? 'Unknown' : r.audio ? 'Recorded' : 'None');
export const lengthText = (s) => (s === null ? '—' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);

export const STATUS = Object.freeze([
  { id: 'all', label: 'All', test: () => true },
  { id: 'draft', label: 'Awaiting review', test: (r) => !r.approved && !r.failed },
  { id: 'approved', label: 'Approved', test: (r) => r.approved, note: 'No lesson is approved. Approval is a person’s step in the Content Factory; a review mark in Curriculum is not approval.' },
  { id: 'no-audio', label: 'No audio', test: (r) => r.audio === false && !r.failed },
  { id: 'failed', label: 'Failed', test: (r) => r.failed, note: 'No batch lesson has failed.' },
]);
export function filterRows(rows, { status = 'all', query = '', classLevel = '', subject = '', collection = '' } = {}) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean), test = (STATUS.find((s) => s.id === status) ?? STATUS[0]).test;
  return rows.filter((r) => test(r) && (!classLevel || r.classLevel === classLevel) && (!subject || r.subject === subject) && (!collection || r.collection === collection)
    && words.every((w) => `${r.title} ${r.itemId} ${r.chapter} ${r.collectionName} ${r.classLevel} ${r.subject}`.toLowerCase().includes(w)));
}
/** Filter choices [value, label]. Two chapters may share a title (Probability), so a collection is chosen by its id and shown with its class. */
export const optionsOf = (rows, key) => [...new Map(rows.map((r) => [r[key], key === 'collection' ? r.collectionName : r[key]]))].sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true }));

/** Library actions for the selected rows: `reason` is null when the action works now, otherwise the text shown to the person. */
export function actionsFor(rows) {
  const [r] = rows, one = rows.length === 0 ? 'Select a lesson first.' : rows.length > 1 ? 'Select just one lesson for this.' : null, file = one ?? (r.failed ? 'This lesson failed, so there is no file. See the reason in Create.' : null);
  const later = (id, label) => ({ id, label, reason: NOT_YET[id] });
  return {
    bar: [{ id: 'preview', label: 'Preview', reason: file }, { id: 'edit', label: 'Edit', reason: one ?? (r.job ? 'Editing a batch lesson is not built yet. Change the topic in Create for the next batch.' : null) }, later('regenerate', 'Regenerate'), later('audio', 'Add audio'), later('export', 'Export')],
    more: [{ id: 'saveVes', label: 'Save lesson.ves', reason: file }, { id: 'saveManifest', label: 'Save manifest.json', reason: file }, later('variants', 'Make variants'), later('theme', 'Change theme'), later('approve', 'Approve')],
  };
}

/** Curriculum chapters; counts come from saved files. */
export const collectionRows = (data) => (data?.chapters ?? []).map((c) => ({ manifestId: c.manifestId, title: c.title, course: `Class ${c.class} ${c.subject}`, planned: c.items.length,
  saved: c.items.filter((i) => i.location).length, stale: c.items.filter((i) => i.state === 'stale').length, reviewed: c.items.filter((i) => i.location && (i.review === 'reviewed' || i.review === 'released')).length, location: c.location }));
