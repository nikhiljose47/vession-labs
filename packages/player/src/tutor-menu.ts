/**
 * Tutor help (Teacher V4, TV4-03): one bottom-right launcher and one small menu over the lesson board.
 *
 * What it does, in this order of preference (spec: local first, host last):
 *  1. Local actions the player can really perform now: slower / faster (0.75x to 2x, the rates the clock supports), explain this part
 *     again (replay the current scene) and next concept (the next scene). Speed changes the clock, never the teaching.
 *  2. Host commands the app registered through `ClientHandle.commands` (ADR 0145), only the six listed in `MENU_COMMANDS`, only when
 *     every parameter can be built from the lesson context or one text box. A command that needs more is simply not shown.
 *
 * Rules it keeps (docs/teacher-v4/contracts.md section 6):
 *  - Every request follows an explicit tap. A side-effect command shows exactly what will be sent and waits for Send.
 *  - One request at a time; a second tap does nothing. Cancel aborts it. "Sent" is shown only after the host answered.
 *  - Opening the menu pauses a playing lesson and Continue resumes it exactly once; a lesson that was paused stays paused.
 *  - It is hidden while a question, an interactive pause or an optional example holds the board (one blocking surface at a time).
 *  - Text from the host is shown as text. No HTML, no link, nothing the host sends is ever navigated to.
 * It owns no clock and no timer: the player stays the only clock.
 */
import { PlayerStatus } from '@vession/runtime';
import type { CommandBroker, CommandContext, CommandResult, HostQuestion, ResolvedCommand } from './commands.js';

/** Rates offered by the menu. A subset of `PLAYBACK_RATES`; the clock and the narration both follow `setRate`. */
export const MENU_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

/** What the menu needs from the player. Kept narrow so the menu never reaches into player internals. */
export interface TutorHost {
  doc: Document;
  /** The board element the launcher is placed in (bottom-left of the video content). */
  stage: HTMLElement;
  broker: CommandBroker;
  status(): string;
  rate(): number;
  hasNextScene(): boolean;
  /** Resolve once the seek has finished (the player seeks asynchronously). */
  replayScene(): Promise<void>;
  nextScene(): Promise<void>;
  setRate(rate: number): void;
  /** Start the lesson's own optional example, if it is authorised at this moment. False when it is not (never forces it). */
  startExample(offerId: number): boolean;
  /** True when the lesson has an explicitly marked tutor layer. Working only is offered only then. */
  hasTutorLayer(): boolean;
  workingOnly(): boolean;
  setWorkingOnly(on: boolean): void;
  play(): void;
  pause(): void;
  /** Lesson context for a request; null while no lesson is ready. Unknown fields are absent. */
  context(): CommandContext | null;
  /** True while a question, an interactive pause or an optional example holds the board. */
  blocked(): boolean;
}

interface MenuCommand {
  label: string;
  /** Needs one text box (label shown above it). */
  input?: { label: string; max: number };
  /** Build params from the context and the typed text; null when a needed value is unknown (the command is hidden). */
  params(ctx: CommandContext, text: string): Record<string, unknown> | null;
  /** What the student is about to send, in words, for the confirmation. */
  summary(text: string): string;
  /** Not offered in the main list; reached only from a host reply (for example a related lesson). */
  followUp?: boolean;
}

