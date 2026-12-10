import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { AUTHORING_OPS, compile, parseStrictJson, type SourceEvent, type SourceLesson } from '@vession/authoring';
import { insideFile, readSmallUtf8 } from './fs-safe.js';
import { formatFindings, reviewInteractions } from './ofi-check.js';
import { baseReport, createRunDir, writeReport, type RunReport } from './report.js';

/**
 * Vession Quality Analyzer (VQA). Source-focused, local, deterministic. Scores are rubric-based
 * heuristics, never measured learning outcomes. It reuses the real compiler/validator, the
 * capability registry (knowledge/*.json) and the OFI review. It calls no AI and no network.
 */
export const VQA_RUBRIC = 'vqa-rubric-1';
export const VQA_WEIGHTS = { compatibility: 0.25, education: 0.30, immersion: 0.30, efficiency: 0.15 } as const;
type Dim = keyof typeof VQA_WEIGHTS;
type Row = Record<string, unknown>;
type Grade = 0 | 1 | 2 | 3 | 4 | 5 | 'UNKNOWN' | 'N/A';
type Layer = 'static' | 'compiled' | 'rendered' | 'human';
type Owner = 'authoring/prompt' | 'asset' | 'validator/codec' | 'renderer/interaction' | 'human review';

export interface Criterion {
  id: string; weight: number; grade: Grade; evidenceKind: string; paths: string[]; rationale: string;
  reviewer: 'deterministic'; suggestion: string | null;
}
export interface Finding {
  id: string; severity: 'blocker' | 'high' | 'medium' | 'low' | 'info'; scene: string | null; tick: number | null; path: string | null;
  count: number; evidence: string; expected: string; capabilityStatus: string; layer: Layer; owner: Owner; rootCause: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  rootCauseStatus: 'confirmed' | 'suspected'; suggestion: string | null;
}
export interface DimensionScore { score: number | null; coverage: number; provisional: boolean; criteria: Criterion[] }
export interface VqaReport {
  format: 'vession.quality-report'; version: 1; rubricVersion: string; weights: typeof VQA_WEIGHTS; analyzedAt: string;
  lesson: { id: string | null; source: string; sourceHash: string; schemaVersion: number | null; briefHash: string | null };
  registry: { version: string; sources: string[]; note: string };
  reviewLayers: Record<Layer, 'completed' | 'not-run'>;
  scores: Record<Dim, DimensionScore>;
  overall: number | null; provisional: boolean; gate: 'BLOCKED' | 'NEEDS REVIEW' | 'READY FOR HUMAN APPROVAL';
  capabilityUsage: { capability: string; status: 'used and supported' | 'used but unsupported' | 'unused (relevance unknown)' | 'unused (requested by brief)' | 'not applicable' }[];
  requirementMatches: { id: string; type: string; text: string; match: 'partial' | 'unknown' | 'fulfilled' | 'missing'; basis: string }[];
  scenes: { id: string; durationTicks: number; events: number; objects: number; interactions: number; maxIdleTicks: number; hasExplanation: boolean; hasMotion: boolean }[];
  strengths: string[]; improvementPlan: { priority: 'P1' | 'P2' | 'P3'; area: string; action: string }[]; coverageHelp: string[];
  findings: Finding[];
  metrics: { sourceBytes: number; compiledBytes: number | null; gzipBytes: number | null; imageBytes: number | null; audioBytes: number | null;
    durationTicks: number | null; scenes: number; uniqueObjects: number; events: number; questions: number; interactions: number; bytesPerMinute: number | null };
  promptSuggestions: string[]; promptAddendum: string; systemGaps: string[]; limitations: string[];
}

const sha = (s: string | Uint8Array): string => createHash('sha256').update(s).digest('hex');
const obj = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const read = (root: string, file: string): string => readFileSync(join(root, file), 'utf8');
const REGISTRY_FILES = ['knowledge/capabilities.json', 'knowledge/interaction-capabilities.json'];

/** Registry = the two hand-maintained knowledge files the Caretaker already treats as the single source of truth. */
function loadRegistry(root: string): { version: string; caps: string[]; mandatory: string[]; modes: Map<number, { name: string; status: string }>; deferred: string[] } {
  const caps = JSON.parse(read(root, REGISTRY_FILES[0]!)) as Row;
  const inter = JSON.parse(read(root, REGISTRY_FILES[1]!)) as Row;
  const modes = new Map<number, { name: string; status: string }>();
  for (const m of (inter['modes'] as Row[] | undefined) ?? []) modes.set(Number(m['code']), { name: str(m['mode']), status: str(m['status']) });
  const deferred = ((inter['notAvailable'] as Row[] | undefined) ?? []).filter(n => str(n['status']) !== 'IMPLEMENTED').map(n => `${str(n['capability'])} (${str(n['status'])})`);
  return {
    version: sha(REGISTRY_FILES.map(f => read(root, f)).join('\n')).slice(0, 12),
    caps: (caps['capabilities'] as string[]) ?? [], mandatory: (caps['mandatory'] as string[]) ?? [], modes, deferred,
  };
}

/** Brief keywords that make a registry capability relevant. Hand-written; "unused" is only flagged when the brief asks. */
const CAP_CUES: Record<string, RegExp> = {
  primitive3d: /\b(3d|solid|cube|cuboid|pyramid|cylinder|cone|sphere|rotate)\b/i, graph: /\b(graph|plot|axes|axis|function|curve)\b/i,
  simulations: /\b(simulat|slider|variable|parameter)\b/i, images: /\b(image|photo|picture|diagram asset|svg)\b/i,
  'audio-recorded': /\b(narrat|voice|audio|spoken)\b/i, assessment: /\b(quiz|question|assess|check understanding|mcq)\b/i,
  interaction: /\b(interact|drag|tap|select|click|touch|hotspot)\b/i, morph: /\b(morph|transform|deform|change shape)\b/i, focus: /\b(focus|highlight|emphasi)\b/i,
  math: /\b(formula|equation)\b/i, branches: /\b(branch|remediat|wrong answer)\b/i,
};
const REQ_TYPES: [string, RegExp][] = [['duration', /\b\d+\s*(min|minute|minutes)\b/i], ['interaction', CAP_CUES['interaction']!], ['narration', /\b(narrat|voice|audio)\b/i],
  ['grade', /\b(class|grade)\s*\d+/i], ['asset', /\b(image|asset|photo|svg)\b/i], ['motion', /\b(animat|moving|motion|flow|rotate|pump)/i],
  ['visual', /\b(diagram|draw|cutaway|label|show|visual|colour|color)\b/i], ['concept', /./]];

const STOP = new Set('the a an and or of to in on for with is are be as at by it this that from into use show make lesson students student should must can will'.split(' '));
const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]{4,}/g)?.filter(w => !STOP.has(w)) ?? [];

