import { QuestionKind, type IrQuestion, type QuestionDetails } from '@vession/protocol';
import type { LearningSummary } from './learning-api.js';

/**
 * The question card and the end-of-lesson results card. DOM only: it owns no clock, no timer and no answer rule. The player decides what is
 * correct, when a card opens and when the lesson resumes, and drives the countdown ring from its own frame loop.
 */
export type QuestionPhase = 'ask' | 'wrong' | 'right';

/** After this many wrong answers the right one is shown, so nobody is left guessing. */
export const REVEAL_AFTER = 2;

export interface QuestionViewModel {
  question: IrQuestion;
  strings: readonly string[];
  /** Unique per player, so two players on one page never share a radio group. */
  uid: string;
  phase: QuestionPhase;
  attempts: number;
  selection: readonly number[];
  numeric: string;
  /** Position among the lesson's questions; the label is hidden for a single question. */
  index: number;
  total: number;
  /** Use a drop-down instead of option cards (number classification). */
  sorting: boolean;
  closable: boolean;
  /** Show *Skip*: a blocking question, or one of several being retried. */
  skippable: boolean;
  /** The lesson has an explanation scene for a wrong answer, with visits left. */
  canReview: boolean;
  /** The author marked where the lesson teaches this. */
  canReplay: boolean;
  details: QuestionDetails;
  hintsShown: number;
  /** The continue button counts down and then continues by itself. */
  countdown: boolean;
}

export interface QuestionViewActions {
  select(selection: number[]): void;
  numeric(value: string): void;
  check(): void;
  retry(): void;
  review(): void;
  replay(): void;
  hint(shown: number): void;
  proceed(): void;
  stay(): void;
  close(): void;
}

export interface QuestionView {
  node: HTMLElement;
  /** The control that should take keyboard focus. */
  focus: HTMLElement;
  /** `remaining` runs from 1 to 0. */
  setCountdown(remaining: number, seconds: number): void;
  endCountdown(): void;
  hint(message: string): void;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SVG_NS = 'http://www.w3.org/2000/svg';
const RING = 2 * Math.PI * 15;

function make<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(doc: Document, label: string, kind: 'primary' | 'secondary' | 'quiet', run: () => void): HTMLButtonElement {
  const button = make(doc, 'button', `vq-btn vq-${kind}`);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.append(make(doc, 'span', 'vq-btn-text', label));
  button.addEventListener('click', run);
  return button;
}

function mark(doc: Document, kind: 'tick' | 'cross'): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', `vq-mark vq-mark-${kind}`);
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', kind === 'tick' ? 'M5 12.5l4.5 4.5L19 7.5' : 'M7 7l10 10M17 7L7 17');
  path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '3');
  path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

function ring(doc: Document): { node: HTMLElement; set(remaining: number, seconds: number): void } {
  const node = make(doc, 'span', 'vq-ring');
  node.setAttribute('aria-hidden', 'true');
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  const circles = ['vq-ring-track', 'vq-ring-fill'].map((name) => {
    const circle = doc.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('class', name); circle.setAttribute('cx', '18'); circle.setAttribute('cy', '18'); circle.setAttribute('r', '15');
    svg.append(circle);
    return circle;
  });
  const fill = circles[1]!;
  fill.setAttribute('stroke-dasharray', RING.toFixed(2));
  const count = make(doc, 'span', 'vq-ring-count');
  node.append(svg, count);
  return {
    node,
    set(remaining, seconds) {
      fill.setAttribute('stroke-dashoffset', (RING * (1 - Math.max(0, Math.min(1, remaining)))).toFixed(2));
      const text = String(seconds);
      if (count.textContent !== text) count.textContent = text;
    },
  };
}

function isRight(question: IrQuestion, index: number): boolean {
  return Array.isArray(question.correct) ? question.correct.includes(index) : question.correct === index;
}

/** The authored right answer in words: option text, or the number for a numeric question. */
function rightAnswer(model: QuestionViewModel): string {
  const { question, strings } = model;
  if (question.kind !== QuestionKind.MCQ && question.kind !== QuestionKind.MULTI_SELECT) {
    return Array.isArray(question.correct) ? String(Number(question.correct[0]) / 1000) : '';
  }
  return question.optionStringIds.flatMap((id, index) => (isRight(question, index) ? [strings[id] ?? ''] : [])).join(', ');
}