/** The only host commands this menu can drive today. Others (questions, practice sets, lesson hand-over) are not shown. */
export const MENU_COMMANDS: Readonly<Record<string, MenuCommand>> = Object.freeze({
  CALL_TUTOR: { label: 'Call my tutor', params: () => ({}), summary: () => 'Ask your tutor to contact you.' },
  NOTIFY_TUTOR: { label: 'Message my tutor', input: { label: 'Your message', max: 1000 }, params: (_c, t) => ({ message: t }), summary: (t) => `Send this message to your tutor: “${t}”` },
  ASK_QUESTION: { label: 'Ask a question', input: { label: 'Your question', max: 1000 }, params: (_c, t) => ({ question: t }), summary: (t) => t },
  GET_HINT: { label: 'Give me a hint', params: (c, t) => (c.problemId ? { problemId: c.problemId, hintLevel: Math.min(5, Math.max(1, Number(t) || 1)) } : null), summary: () => 'Ask for a hint.' },
  GENERATE_PROBLEM: { label: 'Practice more', params: (c) => (c.topicId ? { topicId: c.topicId, difficulty: 'same', count: 3 } : null), summary: () => 'Ask for practice questions.' },
  OPEN_LESSON: { label: 'Open lesson', followUp: true, params: (_c, t) => (t ? { lessonId: t } : null), summary: (t) => `Leave this lesson and open another one (${t}).` },
  GET_NEXT_CLASS: { label: 'Next class', params: () => ({}), summary: () => 'Look up your next class.' },
  REPORT_ISSUE: { label: 'Report a problem', input: { label: 'What is wrong?', max: 2000 }, params: (c, t) => (c.sceneId === undefined ? null : { lessonId: c.lessonId, sceneId: c.sceneId, description: t }),
    summary: (t) => `Report a problem with this part of the lesson: “${t}”` },
  BOOKMARK: { label: 'Bookmark this moment', params: (c) => (c.sceneId === undefined || c.tick === undefined ? null : { lessonId: c.lessonId, sceneId: c.sceneId, tick: c.tick }), summary: () => 'Save this moment of the lesson.' },
});

const ERROR_TEXT: Readonly<Record<string, string>> = {
  OFFLINE: 'There is no connection right now. Nothing was sent.', PERMISSION_DENIED: 'Your account cannot do this here.',
  TIMEOUT: 'The app did not answer in time. It may or may not have gone through.', UNAVAILABLE: 'This is not available right now.',
  CANCELLED: 'Cancelled.', INVALID_RESPONSE: 'The app answered in a way this player could not use.', HOST_ERROR: 'The app could not do this. Nothing is shown from its error.',
};

type Extra = { lesson: { lessonId: string; title?: string } } | { offerId: number } | { questions: HostQuestion[] } | { hintLevel: number };
type View = { name: 'list' } | { name: 'input'; id: string } | { name: 'confirm'; id: string; text: string } | { name: 'pending'; id: string } | { name: 'result'; id: string; text: string; retry: boolean; extra?: Extra };

export class TutorHelp {
  private readonly launcher: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly live: HTMLElement;
  private view: View = { name: 'list' };
  private open = false;
  private resumeOnClose = false;
  private busy: AbortController | null = null;
  private key: string | null = null;
  private off: () => void;
  private destroyed = false;

