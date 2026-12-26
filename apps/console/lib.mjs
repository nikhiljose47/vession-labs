/**
 * Pure helpers for the Vession Console: no I/O, so they can be tested directly.
 * Everything a browser sends is untrusted; each helper validates and refuses rather than repairs.
 */

export const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const PROPOSAL_FORMAT = 'vession.external-source.proposal';
const LOCALE_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const REF_RE = /^(local|examples|fixtures|samples)\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})$/;
export const SOURCE_DIRS = { local: 'local/lessons', examples: 'lessons/examples', fixtures: 'lessons/fixtures' };
/** A sample is a folder: `samples/<id>/lesson.json`, optional `narration.txt`, optional `audio/`. */
export const SAMPLES_DIR = 'samples';

/** `local/<id>`, `examples/<id>`, `fixtures/<id>` or `samples/<id>` -> the repository-relative source path. */
export function parseRef(ref) {
  const match = typeof ref === 'string' ? REF_RE.exec(ref) : null;
  if (!match) return null;
  const [, dir, id] = match;
  return { dir, id, rel: dir === 'samples' ? `${SAMPLES_DIR}/${id}/lesson.json` : `${SOURCE_DIRS[dir]}/${id}.json` };
}

/**
 * Where narration files live for a lesson. Working files (script plan, generated audio, caches) are always
 * local and git-ignored. The exported bundle of a sample is kept inside the sample folder so that it
 * ships with the repository and nobody has to generate it again.
 */
export function audioPaths(ref) {
  const work = `local/console/audio-${ref.id}`;
  const sample = ref.dir === 'samples';
  return {
    work,
    sample,
    /** Folder that holds lesson.ves, manifest.json and assets/ after Export. */
    bundle: sample ? `${SAMPLES_DIR}/${ref.id}/audio` : `${work}/bundle/lesson`,
    /** Export's --out and --folder: the CLI writes `<out>/<folder>`. */
    exportOut: sample ? `${SAMPLES_DIR}/${ref.id}` : `${work}/bundle`,
    exportFolder: sample ? 'audio' : 'lesson',
    /** For samples: a binding saved beside the shipped audio, so a fresh clone can play it. */
    sampleBinding: sample ? `${SAMPLES_DIR}/${ref.id}/audio/binding.json` : null,
    script: sample ? `${SAMPLES_DIR}/${ref.id}/narration.txt` : null,
  };
}

/**
 * A lesson source, or an AI reply envelope that carries one in `lessonSource`.
 * The envelope is unwrapped so a pasted reply just works; the brief-based intent checks
 * (same lesson id, locale, source references, duration) only run in the Brief flow, which has a brief.
 */
export function readLessonText(text, convertProposal) {
  if (typeof text !== 'string' || text.trim() === '') return { error: 'Choose a file or paste a lesson first.' };
  if (text.length > 10_000_000) return { error: 'The lesson is larger than 10 MB.' };
  let value;
  try { value = JSON.parse(text); } catch { return { error: 'That is not valid JSON, so it cannot be a lesson. Check that you chose the right file.' }; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'A lesson must be a JSON object ({ ... }).' };
  let unwrapped = false;
  let converted = false;
  let notes = [];
  if (value.format === PROPOSAL_FORMAT) {
    // The proposal dialect is rewritten into the real format; the normal validator and compiler still judge the result.
    if (typeof convertProposal !== 'function') return { error: 'This file is in the proposal format, which this build cannot convert.' };
    const result = convertProposal(value);
    if (result.errors.length > 0 || !result.source) {
      return { error: `This file is in the Vession proposal format, but it could not be converted:\n${result.errors.map((e) => `- ${e}`).join('\n')}` };
    }
    value = result.source;
    converted = true;
    notes = result.notes;
  } else if ('lessonSource' in value && !('schemaVersion' in value)) {
    value = value.lessonSource;
    unwrapped = true;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { error: 'The reply’s lessonSource is not an object.' };
  } else if (!('schemaVersion' in value)) {
    const keys = Object.keys(value).slice(0, 8).join(', ');
    return { error: `This is not a format the console knows. It must be a Vession lesson (it starts with "schemaVersion": 1) or a "${PROPOSAL_FORMAT}" file. This file's top-level keys are: ${keys || '(none)'}.` };
  }
  const id = value.metadata?.lessonId;
  if (typeof id !== 'string' || !SLUG_RE.test(id)) return { error: 'This looks like a Vession lesson, but metadata.lessonId is missing or is not a short slug (letters, digits, - and _).' };
  return { id, unwrapped, converted, notes, text: `${JSON.stringify(value, null, 2)}\n` };
}