export function createQuestionView(doc: Document, model: QuestionViewModel, actions: QuestionViewActions): QuestionView {
  const { question, strings, phase } = model;
  const locked = phase !== 'ask';
  const revealed = phase === 'right' || (phase === 'wrong' && model.attempts >= REVEAL_AFTER);
  const id = `vq-${model.uid}-${question.id}`;
  const card = make(doc, 'div', `vp-question vq-card is-${phase}`);

  const head = make(doc, 'div', 'vq-head');
  head.append(make(doc, 'span', 'vq-eyebrow', 'Quick check'));
  if (model.total > 1 && model.index > 0) head.append(make(doc, 'span', 'vq-count', `Question ${model.index} of ${model.total}`));
  if (model.closable) {
    const close = make(doc, 'button', 'vp-popup-close vq-close');
    close.type = 'button'; close.setAttribute('aria-label', 'Close question'); close.title = 'Close';
    close.append(mark(doc, 'cross'));
    close.addEventListener('click', actions.close);
    head.append(close);
  }

  const body = make(doc, 'div', 'vq-body');
  const prompt = make(doc, 'h3', 'vq-prompt', strings[question.promptStringId] || 'Question');
  prompt.id = `${id}-prompt`;
  prompt.tabIndex = -1;
  body.append(prompt);
  if (question.kind === QuestionKind.MULTI_SELECT) body.append(make(doc, 'p', 'vq-type', 'Choose all that apply'));

  const hint = make(doc, 'p', 'vq-hint');
  hint.setAttribute('role', 'status');
  let firstInput: HTMLElement | null = null;
  let submit: HTMLButtonElement | null = null;
  const ready = (yes: boolean): void => { submit?.classList.toggle('is-idle', !yes); if (yes) hint.textContent = ''; };
  const choice = question.kind === QuestionKind.MCQ || question.kind === QuestionKind.MULTI_SELECT;

  if (choice && model.sorting) {
    const select = make(doc, 'select', 'vq-field');
    select.setAttribute('aria-labelledby', prompt.id);
    select.dataset.classification = 'true';
    select.disabled = locked;
    const empty = make(doc, 'option', '', 'Choose a number set');
    empty.value = '';
    select.append(empty, ...question.optionStringIds.map((stringId, index) => {
      const option = make(doc, 'option', '', strings[stringId] ?? '');
      option.value = String(index);
      return option;
    }));
    select.value = String(model.selection[0] ?? '');
    select.addEventListener('change', () => { const chosen = select.value === '' ? [] : [Number(select.value)]; actions.select(chosen); ready(chosen.length > 0); });
    body.append(select);
    firstInput = select;
  } else if (choice) {
    const options = make(doc, 'div', 'vq-options');
    options.setAttribute('role', question.kind === QuestionKind.MCQ ? 'radiogroup' : 'group');
    options.setAttribute('aria-labelledby', prompt.id);
    question.optionStringIds.forEach((stringId, index) => {
      const chosen = model.selection.includes(index), right = isRight(question, index);
      const label = make(doc, 'label', 'vq-option');
      const input = make(doc, 'input', 'vq-input');
      input.type = question.kind === QuestionKind.MCQ ? 'radio' : 'checkbox';
      input.name = id; input.value = String(index); input.checked = chosen; input.disabled = locked;
      input.addEventListener('change', () => {
        const picked = Array.from(options.querySelectorAll<HTMLInputElement>('input:checked')).map((item) => Number(item.value));
        actions.select(picked); ready(picked.length > 0);
      });
      const badge = make(doc, 'span', 'vq-badge', LETTERS[index] ?? String(index + 1));
      badge.setAttribute('aria-hidden', 'true');
      label.append(input, badge, make(doc, 'span', 'vq-option-text', strings[stringId] ?? ''));
      // The result is written on the option in words and with a mark, never by colour alone.
      const state = revealed && right ? 'right' : locked && chosen && !right ? 'wrong' : locked && chosen ? 'chosen' : '';
      if (state) {
        label.classList.add(`is-${state}`);
        if (state !== 'chosen') badge.replaceChildren(mark(doc, state === 'right' ? 'tick' : 'cross'));
        label.append(make(doc, 'span', 'vq-tag', state === 'right' ? (chosen ? 'Your answer · Correct' : 'Correct answer') : 'Your answer'));
      }
      options.append(label);
      if (index === 0 || (chosen && question.kind === QuestionKind.MCQ)) firstInput = input;
    });
    body.append(options);
  } else {
    const input = make(doc, 'input', 'vq-field');
    input.type = 'number'; input.step = 'any'; input.placeholder = 'Your answer';
    input.setAttribute('aria-label', 'Your numeric answer');
    input.dataset.numeric = 'true'; input.value = model.numeric; input.disabled = locked;
    if (locked) input.classList.add(phase === 'right' ? 'is-right' : 'is-wrong');
    input.addEventListener('input', () => { actions.numeric(input.value); ready(input.value.trim() !== ''); });
    body.append(input);
    firstInput = input;
  }
  body.append(hint);

  const foot = make(doc, 'div', 'vq-foot');
  let focus: HTMLElement;
  let countdownRing: ReturnType<typeof ring> | null = null;
  let stay: HTMLButtonElement | null = null;
  if (phase === 'ask') {
    submit = action(doc, 'Check answer', 'primary', actions.check);
    ready(choice ? model.selection.length > 0 : model.numeric.trim() !== '');
    if (model.skippable) foot.append(action(doc, 'Skip for now', 'quiet', actions.proceed));
    const hints = model.details.hints ?? [];
    if (hints.length > 0) {
      const list = make(doc, 'div', 'vq-hints');
      list.setAttribute('role', 'status');
      const add = (index: number): void => {
        const item = make(doc, 'p', 'vq-hint-text');
        item.append(make(doc, 'strong', '', hints.length > 1 ? `Hint ${index + 1} of ${hints.length}` : 'Hint'), doc.createTextNode(hints[index]!));
        list.append(item);
      };
      let shown = Math.min(model.hintsShown, hints.length);
      for (let i = 0; i < shown; i++) add(i);
      hint.before(list);
      if (shown < hints.length) {
        const more = action(doc, 'Hint', 'secondary', () => {
          add(shown++);
          actions.hint(shown);
          body.scrollTop = body.scrollHeight;
          if (shown === hints.length) { more.remove(); submit?.focus({ preventScroll: true }); }
        });
        foot.append(more);
      }
    }
    foot.append(submit);
    // Focus starts on the question, not on option A, which would look already chosen. A field to type in takes it directly.
    focus = choice ? prompt : firstInput ?? submit;
    card.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement;
      if (event.key === 'Enter' && target.matches('input')) { event.preventDefault(); actions.check(); }
    });
  } else {
    const why = strings[question.explanationStringId] ?? '';
    const panel = make(doc, 'div', `vq-result is-${phase}`);
    panel.id = `${id}-result`;
    panel.setAttribute('role', 'status');
    const icon = make(doc, 'span', 'vq-result-icon');
    icon.append(mark(doc, phase === 'right' ? 'tick' : 'cross'));
    const words = make(doc, 'div', 'vq-result-words');
    words.append(make(doc, 'strong', 'vq-result-title', phase === 'wrong' ? 'Not quite' : model.attempts <= 1 ? 'Correct! Well done.' : 'Correct! You worked it out.'));
    if (phase === 'wrong') {
      const chosen = choice ? model.selection.map((i) => strings[question.optionStringIds[i] ?? -1] ?? '').filter(Boolean).join(', ') : model.numeric;
      const compare = make(doc, 'dl', 'vq-compare');
      const row = (term: string, value: string): void => { if (value) compare.append(make(doc, 'dt', '', term), make(doc, 'dd', '', value)); };
      row('You answered', chosen);
      if (revealed) row('Correct answer', rightAnswer(model));
      words.append(compare);
    }
    const reason = (title: string, text: string): void => { if (text) words.append(make(doc, 'span', 'vq-why-title', title), make(doc, 'p', 'vq-why', text)); };
    // The author's reason for this exact mistake comes first. The general explanation usually gives the answer away, so it waits for the reveal.
    const specific = phase === 'wrong' && choice && model.details.why ? model.details.why : null;
    if (specific) {
      const mistakes = model.selection.filter((i) => !isRight(question, i) && specific[i]);
      for (const i of mistakes) reason(mistakes.length > 1 ? strings[question.optionStringIds[i] ?? -1] ?? '' : 'Here is why', specific[i]!);
      if (mistakes.length === 0) reason('Here is why', 'What you chose is right, but something is missing.');
      if (revealed) reason('The right answer', why);
    } else reason(phase === 'wrong' ? 'Here is why' : 'Why this is right', why);
    panel.append(icon, words);
    body.append(panel);

    const proceed = action(doc, 'Continue', phase === 'right' || revealed ? 'primary' : 'quiet', actions.proceed);
    if (phase === 'right') {
      if (model.countdown) {
        countdownRing = ring(doc);
        proceed.append(countdownRing.node);
        stay = action(doc, 'Stay here', 'quiet', actions.stay);
        foot.append(stay);
      }
      foot.append(proceed);
      focus = proceed;
    } else {
      const retry = action(doc, 'Try again', revealed ? 'secondary' : 'primary', actions.retry);
      const review = model.canReview ? action(doc, 'Review explanation', 'secondary', actions.review)
        : model.canReplay ? action(doc, 'Explain again', 'secondary', actions.replay) : null;
      foot.append(...(revealed ? [...(review ? [review] : []), retry, proceed] : [proceed, ...(review ? [review] : []), retry]));
      focus = revealed ? proceed : retry;
    }
    focus.setAttribute('aria-describedby', panel.id);
  }

  card.append(head, body, foot);
  return {
    node: card, focus,
    setCountdown: (remaining, seconds) => countdownRing?.set(remaining, seconds),
    endCountdown: () => { countdownRing?.node.remove(); countdownRing = null; stay?.remove(); stay = null; },
    hint: (message) => { hint.textContent = message; },
  };
}

