/* global window, navigator */
// One creation journey: Story, Look & sound, Scenes, Review. At every stage a person can use Vession's suggestions or their own AI
// assistant (copy instructions, paste the answer, Vession checks it), and can mix the two. It writes an ordinary Create video project
// (same store, same steps, same exporter), so "Edit by hand" and "My videos" open exactly what is made here. Nothing leaves this browser.
import { createDraftStore, newProjectId } from './drafts.mjs';
import { PROJECT_LIMITS, newProject, reblock, sanitizeProject } from './project.mjs';
import { findLook, findTemplate, looksFor } from './registry.mjs';
import { findPurpose } from './purposes.mjs';
import { planStoryboard, sceneText, syncScenes } from './storyboard.mjs';
import { STAGES, SAMPLE_LABEL, buildLookPrompt, buildReviewPrompt, buildScenesPrompt, buildStoryPrompt, checkLookReply, checkReviewReply, checkScenesReply, checkStoryReply,
  emptyMeta, keepStage, recommendedLook, recordStage, restore, sampleAnswer, sanitizeMeta, snapshotOf, stageStatus } from './assist.mjs';
import { api } from './generation.js';
import { machineSection } from './machine.js';
import { h, toast } from './ui.js';

const storage = (() => { try { return window.localStorage; } catch { return null; } })() ?? { getItem: () => null, setItem: () => { throw new Error('no storage'); } };
const store = createDraftStore(storage);
const lastKey = (cat) => `vession.quick.last.${cat}`;
const metaKey = (id) => `vession.assist.v1.${id}`;
const remember = (cat, id) => { try { storage.setItem(lastKey(cat), id); } catch { /* optional */ } };
const recall = (cat) => { try { const id = storage.getItem(lastKey(cat)); const p = id ? store.get(id) : null; return p && p.templateId === findPurpose(cat)?.templateId ? p : null; } catch { return null; } };
const loadMeta = (id) => { try { const raw = storage.getItem(metaKey(id)); return raw ? sanitizeMeta(JSON.parse(raw)) : emptyMeta(); } catch { return emptyMeta(); } };
const FORMAT_CHOICES = [{ id: '16:9', label: 'Wide', hint: 'For YouTube or a computer screen.' }, { id: '9:16', label: 'Tall', hint: 'For Reels, Shorts or a phone.' }];
const HOW = [{ id: 'suggest', title: 'Use Vession’s suggestions', lines: ['Start with ready-made examples and supported settings.', 'No external AI required.'] },
  { id: 'ai', title: 'Use my AI assistant', lines: ['Get help creating and customizing your video.', 'Copy instructions and bring back the answer.'] }];

