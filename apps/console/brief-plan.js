/* global document, Event */
// Lesson-plan template: one group per objective line, with four optional prompts (draw, move,
// learner action, check question). It adds no second list of objectives: the rows are generated from
// the objectives box and the result is one plain-text block in a hidden field that the prompt builder
// and the quality check read. Text is written with textContent / value only.

export const PLAN_PARTS = Object.freeze([
  ['draw', 'What to draw', 'e.g. a circle with a chord and its midpoint'],
  ['move', 'What should move', 'e.g. the chord slides while its length is shown'],
  ['try', 'What the learner can try', 'e.g. drag one end of the chord'],
  ['check', 'How to check it', 'e.g. a question: which chord is longest?'],
]);
const MAX_ROWS = 20;
const LABEL = Object.freeze({ draw: 'Draw', move: 'Move', try: 'Learner tries', check: 'Check question' });

/** Objective lines, trimmed, blanks dropped, capped. */
export const objectiveLines = (text) => String(text ?? '').split(/\r?\n/).map((t) => t.trim()).filter(Boolean).slice(0, MAX_ROWS);

/** One text block; only objectives with at least one filled part appear. Empty string if nothing was written. */
export function serializePlan(objectives, rows) {
  const blocks = [];
  objectives.forEach((objective, i) => {
    const row = rows[i] ?? {};
    const parts = PLAN_PARTS.map(([key]) => [key, String(row[key] ?? '').replace(/\s+/g, ' ').trim()]).filter(([, v]) => v !== '');
    if (parts.length === 0) return;
    blocks.push([`Objective ${i + 1}: ${objective}`, ...parts.map(([k, v]) => `  ${LABEL[k]}: ${v}`)].join('\n'));
  });
  return blocks.join('\n');
}

export function initBriefPlan({ $ }) {
  const objectives = $('canon-objectives'); const host = $('plan-host'); const out = $('canon-plan');
  if (!objectives || !host || !out) return { rows: () => [] };
  let rows = []; // values by objective index; survive edits to the objectives box
  let rendered = -1;

  function sync() {
    const next = serializePlan(objectiveLines(objectives.value), rows);
    if (out.value === next) return;
    out.value = next;
    out.dispatchEvent(new Event('input', { bubbles: true })); // tells the quality check the brief changed
  }

  function build(lines) {
    host.replaceChildren();
    lines.forEach((line, i) => {
      const set = document.createElement('fieldset'); set.className = 'plan-row';
      const legend = document.createElement('legend'); legend.dataset.role = 'legend'; legend.textContent = `Objective ${i + 1}: ${line.slice(0, 120)}`;
      const grid = document.createElement('div'); grid.className = 'grid3';
      for (const [key, label, hint] of PLAN_PARTS) {
        const box = document.createElement('div');
        const id = `plan-${i}-${key}`;
        const lab = document.createElement('label'); lab.htmlFor = id; lab.textContent = label;
        const input = document.createElement('input'); input.type = 'text'; input.id = id; input.placeholder = hint; input.maxLength = 300;
        input.value = rows[i]?.[key] ?? '';
        input.addEventListener('input', () => { rows[i] = { ...rows[i], [key]: input.value }; sync(); });
        box.append(lab, input); grid.append(box);
      }
      set.append(legend, grid); host.append(set);
    });
  }

  function update() {
    const lines = objectiveLines(objectives.value);
    if (lines.length !== rendered) { build(lines); rendered = lines.length; }
    else host.querySelectorAll('[data-role=legend]').forEach((l, i) => { l.textContent = `Objective ${i + 1}: ${lines[i].slice(0, 120)}`; });
    if (lines.length === 0) host.textContent = 'Add objective lines above and a group appears here for each.';
    sync();
  }

  objectives.addEventListener('input', update);
  update();
  return { rows: () => rows };
}
