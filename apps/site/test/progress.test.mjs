import { describe, expect, it } from 'vitest';
import { blankProgress, progressOf, sanitizeProgress, touchStage } from '../progress.mjs';

describe('create progress', () => {
  it('starts at step 1 with nothing accepted and four named steps', () => {
    const p = progressOf(blankProgress(), 1, null, 1);
    expect(p.steps.map((s) => s.name)).toEqual(['Story', 'Look & Sound', 'Scenes', 'Review & Create']); expect(p.accepted).toBe(0); expect(p.steps[0].state).toBe('active');
  });
  it('counts only accepted stages and blocks skipping with a reason', () => {
    const base = { ...blankProgress(), done: { 1: true, 2: true, 3: true } };
    const p = progressOf(base, 3, null, 1);
    expect(p.accepted).toBe(3); expect(p.canOpen(4)).toBe(true); expect(progressOf(blankProgress(), 1, null, 1).canOpen(3)).toBe(false);
    expect(progressOf(blankProgress(), 1, null, 1).reason(3)).toBe('Finish Story first.');
  });
  it('Review is complete only for a current export; an older export is stale', () => {
    const base = { ...blankProgress(), done: { 1: true, 2: true, 3: true } };
    expect(progressOf(base, 3, { file: 'a.mp4', revision: 5 }, 5).steps[3].state).toBe('accepted');
    expect(progressOf(base, 3, { file: 'a.mp4', revision: 4 }, 5).steps[3].state).toBe('stale');
    expect(progressOf(base, 3, { revision: 5 }, 5).steps[3].state).toBe('pending');
  });
  it('editing an earlier stage un-accepts it and marks accepted later stages stale, keeping them', () => {
    const t = touchStage({ ...blankProgress(), done: { 1: true, 2: true, 3: true } }, 1);
    expect(t.done[1]).toBe(false); expect(t.stale).toEqual({ 3: true }); expect(t.done[3]).toBe(true);
    expect(progressOf(t, 2, null, 1).steps[2].state).toBe('stale');
  });
  it('sanitizes stored progress', () => {
    expect(sanitizeProgress({ done: { 1: 'yes', 2: true }, active: 9, notes: { 1: 5 } })).toEqual({ done: { 2: true }, stale: {}, notes: {}, active: 1 });
    expect(sanitizeProgress(null).active).toBe(1);
  });
});