const oneLine = (value, max) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/"/g, "'").trim().slice(0, max);
const lines = (value, max, limit) => (Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/))
  .map((v) => oneLine(v, max)).filter((v) => v !== '').slice(0, limit);

/** A brief form -> the intake.yaml subset the Caretaker accepts (tools/caretaker/src/yaml.ts). */
export function buildIntake(brief) {
  if (brief === null || typeof brief !== 'object') return { error: 'The brief is missing.' };
  const lessonId = oneLine(brief.lessonId, 64);
  if (!SLUG_RE.test(lessonId)) return { error: 'Lesson id must be a short slug (letters, digits, - and _).' };
  const locale = oneLine(brief.locale || 'en-IN', 20);
  if (!LOCALE_RE.test(locale)) return { error: 'Language must be a BCP-47 tag such as en-IN.' };
  const classLevel = Number(brief.classLevel);
  if (!Number.isInteger(classLevel) || classLevel < 1 || classLevel > 12) return { error: 'Class must be a whole number from 1 to 12.' };
  const seconds = Number(brief.seconds);
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 1500) return { error: 'Length must be 10 to 1500 seconds.' };
  const assessmentCount = Number(brief.assessmentCount ?? 3);
  if (!Number.isInteger(assessmentCount) || assessmentCount < 0 || assessmentCount > 20) return { error: 'Questions must be 0 to 20.' };
  const subject = oneLine(brief.subject, 100);
  const chapter = oneLine(brief.chapter, 100);
  const division = oneLine(brief.division || 'A', 40);
  const objectives = lines(brief.objectives, 300, 20);
  const sourceRefs = lines(brief.sourceRefs, 300, 20);
  if (!subject || !chapter) return { error: 'Subject and topic are required.' };
  if (objectives.length === 0) return { error: 'Give at least one learning objective (one per line).' };
  const yaml = [
    '# Written by the Vession Console. Edit freely; the Caretaker validates it.',
    `lessonId: ${lessonId}`, `classLevel: ${classLevel}`, `subject: "${subject}"`, `chapter: "${chapter}"`,
    `division: "${division}"`, `locale: ${locale}`, `maxDurationTicks: ${seconds * 10}`,
    'objectives:', ...objectives.map((o) => `  - "${o}"`),
    'sourceRefs:', ...(sourceRefs.length > 0 ? sourceRefs : ['Teacher-supplied brief']).map((s) => `  - "${s}"`),
    'voiceModes: [none, tts]', `assessmentCount: ${assessmentCount}`, 'visualStyle: whiteboard-default', '',
  ].join('\n');
  return { lessonId, yaml };
}

/**
 * Narration script import. One file, many cues. Text is untrusted: this only reads it, never runs it.
 *
 * Plain text (easiest to write by hand or ask an AI for):
 *   Scene 1                      <- or the scene id, e.g. "Scene s01"
 *   0-5.5: A circle is ...       <- start-end in seconds from the START OF THAT SCENE, then the words
 *   5.5-11: A chord joins ...
 * A scene with plain lines and no times becomes one cue over the whole scene.
 * JSON: {"scenes":[{"scene":1,"cues":[{"start":0,"end":5.5,"text":"..."}]}]}  (scene = number or id)
 *
 * `scenes` is [{ id, durationTicks }] in lesson order. Returns { scenes: [{ sceneId, cues:[{fromTick,toTick,text}] }], notes }
 * or { error }. Timing and overlap are checked again by validatePlan on save.
 */