export interface MissedQuestion { questionId: number; prompt: string; attempts: number; canReplay: boolean }
export interface ResultsActions {
  retry(): void;
  explain(questionId: number): void;
  replay(): void;
  close(): void;
  next: { label: string; open(): void } | null;
}

/** What to do next, from counted answers only. It says what to revise; it never grades the learner. */
export function createResultsView(doc: Document, summary: LearningSummary, missed: readonly MissedQuestion[], actions: ResultsActions): { node: HTMLElement; focus: HTMLElement } {
  const card = make(doc, 'div', 'vq-card vq-results');
  const head = make(doc, 'div', 'vq-head');
  const close = make(doc, 'button', 'vq-close');
  close.type = 'button'; close.setAttribute('aria-label', 'Close results'); close.title = 'Close';
  close.append(mark(doc, 'cross'));
  close.addEventListener('click', actions.close);
  head.append(make(doc, 'span', 'vq-eyebrow', 'Lesson complete'), close);

  const body = make(doc, 'div', 'vq-body');
  const title = summary.attempted === 0 ? 'You have finished the lesson' : missed.length === 0
    ? (summary.firstTry === summary.questions ? 'Everything right first time' : 'You got every question right in the end')
    : `You got ${summary.correct} of ${summary.questions} right`;
  body.append(make(doc, 'h3', 'vq-prompt', title));
  const stats = make(doc, 'dl', 'vq-stats');
  const stat = (label: string, value: string): void => { const cell = make(doc, 'div', ''); cell.append(make(doc, 'dt', '', label), make(doc, 'dd', '', value)); stats.append(cell); };
  stat('Questions answered', `${summary.attempted} of ${summary.questions}`);
  if (summary.attempted > 0) stat('Right first time', `${summary.firstTry} of ${summary.attempted}`);
  body.append(stats);

  const revise = summary.concepts.filter((c) => c.status === 'needs-revision' && c.label);
  if (revise.length > 0) {
    body.append(make(doc, 'h4', 'vq-section', 'Worth revising'));
    const list = make(doc, 'ul', 'vq-concepts');
    for (const c of revise) list.append(make(doc, 'li', '', c.label));
    body.append(list);
  }
  if (missed.length > 0) {
    body.append(make(doc, 'h4', 'vq-section', 'Missed questions'));
    const list = make(doc, 'ul', 'vq-result-list');
    for (const row of missed) {
      const item = make(doc, 'li', '');
      const words = make(doc, 'div', 'vq-result-row');
      words.append(make(doc, 'span', 'vq-row-prompt', row.prompt), make(doc, 'span', 'vq-row-status', row.attempts > 0 ? 'Not right yet' : 'Not answered'));
      item.append(words);
      if (row.canReplay) {
        const button = action(doc, 'Explain again', 'secondary', () => actions.explain(row.questionId));
        button.setAttribute('aria-label', `Explain again: ${row.prompt}`);
        item.append(button);
      }
      list.append(item);
    }
    body.append(list);
  }

  const foot = make(doc, 'div', 'vq-foot');
  foot.append(action(doc, 'Watch again', 'quiet', actions.replay));
  const next = actions.next ? action(doc, actions.next.label, missed.length > 0 ? 'secondary' : 'primary', actions.next.open) : null;
  if (next) foot.append(next);
  const main = missed.length > 0 ? action(doc, missed.length === 1 ? 'Retry question' : 'Retry missed questions', 'primary', actions.retry)
    : next ?? action(doc, 'Done', 'primary', actions.close);
  if (main !== next) foot.append(main);
  card.append(head, body, foot);
  return { node: card, focus: main };
}