export function viewQuick({ cat, go, announce }) {
  const purpose = findPurpose(cat);
  if (!purpose) return null;
  announce(purpose.make);
  const template = findTemplate(purpose.templateId);
  let project = recall(cat) ?? sanitizeProject({ ...newProject(purpose.templateId, newProjectId()) });
  let saved = !!store.get(project.id);
  let meta = loadMeta(project.id);
  let stage = 1;
  const status = h('p', { class: 'small muted', role: 'status', 'aria-live': 'polite' });
  const errors = h('div', { role: 'alert' });
  const body = h('div', {});

  const saveMeta = () => { try { storage.setItem(metaKey(project.id), JSON.stringify(meta)); } catch { /* history is optional */ } };
  const update = (changes) => {
    project = sanitizeProject({ ...project, ...changes, revision: project.revision + 1 });
    if (project.script.trim() || saved) { const why = store.save(project); saved = !why; status.textContent = why || 'Your work is saved.'; if (!why) { remember(cat, project.id); saveMeta(); } }
  };
  const setScript = (script, title) => update({ script, title: title ?? project.title, originalScript: project.originalScript || script, blocks: reblock(script, project.blocks) });
  /** Apply a change made at one stage, keeping a way back and a record of where it came from. */
  const commit = (n, changes, { source, summary, fields }) => {
    const before = { snap: snapshotOf(project), stages: meta.stages };
    update(changes);
    meta = recordStage({ ...meta, undo: [...meta.undo, before].slice(-10), redo: [] }, n, { source, summary, fields });
    saveMeta(); status.textContent = `${summary}. Your work is saved.`;
  };
  const undoRedo = (from, to) => {
    const entry = meta[from].at(-1); if (!entry) return;
    const now = { snap: snapshotOf(project), stages: meta.stages };
    project = restore(project, entry.snap); if (project.script.trim() || saved) store.save(project);
    meta = { ...meta, stages: entry.stages ?? {}, [from]: meta[from].slice(0, -1), [to]: [...meta[to], now].slice(-10) };
    saveMeta(); say.value = project.script; draw(); status.textContent = from === 'undo' ? 'Last change undone.' : 'Change restored.';
  };
  const ensureScenes = () => {
    if (!project.script.trim()) return;
    const next = sanitizeProject({ ...project, scenes: syncScenes(project) }).scenes;
    if (JSON.stringify(next) !== JSON.stringify(project.scenes)) update({ scenes: next });
  };
  const needScript = () => { if (project.script.trim()) return true; errors.replaceChildren(h('p', { class: 'note bad', text: 'Tell us what your video should be about.' })); stage = 1; draw(); say.focus(); return false; };
  const withProject = (step, extra = '') => () => {
    if (!needScript()) return;
    ensureScenes();
    if (!saved) { const why = store.save(project); if (why) { errors.replaceChildren(h('p', { class: 'note bad', text: why })); return; } saved = true; remember(cat, project.id); }
    saveMeta();
    go(`/create/video?id=${encodeURIComponent(project.id)}&step=${step}${extra}`);
  };

  // ---- shared pieces ----------------------------------------------------------------------------------------
  const choices = (legend, name, list, value, onPick) => h('fieldset', { class: 'plain' }, h('legend', { text: legend }), h('div', { class: 'choices' }, list.map((o) =>
    h('label', {}, h('input', { type: 'radio', name, id: `${name}-${o.id}`, value: o.id, checked: o.id === value, onchange: () => onPick(o.id) }), h('span', {}, o.label, o.hint ? h('small', { text: o.hint }) : null)))));
  const modeToggle = (n) => choices('How would you like to do this part?', `how${n}`, HOW.map((o) => ({ id: o.id, label: o.title })), meta.mode[n], (id) => { meta = { ...meta, mode: { ...meta.mode, [n]: id } }; saveMeta(); draw(); });
  const outdated = (n) => (meta.stages[n]?.status === 'needs-update' ? h('div', { class: 'note warn' }, h('p', { text: 'Needs updating: you changed an earlier part, so this may no longer match. Nothing was thrown away.' }),
    h('button', { class: 'btn sm', type: 'button', onclick: () => { meta = keepStage(meta, n); saveMeta(); draw(); } }, 'Keep as it is')) : null);

  /** The copy, paste, check, use exchange for one stage, on one panel. */
  const aiPanel = ({ n, inputs = [], prompt, check, apply, sample }) => {
    const reply = h('textarea', { id: `reply-${n}`, class: 'mono', rows: '6', maxlength: '30000', placeholder: 'Paste the answer from your AI assistant here.', 'aria-label': 'Answer from your AI assistant' });
    const result = h('div', { 'aria-live': 'polite' });
    const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast(ok); } catch { result.replaceChildren(h('p', { class: 'small', text: 'Select and copy this:' }), h('pre', { class: 'out', text })); } };
    return h('div', { class: 'panel ai', id: `ai-${n}` }, h('h3', { text: 'Make a plan with your AI assistant' }),
      h('p', { class: 'small', text: 'Copy the instructions, open your AI assistant and paste them there, then bring the answer back here. Vession checks it before using it and sends nothing for you.' }),
      inputs,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: `copy-${n}`, onclick: () => copy(prompt(), 'Instructions copied. Open your AI assistant and paste them there.') }, 'Copy instructions')),
      h('label', { for: `reply-${n}`, text: 'Paste the answer here' }), reply,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: `check-${n}`, onclick: () => {
        const r = check(reply.value);
        if (!r.ok) {
          result.replaceChildren(h('p', { class: 'note bad', text: 'This answer needs changing before Vession can use it.' }), h('details', { open: true }, h('summary', { text: 'See what needs changing' }), h('ul', { class: 'list' }, r.errors.map((t) => h('li', { text: t })))),
            h('button', { class: 'btn sm', type: 'button', onclick: () => copy(r.repair, 'Correction request copied') }, 'Copy a correction request'));
          return;
        }
        result.replaceChildren(h('p', { class: 'note ok', text: `Vession can use this answer: ${r.summary}.` }), (r.notes ?? []).map((t) => h('p', { class: 'note warn', text: t })),
          h('button', { class: 'btn primary', type: 'button', id: `use-${n}`, onclick: () => { apply(r); draw(); } }, 'Use this plan'));
      } }, 'Check answer'), h('button', { class: 'btn sm', type: 'button', id: `sample-${n}`, onclick: () => { reply.value = sample(); result.replaceChildren(h('p', { class: 'small', text: `${SAMPLE_LABEL}. It shows the shape of an answer; it is not written for your video.` })); } }, SAMPLE_LABEL)),
      result);
  };

  // ---- stage 1: story -----------------------------------------------------------------------------------------
  const say = h('textarea', { id: 'say', class: 'big', maxlength: String(PROJECT_LIMITS.script), rows: '7', placeholder: 'Explain how a bicycle works.' });
  say.value = project.script;
  say.addEventListener('input', () => {
    setScript(say.value, project.title === purpose.exampleTitle ? '' : project.title); errors.replaceChildren();
    const keep = meta.log; meta = recordStage(meta, 1, { source: meta.stages[1]?.source === 'ai' ? 'ai' : 'manual', summary: 'Written by you', fields: ['script'] }); meta.log = keep; saveMeta(); drawStepper();
  });
  const exampleBtn = h('button', { class: 'btn', type: 'button', id: 'try-example', onclick: () => {
    commit(1, { script: purpose.example, title: purpose.exampleTitle, originalScript: purpose.example, blocks: reblock(purpose.example, project.blocks) }, { source: 'suggestion', summary: `Example: “${purpose.exampleTitle}”`, fields: ['title', 'script'] });
    say.value = purpose.example; errors.replaceChildren(); status.textContent = `Start with this example. You can change its text and look. Example: “${purpose.exampleTitle}”.`; say.focus();
  } }, 'Try an example');
  const storyStage = () => {
    const idea = h('textarea', { id: 'idea-1', rows: '3', maxlength: '1500', placeholder: 'Explain how a bicycle works.', 'aria-label': 'What is your video about?' });
    return [modeToggle(1), outdated(1),
      meta.mode[1] === 'ai' ? aiPanel({ n: 1, inputs: [h('label', { for: 'idea-1', text: 'What is your video about?' }), idea], prompt: () => buildStoryPrompt(project, idea.value || say.value),
        check: (t) => checkStoryReply(project, t), apply: (r) => { commit(1, { ...r.patch, originalScript: r.patch.script, blocks: reblock(r.patch.script, project.blocks) }, { source: 'ai', summary: r.summary, fields: r.fields }); say.value = project.script; },
        sample: () => sampleAnswer(1, project, { example: { title: purpose.exampleTitle, text: purpose.example } }) }) : null,
      h('label', { for: 'say', class: 'ask', text: 'Your idea' }), h('p', { class: 'small', text: 'Write what you want to show, or start with an example. You can change the words at any time.' }), say, h('div', { class: 'row' }, exampleBtn)];
  };

  // ---- stage 2: look and sound --------------------------------------------------------------------------------
  const looks = looksFor(purpose.templateId).filter((l) => l.ready);
  const pickLook = (changes, summary) => commit(2, { ...changes }, { source: 'suggestion', summary, fields: ['themeId', 'aspect'] });
  const lookStage = () => {
    const current = findLook(project.themeId);
    const sup = current.supportedLayouts;
    return [modeToggle(2), outdated(2),
      meta.mode[2] === 'ai' ? aiPanel({ n: 2, prompt: () => buildLookPrompt(project), check: (t) => checkLookReply(project, t),
        apply: (r) => commit(2, r.patch, { source: 'ai', summary: r.summary, fields: r.fields }), sample: () => sampleAnswer(2, project) }) : null,
      h('p', { class: 'small', text: `Now: ${current.displayName}, ${project.aspect === '9:16' ? 'tall' : 'wide'}.` }),
      choices('How would you like your video to look?', 'look', looks.map((l) => ({ id: l.id, label: l.id === template.defaultThemeId ? `${l.displayName} (recommended)` : l.displayName, hint: l.why })), project.themeId, (id) => {
        const next = findLook(id); pickLook({ themeId: id, overrides: {}, aspect: next.supportedLayouts.includes(project.aspect) ? project.aspect : next.supportedLayouts[0] }, `Look: ${next.displayName}`); draw();
      }),
      choices('Where will you show your video?', 'shape', FORMAT_CHOICES.filter((f) => sup.includes(f.id)), project.aspect, (id) => { pickLook({ aspect: id }, `Shape: ${id === '9:16' ? 'tall' : 'wide'}`); draw(); }),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'recommended-look', onclick: () => { const r = recommendedLook(project); pickLook(r, 'Recommended look'); draw(); } }, 'Use the recommended look')),
      h('p', { class: 'hint', text: 'Sound: no sound in this example; it uses on-screen text. Style: illustrated (recommended).' })];
  };

  // ---- stage 3: scenes ----------------------------------------------------------------------------------------
  const sceneList = () => (project.scenes.length ? h('ol', { class: 'scene-list' }, project.scenes.map((s, i) =>
    h('li', {}, h('strong', { text: `Scene ${i + 1} — ` }), (s.onScreenText || sceneText(project, s)).trim().slice(0, 70), ` (${Math.round(s.durationMs / 1000)} s)`))) : h('p', { class: 'small', text: 'Your scenes appear here once you have written your story.' }));
  const scenesStage = () => {
    ensureScenes();
    return [modeToggle(3), outdated(3),
      meta.mode[3] === 'ai' ? aiPanel({ n: 3, prompt: () => buildScenesPrompt(project), check: (t) => checkScenesReply(project, t),
        apply: (r) => commit(3, r.patch, { source: 'ai', summary: r.summary, fields: r.fields }), sample: () => sampleAnswer(3, project) }) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'suggest-scenes', onclick: () => { if (!needScript()) return; commit(3, { scenes: planStoryboard(project) }, { source: 'suggestion', summary: 'Suggested scenes', fields: ['scenes'] }); draw(); } }, 'Use suggested scenes')),
      sceneList()];
  };

  // ---- stage 4: review ----------------------------------------------------------------------------------------
  const reviewStage = () => {
    ensureScenes();
    const pick = h('select', { id: 'review-scene', 'aria-label': 'Which scene?' }, project.scenes.map((s, i) => h('option', { value: s.id, text: `Scene ${i + 1} — ${(s.onScreenText || sceneText(project, s)).trim().slice(0, 40)}` })));
    const wish = h('textarea', { id: 'review-wish', rows: '3', maxlength: '600', placeholder: 'For example, make the words easier to read.', 'aria-label': 'What would you like to change?' });
    const seconds = Math.round(project.scenes.reduce((n, s) => n + s.durationMs, 0) / 1000);
    return [modeToggle(4), outdated(4),
      h('ul', { class: 'list' }, [`Title: ${project.title || project.script.trim().split('\n')[0].slice(0, 70) || 'not set'}`, `Look: ${findLook(project.themeId).displayName}, ${project.aspect === '9:16' ? 'tall' : 'wide'}`, `Scenes: ${project.scenes.length}, about ${seconds} s`, 'Sound: no sound in this example; it uses on-screen text.'].map((t) => h('li', { text: t }))),
      sceneList(),
      meta.mode[4] === 'ai' && project.scenes.length ? aiPanel({ n: 4, inputs: [h('label', { for: 'review-scene', text: 'Which part do you want to improve?' }), pick, h('label', { for: 'review-wish', text: 'What would you like to change?' }), wish],
        prompt: () => buildReviewPrompt(project, pick.value, wish.value), check: (t) => checkReviewReply(project, pick.value, t),
        apply: (r) => commit(4, r.patch, { source: 'ai', summary: r.summary, fields: r.fields }), sample: () => sampleAnswer(4, project, { sceneId: pick.value }) }) : null,
      meta.mode[4] === 'suggest' ? h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'customize', onclick: withProject(4) }, 'Edit scenes by hand')) : null];
  };

  // ---- the page -----------------------------------------------------------------------------------------------
  const panels = { 1: storyStage, 2: lookStage, 3: scenesStage, 4: reviewStage };
  const stepper = h('div', {});
  const drawStepper = () => stepper.replaceChildren(h('ol', { class: 'stages', 'aria-label': 'Stages' }, STAGES.map((s) => h('li', {}, h('button', { class: 'btn sm', type: 'button', id: `stage-${s.id}`, 'aria-current': s.id === stage ? 'step' : false, onclick: () => { stage = s.id; draw(); } },
    `${s.id}. ${s.name}`, h('small', { text: ` ${stageStatus(meta, s.id)}` }))))));
  function draw() {
    const info = STAGES[stage - 1];
    drawStepper();
    body.replaceChildren(
      stepper,
      h('div', { class: 'row small' }, h('button', { class: 'btn sm', type: 'button', id: 'undo', disabled: !meta.undo.length, onclick: () => undoRedo('undo', 'redo') }, 'Undo'),
        h('button', { class: 'btn sm', type: 'button', id: 'redo', disabled: !meta.redo.length, onclick: () => undoRedo('redo', 'undo') }, 'Redo')),
      h('section', { 'aria-labelledby': 'stage-h' }, h('h2', { id: 'stage-h', text: info.heading }), h('p', { class: 'lead', text: info.help }), panels[stage]()),
      status, errors,
      h('div', { class: 'actions' }, stage === 1 ? h('a', { class: 'btn', href: '/create', text: 'Back' }) : h('button', { class: 'btn', type: 'button', onclick: () => { stage -= 1; draw(); } }, 'Back'),
        stage < 4 ? h('button', { class: 'btn primary', type: 'button', id: 'next', onclick: () => { if (stage === 1 && !needScript()) return; stage += 1; draw(); } }, 'Next')
          : h('button', { class: 'btn primary', type: 'button', id: 'make', onclick: withProject(5, '&make=1') }, 'Make my video')));
  }

  const directedKey = `vession.quick.directed.${cat}`;
  const mode = h('select', { id: 'dmode' }, h('option', { value: 'illustrated', text: 'Illustrated (recommended)' }), h('option', { value: 'hybrid', text: 'Mixed styles' }), h('option', { value: 'full3d', text: '3D' }));
  const toDirected = async () => {
    if (!needScript()) return;
    let id = null; try { id = storage.getItem(directedKey); } catch { /* optional */ }
    try {
      if (!id) {
        const title = (project.title || project.script.trim().split(/\n/)[0]).slice(0, 80) || purpose.exampleTitle;
        const made = await api('/api/c35/new', { title, brief: { topic: project.script.slice(0, 380), seconds: Math.max(30, Math.round(project.minutes * 60)) }, mode: mode.value });
        if (!made.id) throw new Error(made.error || 'The production could not be started.');
        id = made.id; try { storage.setItem(directedKey, id); } catch { /* optional */ }
        await api('/api/c35/script', { id, text: project.script });
      }
      window.location.assign(`/create/directed?id=${encodeURIComponent(id)}#stage=1`); // a separate page, so a full load
    } catch (error) { errors.replaceChildren(h('p', { class: 'note bad', text: `We couldn’t open the story production. Your work is saved. Details: ${error.message}` })); }
  };

  const how = choices('How would you like to start?', 'how', HOW.map((o) => ({ id: o.id, label: o.title, hint: o.lines.join(' ') })), [1, 2, 3, 4].every((k) => meta.mode[k] === 'ai') ? 'ai' : 'suggest',
    (id) => { meta = { ...meta, mode: { 1: id, 2: id, 3: id, 4: id } }; saveMeta(); draw(); });
  draw();
  return h('div', { class: 'page' }, h('div', { class: 'wrap quick' },
    h('p', { class: 'selected' }, 'Making for: ', h('strong', { text: purpose.title }), ' ', h('a', { href: '/create', text: 'Change' })),
    h('h1', { text: 'What should your video be about?' }),
    h('p', { class: 'lead', text: 'Make a video in four parts. For each part, use Vession’s suggestions or your own AI assistant, and mix them as you like. Your video is made on this computer.' }),
    purpose.limit ? h('p', { class: 'note warn', text: purpose.limit }) : null,
    how, body,
    h('details', { class: 'adv directed' }, h('summary', { text: 'Advanced: story production for one street scene' }),
      h('p', { class: 'small', text: 'A separate four-part production with its own AI instructions. Limit today: it can make one street scene with two characters (a parcel delivery); other stories can be planned but not yet made into a video. Your words become its script.' }),
      h('label', { for: 'dmode', text: 'Style' }), mode,
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', id: 'direct', onclick: toDirected }, 'Open the story production'))),
    machineSection(cat),
    h('p', { class: 'small' }, h('a', { href: `/create/${cat}/templates`, text: 'Templates & styles for this purpose' }))));
}