export function parseNarrationScript(input, scenes) {
  const text = typeof input === 'string' ? (input.charCodeAt(0) === 0xfeff ? input.slice(1) : input).trim() : '';
  if (text === '') return { error: 'The script is empty.' };
  if (text.length > 200_000) return { error: 'The script is too long (limit 200,000 characters).' };
  const find = (ref) => {
    const key = String(ref ?? '').trim();
    const byId = scenes.find((s) => s.id.toLowerCase() === key.toLowerCase());
    if (byId) return byId;
    const n = /^(?:scene\s*)?#?(\d{1,3})$/i.exec(key);
    return n ? scenes[Number(n[1]) - 1] : undefined;
  };
  const sec = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const groups = new Map();
  const add = (scene, cue, where) => {
    const from = Math.round(cue.start * 10), to = Math.round(cue.end * 10);
    const words = String(cue.text ?? '').replace(/\s+/g, ' ').trim();
    if (words === '') return `${where}: no spoken text.`;
    if (!(to > from)) return `${where}: the end time must be after the start time.`;
    if (to > scene.durationTicks) return `${where}: ends at ${to / 10}s but ${scene.id} is only ${scene.durationTicks / 10}s long.`;
    if (!groups.has(scene.id)) groups.set(scene.id, []);
    groups.get(scene.id).push({ fromTick: from, toTick: to, text: words });
    return null;
  };
  let failure = null;
  if (text.startsWith('{') || text.startsWith('[')) {
    let data;
    try { data = JSON.parse(text); } catch { return { error: 'This looks like JSON but could not be read. Check the commas and quotes.' }; }
    const list = Array.isArray(data) ? data : data?.scenes;
    if (!Array.isArray(list)) return { error: 'JSON needs a "scenes" list: {"scenes":[{"scene":1,"cues":[{"start":0,"end":5,"text":"..."}]}]}' };
    for (const entry of list) {
      const scene = find(entry?.scene ?? entry?.sceneId);
      if (!scene) return { error: `Unknown scene "${entry?.scene ?? entry?.sceneId}". This lesson has ${scenes.length} scenes: ${scenes.map((s) => s.id).join(', ')}.` };
      for (const [i, cue] of (Array.isArray(entry.cues) ? entry.cues : []).entries()) {
        const start = sec(cue?.start), end = sec(cue?.end);
        if (start === null || end === null) return { error: `${scene.id}, cue ${i + 1}: "start" and "end" must be numbers (seconds).` };
        failure = add(scene, { start, end, text: cue.text }, `${scene.id}, cue ${i + 1}`);
        if (failure) return { error: failure };
      }
    }
  } else {
    let scene = null;
    const loose = new Map();
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
      const line = raw.trim();
      if (line === '' || line.startsWith('//')) continue;
      const heading = /^(?:#{1,6}\s*|scene\s+)(.+?)\s*:?$/i.exec(line);
      if (heading && !/^\d+(\.\d+)?\s*[-–—]\s*\d/.test(line)) {
        const target = find(heading[1]);
        if (!target) return { error: `Line ${index + 1}: unknown scene "${heading[1]}". This lesson has ${scenes.length} scenes: ${scenes.map((s) => s.id).join(', ')}.` };
        scene = target; continue;
      }
      if (!scene) return { error: `Line ${index + 1}: put a scene heading first, for example "Scene 1".` };
      const timed = /^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)\s*[:|]\s*(.+)$/.exec(line);
      if (timed) {
        failure = add(scene, { start: Number(timed[1]), end: Number(timed[2]), text: timed[3] }, `Line ${index + 1}`);
        if (failure) return { error: failure };
      } else {
        loose.set(scene.id, `${loose.get(scene.id) ?? ''} ${line}`);
      }
    }
    for (const [id, words] of loose) {
      if (groups.has(id)) return { error: `${id} mixes timed lines with untimed lines. Time every line, or none.` };
      failure = add(scenes.find((s) => s.id === id), { start: 0, end: scenes.find((s) => s.id === id).durationTicks / 10, text: words }, id);
      if (failure) return { error: failure };
    }
  }
  if (groups.size === 0) return { error: 'No cues were found. Write "Scene 1" then lines like "0-5.5: words to speak".' };
  const out = [];
  for (const [sceneId, cues] of groups) {
    cues.sort((a, b) => a.fromTick - b.fromTick);
    out.push({ sceneId, cues });
  }
  return { scenes: out, notes: [`Found ${[...groups.values()].reduce((n, c) => n + c.length, 0)} cues in ${groups.size} scene(s). Scenes not in the file keep their current cues.`] };
}

/** The last `Report: <dir>` line a Caretaker command prints -> the run folder name. */
export function reportRunId(output) {
  const match = /^Report: (.+)$/m.exec(output);
  const name = match?.[1]?.trim().split(/[\\/]/).pop() ?? '';
  return /^[A-Za-z0-9._-]{1,80}$/.test(name) ? name : null;
}
