// Teacher Studio (experimental) at /create/bulk: the frame of its sections, Create (studio-create.js), Library (studio-library.js), Edit (edit-lesson.js) and Export (here).
import { downloadName } from './file-name.mjs';
import { api } from './generation.js';
import { viewEdit } from './edit-lesson.js';
import { viewCreate } from './studio-create.js';
import { viewLibrary } from './studio-library.js';
import { empty, exportDialog, guide, put, saveBytes, saveZip, table, th } from './studio-ui.js';
import { collectionRows, fileUrl, sizeText } from './teacher-studio.mjs';
import { h } from './ui.js';
import { STUDIO_SECTIONS, studioPath } from './workspace.mjs';

const GUIDE = {
  create: ['How to make lessons', [['1. Make a collection', 'One course, subject or class. It keeps your topics and every lesson made from them.'], ['2. Add topics', 'Paste a list, or import a CSV or JSON file. Give each topic the text or question to teach.'], ['3. Choose the look', 'Style, tutor, length and lesson type. “Preview plan” shows what will be made before anything runs.'], ['4. Get the lessons', 'Export the prompts, give them to your AI and import its replies. Or start the AI tool on this computer.']]],
  library: ['What you can do here', [['Play and edit', 'Press a lesson’s name to play it. Press Edit to change its words, theme, voice or places.'], ['Import a file', 'Press “Import a file”. You can play and edit a finished lesson (.ves) or a lesson source (.json).'], ['Add or change the voice', 'Tick one or more lessons, then press Add voice. Use your own recordings or the paid voice.'], ['Share', 'Tick lessons, then press Export. You get a folder and a ZIP. Drafts and approved lessons are always kept apart.']]],
  export: ['What an export contains', [['Files', 'Each lesson with its sound and pictures, and one list of everything in the package.'], ['Drafts or approved', 'Drafts are for checking on your own computer. Give students only lessons that a person has approved.'], ['Export changes', 'Makes a smaller package with only what is new since an earlier export. It deletes nothing.']]],
};
const link = (href, text) => h('a', { href, text });