  constructor(private readonly host: TutorHost) {
    const d = host.doc;
    this.launcher = d.createElement('button');
    this.launcher.type = 'button'; this.launcher.className = 'vp-tutor-launch'; this.launcher.textContent = 'Tutor help';
    this.launcher.setAttribute('aria-haspopup', 'dialog'); this.launcher.setAttribute('aria-expanded', 'false');
    this.launcher.addEventListener('click', () => this.toggle());
    this.panel = d.createElement('div');
    this.panel.className = 'vp-tutor-panel'; this.panel.hidden = true; this.panel.setAttribute('role', 'dialog'); this.panel.setAttribute('aria-label', 'Tutor help');
    this.panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); } });
    this.live = d.createElement('div'); this.live.className = 'vp-tutor-live'; this.live.setAttribute('role', 'status');
    host.stage.append(this.launcher, this.panel);
    this.off = host.broker.onChange(() => { if (this.open && this.view.name === 'list') this.render(); });
  }

  /** Called by the player every frame it already draws: hide the launcher while something else holds the board. */
  update(): void {
    if (this.destroyed) return;
    const blocked = this.host.blocked();
    this.launcher.hidden = blocked || this.host.context() === null;
    if (blocked && this.open) this.close(false);
  }

  private toggle(): void { if (this.open) this.close(); else this.openMenu(); }

  private openMenu(): void {
    if (this.open || this.host.blocked()) return;
    // Remember whether the lesson was playing: Continue resumes only then, and only once.
    this.resumeOnClose = this.host.status() === PlayerStatus.PLAYING;
    if (this.resumeOnClose) this.host.pause();
    this.open = true; this.view = { name: 'list' }; this.key = null;
    this.panel.hidden = false; this.launcher.setAttribute('aria-expanded', 'true');
    this.render();
  }

  /** Close the menu. `resume` false is used when the board was taken over (a question appeared): then nothing is resumed here. */
  close(resume = true): void {
    if (!this.open) return;
    this.busy?.abort(); this.busy = null;
    this.open = false; this.panel.hidden = true; this.launcher.setAttribute('aria-expanded', 'false');
    const again = resume && this.resumeOnClose && this.host.status() === PlayerStatus.PAUSED;
    this.resumeOnClose = false;
    if (again) this.host.play();
    if (resume) this.launcher.focus?.();
  }

  destroy(): void {
    this.destroyed = true; this.busy?.abort(); this.off();
    this.launcher.remove(); this.panel.remove();
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------------------------
  private el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
    const n = this.host.doc.createElement(tag); if (text !== undefined) n.textContent = text; if (cls) n.className = cls; return n;
  }
  private btn(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
    const b = this.el('button', text, `vp-tutor-btn ${cls}`.trim()); b.type = 'button'; b.addEventListener('click', onClick); return b;
  }

  private render(): void {
    const p = this.panel; p.replaceChildren();
    const head = this.el('div', undefined, 'vp-tutor-head');
    const title = this.el('h2', 'Tutor help', 'vp-tutor-title');
    head.append(title, this.btn('×', () => this.close(), 'vp-tutor-x')); head.lastElementChild?.setAttribute('aria-label', 'Close tutor help');
    p.append(head, this.live);
    const v = this.view;
    if (v.name === 'list') this.renderList(p);
    else if (v.name === 'input') this.renderInput(p, v.id);
    else if (v.name === 'confirm') this.renderConfirm(p, v.id, v.text);
    else if (v.name === 'pending') this.renderPending(p, v.id);
    else this.renderResult(p, v);
    (p.querySelector('input, textarea, button:not(.vp-tutor-x)') as HTMLElement | null)?.focus?.();
  }

  private hostCommands(): { id: string; spec: MenuCommand; resolved: ResolvedCommand }[] {
    const ctx = this.host.context(); if (!ctx) return [];
    return this.host.broker.available(ctx).flatMap((r) => {
      const spec = MENU_COMMANDS[r.command];
      if (spec?.followUp) return [];
      // A command whose parameters cannot be built from the lesson (for example a scene id that is unknown) is not shown at all.
      return spec && (spec.input || spec.params(ctx, '') !== null) ? [{ id: r.command, spec, resolved: r }] : [];
    });
  }

  private renderList(p: HTMLElement): void {
    const grid = this.el('div', undefined, 'vp-tutor-grid');
    const rate = this.host.rate();
    const slower = [...MENU_RATES].reverse().find((r) => r < rate), faster = MENU_RATES.find((r) => r > rate);
    const local: [string, () => void][] = [];
    if (slower !== undefined) local.push([`Slow down (${slower}×)`, () => { this.host.setRate(slower); this.say(`Speed ${slower}×.`); this.render(); }]);
    if (faster !== undefined) local.push([`Go faster (${faster}×)`, () => { this.host.setRate(faster); this.say(`Speed ${faster}×.`); this.render(); }]);
    local.push(['Explain again', () => { this.resumeOnClose = true; void this.host.replayScene().finally(() => this.close()); }]);
    if (this.host.hasNextScene()) local.push(['Next concept', () => { void this.host.nextScene().finally(() => this.close()); }]);
    if (this.host.hasTutorLayer()) {
      const on = this.host.workingOnly();
      local.push([on ? 'Show tutor again' : 'Working only', () => { this.host.setWorkingOnly(!on); this.say(on ? 'Tutor shown again.' : 'Showing the working only.'); this.render(); }]);
    }
    for (const [label, fn] of local) { const b = this.btn(label, fn); if (label === 'Working only' || label === 'Show tutor again') b.setAttribute('aria-pressed', String(label === 'Show tutor again')); grid.append(b); }
    for (const { id, spec, resolved } of this.hostCommands()) grid.append(this.btn(resolved.label ?? spec.label, () => this.begin(id)));
    p.append(grid, this.el('p', `Speed ${rate}×. Slower or faster changes how fast the lesson plays, not what it teaches.`, 'vp-tutor-note'),
      this.btn('Continue lesson', () => this.close(), 'vp-tutor-continue'));
  }

  private begin(id: string): void {
    this.key = null;
    const spec = MENU_COMMANDS[id]; if (!spec) return;
    if (spec.input) { this.view = { name: 'input', id }; this.render(); return; }
    this.confirmOrSend(id, '');
  }

  private renderInput(p: HTMLElement, id: string): void {
    const spec = MENU_COMMANDS[id]!, field = this.el('textarea'), label = this.el('label', spec.input!.label, 'vp-tutor-label');
    const uid = `vp-tutor-in-${id}`; field.id = uid; label.htmlFor = uid; field.rows = 3; field.maxLength = spec.input!.max; field.className = 'vp-tutor-input';
    const err = this.el('p', '', 'vp-tutor-error'); err.setAttribute('role', 'alert');
    const go = (): void => { const t = field.value.trim(); if (!t) { err.textContent = 'Write something first.'; field.setAttribute('aria-invalid', 'true'); field.focus(); return; } this.confirmOrSend(id, t); };
    p.append(label, field, err, this.el('div', undefined, 'vp-tutor-row'));
    p.lastElementChild!.append(this.btn('Back', () => { this.view = { name: 'list' }; this.render(); }), this.btn('Next', go, 'vp-tutor-primary'));
  }

  private confirmOrSend(id: string, text: string): void {
    const ctx = this.host.context(), spec = MENU_COMMANDS[id], reg = ctx ? this.host.broker.available(ctx).find((r) => r.command === id) : undefined;
    if (!ctx || !spec || !reg) { this.view = { name: 'result', id, text: ERROR_TEXT.UNAVAILABLE!, retry: false }; this.render(); return; }
    if (reg.sideEffect) { this.view = { name: 'confirm', id, text }; this.render(); return; }
    void this.send(id, text);
  }

  private renderConfirm(p: HTMLElement, id: string, text: string): void {
    const spec = MENU_COMMANDS[id]!;
    p.append(this.el('p', id === 'OPEN_LESSON' ? `Leave this lesson and open ${this.pendingTitle || 'another lesson'}. The player does not save your place here.` : spec.summary(text), 'vp-tutor-confirm'), this.el('p', 'It is sent to your school’s app only when you press Send.', 'vp-tutor-note'), this.el('div', undefined, 'vp-tutor-row'));
    p.lastElementChild!.append(this.btn('Cancel', () => { this.view = { name: 'list' }; this.render(); }), this.btn('Send', () => { void this.send(id, text); }, 'vp-tutor-primary'));
  }

  private renderPending(p: HTMLElement, id: string): void {
    p.append(this.el('p', `${(MENU_COMMANDS[id]?.label ?? 'Request')}: waiting for the app…`, 'vp-tutor-confirm'),
      this.btn('Cancel', () => { this.busy?.abort(); }, 'vp-tutor-primary'));
  }

  private renderResult(p: HTMLElement, v: Extract<View, { name: 'result' }>): void {
    p.append(this.el('p', v.text, 'vp-tutor-result'));
    const x = v.extra;
    if (x && 'questions' in x) this.renderQuestions(p, x.questions);
    p.append(this.el('div', undefined, 'vp-tutor-row'));
    const row = p.lastElementChild!;
    if (x && 'lesson' in x && this.host.context() && this.host.broker.available(this.host.context()!).some((r) => r.command === 'OPEN_LESSON')) {
      row.append(this.btn(`Open ${x.lesson.title ?? 'this lesson'}…`, () => { this.pendingTitle = x.lesson.title ?? ''; this.key = null; this.view = { name: 'confirm', id: 'OPEN_LESSON', text: x.lesson.lessonId }; this.render(); }));
    }
    if (x && 'offerId' in x) {
      row.append(this.btn('Show this example', () => {
        if (this.host.startExample(x.offerId)) { this.close(false); return; }
        this.view = { name: 'result', id: v.id, text: 'That example is not available at this moment.', retry: false }; this.render();
      }));
    }
    if (x && 'hintLevel' in x) row.append(this.btn('Another hint', () => { this.key = null; void this.send('GET_HINT', String(x.hintLevel)); }));
    if (v.retry) row.append(this.btn('Try again', () => { const spec = MENU_COMMANDS[v.id]; if (spec) void this.send(v.id, this.lastText); }));
    row.append(this.btn('Back to help', () => { this.view = { name: 'list' }; this.render(); }), this.btn('Continue lesson', () => this.close(), 'vp-tutor-primary'));
  }

  private lastText = '';
  private pendingTitle = '';

  /** Practice questions from the app, shown in this panel only. The answer is revealed after the student attempts, in words as well as colour. */
  private renderQuestions(p: HTMLElement, qs: HostQuestion[]): void {
    const d = this.host.doc, boxes: (() => { right: boolean; note: string })[] = [], notes: HTMLElement[] = [];
    qs.forEach((q, i) => {
      const fs = this.el('fieldset', undefined, 'vp-tutor-q'); fs.append(this.el('legend', `${i + 1}. ${q.prompt}`));
      const inputs: HTMLInputElement[] = [], note = this.el('p', '', 'vp-tutor-q-note'); note.setAttribute('role', 'status'); notes.push(note);
      if (q.kind === 'numeric') {
        const f = this.el('input'); f.type = 'text'; f.inputMode = 'decimal'; f.setAttribute('aria-label', `Answer to question ${i + 1}`); f.className = 'vp-tutor-input'; inputs.push(f); fs.append(f);
      } else {
        (q.choices ?? []).forEach((c, k) => {
          const l = this.el('label', undefined, 'vp-tutor-choice'), r = d.createElement('input'); r.type = q.kind === 'multi' ? 'checkbox' : 'radio'; r.name = `vp-q-${i}`; r.value = String(k);
          l.append(r, d.createTextNode(` ${c}`)); inputs.push(r); fs.append(l);
        });
      }
      fs.append(note); p.append(fs);
      boxes.push(() => {
        const a = q.answer;
        if ('index' in a) { const got = inputs.findIndex((x) => x.checked); return { right: got === a.index, note: got === a.index ? 'Correct.' : `Not quite. The answer is: ${q.choices?.[a.index] ?? ''}.` }; }
        if ('indices' in a) { const got = inputs.flatMap((x, k) => (x.checked ? [k] : [])).join(), want = [...a.indices].sort((m, n) => m - n).join(); return { right: got === want, note: got === want ? 'Correct.' : `Not quite. The answers are: ${a.indices.map((k) => q.choices?.[k] ?? '').join(', ')}.` }; }
        const v = Number(String(inputs[0]?.value ?? '').replace(',', '.')), ok = inputs[0]?.value.trim() !== '' && Number.isFinite(v) && Math.abs(v - a.value) <= a.tolerance;
        return { right: ok, note: ok ? 'Correct.' : `Not quite. The answer is ${a.value}${a.unit ? ` ${a.unit}` : ''}.` };
      });
    });
    p.append(this.btn('Check my answers', () => {
      boxes.forEach((fn, i) => { const r = fn(), q = qs[i]!; notes[i]!.textContent = `${r.note}${q.explanation ? ` ${q.explanation}` : ''}`; });
      this.say('Answers checked.');
    }, 'vp-tutor-primary'));
  }

  /** One request. A second tap while one is running does nothing; Try again reuses the same idempotency key. */
  private async send(id: string, text: string): Promise<void> {
    if (this.busy) return;
    const ctx = this.host.context(), spec = MENU_COMMANDS[id];
    if (!ctx || !spec) return;
    const params = spec.params(ctx, text);
    if (!params) { this.view = { name: 'result', id, text: ERROR_TEXT.UNAVAILABLE!, retry: false }; this.render(); return; }
    this.lastText = text; this.key ??= `${id}-${this.host.doc.defaultView?.crypto?.randomUUID?.() ?? String(Date.now())}`;
    const ac = new AbortController(); this.busy = ac;
    this.view = { name: 'pending', id }; this.render();
    let result: CommandResult;
    try { result = await this.host.broker.request(id, params, ctx, { idempotencyKey: this.key, signal: ac.signal }); } finally { this.busy = null; }
    if (this.destroyed || !this.open) return;
    this.view = { name: 'result', id, ...this.describe(result, text) }; this.render();
  }

  private describe(r: CommandResult, sent = ''): { text: string; retry: boolean; extra?: Extra } {
    if (r.status !== 'ok') {
      const retry = r.status === 'error' && (r.code === 'TIMEOUT' || r.code === 'OFFLINE' || r.code === 'HOST_ERROR');
      return { text: ERROR_TEXT[r.code] ?? 'This could not be done.', retry };
    }
    switch (r.kind) {
      case 'acknowledgement': return { text: r.data.delivery === 'delivered' ? 'Sent. The app confirmed it.' : r.data.delivery === 'queued' ? 'Saved. The app will send it when it is online.' : 'The app accepted it.', retry: false };
      case 'hostAction': return { text: r.data.message ?? ({ opened: 'The app opened it.', started: 'The app started it.', booked: 'The app booked it.', navigated: 'The app moved you there.' })[r.data.action], retry: false };
      case 'text': return { text: r.data.text, retry: false, ...(this.view.name === 'pending' && this.view.id === 'GET_HINT' ? { extra: { hintLevel: Math.min(5, (Number(sent) || 1) + 1) } as Extra } : {}) };
      case 'lessonRef': return { text: r.data.title ?? 'A related lesson is available.', retry: false, extra: { lesson: { lessonId: r.data.lessonId, ...(r.data.title ? { title: r.data.title } : {}) } } };
      case 'scenarioRef': return { text: 'An optional example is available for this lesson.', retry: false, extra: { offerId: r.data.offerId } };
      case 'questions': return { text: `${r.data.questions.length} practice question${r.data.questions.length === 1 ? '' : 's'}. Answer, then check.`, retry: false, extra: { questions: r.data.questions } };
      case 'schedule': return { text: r.data.items.length ? r.data.items.map((s) => `${s.subject}${s.title ? `: ${s.title}` : ''}, ${this.when(s.start, s.timeZone)}`).join('\n') : 'No class is scheduled.', retry: false };
      default: return { text: 'The app answered with something this player cannot show yet.', retry: false };
    }
  }

  private when(start: string, timeZone: string): string {
    try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(start)); } catch { return `${start} (${timeZone})`; }
  }

  private say(text: string): void { this.live.textContent = text; }
}