function sourceText(lesson: SourceLesson): string {
  const parts: string[] = [lesson.metadata.title, lesson.metadata.chapter, ...lesson.metadata.objectives];
  for (const s of lesson.scenes) {
    parts.push(s.title);
    for (const e of s.events) for (const v of Object.values(e)) { if (typeof v === 'string') parts.push(v); else if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') parts.push(x); }
  }
  for (const q of lesson.questions ?? []) parts.push(q.prompt, q.explanation, ...q.options);
  for (const n of lesson.narration ?? []) parts.push(n.text);
  return parts.join(' ');
}

export interface VqaOptions { lesson?: string; source?: string; brief?: string; reference?: string; compare?: string }
interface Analysis { report: VqaReport; lesson: SourceLesson | null }

/** Pure analysis of one lesson source text. */
export function analyzeSource(root: string, sourceRel: string, text: string, briefText: string | null): Analysis {
  const reg = loadRegistry(root);
  const findings: Finding[] = [];
  const limitations = ['Static analysis cannot prove rendering, pedagogical correctness, factual accuracy or runtime reliability.',
    'Scores are rubric-based heuristics, not probabilities or measured learning outcomes.'];
  let n = 0;
  const add = (f: Omit<Finding, 'id' | 'count'> & { count?: number }): void => { findings.push({ ...f, id: `VQA-${String(++n).padStart(3, '0')}`, count: f.count ?? 1 }); };

  // Parse (bounded, strict) and compile with the real pipeline.
  const parsed = parseStrictJson(text);
  const parsedOk = !parsed.diagnostics.some(d => d.severity === 'error') && obj(parsed.value);
  const lesson = parsedOk ? (parsed.value as unknown as SourceLesson) : null;
  const isProposal = lesson !== null && str((parsed.value as Row)['format']).startsWith('vession.external-source.proposal');
  const result = parsedOk ? compile(text) : null;
  const diags = [...(parsed.diagnostics ?? []), ...(result?.diagnostics ?? [])];
  const errors = diags.filter(d => d.severity === 'error');
  const compiled = result?.bytes !== undefined;
  const sceneList = lesson && Array.isArray(lesson.scenes) ? lesson.scenes : [];

  for (const d of errors.slice(0, 20)) add({ severity: 'blocker', scene: null, tick: null, path: d.path, evidence: `${d.code}: ${d.message}`,
    expected: 'Native schemaVersion 1 source that passes the schema and protocol validator', capabilityStatus: 'invalid', layer: 'static', owner: 'authoring/prompt',
    rootCause: 'B', rootCauseStatus: 'confirmed', suggestion: 'Fix the cited validator error first; do not hand-edit around it.' });
  if (errors.length > 20) add({ severity: 'blocker', scene: null, tick: null, path: null, count: errors.length - 20, evidence: `${errors.length - 20} further validator errors`, expected: 'No errors', capabilityStatus: 'invalid', layer: 'static', owner: 'authoring/prompt', rootCause: 'B', rootCauseStatus: 'confirmed', suggestion: null });
  if (isProposal) limitations.push('Proposal-dialect file: native compatibility not evaluated until it is converted to schemaVersion 1.');

  // Per-operation capability mapping.
  const opCounts = new Map<string, number>();
  const unknownOps = new Map<string, string>();
  const modeUse = new Map<number, number>();
  const sceneRows: VqaReport['scenes'] = [];
  const objects = new Set<string>();
  let totalEvents = 0, interactions = 0, redundant = 0, motionScenes = 0, explainScenes = 0, motionOps = 0, focusOps = 0;
  for (const scene of sceneList) {
    if (!obj(scene) || !Array.isArray(scene.events)) continue;
    const ev = scene.events as SourceEvent[];
    const ids = new Set<string>(); const deleted = new Set<string>(); const seenGeom = new Map<string, string>();
    let last = 0, maxGap = 0, sceneInter = 0, motion = false, explain = false;
    const ticks = ev.map(e => (typeof e.tick === 'number' ? e.tick : 0)).sort((a, b) => a - b);
    for (const t of ticks) { maxGap = Math.max(maxGap, t - last); last = t; }
    maxGap = Math.max(maxGap, (scene.durationTicks ?? 0) - last);
    for (const e of ev) {
      totalEvents++;
      opCounts.set(e.op, (opCounts.get(e.op) ?? 0) + 1);
      if (!(e.op in AUTHORING_OPS)) unknownOps.set(e.op, scene.id);
      if (e.op === 'ADD' && typeof e['id'] === 'string') {
        const id = e['id'];
        if (deleted.has(id)) { redundant++; }
        ids.add(id); objects.add(`${scene.id}/${id}`);
        const key = `${e['kind']}:${JSON.stringify(e['geom'])}:${JSON.stringify(e['style'])}`;
        const prior = seenGeom.get(key);
        if (prior !== undefined && prior !== id) redundant++; else seenGeom.set(key, id);
      }
      if (e.op === 'DELETE' && typeof e['id'] === 'string') deleted.add(e['id']);
      if (e.op === 'INTERACT') { interactions++; sceneInter++; const m = Number(e['mode']); modeUse.set(m, (modeUse.get(m) ?? 0) + 1); }
      if (['ANIMATE', 'REVEAL', 'MORPH', 'CAMERA'].includes(e.op)) { motion = true; motionOps++; }
      if (['FOCUS', 'HIGHLIGHT'].includes(e.op)) { motion = true; focusOps++; }
      if (['EXPLAIN', 'SET_TEXT', 'CHECKPOINT'].includes(e.op) || (e.op === 'ADD' && (e['kind'] === 'reflowText' || e['kind'] === 'diagramText'))) explain = true;
    }
    if ((lesson?.narration ?? []).some(c => c.scene === scene.id)) explain = true;
    if (motion) motionScenes++;
    if (explain) explainScenes++;
    sceneRows.push({ id: scene.id, durationTicks: scene.durationTicks, events: ev.length, objects: ids.size, interactions: sceneInter, maxIdleTicks: maxGap, hasExplanation: explain, hasMotion: motion });
    if (maxGap >= 300) add({ severity: 'low', scene: scene.id, tick: null, path: `/scenes/${sceneList.indexOf(scene)}`, evidence: `${(maxGap / 10).toFixed(0)} s with no event`, expected: 'Intentional pauses are fine; confirm narration or a pending interaction covers it', capabilityStatus: 'n/a', layer: 'static', owner: 'human review', rootCause: 'F', rootCauseStatus: 'suspected', suggestion: `In scene "${scene.id}", add a visible state change or narration at least every 20 seconds, or confirm the pause is intentional.` });
  }
  for (const [op, sc] of unknownOps) add({ severity: 'blocker', scene: sc, tick: null, path: null, evidence: `operation "${op}" is not in the authoring op table`, expected: 'Only registered operations', capabilityStatus: 'unsupported', layer: 'static', owner: 'validator/codec', rootCause: 'D', rootCauseStatus: 'confirmed', suggestion: 'Replace with a supported operation; record the gap instead of inventing an opcode.' });

  const unsupportedModes: string[] = [];
  for (const [mode, count] of modeUse) {
    const m = reg.modes.get(mode);
    if (!m || m.status !== 'IMPLEMENTED') {
      unsupportedModes.push(m?.name ?? `mode ${mode}`);
      add({ severity: 'blocker', scene: null, tick: null, path: null, count, evidence: `INTERACT ${m ? `${m.name} is ${m.status}` : `mode ${mode} is not in the registry`}`, expected: 'Only IMPLEMENTED interaction modes', capabilityStatus: m?.status ?? 'unknown', layer: 'static', owner: 'authoring/prompt', rootCause: 'D', rootCauseStatus: 'confirmed', suggestion: 'Author a passive sequence for this idea and record the gap; do not ask the prompt to request this mode.' });
    }
  }

  // OFI review (reuse). Errors are release blockers per the OFI policy; warnings are review items.
  let ofi: ReturnType<typeof reviewInteractions> = [];
  if (lesson && compiled) { try { ofi = reviewInteractions(lesson); } catch { limitations.push('OFI review could not run on this source.'); } }
  for (const line of ofi.slice(0, 30)) add({ severity: line.severity === 'error' ? 'high' : 'low', scene: line.scene, tick: null, path: null, evidence: line.message, expected: 'Object-first interaction policy (docs/caretaker/teaching-and-ofi-policy.md)', capabilityStatus: 'IMPLEMENTED', layer: 'static', owner: line.severity === 'error' ? 'authoring/prompt' : 'human review', rootCause: 'B', rootCauseStatus: 'confirmed', suggestion: line.severity === 'error' ? `Scene "${line.scene}": ${line.message}` : null });
  void formatFindings;
  if (redundant > 0) add({ severity: 'low', scene: null, tick: null, path: null, count: redundant, evidence: `${redundant} object(s) recreated after DELETE or duplicated with identical kind, geometry and style`, expected: 'Reuse objects across a scene; update with PATCH_STYLE/SET_GEOM/ANIMATE', capabilityStatus: 'IMPLEMENTED', layer: 'static', owner: 'authoring/prompt', rootCause: 'B', rootCauseStatus: 'suspected', suggestion: 'Reuse existing objects and update them instead of deleting and re-adding identical shapes.' });

  // Metrics. Absent values are null, never zero.
  const stats = result?.stats;
  const assets = lesson?.assets ?? [];
  const imageBytes = assets.length ? assets.filter(a => a.kind === 1 || /^image\//.test(a.mime)).reduce((s, a) => s + a.sizeBytes, 0) : null;
  const audioBytes = assets.length ? assets.filter(a => /^audio\//.test(a.mime)).reduce((s, a) => s + a.sizeBytes, 0) : null;
  const gz = result?.bytes ? gzipSync(result.bytes).length : null;
  const dur = stats && stats.durationTicks > 0 ? stats.durationTicks : null;
  const bytesPerMinute = compiled && gz !== null && dur ? Math.round(gz / (dur / 600)) : null;
  const metrics: VqaReport['metrics'] = { sourceBytes: new TextEncoder().encode(text).length, compiledBytes: result?.bytes?.length ?? null, gzipBytes: gz, imageBytes, audioBytes,
    durationTicks: dur, scenes: sceneList.length, uniqueObjects: objects.size, events: totalEvents, questions: lesson?.questions?.length ?? 0, interactions, bytesPerMinute };

  // Brief requirements (structure only; semantic matching needs a reviewer).
  const requirementMatches: VqaReport['requirementMatches'] = [];
  const briefWords = new Set<string>();
  if (briefText !== null && lesson) {
    const hay = new Set(words(sourceText(lesson)));
    const lines = briefText.split(/\r?\n|(?<=[.!?])\s+/).map(l => l.replace(/^[\s>*#\-\d.)]+/, '').trim()).filter(l => l.length >= 12).slice(0, 40);
    lines.forEach((line, i) => {
      const type = REQ_TYPES.find(([, re]) => re.test(line))?.[0] ?? 'concept';
      const w = [...new Set(words(line))]; w.forEach(x => briefWords.add(x));
      const hit = w.filter(x => hay.has(x));
      let match: 'partial' | 'unknown' | 'fulfilled' | 'missing' = hit.length >= Math.max(2, Math.ceil(w.length / 2)) ? 'partial' : 'unknown';
      let basis = `keyword overlap ${hit.length}/${w.length}${hit.length ? ` (${hit.slice(0, 5).join(', ')})` : ''}; semantic review required`;
      const mins = /(\d+)\s*(?:min|minute)/i.exec(line);
      if (type === 'duration' && mins && dur) {
        const want = Number(mins[1]) * 600; const ok = Math.abs(dur - want) <= want * 0.2;
        match = ok ? 'fulfilled' : 'missing'; basis = `authored ${(dur / 600).toFixed(1)} min vs requested ${mins[1]} min (±20%)`;
      }
      if (type === 'interaction') { match = interactions > 0 ? 'partial' : 'missing'; basis = `${interactions} INTERACT event(s) in source; behaviour unobserved`; }
      requirementMatches.push({ id: `REQ-${i + 1}`, type, text: line.slice(0, 200), match, basis });
    });
  }

  // Capability usage table against the registry and (when supplied) the brief.
  const used = new Set(stats?.capabilities ?? []);
  const capabilityUsage: VqaReport['capabilityUsage'] = reg.caps.map(c => {
    if (used.has(c)) return { capability: c, status: unsupportedModes.length && c === 'interaction' ? 'used but unsupported' as const : 'used and supported' as const };
    if (briefText !== null && CAP_CUES[c]?.test(briefText)) return { capability: c, status: 'unused (requested by brief)' as const };
    return { capability: c, status: briefText === null ? 'unused (relevance unknown)' as const : 'not applicable' as const };
  });
  for (const u of capabilityUsage.filter(x => x.status === 'unused (requested by brief)')) {
    add({ severity: 'medium', scene: null, tick: null, path: null, evidence: `brief mentions "${u.capability}" topics but the lesson does not use the capability`, expected: 'Relevant, available capability used where it serves a learning goal', capabilityStatus: 'IMPLEMENTED (registry)', layer: 'static', owner: 'authoring/prompt', rootCause: 'B', rootCauseStatus: 'suspected', suggestion: `Use the "${u.capability}" capability where the brief calls for it, tied to the stated objective.` });
  }

  // ---- Scoring ----
  const crit = (id: string, weight: number, grade: Grade, evidenceKind: string, rationale: string, suggestion: string | null = null, paths: string[] = []): Criterion =>
    ({ id, weight, grade, evidenceKind, paths, rationale, reviewer: 'deterministic', suggestion });
  const noCompile = !compiled;
  const warn = diags.filter(d => d.severity === 'warning').length;
  const ofiErr = ofi.filter(o => o.severity === 'error').length;
  const versionOk = lesson?.schemaVersion === 1;
  const unknownCaps = (stats?.capabilities ?? []).filter(c => !reg.caps.includes(c));
  const C: Criterion[] = [
    crit('schema-validity', 30, !parsedOk || isProposal ? (isProposal ? 'UNKNOWN' : 0) : errors.length ? 0 : versionOk ? 5 : 1, 'compiler (schema + protocol validator + round-trip)',
      isProposal ? 'proposal dialect, not evaluated' : errors.length ? `${errors.length} validator error(s)` : 'passes schema, validator and encode/decode round-trip'),
    crit('operation-mapping', 35, noCompile ? 'UNKNOWN' : unknownOps.size || unsupportedModes.length ? 0 : 4, 'registry + authoring op table',
      noCompile ? 'cannot map ops until source compiles' : unknownOps.size || unsupportedModes.length ? `unsupported: ${[...unknownOps.keys(), ...unsupportedModes].join(', ')}` : `${opCounts.size} distinct ops all registered (not rendered, so capped at 4)`),
    crit('references-timing-lifecycle', 25, noCompile ? 'UNKNOWN' : ofiErr ? 1 : warn || ofi.length ? 3 : 5, 'validator diagnostics + OFI review', noCompile ? 'source does not compile' : `${warn} validator warning(s), ${ofiErr} OFI error(s), ${ofi.length - ofiErr} OFI warning(s)`),
    crit('prerequisites-fallback', 10, noCompile ? 'UNKNOWN' : unknownCaps.length ? 0 : assets.length ? 'UNKNOWN' : 5, 'registry capability list',
      unknownCaps.length ? `capabilities not in registry: ${unknownCaps.join(', ')}` : assets.length ? 'asset files not available to the analyzer' : `required capabilities ${[...used].join(', ') || 'none'} are registered`),
  ];

  const sc = sceneList.length || 1;
  const qs = lesson?.questions ?? [];
  const qOk = qs.length > 0 && qs.every(q => q.explanation.trim() !== '' && q.options.length >= 2);
  const mentions = (re: RegExp): boolean => briefText !== null && re.test(briefText);
  const conceptRows = requirementMatches.filter(r => r.type === 'concept' || r.type === 'visual' || r.type === 'motion');
  const covered = conceptRows.filter(r => r.match === 'partial' || r.match === 'fulfilled').length;
  const E: Criterion[] = [
    crit('concept-coverage', 35, briefText === null || !conceptRows.length ? 'UNKNOWN' : covered === conceptRows.length ? 3 : covered / conceptRows.length >= 0.5 ? 2 : 1, 'brief keyword overlap (unverified)',
      briefText === null ? 'no brief supplied; accuracy and coverage cannot be judged' : `${covered}/${conceptRows.length} brief requirements have keyword evidence; capped at 3 because keywords do not prove accuracy`,null),
    crit('progressive-explanation', 25, noCompile ? 'UNKNOWN' : explainScenes === sc ? 3 : explainScenes / sc >= 0.5 ? 2 : 1, 'structural signal: scenes with explanatory text/narration',
      `${explainScenes}/${sceneList.length} scenes carry explanatory text or narration; ordering and reasoning quality unreviewed (capped at 3)`),
    crit('examples-misconceptions', 20, 'UNKNOWN', 'needs semantic review', 'worked examples and contrast cannot be judged from structure'),
    crit('understanding-checks', 20, noCompile ? 'UNKNOWN' : qs.length ? (qOk ? 3 : 2) : briefText === null ? 'UNKNOWN' : mentions(CAP_CUES['assessment']!) ? 1 : 'N/A', 'questions in source',
      qs.length ? `${qs.length} question(s)${qOk ? ' each with an explanation' : ', some lack explanations'}; answer correctness unverified` : briefText === null ? 'no questions; whether they were wanted is unknown without a brief' : mentions(CAP_CUES['assessment']!) ? 'brief asks for checks but the lesson has none' : 'brief does not request assessment',
      qs.length ? null : mentions(CAP_CUES['assessment']!) ? 'Add 2-4 aligned questions with correct-answer explanations.' : null),
  ];

  const hasReqInteraction = requirementMatches.some(r => r.type === 'interaction');
  const I: Criterion[] = [
    crit('visual-fidelity', 30, 'UNKNOWN', 'needs rendered capture and asset review', 'fidelity of shapes/assets to the subject cannot be judged statically'),
    crit('progression-motion-focus', 25, noCompile ? 'UNKNOWN' : motionScenes === 0 ? 'UNKNOWN' : motionScenes / sc >= 0.5 ? (focusOps > 0 ? 4 : 3) : 2, 'source motion/focus operations',
      motionScenes === 0 ? 'no motion or focus operations; need not be a defect for a static subject (relevance unknown)' : `${motionOps} motion and ${focusOps} focus/highlight op(s) in ${motionScenes}/${sceneList.length} scenes; smoothness and purpose unobserved`,
      null),
    crit('object-first-interaction', 30, noCompile ? 'UNKNOWN' : interactions ? (ofiErr ? 1 : 3) : briefText === null ? 'UNKNOWN' : hasReqInteraction ? 0 : 'N/A', 'INTERACT events + OFI review',
      interactions ? `${interactions} interaction(s), ${ofiErr} OFI error(s); pointer behaviour unobserved (capped at 3)` : briefText === null ? 'no interactions; need unknown without a brief' : hasReqInteraction ? 'brief requests interaction but the lesson has none' : 'brief does not request interaction',
      hasReqInteraction && !interactions ? 'Make the real teaching objects tappable or draggable using an IMPLEMENTED INTERACT mode, with a non-blocking skip path.' : null),
    crit('layout-labels-accessibility', 15, 'UNKNOWN', 'needs rendered review', 'label overlap and device layout need the real player'),
  ];

  const T: Criterion[] = [
    crit('payload-compactness', 30, 'N/A', 'plain fact', `not scored; shown as a plain number: .ves file size ${result?.bytes ? result.bytes.length + ' B' : 'unknown'}`),
    crit('reuse-redundancy', 25, noCompile ? 'UNKNOWN' : totalEvents && redundant / totalEvents > 0.1 ? 2 : redundant ? 4 : 5, 'source redundancy scan', `${redundant} redundant object(s) among ${totalEvents} events`),
    crit('timing-coherence', 30, noCompile ? 'UNKNOWN' : warn || sceneRows.some(r => r.maxIdleTicks >= 300) ? 3 : 4, 'validator timeline checks (no playback)', `${warn} timeline warning(s); long idle gaps: ${sceneRows.filter(r => r.maxIdleTicks >= 300).length}; playback not observed (capped at 4)`),
    crit('asset-limits', 15, assets.length ? 'UNKNOWN' : 'N/A', 'asset manifest', assets.length ? `${assets.length} asset(s), ${(imageBytes ?? 0) + (audioBytes ?? 0)} declared bytes; files not inspected` : 'lesson declares no assets'),
  ];

  const dim = (criteria: Criterion[]): DimensionScore => {
    const applicable = criteria.filter(c => c.grade !== 'N/A');
    const scored = applicable.filter((c): c is Criterion & { grade: number } => typeof c.grade === 'number');
    const total = applicable.reduce((s, c) => s + c.weight, 0);
    const got = scored.reduce((s, c) => s + c.weight, 0);
    const coverage = total ? got / total : 0;
    return { score: got ? Math.round((100 * scored.reduce((s, c) => s + c.weight * c.grade / 5, 0) / got) * 100) / 100 : null, coverage: Math.round(coverage * 100) / 100, provisional: coverage < 0.7, criteria };
  };
  const scores = { compatibility: dim(C), education: dim(E), immersion: dim(I), efficiency: dim(T) };
  const dims = Object.keys(VQA_WEIGHTS) as Dim[];
  const overall = dims.some(d => scores[d].score === null) ? null : Math.round(dims.reduce((s, d) => s + VQA_WEIGHTS[d] * (scores[d].score as number), 0) * 100) / 100;
  const layers: VqaReport['reviewLayers'] = { static: 'completed', compiled: compiled ? 'completed' : 'not-run', rendered: 'not-run', human: 'not-run' };
  const provisional = overall === null || dims.some(d => scores[d].provisional) || layers.rendered === 'not-run' || layers.human === 'not-run';
  const blocked = errors.length > 0 || unknownOps.size > 0 || unsupportedModes.length > 0 || ofiErr > 0;
  const gate: VqaReport['gate'] = blocked ? 'BLOCKED' : layers.rendered === 'completed' && layers.human === 'completed' && !provisional ? 'READY FOR HUMAN APPROVAL' : 'NEEDS REVIEW';

  // Prompt feedback: ordered by severity, copyable, tied to findings and registry status.
  const order = { blocker: 0, high: 1, medium: 2, low: 3, info: 4 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const promptSuggestions = [...new Set([...findings.map(f => f.suggestion), ...[...C, ...E, ...I, ...T].map(c => c.suggestion)].filter((s): s is string => !!s))].slice(0, 12);
  const systemGaps = [...unsupportedModes.map(m => `INTERACT ${m} is not IMPLEMENTED in the registry`), ...[...unknownOps.keys()].map(o => `operation ${o} is not in the authoring op table`)];
  if (briefText !== null && reg.deferred.length) {
    const cues: [RegExp, RegExp][] = [[/resize/i, /(resiz|scale it)/i], [/rotate/i, /rotat(e|ing) (the )?(2d|shape|figure|diagram)/i], [/pinch/i, /(pinch|pan)/i],
      [/freehand/i, /(freehand|handwrit|draw (their|an) answer)/i], [/equation/i, /drag(ging)? (the )?terms?/i], [/experiment/i, /(virtual )?experiment/i]];
    const asked = reg.deferred.filter(d => cues.some(([name, cue]) => name.test(d) && cue.test(briefText)));
    systemGaps.push(...asked.map(a => `brief may need "${a}", which the registry does not mark IMPLEMENTED: author a passive alternative and record the gap`));
  }
  const addendum = promptSuggestions.length ? promptSuggestions.map(s => `- ${s}`).join('\n') : '(no authoring changes suggested by deterministic checks)';
  if (briefText === null) limitations.push('No brief supplied: concept coverage, brief fulfilment and relevance of unused capabilities are unevaluated.');
  limitations.push('Rendered and human review layers were not run; gate cannot reach READY FOR HUMAN APPROVAL.');

  // Strengths, concrete improvement plan and how to raise coverage, all tied to evidence above.
  const titleOf = (id: string): string => sceneList.find(x => x.id === id)?.title ?? id;
  const list = (ids: string[]): string => { const t = ids.map(i => `"${titleOf(i)}"`); return t.length > 6 ? `${t.slice(0, 6).join(', ')} and ${t.length - 6} more` : t.join(', '); };
  const noExp = sceneRows.filter(r => !r.hasExplanation).map(r => r.id);
  const noMotion = sceneRows.filter(r => !r.hasMotion).map(r => r.id);
  const noInter = sceneRows.filter(r => r.interactions === 0).map(r => r.id);
  const idleRows = sceneRows.filter(r => r.maxIdleTicks >= 300);
  const plan: VqaReport['improvementPlan'] = [];
  const strengths: string[] = [];
  const coverageHelp: string[] = [];
  const area: Record<string, Dim> = {};
  for (const [d, rows] of [['compatibility', C], ['education', E], ['immersion', I], ['efficiency', T]] as [Dim, Criterion[]][]) for (const c of rows) area[c.id] = d;
  const PLAIN: Record<string, string> = {
    'schema-validity': 'Lesson file is valid', 'operation-mapping': 'Uses only supported features', 'references-timing-lifecycle': 'Objects and timing are consistent',
    'prerequisites-fallback': 'Required features are available', 'concept-coverage': 'Covers the requested topics', 'progressive-explanation': 'Explains step by step',
    'examples-misconceptions': 'Examples and common mistakes', 'understanding-checks': 'Quiz questions', 'visual-fidelity': 'Drawing matches the subject',
    'progression-motion-focus': 'Motion and focus', 'object-first-interaction': 'Touch and interact', 'layout-labels-accessibility': 'Layout and labels',
    'payload-compactness': 'File size', 'reuse-redundancy': 'No repeated shapes', 'timing-coherence': 'Pacing', 'asset-limits': 'Images and audio',
  };
  const HINT: Record<string, string> = {
    'schema-validity': 'The file has errors that stop it compiling. Fix each error listed under Findings first.',
    'operation-mapping': 'Some features used are not supported by this version of Vession. Replace them with supported ones, or use a simple still picture and note the gap.',
    'references-timing-lifecycle': 'Some interactive items break the authoring rules (for example an object is tapped before it is on screen, or a prompt, success or retry message is missing). See Findings for each one.',
    'prerequisites-fallback': 'A feature or file the lesson relies on may be missing. See Findings.',
    'concept-coverage': 'Some topics in the brief are not clearly named in the lesson. Put each requested topic in a label, an on-screen sentence or a narration line, then have a person confirm it is taught correctly.',
    'progressive-explanation': noExp.length ? `These scenes have no sentence or narration explaining what is on screen: ${list(noExp)}. Add one or two plain sentences to each.` : 'Every scene has some text, but we cannot tell if the lesson builds in a good order. Read the scenes in sequence and check each idea leans on the one before it.',
    'understanding-checks': 'There are too few or incomplete quiz questions. Add 2 to 4 questions on the main objectives, each with a short explanation of the right answer.',
    'progression-motion-focus': noMotion.length ? `These scenes show everything at once with no reveal or movement: ${list(noMotion)}. Where it helps, reveal parts one at a time and highlight the part being explained.` : "Every scene has some motion. Watch it play to check it points the learner's eye at the right thing at the right time.",
    'object-first-interaction': interactions === 0 ? 'There is nothing to tap or drag. Let the learner tap or drag the real object being taught (for example tap a part to reveal its name), and always keep a skip option.' : `Check in the real player that tapping and dragging work as intended${noInter.length ? `. Scenes with nothing to touch: ${list(noInter)}` : ''}. Add more only where it helps learning, and keep a way to skip.`,
    'reuse-redundancy': 'Some identical shapes are drawn more than once, or deleted and redrawn. Reuse the existing shape and change its colour, position or size instead.',
    'timing-coherence': idleRows.length ? `Long stretches with nothing changing on screen: ${idleRows.map(r => `"${titleOf(r.id)}" (${Math.round(r.maxIdleTicks / 10)} s)`).join(', ')}. Add a small change or a narration line, or confirm the pause is deliberate.` : 'No long gaps found. Watch it play to judge the pacing.',
  };
  const NEED: Record<string, string> = {
    'concept-coverage': 'Supply the original brief with --brief so requested concepts can be matched, and have a person review accuracy.',
    'examples-misconceptions': 'Have a reviewer check for a worked example and a named common misconception, or add a contrasting example scene.',
    'visual-fidelity': 'Run Review (real screenshots) and have a person compare the drawing with the subject.',
    'layout-labels-accessibility': 'Run Review (five screen sizes) and check labels for overlap and readability.',
    'understanding-checks': 'Supply a brief so we know whether questions were wanted.',
    'object-first-interaction': 'Supply a brief so we know whether interaction was wanted.',
    'progression-motion-focus': 'Supply a brief so we know whether motion was wanted, then watch the lesson play.',
    'prerequisites-fallback': 'Provide the asset files so they can be checked.',
    'asset-limits': 'Provide the asset files so sizes can be measured.',
  };
  for (const c of [...C, ...E, ...I, ...T]) {
    if (typeof c.grade === 'number' && c.grade >= 4) strengths.push(`${PLAIN[c.id] ?? c.id}: ${c.rationale}`);
    else if (typeof c.grade === 'number' && HINT[c.id]) plan.push({ priority: c.grade <= 1 ? 'P1' : c.grade <= 2 ? 'P2' : 'P3', area: area[c.id]!, action: `${PLAIN[c.id] ?? c.id} (${c.grade} out of 5). ${HINT[c.id]}` });
    else if (c.grade === 'UNKNOWN' && NEED[c.id]) coverageHelp.push(`${PLAIN[c.id] ?? c.id}: ${NEED[c.id]}`);
  }
  if (briefText !== null) for (const q of requirementMatches.filter(x => x.match === 'unknown' || x.match === 'missing').slice(0, 5)) plan.push({ priority: 'P2', area: 'education', action: `Brief requirement ${q.id} (${q.type}) has no clear evidence in the source: "${q.text.slice(0, 120)}". ${q.basis}.` });
  plan.sort((a, b) => a.priority.localeCompare(b.priority));
  return { lesson, report: {
    strengths, improvementPlan: plan, coverageHelp,
    format: 'vession.quality-report', version: 1, rubricVersion: VQA_RUBRIC, weights: VQA_WEIGHTS, analyzedAt: new Date().toISOString(),
    lesson: { id: lesson?.metadata?.lessonId ?? null, source: sourceRel, sourceHash: sha(text), schemaVersion: versionOk ? 1 : null, briefHash: briefText === null ? null : sha(briefText) },
    registry: { version: reg.version, sources: REGISTRY_FILES, note: 'Hand-maintained knowledge files; static support is not proof of end-to-end playback.' },
    reviewLayers: layers, scores, overall, provisional, gate, capabilityUsage, requirementMatches, scenes: sceneRows, findings, metrics,
    promptSuggestions, promptAddendum: addendum, systemGaps, limitations,
  } };
}

const bar = (p: number): string => '█'.repeat(Math.round(p / 10)) + '░'.repeat(10 - Math.round(p / 10));
const band = (p: number): string => (p >= 90 ? 'Excellent' : p >= 80 ? 'Strong' : p >= 65 ? 'Needs improvements' : 'Substantial revisions');
const pct = (n: number, d: number): string => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');
/** Plain-language summary: percentages a non-specialist can read at a glance. */
export function glance(r: VqaReport): string[] {
  const names: Record<Dim, string> = { compatibility: 'Works with Vession', education: 'Teaching depth', immersion: 'Immersive experience', efficiency: 'Lightweight and efficient' };
  const out: string[] = ['## At a glance', '', '| Area | Score | | Rating | How much we could check |', '|---|---:|---|---|---:|'];
  for (const d of Object.keys(names) as Dim[]) {
    const x = r.scores[d];
    out.push(`| ${names[d]} | ${x.score === null ? 'n/a' : Math.round(x.score) + '%'} | ${x.score === null ? '' : bar(x.score)} | ${x.score === null ? 'Not evaluated' : band(x.score) + (x.provisional ? ' (provisional)' : '')} | ${Math.round(x.coverage * 100)}% |`);
  }
  out.push(`| **Overall** | **${r.overall === null ? 'n/a' : Math.round(r.overall) + '%'}** | ${r.overall === null ? '' : bar(r.overall)} | ${r.overall === null ? 'Not evaluated' : band(r.overall)}${r.provisional ? ' (provisional)' : ''} | |`, '');
  const all = Object.values(r.scores).flatMap(x => x.criteria);
  const scored = all.filter(c => typeof c.grade === 'number'), unknown = all.filter(c => c.grade === 'UNKNOWN'), strong = scored.filter(c => (c.grade as number) >= 4);
  const m = r.metrics, withExp = r.scenes.filter(s => s.hasExplanation).length, withInt = r.scenes.filter(s => s.interactions > 0).length;
  const mins = m.durationTicks ? m.durationTicks / 600 : null;
  const blockers = r.findings.filter(f => f.severity === 'blocker').length + r.systemGaps.length;
  out.push('**Key numbers**', '',
    `- Release blockers: **${blockers}**${blockers ? ' (must fix first)' : ' (none found)'}`,
    `- Checks we could grade: **${pct(scored.length, all.filter(c => c.grade !== 'N/A').length)}** (${scored.length} graded, ${unknown.length} need a render or human review, not counted as failures)`,
    `- Criteria rated strong (4-5 of 5): **${strong.length} of ${scored.length}**`,
    `- Scenes with explanation text or narration: **${pct(withExp, r.scenes.length)}** (${withExp}/${r.scenes.length})`,
    `- Scenes with something to touch: **${pct(withInt, r.scenes.length)}** (${withInt}/${r.scenes.length}); ${m.interactions} interaction(s) in total`,
    `- .ves file size: **${m.compiledBytes === null ? 'unknown' : (m.compiledBytes / 1024).toFixed(1) + ' KB'}**`,
    `- Problems found: **${r.findings.length + r.systemGaps.length}** | Quiz questions: **${m.questions}**`,
    `- Length: ${mins === null ? 'unknown' : mins.toFixed(1) + ' min'}, ${m.scenes} scenes, ${m.questions} question(s)`, '',
    '_Percentages are rubric heuristics, not measured learning results. "Provisional" means fewer than 70% of the weight could be checked without rendering or a human reviewer._', '');
  return out;
}
const fmt = (v: number | null, d = ''): string => (v === null ? 'Not evaluated' : `${v}${d}`);
export function renderVqaMarkdown(r: VqaReport, brief: string | null, cmp: string[] = []): string {
  const dn: Record<Dim, string> = { compatibility: 'Capability compatibility (25%)', education: 'Educational richness (30%)', immersion: 'Immersive experience (30%)', efficiency: 'Technical efficiency (15%)' };
  const dims = Object.keys(dn) as Dim[];
  const L: string[] = [`# VQA report: ${r.lesson.id ?? r.lesson.source}`, '',
    `Gate: **${r.gate}**${r.provisional ? ' (provisional)' : ''} | Overall: **${fmt(r.overall)}** | Rubric ${r.rubricVersion} | Registry ${r.registry.version}`, '',
    `Source \`${r.lesson.source}\` sha256 \`${r.lesson.sourceHash.slice(0, 16)}\`; brief ${r.lesson.briefHash ? `sha256 \`${r.lesson.briefHash.slice(0, 16)}\`` : 'not supplied'}.`,
    `Layers: ${(Object.entries(r.reviewLayers)).map(([k, v]) => `${k}=${v}`).join(', ')}`, '',
    ...glance(r), '## Detailed scores', '', '| Dimension | Score | Coverage | Note |', '|---|---:|---:|---|',
    ...dims.map(d => `| ${dn[d]} | ${fmt(r.scores[d].score)} | ${Math.round(r.scores[d].coverage * 100)}% | ${r.scores[d].score === null ? 'no evidence' : r.scores[d].provisional ? 'provisional (coverage < 70%)' : 'evidenced'} |`), '',
    'Scores are rubric-based heuristics, not measured learning outcomes. Unknown criteria are excluded from the score and lower coverage; they are never counted as zero.', ''];
  if (r.systemGaps.length) L.push('## System blockers and gaps (prompt changes alone are not enough)', '', ...r.systemGaps.map(g => `- ${g}`), '');
  const top = r.promptSuggestions.concat(r.improvementPlan.map(p => p.action));
  L.push('## Top actions', '', ...(top.slice(0, 3).map((s, i) => `${i + 1}. ${s}`).concat(top.length ? [] : ['None from deterministic checks.'])), '');
  L.push('## What is working', '', ...(r.strengths.length ? r.strengths.map(x => `- ${x}`) : ['- No criterion reached 4/5 on static evidence.']), '', '## Improvement plan', '', ...(r.improvementPlan.length ? r.improvementPlan.map(p => `- **${p.priority}** (${p.area}) ${p.action}`) : ['- No criterion graded below 4/5 on the evidence available.']), '', '## How to get a more complete score', '', ...(r.coverageHelp.length ? r.coverageHelp.map(x => `- ${x}`) : ['- Every applicable criterion was graded.']), '');
  L.push('## Criteria', '', '| Dimension | Criterion | Wt | Grade | Evidence | Rationale |', '|---|---|---:|---|---|---|',
    ...dims.flatMap(d => r.scores[d].criteria.map(c => `| ${d} | ${c.id} | ${c.weight} | ${c.grade} | ${c.evidenceKind} | ${c.rationale.replace(/\|/g, '/')} |`)), '');
  L.push('## Capability usage', '', '| Capability | Status |', '|---|---|', ...r.capabilityUsage.map(c => `| ${c.capability} | ${c.status} |`), '');
  L.push('## Scenes', '', '| Scene | Ticks | Events | Objects | Interactions | Max idle (ticks) | Explanation | Motion |', '|---|---:|---:|---:|---:|---:|---|---|',
    ...r.scenes.map(s => `| ${s.id} | ${s.durationTicks} | ${s.events} | ${s.objects} | ${s.interactions} | ${s.maxIdleTicks} | ${s.hasExplanation ? 'yes' : 'no'} | ${s.hasMotion ? 'yes' : 'no'} |`), '');
  L.push('## Findings (source observations)', '', ...(r.findings.length ? r.findings.map(f => `- **${f.id} ${f.severity}** ${f.scene ? `[scene ${f.scene}] ` : ''}${f.path ? `\`${f.path}\` ` : ''}${f.count > 1 ? `x${f.count} ` : ''}${f.evidence}. Root cause ${f.rootCause} (${f.rootCauseStatus}); layer ${f.layer}; owner ${f.owner}; capability ${f.capabilityStatus}.`) : ['None.']), '');
  if (r.requirementMatches.length) L.push('## Brief requirements', '', '| ID | Type | Match | Basis | Requirement |', '|---|---|---|---|---|', ...r.requirementMatches.map(q => `| ${q.id} | ${q.type} | ${q.match} | ${q.basis.replace(/\|/g, '/')} | ${q.text.replace(/\|/g, '/')} |`), '');
  const m = r.metrics;
  L.push('## Measured facts', '', `Source ${m.sourceBytes} B; compiled ${m.compiledBytes ?? 'unknown'} B; gzip ${m.gzipBytes ?? 'unknown'} B; image ${m.imageBytes ?? 'unknown'} B; audio ${m.audioBytes ?? 'unknown'} B; ${m.scenes} scenes, ${m.uniqueObjects} objects, ${m.events} events, ${m.questions} questions, ${m.interactions} interactions; ${m.bytesPerMinute === null ? 'bytes/min unknown' : `${m.bytesPerMinute} gzip B/min`}.`, '');
  L.push('## Original brief', '', brief === null ? '_Not supplied._' : '```text\n' + brief.slice(0, 4000) + '\n```', '', '## Proposed prompt addendum (never applied automatically)', '', '```text', r.promptAddendum, '```', '');
  if (cmp.length) L.push('## Comparison', '', ...cmp, '');
  L.push('## Limitations', '', ...r.limitations.map(x => `- ${x}`), '');
  return L.join('\n');
}

/** Side-by-side deltas against a previous or reference report, labelled non-equivalent when rubric or registry differ. */
export function compareReports(now: VqaReport, before: VqaReport): string[] {
  const out: string[] = [];
  const same = now.rubricVersion === before.rubricVersion && now.registry.version === before.registry.version;
  const scopeOk = now.reviewLayers.compiled === before.reviewLayers.compiled && now.lesson.briefHash === before.lesson.briefHash;
  out.push(same && scopeOk ? 'Equivalent comparison (same rubric, registry, layers and brief).' : `**Non-equivalent comparison**: rubric ${before.rubricVersion} vs ${now.rubricVersion}, registry ${before.registry.version} vs ${now.registry.version}, brief hash ${before.lesson.briefHash === now.lesson.briefHash ? 'same' : 'differs'}.`, '',
    `Previous: \`${before.lesson.source}\` (${before.lesson.sourceHash.slice(0, 12)}) | Current: \`${now.lesson.source}\` (${now.lesson.sourceHash.slice(0, 12)}). Do not rank unrelated subjects by these numbers.`, '',
    '| Dimension | Before | After | Coverage before / after |', '|---|---:|---:|---|');
  for (const d of Object.keys(VQA_WEIGHTS) as Dim[]) out.push(`| ${d} | ${fmt(before.scores[d].score)} | ${fmt(now.scores[d].score)} | ${Math.round(before.scores[d].coverage * 100)}% / ${Math.round(now.scores[d].coverage * 100)}% |`);
  out.push(`| overall | ${fmt(before.overall)} | ${fmt(now.overall)} | |`, '', `Gate: ${before.gate} -> ${now.gate}.`);
  const key = (f: Finding): string => `${f.evidence}|${f.scene}|${f.path}`;
  const b = new Set(before.findings.filter(f => f.severity === 'blocker').map(key)); const a = new Set(now.findings.filter(f => f.severity === 'blocker').map(key));
  out.push(`Blockers: ${[...a].filter(k => !b.has(k)).length} new, ${[...b].filter(k => !a.has(k)).length} resolved.`);
  const sizeDelta = (x: number | null, y: number | null): string => (x === null || y === null ? 'unknown' : `${y - x >= 0 ? '+' : ''}${y - x} B`);
  out.push(`Measured size delta: compiled ${sizeDelta(before.metrics.compiledBytes, now.metrics.compiledBytes)}, gzip ${sizeDelta(before.metrics.gzipBytes, now.metrics.gzipBytes)}.`);
  const fulfilled = (r: VqaReport): number => r.requirementMatches.filter(q => q.match === 'partial' || q.match === 'fulfilled').length;
  if (before.requirementMatches.length || now.requirementMatches.length) out.push(`Requirements with evidence: ${fulfilled(before)}/${before.requirementMatches.length} -> ${fulfilled(now)}/${now.requirementMatches.length}.`);
  return out;
}

function findSource(root: string, o: VqaOptions): string {
  const hit = o.source ?? ['local/lessons', 'lessons/examples', 'lessons/reference'].map(d => `${d}/${o.lesson}.json`).find(f => insideFile(root, f));
  if (!hit) throw new Error('Lesson source not found; use --lesson ID or --source FILE');
  return hit;
}
function readInput(root: string, file: string): string {
  const real = insideFile(root, file);
  const text = real ? readSmallUtf8(real) : undefined;
  if (text === undefined) throw new Error(`Missing, unsafe or oversized input: ${file}`);
  return text;
}
const rel = (root: string, file: string): string => (insideFile(root, file) ? relative(root, insideFile(root, file)!).split(sep).join('/') : file);

const pc = (v: number | null): string => (v === null ? 'n/a' : `${Math.round(v)}%`);
/** `caretaker analyze`: writes reports/<runId>/vqa-report.{json,md}; never touches lesson sources. */
export function runAnalyze(root: string, o: VqaOptions): { report: RunReport; dir: string } {
  const run = baseReport(root, 'analyze', o.lesson ?? null, ['caretaker analyze']);
  const dir = createRunDir(root, run);
  try {
    if (!o.lesson && !o.source) throw new Error('Use --lesson ID or --source FILE');
    const sourcePath = findSource(root, o);
    const brief = o.brief ? readInput(root, o.brief) : null;
    const { report } = analyzeSource(root, rel(root, sourcePath), readInput(root, sourcePath), brief);
    run.lessonId = report.lesson.id;
    let cmp: string[] = [];
    if (o.reference) {
      const refPath = ['local/lessons', 'lessons/examples', 'lessons/reference'].map(d => `${d}/${o.reference}.json`).find(f => insideFile(root, f)) ?? o.reference;
      cmp = compareReports(report, analyzeSource(root, rel(root, refPath), readInput(root, refPath), brief).report);
    }
    if (o.compare) {
      const before = JSON.parse(readInput(root, o.compare)) as VqaReport;
      if (before.format !== 'vession.quality-report') throw new Error('--compare needs a previous vqa-report.json');
      cmp = [...cmp, ...compareReports(report, before)];
    }
    writeFileSync(join(dir, 'vqa-report.json'), JSON.stringify(report, null, 2) + '\n');
    writeFileSync(join(dir, 'vqa-report.md'), renderVqaMarkdown(report, brief, cmp));
    run.artifacts.push('vqa-report.json', 'vqa-report.md');
    const s = report.scores;
    run.checks.push({ name: 'VQA analysis', status: 'PASS', detail: `Works ${pc(s.compatibility.score)} | Teaching ${pc(s.education.score)} (checked ${Math.round(s.education.coverage * 100)}%) | Immersive ${pc(s.immersion.score)} (checked ${Math.round(s.immersion.coverage * 100)}%) | Efficient ${pc(s.efficiency.score)} | Overall ${pc(report.overall)}${report.provisional ? ' provisional' : ''} | gate ${report.gate}` });
    run.checks.push({ name: 'Release gate', status: report.gate === 'BLOCKED' ? 'FAIL' : 'NOT RUN', detail: report.gate === 'BLOCKED' ? `${report.findings.filter(f => f.severity === 'blocker').length + report.systemGaps.length} blocker(s); see vqa-report.md` : 'rendered and human review layers not run; no approval implied' });
    run.checks.push({ name: 'Rendered and human review', status: 'NOT RUN', detail: 'VQA is static/compiled only' });
    run.openIssues.push(...report.limitations);
    run.decision = report.gate === 'BLOCKED' ? 'BLOCKED' : 'OK';
  } catch (e) {
    run.checks.push({ name: 'VQA analysis', status: 'FAIL', detail: e instanceof Error ? e.message : 'analysis failed' });
  }
  writeReport(dir, run);
  return { report: run, dir };
}