/** `from` is the last part of the address when an older link (audio, collections, batches, exports) was opened. */
export async function viewStudio({ section, from, announce }) {
  const [, label] = STUDIO_SECTIONS.find(([id]) => id === section), why = h('p', { class: 'ts-why', role: 'status' }), say = (t) => { why.textContent = t; };
  announce(`Teacher Studio: ${label}`);
  let body; try { body = await { create: () => viewCreate(say), library: () => viewLibrary(say, { status: from === 'audio' ? 'no-audio' : 'all', why }), edit: () => viewEdit(say), export: exportView }[section](); } catch (e) { body = empty('The Teacher Studio could not be read.', `${e.message} This page needs the Vession Console running on this computer.`); }
  const lead = { create: 'Turn a list of topics into lessons you can play.', library: 'All your lessons in one place. Play, edit, add a voice, import or export.', edit: 'Open a finished lesson, press what you want to change, and save a new version.', export: 'Pack finished lessons into files you can share.' }[section];
  return h('div', { class: 'page' }, h('div', { class: 'wrap' },
    h('div', { class: 'ts-head' }, h('div', {}, h('h1', { text: section === 'create' ? 'Teacher Studio' : label }), h('p', { text: lead })), section === 'create' ? h('a', { class: 'btn', href: '/create/explanation/teacher', text: 'One lesson: Quick Teacher' }) : null),
    h('nav', { 'aria-label': 'Teacher Studio sections' }, h('ul', { class: 'ts-tabs' }, STUDIO_SECTIONS.map(([id, t]) => h('li', {}, h('a', { href: studioPath(id), 'aria-current': id === section ? 'page' : false, text: t }))))),
    section === 'edit' ? null : guide(...GUIDE[section]), section === 'library' ? null : why, body));


  async function exportView() {
    const [data, made] = await Promise.all([api('/api/curriculum'), api('/api/studio/exports')]), chapters = collectionRows(data).filter((r) => r.saved), c = made.choices, host = h('div', {}), redraw = async () => { const n = await exportView(); put(host, n); };
    if (!c.total && !made.exports.length && !chapters.length) return empty('Nothing to export yet.', 'Batches and saved lessons appear here.', link(studioPath('create'), 'Open Create'));
    const subjects = [...new Set(c.courses.map((x) => x.subject))].sort(), scopes = [['Everything', { all: true }, c.total, c.approved], ...c.courses.flatMap((x) => [[x.name, { collections: [x.id] }, x.lessons, x.approved, 'Course'], ...Object.entries(x.chapters).filter(() => Object.keys(x.chapters).length > 1).map(([ch, n]) => [`${x.name}: ${ch}`, { chapters: [{ collection: x.id, chapter: ch }] }, n, null, 'Chapter'])]), ...(subjects.length > 1 ? subjects.map((s) => { const own = c.courses.filter((x) => x.subject === s); return [s, { subjects: [s] }, own.reduce((n, x) => n + x.lessons, 0), own.reduce((n, x) => n + x.approved, 0), 'Subject']; }) : [])];
    const since = async (r) => { say('Comparing…'); try { const x = await api('/api/studio/export', { since: r.id, kind: r.kind }); await redraw(); say(`${x.changes.added} added, ${x.changes.changed} changed, ${x.changes.removed} no longer included, ${x.changes.unchanged} unchanged. The new files are in ${x.folder}.`); } catch (e) { say(`That did not work: ${e.message}`); } };
    put(host, c.total ? table('What can be exported', [th('Lessons'), th('Kind', 'hide-s'), th('Made'), th('Approved', 'hide-s'), th('Action')], h('tbody', {}, scopes.map(([name, scope, n, ok, kind]) => h('tr', {}, h('td', { class: 't' }, h('span', { text: name })), h('td', { class: 'hide-s', text: kind ?? 'All courses' }), h('td', { text: String(n) }), h('td', { class: 'hide-s', text: ok === null ? '—' : String(ok) }), h('td', { class: 'ts-do' }, h('button', { class: 'btn sm', type: 'button', 'aria-label': `Export ${name}`, onclick: () => exportDialog(scope, name, say, redraw) }, 'Export')))))) : empty('No lesson has been made yet.', link(studioPath('create'), 'Open Create')),
      h('p', { class: 'small muted' }, 'To export single lessons, select them in ', link(studioPath('library'), 'Library'), '.'),
      made.exports.length ? [h('h2', { class: 'ts-h2', text: 'Earlier exports' }), table('Earlier exports', [th('Export'), th('Contents'), th('Lessons', 'hide-s'), th('Size', 'hide-s'), th('Folder', 'hide-s'), th('Action')], h('tbody', {}, made.exports.map((r) => h('tr', {}, h('td', { class: 't', title: r.name }, h('span', { text: r.name })), h('td', { text: `${r.kind === 'approved' ? 'Approved' : 'Drafts'}${r.changes ? ', changes only' : ''}` }), h('td', { class: 'hide-s', text: r.changes ? `${r.lessons} of ${r.total}` : String(r.lessons) }), h('td', { class: 'hide-s', text: sizeText(r.bytes) }), h('td', { class: 'hide-s small', text: r.folder }),
        h('td', { class: 'ts-do' }, r.zipBytes ? h('button', { class: 'btn sm', type: 'button', 'aria-label': `Save the ZIP of ${r.name}`, onclick: () => saveZip(r).catch((e) => say(e.message)) }, 'Save ZIP') : null, h('button', { class: 'btn sm', type: 'button', 'aria-label': `Export what changed since ${r.name}`, onclick: () => since(r) }, 'Export changes'))))))] : null,
    chapters.length ? h('details', { class: 'ts-card' }, h('summary', { text: `Curriculum folders (${chapters.length})` }), h('p', { class: 'small muted', text: 'Unapproved drafts that are already saved in a folder on this computer.' }), table('Curriculum folders', [th('Chapter'), th('Lessons'), th('Folder', 'hide-s'), th('')], h('tbody', {}, chapters.map((r) => h('tr', {}, h('td', { class: 't' }, h('span', { text: `${r.title} (${r.course})` })), h('td', { text: `${r.saved} of ${r.planned}` }), h('td', { class: 'hide-s small', text: r.location }),
      h('td', { class: 'ts-do' }, h('a', { class: 'btn sm', href: `${studioPath('library')}?collection=${encodeURIComponent(r.manifestId)}`, 'aria-label': `Lessons in ${r.title}, ${r.course}`, text: 'Lessons' }), h('button', { class: 'btn sm', type: 'button', 'aria-label': `Save list for ${r.title}`, onclick: () => api(fileUrl({ manifestId: r.manifestId, itemId: '' }, 'chapter.json')).then((b) => { saveBytes(b, downloadName({ title: r.title, level: r.course, part: 'CHAPTER-LIST', id: r.manifestId, ext: 'json' })); say(`Saved the chapter list for “${r.title}”.`); }, (e) => say(`That did not work: ${e.message}`)) }, 'Save list'))))))) : null);
    return host;
  }
}