/** Styles for the launcher and menu. Added once with the player's own stylesheet. Targets are 44 px; focus is the player's shared ring. */
export const TUTOR_CSS = `.vp-tutor-launch{position:absolute;right:8px;bottom:8px;z-index:18;min-height:44px;padding:8px 16px;border:2px solid #111;border-radius:999px;background:#fff;color:#111;font:600 .95rem/1.2 system-ui,sans-serif;cursor:pointer}.vp-tutor-launch[hidden],.vp-tutor-panel[hidden]{display:none}.vp-tutor-panel{position:absolute;right:8px;bottom:60px;z-index:19;width:min(340px,calc(100% - 16px));max-height:calc(100% - 72px);overflow:auto;padding:12px;border:2px solid #111;border-radius:14px;background:#fff;color:#111;font:1rem/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25)}.vp-tutor-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.vp-tutor-title{margin:0;font-size:1.1rem}.vp-tutor-x{width:44px;padding:0;font-size:1.4rem}.vp-tutor-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}.vp-tutor-btn{min-height:44px;padding:8px 12px;border:1.5px solid #111;border-radius:10px;background:#fff;color:#111;font:600 .95rem/1.2 system-ui,sans-serif;cursor:pointer}.vp-tutor-primary,.vp-tutor-continue{background:#111;color:#fff}.vp-tutor-continue{width:100%}.vp-tutor-note{margin:6px 0;font-size:.9rem;color:#333}.vp-tutor-label{display:block;margin:10px 0 4px;font-weight:600}.vp-tutor-input{width:100%;font:1rem/1.4 system-ui,sans-serif;padding:8px;border:1.5px solid #111;border-radius:8px}.vp-tutor-error{margin:4px 0;color:#b42318;font-weight:600}.vp-tutor-row{display:flex;gap:8px;margin-top:10px}.vp-tutor-row .vp-tutor-btn{flex:1}.vp-tutor-confirm,.vp-tutor-result{margin:10px 0;white-space:pre-wrap;overflow-wrap:anywhere}.vp-tutor-live{min-height:0;font-size:.9rem}.vp-tutor-q{margin:8px 0;padding:6px 8px;border:1px solid #111;border-radius:8px}.vp-tutor-q legend{font-weight:600;padding:0 4px}.vp-tutor-choice{display:block;min-height:44px;padding:8px 4px}.vp-tutor-q-note{margin:4px 0 0;font-weight:600}@media(max-width:360px){.vp-tutor-grid{grid-template-columns:1fr}}`;
