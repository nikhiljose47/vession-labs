import { createHash } from 'node:crypto';
import { parseStrictJson } from '@vession/authoring';
import type { Category } from './feedback-store.js';

export const QUALITY_VERSION = 'quality-v0.10-1';
export const QUALITY_DIMENSIONS = ['accuracy', 'teaching', 'visual', 'narration', 'synchronization', 'interaction',
  'academic', 'continuity', 'coverage', 'efficiency'] as const;
export type QualityDimension = typeof QUALITY_DIMENSIONS[number];
export const PROFILES = ['below-class-6', 'class-6-8', 'class-9-10', 'class-11-12', 'undergraduate', 'competitive', 'revision', 'custom'] as const;
export const CATEGORIES: Record<QualityDimension, Category> = {
  accuracy: 'correctness', teaching: 'pedagogy', visual: 'visual-layout', narration: 'pedagogy', synchronization: 'audio-sync',
  interaction: 'interaction', academic: 'pedagogy', continuity: 'pedagogy', coverage: 'pedagogy', efficiency: 'data-size',
};
export type Priority = 'P0' | 'P1' | 'P2' | 'P3';
export type Regeneration = 'narration-text' | 'cue' | 'audio' | 'visual' | 'scene' | 'interaction' | 'lesson';
export interface QualityFinding {
  id: string; lessonId: string; scene: string | null; cue: string | null; object: string | null;
  category: QualityDimension; priority: Priority; confidence: 'confirmed' | 'suspected';
  evidence: string[]; explanation: string; recommendedChange: string; expectedBenefit: string;
  affectedAssets: string[]; regeneration: Regeneration; humanReviewRequired: true;
  origin: 'automated' | 'model-or-saved-review';
}
export interface SystemProposal {
  id: string; limitation: string; examples: string[]; educationalImpact: string; suggestedCapability: string;
  architecturalImpact: string; priority: Priority; humanReviewRequired: true;
}
export const hashQuality = (text: string): string => createHash('sha256').update(text).digest('hex');
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const short = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 2000;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 32 && v.every(short);
const nullable = (v: unknown): v is string | null => v === null || short(v);
const priorities = ['P0', 'P1', 'P2', 'P3'];
const scopes = ['narration-text', 'cue', 'audio', 'visual', 'scene', 'interaction', 'lesson'];

/** A review contract, never another lesson schema. No scores and no automatic approval. */
export function parseQualityReply(text: string, lessonId: string, allowedEvidence: ReadonlySet<string>,
  scenes: ReadonlySet<string>, cues: ReadonlySet<string>, assets: ReadonlySet<string>): { findings: QualityFinding[]; systemProposals: SystemProposal[] } {
  if (text.length > 200_000) throw new Error('Quality reply exceeds 200000 characters');
  const parsed = parseStrictJson(text);
  const raw = parsed.value;
  if (parsed.diagnostics.some(d => d.severity === 'error') || !object(raw) ||
      Object.keys(raw).some(k => !['findings', 'systemProposals'].includes(k)) ||
      !Array.isArray(raw['findings']) || raw['findings'].length > 100 ||
      !Array.isArray(raw['systemProposals']) || raw['systemProposals'].length > 30) throw new Error('Invalid bounded quality reply');
  const findings = raw['findings'].map((v: unknown): QualityFinding => {
    const keys = ['scene', 'cue', 'object', 'category', 'priority', 'confidence', 'evidence', 'explanation', 'recommendedChange',
      'expectedBenefit', 'affectedAssets', 'regeneration'];
    if (!object(v) || Object.keys(v).some(k => !keys.includes(k)) || !nullable(v['scene']) || !nullable(v['cue']) || !nullable(v['object']) ||
        !QUALITY_DIMENSIONS.includes(v['category'] as QualityDimension) || !priorities.includes(String(v['priority'])) ||
        !['confirmed', 'suspected'].includes(String(v['confidence'])) || !strings(v['evidence']) || v['evidence'].length === 0 ||
        !short(v['explanation']) || !short(v['recommendedChange']) || !short(v['expectedBenefit']) ||
        !strings(v['affectedAssets']) || !scopes.includes(String(v['regeneration']))) throw new Error('Invalid quality finding');
    if (v['evidence'].some(ref => !allowedEvidence.has(ref)) ||
        (v['scene'] !== null && !scenes.has(v['scene'])) || (v['cue'] !== null && !cues.has(v['cue'])) ||
        v['affectedAssets'].some(id => !assets.has(id))) throw new Error('Finding cites unavailable evidence, scene, cue or asset');
    // A source excerpt alone cannot independently confirm an educational/factual claim.
    if (v['confidence'] === 'confirmed' && v['category'] === 'accuracy' && !v['evidence'].some(ref => ref.startsWith('reference:'))) {
      throw new Error('Confirmed educational accuracy findings require supplied reference evidence');
    }
    const finding = { ...v, lessonId, humanReviewRequired: true, origin: 'model-or-saved-review' } as Omit<QualityFinding, 'id'>;
    return { ...finding, id: `QI-${hashQuality(JSON.stringify([lessonId, ...keys.map(k => v[k])])).slice(0, 20)}` };
  });
  const systemProposals = raw['systemProposals'].map((v: unknown): SystemProposal => {
    if (!object(v) || Object.keys(v).some(k => !['limitation', 'examples', 'educationalImpact', 'suggestedCapability', 'architecturalImpact', 'priority'].includes(k)) ||
        !short(v['limitation']) || !strings(v['examples']) || v['examples'].length === 0 || v['examples'].some(ref => !allowedEvidence.has(ref)) ||
        !short(v['educationalImpact']) || !short(v['suggestedCapability']) || !short(v['architecturalImpact']) || !priorities.includes(String(v['priority']))) {
      throw new Error('Invalid system proposal or missing evidence');
    }
    return { ...v, id: `QS-${hashQuality(JSON.stringify(v)).slice(0, 20)}`, humanReviewRequired: true } as SystemProposal;
  });
  return { findings, systemProposals };
}
