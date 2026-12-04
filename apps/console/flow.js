/* global document, window, Blob, Option, Event */
// Guided creation panel. State lives in memory only. All server and AI text is shown with textContent.

const STEPS = ['Intake', 'Plan prompt ready', 'Plan imported', 'Plan accepted', 'Generation prompt ready', 'Source imported', 'Compiled preview'];

export function initFlow({ $, api, download, onSaved }) {
  const form = $('flow-brief');
  if (!form) return;
  const state = { config: null, plan: null, passive: false, digest: null, generation: null, repair: null };

  const say = (message, kind = '') => { const el = $('flow-msg'); el.textContent = message; el.className = kind || 'muted'; };
  const step = (n) => { $('flow-state').textContent = `Step ${n + 1} of ${STEPS.length}: ${STEPS[n]}`; };
  const brief = () => Object.fromEntries([...form.querySelectorAll('[data-brief]')].map((el) => [el.dataset.brief, el.value]));
  const payload = () => ({ brief: brief(), plan: $('flow-plan').value, passive: state.passive, digest: state.digest });
  const post = (action, extra = {}) => api('/api/flow', { action, ...payload(), ...extra });
  const saveMd = (content, name) => download(new Blob([content], { type: 'text/markdown;charset=utf-8' }), name);

  function setAccepted(digest) {
    state.digest = digest;
    state.generation = null;
    for (const id of ['flow-gen-dl', 'flow-gen-copy', 'flow-import']) $(id).disabled = !digest;
    if (!digest) $('flow-repair').hidden = true;
  }

  function invalidate(message) {
    const had = state.digest !== null;
    state.plan = null;
    state.passive = false;
    setAccepted(null);
    $('flow-accept').disabled = true;
    $('flow-passive').hidden = true;
    $('flow-preview').replaceChildren();
    step(0);
    if (had) say(message, 'warn');
  }

  function el(tag, content, parent) {
    const node = document.createElement(tag);
    if (content !== undefined) node.textContent = content;
    parent?.append(node);
    return node;
  }

  function renderPlan(plan) {
    const host = $('flow-preview');
    host.replaceChildren();
    el('p', `${plan.title}: ${plan.durationSec} s, ${plan.sections.length} section(s).`, host);
    const figures = [];
    plan.sections.forEach((section, i) => {
      el('h4', `${i + 1}. ${section.title} (${section.durationSec} s)`, host);
      section.subsections.forEach((sub, j) => {
        el('p', `${i + 1}.${j + 1} ${sub.title}`, host).style.fontWeight = '600';
        el('p', sub.explanation, host);
        if (sub.narration) el('p', `Narration: ${sub.narration}`, host);
        if (sub.motion) el('p', `Motion / camera: ${sub.motion}`, host);
        el('p', `Interaction: ${sub.interaction ? `${sub.interaction.mode}: ${sub.interaction.description}` : 'none'}`, host);
        if (sub.beats?.length) {
          const list = el('ol', undefined, host);
          list.setAttribute('aria-label', `Presentation beats for ${i + 1}.${j + 1}`);
          for (const b of sub.beats) {
            const words = [b.heading, ...(b.lines ?? []), ...(b.labels ?? [])].filter(Boolean).join(' / ');
            el('li', `${b.mode} (${b.durationSec} s, motion ${b.motion})${words ? `: ${words}` : ''}${b.narration ? ` [narration: ${b.narration}]` : ''}`, list);
          }
        }
        for (const v of sub.visuals) figures.push([`Figure ${figures.length + 1}`, `${i + 1}.${j + 1}`, v.kind, v.description, v.assetRefs.join(', ') || 'none', v.capabilityNeeds.join(', ') || 'none']);
      });
    });
    el('h4', 'Figures and assets (inventory, not rendered)', host);
    const wrap = el('div', undefined, host);
    wrap.style.overflowX = 'auto';
    const table = el('table', undefined, wrap);
    for (const [index, row] of [['Figure', 'In', 'Type', 'Caption', 'Assets', 'Capabilities'], ...figures].entries()) {
      const tr = el('tr', undefined, table);
      for (const cell of row) el(index === 0 ? 'th' : 'td', cell, tr);
    }
  }

  async function checkPlan() {
    const result = await post('plan-check');
    setAccepted(null);
    state.plan = result.plan ?? null;
    $('flow-preview').replaceChildren();
    if (result.plan) renderPlan(result.plan);
    const problems = [...result.errors, ...result.flags];
    const notes = result.notes ?? [];
    $('flow-accept').disabled = !result.plan || problems.length > 0;
    $('flow-passive').hidden = !(result.plan && result.flags.length);
    if (result.errors.length) { step(1); say(`Malformed plan:\n${problems.join('\n')}`, 'bad'); }
    else if (result.flags.length) { step(2); say(`Unsupported items. Edit the plan, or use passive alternatives:\n${result.flags.join('\n')}`, 'warn'); }
    else { step(2); say(`Plan is well formed. Read it, then accept it or edit and check again.${notes.length ? `\nNote: ${notes.join('\n')}` : ''}`, 'ok'); }
  }

  async function generation() {
    state.generation ??= await post('generation-prompt');
    step(4);
    return state.generation.text;
  }

  async function importSource() {
    const result = await post('source', { source: $('source').value });
    if (!result.ok) {
      state.repair = result.repair;
      $('flow-repair').hidden = false;
      step(4);
      say(`The source was not saved; any earlier draft is unchanged.\n${result.errors.join('\n')}`, 'bad');
      return;
    }
    $('flow-repair').hidden = true;
    step(5);
    say(`Saved as ${result.ref}. Compiling and opening the player.`, 'ok');
    const played = await onSaved(result.ref);
    if (played) { step(6); say('Compiled preview ready. Accepting the plan is not a lesson review: a person still has to watch it.', 'ok'); }
    else say('Saved, but the preview did not open. See the Output panel.', 'bad');
  }

  const on = (id, task) => $(id).addEventListener('click', async () => {
    try { await task(); } catch (error) { say(error.message, 'bad'); }
  });

  on('flow-plan-dl', async () => { const r = await post('plan-prompt'); saveMd(r.text, 'vession-plan-prompt.md'); step(1); say(`Downloaded for ${r.briefId}. It contains every brief field, including the source content and references. Do not include credentials or private material.`, 'ok'); });
  on('flow-plan-copy', async () => { const r = await post('plan-prompt'); await window.navigator.clipboard.writeText(r.text); step(1); say(`Copied for ${r.briefId}. It contains every brief field, including the source content and references.`, 'ok'); });
  on('flow-check', async () => { state.passive = false; await checkPlan(); });
  on('flow-passive', async () => { state.passive = true; await checkPlan(); });
  on('flow-accept', async () => { const r = await post('accept'); setAccepted(r.digest); step(3); say('Plan accepted. Download or copy the generation prompt.', 'ok'); });
  on('flow-reject', async () => { $('flow-plan').value = ''; invalidate('Plan rejected.'); say('Plan rejected. Paste a new one.', 'warn'); });
  on('flow-gen-dl', async () => { saveMd(await generation(), 'vession-generation-prompt.md'); say('Downloaded. Send it to your AI, then paste the reply into the lesson source box under Open lesson or sample, then return here and press Import.', 'ok'); $('editor').open = true; });
  on('flow-gen-copy', async () => { await window.navigator.clipboard.writeText(await generation()); say('Copied. Paste the reply into the lesson source box under Open lesson or sample, then return here and press Import.', 'ok'); $('editor').open = true; });
  on('flow-import', importSource);
  on('flow-repair', async () => { saveMd(state.repair, 'vession-repair-prompt.md'); say('Repair prompt downloaded.', 'ok'); });
  on('flow-ves', async () => { $('dl-ves').click(); });
  on('flow-manifest', async () => { $('dl-manifest').click(); });

  form.addEventListener('input', () => invalidate('The brief changed, so the acceptance was cleared. Generate a new planning prompt.'));
  $('flow-plan').addEventListener('input', () => invalidate('The plan changed, so the acceptance was cleared. Check it again.'));

  function applyCategory() {
    const cat = state.config.categories.find((c) => c.id === $('flow-category').value);
    $('flow-category-note').textContent = `${cat.segment}. Emphasis: ${cat.emphasis}. Default audience: ${cat.audience}. Intended output: ${cat.output}.`;
    $('flow-specific-label').textContent = cat.specific.label;
    $('flow-audience').value = cat.audience;
    $('flow-class').value = String(cat.classLevel);
    $('flow-output').value = cat.output;
    $('flow-purpose').value = cat.purpose;
    applyPurpose();
  }

  function applyPurpose() {
    $('flow-presentation').value = $('flow-purpose').value === 'instructional' ? 'intelligent' : 'explainer';
    describeProfile();
  }

  function describeProfile() {
    const p = state.config.profiles.find((x) => x.id === $('flow-presentation').value);
    $('flow-presentation-note').textContent = p ? p.description : '';
    $('flow-presentation-custom').hidden = $('flow-presentation').value !== 'custom';
  }

  /** Back to an empty brief with the category defaults, for New lesson. */
  function reset() {
    for (const el of $('flow-box').querySelectorAll('input, textarea')) el.value = el.defaultValue;
    for (const el of $('flow-box').querySelectorAll('select')) el.selectedIndex = 0;
    if (state.config) { $('flow-depth').value = 'standard'; applyCategory(); }
    $('flow-repair').hidden = true;
    say('');
    invalidate('New lesson started.');
  }

  api('/api/flow-config').then((config) => {
    state.config = config;
    for (const c of config.categories) $('flow-category').append(new Option(c.label, c.id));
    for (const [id, values] of [['flow-style', config.styles], ['flow-output', config.outputs], ['flow-depth', config.depths], ['flow-narration', config.narration]]) {
      for (const v of values) $(id).append(new Option(v, v));
    }
    for (const v of config.purposes) $('flow-purpose').append(new Option(v === 'instructional' ? 'Instructional (teaching)' : 'Not instructional (general video)', v));
    for (const p of config.profiles) $('flow-presentation').append(new Option(p.label, p.id));
    $('flow-purpose').addEventListener('change', applyPurpose);
    $('flow-presentation').addEventListener('change', describeProfile);
    $('flow-depth').value = 'standard';
    $('flow-category').addEventListener('change', () => { applyCategory(); $('flow-category').dispatchEvent(new Event('input', { bubbles: true })); });
    applyCategory();
    step(0);
  }).catch((error) => say(error.message, 'bad'));
  return { reset };
}
