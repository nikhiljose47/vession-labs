import { SECTION_NAMES } from '@vession/codec';
import {
  ObjectType, Op, OP_FIELD_NAMES, OP_NAMES, styleFromWire,
  type CborValue, type Diagnostic, type IrEvent, type IrLesson,
} from '@vession/protocol';

const TYPE_NAMES: Readonly<Record<number, string>> = Object.fromEntries(
  Object.entries(ObjectType).map(([name, code]) => [code, name.toLowerCase()]),
);

const MAX_TEXT = 60;

/** Quote text for display, shortened to keep one event per line. */
export function quote(text: string | undefined): string {
  if (text === undefined) return '(missing)';
  return JSON.stringify(text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);
}

/** Compact one-line rendering of a wire value. */
export function render(v: unknown): string {
  if (v instanceof Uint8Array) {
    const hex = Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('');
    return v.length === 3 ? `#${hex}` : `0x${hex}`;
  }
  if (v instanceof Map) return `{${[...v.entries()].map(([k, x]) => `${String(k)}:${render(x)}`).join(',')}}`;
  if (Array.isArray(v)) return `[${v.map(render).join(',')}]`;
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

export function formatDiagnostic(d: Diagnostic): string {
  return `${d.severity} ${d.code} ${d.path || '(root)'}: ${d.message}`;
}

export function formatDiagnostics(diagnostics: readonly Diagnostic[]): string[] {
  return diagnostics.length === 0 ? ['diagnostics  none'] : ['diagnostics', ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`)];
}

const seconds = (ticks: number): string => `${(ticks / 10).toFixed(1)} s`;

/** One event per line, with spec field names, object type names, decoded styles and quoted text. */
function formatEvent(e: IrEvent, strings: readonly string[]): string {
  const name = OP_NAMES[e.opcode] ?? `0x${e.opcode.toString(16)}`;
  const names = OP_FIELD_NAMES[e.opcode] ?? [];
  const parts = e.fields.map((value: CborValue, i: number) => {
    const field = names[i] ?? `f${i}`;
    if (field === 'type' && typeof value === 'number') return `type=${value} (${TYPE_NAMES[value] ?? '?'})`;
    if (field === 'styleValues' && Array.isArray(value)) {
      if (value.length === 0) return 'style=default';
      try {
        const style = styleFromWire(e.styleFlags ?? 0, value, e.opcode === Op.PATCH_STYLE);
        const shown = Object.entries(style).map(([k, x]) => `${k}:${render(x)}`).join(',');
        return `style=0x${(e.styleFlags ?? 0).toString(16).padStart(2, '0')}{${shown}}`;
      } catch {
        return `style=${render(value)}`;
      }
    }
    if (/StringId$|^stringId$/.test(field) && typeof value === 'number') return `${field}=${value} ${quote(strings[value])}`;
    return `${field}=${render(value)}`;
  });
  return `    t${String(e.tick).padEnd(5)} ${name.padEnd(14)} ${parts.join(' ')}`.trimEnd();
}

export interface InspectHeader {
  file: string;
  sizeBytes: number;
  sha256: string;
  major: number;
  minor: number;
  sections: { id: number; name: string; bytes: number }[];
}

/** Human-readable view of a decoded lesson (spec 03: "inspect ... not authoring round-trip source"). */
export function formatLesson(h: InspectHeader, lesson: IrLesson): string[] {
  const m = lesson.metadata;
  const s = (id: number) => quote(lesson.strings[id]);
  const lines = [
    `${h.file}`,
    `  size         ${h.sizeBytes} bytes`,
    `  sha256       ${h.sha256}`,
    `  format       Vession ${h.major}.${h.minor}`,
    `  sections     ${h.sections.map((x) => `${x.id} ${x.name} ${x.bytes} B`).join(' | ')}`,
    `  lesson       ${m.lessonId} r${m.revision} ${quote(m.title)} (${m.locale}, class ${m.classLevel})`,
    `  subject      ${m.subject} / ${m.chapter} / ${m.division}`,
    `  duration     ${m.durationTicks} ticks (${seconds(m.durationTicks)}), main playlist ${render(m.main)}`,
    `  capabilities ${m.requiredCapabilities.join(', ')}`,
    `  objectives   ${m.objectives.map((o) => quote(o)).join('; ') || '(none)'}`,
    `  sources      ${m.sourceRefs.map((o) => quote(o)).join('; ') || '(none)'}`,
    '',
    `strings (${lesson.strings.length})`,
    ...lesson.strings.map((text, i) => `  ${String(i).padStart(4)}  ${quote(text)}`),
    '',
    `scenes (${lesson.scenes.length})`,
  ];
  for (const scene of lesson.scenes) {
    const role = m.main.includes(scene.id) ? 'main' : 'branch';
    lines.push(`  scene ${scene.id} (${role})  ${scene.durationTicks} ticks (${seconds(scene.durationTicks)})  ${scene.events.length} events`);
    for (const e of scene.events) lines.push(formatEvent(e, lesson.strings));
  }
  if (lesson.questions.length > 0) {
    lines.push('', `questions (${lesson.questions.length})`);
    for (const q of lesson.questions) {
      lines.push(`  q${q.id} kind=${q.kind} prompt=${s(q.promptStringId)} options=[${q.optionStringIds.map(s).join(', ')}] correct=${render(q.correct)}`);
      lines.push(`      explanation=${s(q.explanationStringId)} concept=${s(q.conceptStringId)}`);
    }
  }
  if (lesson.assets.length > 0) {
    lines.push('', `assets (${lesson.assets.length})`);
    for (const a of lesson.assets) {
      lines.push(`  a${a.id} kind=${a.kind} ${a.sizeBytes} B ${s(a.mimeStringId)} ${a.width}x${a.height} ${a.durationTicks} ticks alt=${a.altStringId === null ? 'none' : s(a.altStringId)} sha256=${render(a.sha256).slice(2)}`);
    }
  }
  if (lesson.simulations.length > 0) {
    lines.push('', `simulations (${lesson.simulations.length})`);
    for (const sim of lesson.simulations) {
      lines.push(`  sim${sim.id} template=${sim.templateId} ${s(sim.descriptionStringId)}`);
      for (const v of sim.variables) lines.push(`      var ${v.varId} ${s(v.nameStringId)} ${v.minMilli}..${v.maxMilli} step ${v.stepMilli} initial ${v.initialMilli} (milli)`);
      for (const b of sim.bindings) lines.push(`      bind object ${b.objectId} property ${b.propertyId} = ${render(b.expr)}`);
    }
  }
  if (lesson.narration.length > 0) {
    lines.push('', `narration (${lesson.narration.length})`);
    for (const n of lesson.narration) {
      lines.push(`  cue${n.cueId} scene ${n.sceneId} t${n.startTick}+${n.durationTicks} ${s(n.textStringId)} audio=${n.audioAssetId ?? 'tts/none'} offset=${n.offsetTicks}`);
    }
  }
  return lines;
}

/** Size breakdown of canonical bytes by section. */
export function sectionTable(sections: Map<number, Uint8Array>): { id: number; name: string; bytes: number }[] {
  return [...sections.entries()].map(([id, body]) => ({ id, name: SECTION_NAMES[id] ?? `extension-${id}`, bytes: body.length }));
}
