import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { acceptPlan, checkPlan, flowConfig, generationPrompt, normalizeBrief, planPrompt } from '../flow.mjs';

const registry = { capabilities: ['core2d', 'spatial3d'], modes: ['TAP_SELECT'] };
const base = { category: 'eng-training', title: 'Gear trains', goal: 'Find the output speed of a gear pair' };
const plan = (brief, beats) => JSON.stringify({
  planVersion: 1, briefId: normalizeBrief(brief).briefId, title: 'Gear trains', durationSec: 60, sourceRefs: ['Operator-supplied brief'],
  sections: [{ id: 's1', title: 'Gears', durationSec: 60, subsections: [{ id: 's1-1', title: 'Ratio', explanation: 'Teeth ratio', visuals: [], interaction: null, ...(beats ? { beats } : {}) }] }],
});

describe('C01 presentation profile in the guided flow', () => {
  it('offers the six profiles and two purposes, and defaults by category', () => {
    const c = flowConfig();
    expect(c.profiles.map((p) => p.label)).toEqual(['Intelligent teaching', 'Whiteboard teaching', 'Technical demonstration', 'Animated explainer', 'Presentation style', 'Custom']);
    expect(c.purposes).toEqual(['instructional', 'non-instructional']);
    expect(normalizeBrief(base).brief).toMatchObject({ purpose: 'instructional', presentation: 'intelligent' });
    expect(normalizeBrief({ ...base, category: 'video' }).brief).toMatchObject({ purpose: 'non-instructional', presentation: 'explainer' });
    expect(normalizeBrief({ ...base, presentation: 'nonsense' }).brief.presentation).toBe('intelligent');
  });

  it('keeps the briefId of an older brief that leaves the new fields at their defaults', () => {
    const { brief, briefId } = normalizeBrief(base);
    const { purpose, presentation, presentationNotes, ...older } = brief;
    expect([purpose, presentation, presentationNotes]).toEqual(['instructional', 'intelligent', '']);
    expect(briefId).toBe(`brief-${createHash('sha256').update(JSON.stringify(older)).digest('hex').slice(0, 12)}`);
    expect(normalizeBrief({ ...base, presentation: 'whiteboard' }).briefId).not.toBe(briefId);
  });

  it('puts the choreography rules and a non-mechanical example into the planning prompt', () => {
    const t = planPrompt(base, registry).text;
    expect(t).toMatch(/One text purpose at a time/);
    expect(t).toMatch(/No long caption card, note or equation along the bottom/);
    expect(t).toMatch(/Area of a circle/);
    expect(t).toMatch(/presentation profile: Intelligent teaching/);
  });

  it('accepts well-formed beats and refuses a beat that mixes text purposes', () => {
    const good = checkPlan(base, plan(base, [
      { id: 'b1', mode: 'VISUAL', durationSec: 20, motion: 'normal' },
      { id: 'b2', mode: 'LABELS', durationSec: 10, motion: 'hold', labels: ['Pinion', 'Gear'] },
      { id: 'b3', mode: 'THEORY', durationSec: 30, heading: 'Ratio', lines: ['45 ÷ 15 = 3'] },
    ]), registry);
    expect(good.errors).toEqual([]);
    expect(good.plan.sections[0].subsections[0].beats.map((b) => b.mode)).toEqual(['VISUAL', 'LABELS', 'THEORY']);
    const mixed = checkPlan(base, plan(base, [{ id: 'b1', mode: 'LABELS', durationSec: 60, labels: ['Gear'], lines: ['Ratio = 3'] }]), registry);
    expect(mixed.plan).toBeUndefined();
    expect(mixed.errors.join('\n')).toMatch(/LABELS beat cannot carry lines/);
    expect(checkPlan(base, plan(base, [{ id: 'b1', mode: 'VISUAL', durationSec: 60, heading: 'x' }]), registry).errors.join()).toMatch(/VISUAL beat cannot carry heading/);
  });

  it('notes, without refusing, an instructional plan that has no beats', () => {
    const r = checkPlan(base, plan(base), registry);
    expect(r.errors).toEqual([]);
    expect(r.notes[0]).toMatch(/No presentation beats/);
    expect(checkPlan({ ...base, category: 'video' }, plan({ ...base, category: 'video' }), registry).notes).toEqual([]);
  });

  it('binds the generation prompt to the accepted plan, with the rules and how to write each beat', () => {
    const text = plan(base, [{ id: 'b1', mode: 'SPLIT', durationSec: 60, motion: 'slow', heading: 'Try it', lines: ['60 ÷ 3 = 20 rpm'] }]);
    const { digest } = acceptPlan(base, text, registry, false);
    const build = () => ({ text: '# base' });
    const g = generationPrompt({ brief: base, plan: text, digest }, registry, build);
    expect(g.text).toMatch(/SPLIT: hold or slow the object/);
    expect(g.text).toMatch(/One text purpose at a time/);
    expect(g.planDigest).toBe(digest);
    expect(generationPrompt({ brief: { ...base, presentation: 'whiteboard' }, plan: text, digest }, registry, build).error).toMatch(/changed since it was accepted/);
  });
});