/** `.vession-player` prefixes outrank the base button rules, so every action button has one size, shape and baseline. */
export const QUESTION_CSS = `
.vession-player{position:relative}
.vp-assessment{display:none}
.vession-player .vp-assessment.vp-popup{position:absolute;inset:0;z-index:30;display:grid;place-items:center;margin:0;padding:clamp(8px,2.5%,24px);background:rgba(0,0,0,.55);border-radius:inherit;overflow:hidden}
.vession-player .vq-card{--vq-ink:#111111;--vq-soft:#525252;--vq-line:#d4d4d4;--vq-green:#15803d;--vq-red:#b91c1c;display:flex;flex-direction:column;width:100%;max-width:720px;max-height:100%;min-width:0;min-height:0;margin:0;padding:0;border:0;border-radius:16px;background:#fff;color:var(--vq-ink);box-shadow:0 24px 64px rgba(0,0,0,.35);overflow:hidden;font:1rem/1.5 var(--vp-font);text-align:left}
.vq-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:8px 12px 0 24px}
.vq-count{margin-left:auto;font-size:.85rem;color:var(--vq-soft);font-variant-numeric:tabular-nums}.vq-head>.vq-count:last-child{padding-right:12px}.vq-type{margin:-10px 0 14px;color:var(--vq-soft)}
.vq-hint-text{margin:12px 0 0;padding:10px 14px;border-left:3px solid var(--vp-accent-line);background:#f5f5f5;overflow-wrap:anywhere}.vq-hint-text strong{display:block;font-size:.875rem}
.vq-eyebrow{font-size:.85rem;font-weight:600;color:var(--vq-soft)}
.vq-body{position:relative;flex:1 1 auto;min-height:0;overflow:auto;padding:4px 24px 16px}
.vession-player .vq-prompt:focus{outline:none}.vq-prompt{margin:0 0 16px;font-size:1.3rem;font-weight:700;line-height:1.35;overflow-wrap:anywhere}
.vq-options{display:grid;gap:10px}
.vession-player .vq-option{position:relative;display:flex;align-items:center;gap:12px;min-height:52px;margin:0;padding:8px 14px 8px 10px;border:2px solid var(--vq-line);border-radius:12px;background:#fff;cursor:pointer;transition:border-color .15s,background-color .15s}
.vession-player .vq-input{position:absolute;opacity:0;width:1px;height:1px;min-height:0;margin:0}
.vq-badge{flex:none;display:grid;place-items:center;width:32px;height:32px;border-radius:8px;background:#e5e5e5;font-weight:700;font-size:.95rem}
.vq-option-text{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.vq-option:hover{border-color:#737373}
.vession-player .vq-option:has(input:checked:enabled){border-color:var(--vp-accent-line);background:#fafafa}.vq-option:has(input:checked:enabled) .vq-badge{background:var(--vp-accent);color:var(--vp-on-accent)}
.vq-option:has(input:focus-visible){outline:3px solid #0057b8;outline-offset:2px}
.vq-option:has(input:disabled){cursor:default}.is-wrong .vq-option:not(.is-wrong,.is-right,.is-chosen),.is-right .vq-option:not(.is-right){color:var(--vq-soft);border-color:#e5e5e5}
.vession-player .vq-option.is-wrong{border-color:var(--vq-red);background:#fef2f2}.vession-player .vq-option.is-wrong .vq-badge{background:var(--vq-red);color:#fff}
.vession-player .vq-option.is-right{border-color:var(--vq-green);background:#f0fdf4}.vession-player .vq-option.is-right .vq-badge{background:var(--vq-green);color:#fff}
.vq-tag{flex:none;font-size:.8rem;font-weight:700}.is-wrong>.vq-tag{color:var(--vq-red)}.is-right>.vq-tag{color:var(--vq-green)}
.vq-mark{display:block;width:20px;height:20px}
.vession-player .vq-card .vq-field{display:block;width:100%;max-width:320px;min-height:52px;padding:8px 14px;border:2px solid var(--vq-line);border-radius:12px;font-size:1.1rem;opacity:1}
.vession-player .vq-card .vq-field.is-right{border-color:var(--vq-green);background:#f0fdf4}.vession-player .vq-card .vq-field.is-wrong{border-color:var(--vq-red);background:#fef2f2}
.vq-hint{margin:8px 0 0;color:var(--vq-red);font-weight:600}.vq-hint:empty{display:none}
.vq-result{position:relative;display:flex;gap:14px;margin-top:16px;padding:16px;border-radius:12px}
.vq-result.is-right{background:#dcfce7}.vq-result.is-wrong{background:#fee2e2}
.vq-result-icon{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;color:#fff}.is-right>.vq-result-icon{background:var(--vq-green)}.is-wrong>.vq-result-icon{background:var(--vq-red)}
.vq-result-icon .vq-mark{width:24px;height:24px}
.vq-result-words{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}.vq-result-title{display:block;padding-top:7px;font-size:1.15rem;line-height:1.35}.is-right .vq-result-title{color:#14532d}.is-wrong .vq-result-title{color:#7f1d1d}
.vq-compare{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 14px;margin:4px 0 0}.vq-compare dt{color:var(--vq-soft)}.vq-compare dd{margin:0;font-weight:600}
.vq-why-title{display:block;margin-top:10px;font-weight:700}.vq-why{margin:2px 0 0;max-width:62ch}
.vq-foot{flex:none;display:flex;align-items:center;justify-content:flex-end;gap:12px;padding:12px 24px;border-top:1px solid #e5e5e5;background:#fff}
.vession-player .vq-btn{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:10px;height:48px;min-width:128px;margin:0;padding:0 20px;border:2px solid transparent;border-radius:12px;font-size:1rem;font-weight:600;line-height:1}
.vession-player .vq-primary{background:var(--vp-accent);border-color:var(--vp-accent);color:var(--vp-on-accent)}.vession-player .vq-primary:hover:not(:disabled){border-color:var(--vp-accent);opacity:.88}
.vession-player .vq-primary.is-idle,.vession-player .vq-primary.is-idle:hover{background:#e5e5e5;border-color:#e5e5e5;color:#525252}
.vession-player .vq-secondary{background:#fff;border-color:var(--vq-line);color:var(--vq-ink)}
.vession-player .vq-quiet{background:transparent;color:var(--vq-soft)}.vession-player .vq-quiet:hover:not(:disabled){background:#f5f5f5;border-color:transparent}
.vq-foot>.vq-quiet:first-child:not(:only-child){margin-right:auto}
.vession-player .vq-close{flex:none;display:grid;place-items:center;width:44px;height:44px;min-height:44px;margin:0;padding:0;border:0;border-radius:12px;background:transparent;color:var(--vq-soft)}.vession-player .vq-close:hover{background:#f5f5f5}
.vq-ring{position:relative;display:grid;place-items:center;width:32px;height:32px;margin-right:-6px}.vq-ring svg{position:absolute;inset:0;transform:rotate(-90deg)}.vq-ring circle{fill:none;stroke-width:3.5}.vq-ring circle{stroke:currentColor}.vq-ring-track{opacity:.3}.vq-ring-fill{stroke-linecap:round}
.vq-ring-count{position:relative;font-size:.8rem;font-variant-numeric:tabular-nums}
.vq-stats{display:flex;flex-wrap:wrap;gap:8px 40px;margin:0}.vq-stats dt{font-size:.875rem;color:var(--vq-soft)}.vq-stats dd{margin:0;font-size:1.25rem;font-weight:700;font-variant-numeric:tabular-nums}
.vq-section{margin:20px 0 4px;font-size:1rem;font-weight:700}
.vq-concepts{margin:0;padding-left:1.2em;overflow-wrap:anywhere}
.vq-result-list{margin:0;padding:0;list-style:none}.vq-result-list li{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:64px;padding:8px 0;border-top:1px solid #e5e5e5}.vq-result-list li:first-child{border-top:0}
.vq-result-row{display:grid;min-width:0}.vq-row-prompt{overflow-wrap:anywhere}.vq-row-status{font-size:.875rem;font-weight:600;color:var(--vq-soft)}.vq-row-status.is-right{color:var(--vq-green)}.vq-row-status.is-wrong{color:#92400e}
.vession-player .vq-result-list .vq-btn{height:44px;min-width:88px;padding:0 14px}
.vp-dock{position:absolute;left:0;right:0;bottom:12px;z-index:17;display:flex;justify-content:center;pointer-events:none}.vp-dock:empty{display:none}.vp-dock .vq-btn{pointer-events:auto;box-shadow:0 4px 16px rgba(0,0,0,.3)}
.vp-track{position:relative;flex:1 1 200px;min-width:80px}.vession-player .vp-track .vp-seek{display:block;width:100%}
.vp-marks{position:absolute;left:8px;right:8px;top:50%;height:0;pointer-events:none}.vp-marks i{position:absolute;width:10px;height:10px;margin:-5px;border:2px solid #111111;border-radius:50%;background:#fff}.vp-marks .is-right{background:#15803d;border-color:#15803d}.vp-marks .is-wrong{background:#f59e0b;border-color:#92400e}
.vp-notice{position:absolute;left:12px;right:12px;top:12px;z-index:40;display:flex;align-items:center;gap:12px;max-width:640px;margin:0 auto;padding:12px 12px 12px 16px;border:1px solid #d4d4d4;border-radius:12px;background:#fff;color:#111111;box-shadow:0 12px 32px rgba(0,0,0,.25);font:1rem/1.4 var(--vp-font)}.vp-notice[hidden]{display:none}
.vp-notice-words{flex:1 1 auto;min-width:0}.vp-notice-words strong{display:block}.vession-player .vp-notice .vq-btn{--vq-soft:#525252;height:44px;min-width:0;padding:0 16px}
@container (max-width:560px){.vq-head{padding-left:16px}.vq-body{padding:4px 16px 12px}.vq-prompt{font-size:1.15rem}.vq-foot{flex-wrap:wrap;gap:8px;padding:10px 16px}.vession-player .vq-foot .vq-btn{flex:1 1 calc(50% - 4px);min-width:0;padding:0 10px}.vq-option:has(.vq-tag){flex-wrap:wrap}.vq-tag{margin-left:44px}.vp-notice{flex-wrap:wrap}}
@media(prefers-reduced-motion:no-preference){
.vession-player:not(.vp-reduced-motion) .vp-popup .is-ask,.vession-player:not(.vp-reduced-motion) .vq-results{animation:vq-in .22s ease-out}
.vession-player:not(.vp-reduced-motion) .vq-card .vq-option.is-wrong,.vession-player:not(.vp-reduced-motion) .vq-field.is-wrong{animation:vq-shake .3s ease-in-out}
.vession-player:not(.vp-reduced-motion) .vq-result{animation:vq-rise .3s ease-out}
.vession-player:not(.vp-reduced-motion) .is-right>.vq-result-icon{animation:vq-pop .45s cubic-bezier(.2,1.6,.4,1)}
}
@keyframes vq-in{from{opacity:0;transform:translateY(12px)}}
@keyframes vq-rise{from{opacity:0;transform:translateY(8px)}}
@keyframes vq-pop{from{transform:scale(.3)}}
@keyframes vq-shake{25%,75%{transform:translateX(-4px)}50%{transform:translateX(4px)}}
@media(forced-colors:active){.vq-option:has(input:checked){outline:2px solid Highlight}.vq-ring-fill{stroke:ButtonText}}
`;
