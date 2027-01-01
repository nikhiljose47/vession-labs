// Teacher Studio Library and Export (experimental): what they show, as plain data. Rows come from the batches and imports (/api/studio/lessons, whose status is the
// Content Factory's) and from the Curriculum overview (/api/curriculum). Nothing here stores, generates, approves or sends anything. Statuses are never guessed:
// approval exists only in the Content Factory, so a curriculum lesson marked "reviewed" is still a draft here, and unreadable files have unknown audio.

/** Reasons for actions that a row cannot do, each said to the person. */
export const WHY = Object.freeze({
  none: 'Select a lesson first.', one: 'Select just one lesson for this.', failed: 'This lesson failed, so there is no file. Try it again in Create.',
  saved: 'This lesson belongs to Curriculum. Press Edit to change a copy, or use More, Copy to a collection.', imported: 'This lesson came from a file. Press Edit to change it or to download it, or use More, Copy to a collection.', closed: 'This file can only be played. Open it to add the source it was made from.',
  waiting: 'A new revision of this lesson is waiting to be made. Finish or cancel it in Create.', copy: 'This lesson was copied from a source, so there is no request to repeat.',
});

/** One Library row per batch lesson that was made or failed, per imported lesson, and per saved curriculum lesson. */
export function libraryRows(data, batch = [], imports = []) {
  const saved = (data?.chapters ?? []).flatMap((c) => c.items.filter((i) => i.location).map((i) => ({
    key: `${c.manifestId}/${i.id}`, kind: 'saved', manifestId: c.manifestId, itemId: i.id, title: i.title ?? i.id, variant: '', collection: c.manifestId, collectionName: `Class ${c.class}: ${c.title}`, chapter: c.title, classLevel: `Class ${c.class}`, subject: c.subject, source: 'Curriculum', drawing: 'native', locale: 'en-IN',
    stale: i.state === 'stale', reviewed: i.review === 'reviewed' || i.review === 'released', approved: false, failed: false, archived: false, revision: null, audio: typeof i.recordedAudio === 'boolean' ? i.recordedAudio : null, seconds: i.durationTicks ? i.durationTicks / 10 : null,
  })));
  const own = batch.map((l) => ({ key: `${l.job}/${l.lessonId}`, kind: 'batch', job: l.job, lessonId: l.lessonId, itemId: l.lessonId, topicId: l.topicId, title: l.title, variant: l.variant, collection: l.collectionId, collectionName: l.collection, chapter: l.chapter, classLevel: l.audience, subject: l.subject, source: 'Editable', drawing: l.drawing ?? '', locale: 'en-IN', copy: l.copy === true,
    stale: false, reviewed: false, approved: l.state === 'approved', failed: l.state === 'failed' && !l.playable, waiting: !['review', 'approved'].includes(l.state), archived: l.archived === true, error: l.error, revision: l.playable ?? l.revision ?? 1, approvedRevision: l.approvedRevision ?? null, audio: l.audio, seconds: l.seconds }));
  const outside = imports.map((m) => ({ key: `import/${m.id}`, kind: 'import', import: m.id, itemId: m.lessonId, title: m.title, variant: '', collection: 'imports', collectionName: 'Imported', chapter: m.chapter, classLevel: m.classLevel ? `Level ${m.classLevel}` : 'Not given', subject: m.subject || 'Not given', source: m.source ? 'Editable' : 'Play only', drawing: '', locale: '',
    stale: false, reviewed: false, approved: false, failed: false, archived: m.archived === true, sourced: !!m.source, revision: m.now ?? 1, audio: m.audio, seconds: m.seconds }));
  return [...own, ...outside, ...saved];
}
const enc = encodeURIComponent;
export const fileUrl = (r, name, revision = null) => (r.job ? `/api/studio/file?job=${enc(r.job)}&lesson=${enc(r.lessonId)}${revision ? `&revision=${revision}` : ''}&name=${name}` : r.import ? `/api/studio/file?import=${enc(r.import)}${revision ? `&revision=${revision}` : ''}&name=${name}` : `/api/curriculum/file?manifestId=${enc(r.manifestId)}&itemId=${enc(r.itemId)}&name=${name}`);
export const nameOf = (r) => (r.variant && r.variant !== 'v1' ? `${r.title} (${r.variant})` : r.title);
export const stateText = (r) => (r.failed ? 'Failed' : r.approved ? 'Approved' : r.kind === 'import' ? 'Imported' : r.approvedRevision ? `Draft, r${r.approvedRevision} approved` : r.stale ? 'Draft, out of date' : r.reviewed ? 'Draft, reviewed' : 'Draft');
export const audioText = (r) => (r.failed ? '—' : r.audio === null ? 'Unknown' : r.audio ? 'Recorded' : 'None');
export const DRAWING = Object.freeze({ native: 'Native 2D', layered: '2.5D', solid: '3D', unknown: 'Not known' });
export const lengthText = (s) => (s === null || s === undefined ? '—' : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`);
export const sizeText = (n) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export const STATUS = Object.freeze([
  { id: 'all', label: 'All', test: () => true },
  { id: 'draft', label: 'Awaiting review', test: (r) => !r.approved && !r.failed && r.kind !== 'import' },
  { id: 'approved', label: 'Approved', test: (r) => r.approved || !!r.approvedRevision, note: 'No lesson is approved. Approval is a person’s step in the Content Factory; a review mark in Curriculum is not approval.' },
  { id: 'no-audio', label: 'No voice', test: (r) => r.audio === false && !r.failed },
  { id: 'failed', label: 'Failed', test: (r) => r.failed, note: 'No batch lesson has failed.' },
]);
/** `drawing` is an exact filter; `section` is the sidebar's kind and hides only lessons known to be of another kind. */
export function filterRows(rows, { status = 'all', query = '', classLevel = '', subject = '', collection = '', source = '', drawing = '', section = '', archived = false } = {}) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean), test = (STATUS.find((s) => s.id === status) ?? STATUS[0]).test;
  return rows.filter((r) => !!r.archived === archived && test(r) && (!classLevel || r.classLevel === classLevel) && (!subject || r.subject === subject) && (!collection || r.collection === collection) && (!source || r.source === source) && (!drawing || (r.drawing || 'unknown') === drawing) && (!section || !r.drawing || r.drawing === section)
    && words.every((w) => `${nameOf(r)} ${r.itemId} ${r.chapter} ${r.collectionName} ${r.classLevel} ${r.subject} ${r.locale}`.toLowerCase().includes(w)));
}
/** Filter choices [value, label]. Two chapters may share a title (Probability), so a collection is chosen by its id and shown with its class. */
export const optionsOf = (rows, key) => [...new Map(rows.map((r) => [r[key], key === 'collection' ? r.collectionName : r[key]]))].sort((a, b) => a[1].localeCompare(b[1], 'en', { numeric: true }));

/** Library actions for the selected rows: `reason` is null when the action works now, otherwise the text shown to the person. */
export function actionsFor(rows) {
  const some = rows.length ? null : WHY.none, one = some ?? (rows.length > 1 ? WHY.one : null), bad = (test, why) => (rows.some(test) ? `${why}${rows.length > 1 ? ` (${rows.filter(test).length} of the selected lessons)` : ''}` : null);
  const file = bad((r) => r.failed, WHY.failed), own = some ?? bad((r) => r.kind === 'saved', WHY.saved) ?? bad((r) => r.kind === 'import', WHY.imported) ?? file, ready = own ?? bad((r) => r.waiting, WHY.waiting), again = ready ?? bad((r) => r.copy, WHY.copy);
  const archived = rows.length > 0 && rows.every((r) => r.archived);
  return {
    bar: [{ id: 'preview', label: 'Play', reason: one ?? file }, { id: 'edit', label: 'Edit', reason: one ?? file ?? bad((r) => r.waiting, WHY.waiting) ?? bad((r) => r.kind === 'import' && !r.sourced, WHY.closed) }, { id: 'audio', label: 'Add voice', reason: ready }, { id: 'export', label: 'Export', reason: own }],
    more: [{ id: 'variants', label: 'Make variants', reason: own ?? bad((r) => r.copy, WHY.copy) }, { id: 'look', label: 'Change look', reason: ready }, { id: 'remake', label: 'Make again', reason: again },
      { id: 'copy', label: 'Copy to a collection', reason: some ?? file ?? bad((r) => r.kind === 'import' && !r.sourced, WHY.closed) }, { id: 'move', label: 'Move to a collection', reason: own },
      { id: 'archive', label: archived ? 'Restore from archive' : 'Archive', reason: some ?? bad((r) => r.kind === 'saved', 'Curriculum lessons are managed in Curriculum.') },
      { id: 'quick', label: 'Open in Quick Teacher', reason: one ?? bad((r) => r.kind !== 'saved', 'Only for Curriculum lessons. Use Edit here.') }, { id: 'video', label: 'Make a video (MP4)', reason: one ?? own }, { id: 'saveVes', label: 'Save lesson.ves', reason: one ?? file }, { id: 'saveManifest', label: 'Save manifest.json', reason: one ?? file }],
  };
}

/** The name a recording should have so that many can be imported at once, and the way back from a name to its line. */
export const recordingName = (lessonId, cue) => `${lessonId}__${cue}`;
export function matchRecordings(names, lessons) {
  const want = new Map(lessons.flatMap((l) => l.cues.map((c) => [recordingName(l.lessonId, c.id).toLowerCase(), { ...l, cue: c.id }]))), hit = [], miss = [];
  names.forEach((name, i) => { const l = want.get(String(name).replace(/\.[^.]+$/, '').toLowerCase()); if (l) hit.push({ i, job: l.job, lessonId: l.lessonId, cue: l.cue }); else miss.push(name); });
  return { hit, miss };
}
const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
export const scriptCsv = (lessons) => `\ufeff${[['file name', 'lesson', 'line', 'words'], ...lessons.flatMap((l) => l.cues.map((c, i) => [`${recordingName(l.lessonId, c.id)}.wav`, l.title, i + 1, c.text]))].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

/** Curriculum chapters; counts come from saved files. */
export const collectionRows = (data) => (data?.chapters ?? []).map((c) => ({ manifestId: c.manifestId, title: c.title, course: `Class ${c.class} ${c.subject}`, planned: c.items.length,
  saved: c.items.filter((i) => i.location).length, stale: c.items.filter((i) => i.state === 'stale').length, reviewed: c.items.filter((i) => i.location && (i.review === 'reviewed' || i.review === 'released')).length, location: c.location }));
