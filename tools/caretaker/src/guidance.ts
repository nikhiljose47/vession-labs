import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { insideFile, readSmallUtf8 } from './fs-safe.js';
import { currentStatus, loadFeedback } from './feedback-store.js';

/** Reviewed guidance only. Retiring hides future retrieval without rewriting approval history. */
export function approvedGuidance(root: string): { approved: unknown[]; rejected: unknown[] } {
  const store = loadFeedback(root);
  const retired = new Set<string>();
  const file = insideFile(root, 'knowledge/feedback-retirements.jsonl');
  for (const line of (file ? readSmallUtf8(file) ?? '' : '').split('\n').filter(Boolean)) {
    try { const row = JSON.parse(line) as { feedbackId?: unknown }; if (typeof row.feedbackId === 'string') retired.add(row.feedbackId); } catch { /* not guidance */ }
  }
  const index = insideFile(root, 'knowledge/feedback-index.jsonl');
  const approved: unknown[] = [];
  for (const line of (index ? readSmallUtf8(index) ?? '' : '').split('\n').filter(Boolean).slice(-100)) {
    try {
      const row = JSON.parse(line) as { feedbackId?: unknown };
      if (typeof row.feedbackId === 'string' && !retired.has(row.feedbackId) && currentStatus(row.feedbackId, store.events) === 'approved') approved.push(row);
    } catch { /* invalid summaries are never guidance */ }
  }
  const rejected = store.records.filter(r => currentStatus(r.id, store.events) === 'rejected').slice(-30)
    .map(r => ({ feedbackId: r.id, lessonId: r.lessonId, observed: r.observed.slice(0, 300), expected: r.expected.slice(0, 300),
      reason: store.events.filter(e => e.feedbackId === r.id && e.to === 'rejected').at(-1)?.reason.slice(0, 300) }));
  return { approved, rejected };
}

/** Human-only CLI action; agents never call this automatically. */
export function retireGuidance(root: string, feedbackId: string, reason: string): void {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(feedbackId) || !reason.trim() || reason.length > 2000) throw new Error('Retirement needs a valid feedback id and bounded reason');
  const store = loadFeedback(root);
  if (!store.records.some(r => r.id === feedbackId) || currentStatus(feedbackId, store.events) !== 'approved') throw new Error('Only an approved feedback learning can be retired');
  mkdirSync(join(root, 'knowledge'), { recursive: true });
  appendFileSync(join(root, 'knowledge/feedback-retirements.jsonl'), JSON.stringify({ feedbackId, reason, at: new Date().toISOString(), by: 'human' }) + '\n');
}
