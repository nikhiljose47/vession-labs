// Teacher V4 core: the creation request contract, V3 draft migration, the deterministic policy resolver and the V4 prompt brief.
// Fixtures only; no AI, no network, no browser.
import { cwd } from 'node:process';
import { describe, expect, it } from 'vitest';
import { checkTeachingRequest, migrateV3Draft, parseAudienceText } from '../teaching-request.mjs';
import { POLICY_VERSION, resolveTeaching, teachingRecordOf } from '../teaching-policy.mjs';
import { chunkCue, COACH_CHROME, prepareCoachLesson, teacherBrief, teacherExample } from '../teacher.mjs';
import { scenarioBrief } from '../scenario.mjs';
import { buildAuthoringPrompt } from '../../console/quality.mjs';

const eye = (o = {}) => ({ teachingRequestVersion: 1, card: 'problem', audience: { audienceVersion: 1, stage: 'school', class: 11 }, subject: 'Physics', topic: 'Correcting hypermetropia',
  content: 'The near point of a hypermetropic eye is 1 m. What is the power of the lens required to correct this defect? Assume that the near point of the normal eye is 25 cm.',
  sources: { mode: 'supplied-only', refs: [] }, ...o });
const beam = (o = {}) => eye({ audience: { audienceVersion: 1, stage: 'undergraduate', year: 2, discipline: 'civil engineering' }, subject: 'Strength of materials', topic: 'Simply supported beam', content: 'A 6 m simply supported beam carries a 12 kN point load 2 m from A. Find the reactions, SFD and BMD.', ...o });

describe('teaching request', () => {
  it('accepts a complete request and refuses unknown or unsafe fields', () => {
    expect(checkTeachingRequest(eye())).toEqual({ ok: true, errors: [] });
    expect(checkTeachingRequest({ ...eye(), goal: 'exams' }).errors[0]).toMatch(/unknown field "goal"/);
    expect(checkTeachingRequest(eye({ content: '' })).ok).toBe(false);
    expect(checkTeachingRequest(eye({ preferences: { style: 'neon' } })).errors[0]).toMatch(/style/);
    expect(checkTeachingRequest(eye({ audience: { audienceVersion: 1, stage: 'school', class: 14 } })).ok).toBe(false);
  });
  it('keeps supplied-only honest and verify-only references free of copied text', () => {
    const ref = { id: 'ref-optics', title: 'An open physics text', kind: 'open-resource', licence: 'verify only: CC BY-NC-SA', rights: 'verify-only' };
    expect(checkTeachingRequest(eye({ sources: { mode: 'supplied-only', refs: [ref] } })).errors[0]).toMatch(/supplied-only/);
    expect(checkTeachingRequest(eye({ sources: { mode: 'authorised-reference', refs: [ref] } })).ok).toBe(true);
    expect(checkTeachingRequest(eye({ sources: { mode: 'authorised-reference', refs: [{ ...ref, excerpt: 'copied' }] } })).errors[0]).toMatch(/never copied/);
  });
  it('migrates a V3 draft without losing what the teacher typed, and asks instead of guessing', () => {
    const { request, unresolved } = migrateV3Draft({ variant: 'steps', objective: 'difficult', audience: 'Class 11', brief: 'Near point 1 m...', character: 'none', pace: 'slow' });
    expect(request).toMatchObject({ card: 'problem', audience: { stage: 'school', class: 11 }, content: 'Near point 1 m...', preferences: { difficulty: 'harder', character: 'none', pace: 'slow' } });
    expect(unresolved).toEqual(['subject']);
    expect(migrateV3Draft({ variant: 'exam', audience: 'my students', brief: 'x' }).unresolved).toEqual(['audience', 'subject']);
    expect(migrateV3Draft({ objective: 'exams', variant: 'steps', audience: 'class 9', brief: 'x' }).request.preferences).toEqual({});
  });
  it('reads common audience text and returns null when unsure', () => {
    expect(parseAudienceText('B.Tech 2nd year mechanical')).toEqual({ audienceVersion: 1, stage: 'undergraduate', year: 2, discipline: 'mechanical engineering' });
    expect(parseAudienceText('Class XI students')).toEqual({ audienceVersion: 1, stage: 'school', class: 11 });
    expect(parseAudienceText('PhD optics')).toMatchObject({ stage: 'research' });
    expect(parseAudienceText('my group')).toBeNull();
  });
});

describe('policy resolver', () => {
  it('is deterministic and records which policy decided what', () => {
    const a = resolveTeaching(eye()), b = resolveTeaching(eye());
    expect(a).toEqual(b);
    expect(a.resolved.policyVersion).toBe(POLICY_VERSION);
    expect(a.resolved.policies.map((p) => p.id)).toEqual(['intent.problem', 'method.physics', 'stage.senior-secondary', 'style.whiteboard', 'planning.core', 'planning.flow']);
    expect(a.resolved.legacyClassLevel).toBe(11);
  });
  it('treats engineering as a first-class audience', () => {
    const r = resolveTeaching(beam()).resolved;
    expect(r.policies.map((p) => p.id)).toContain('method.structures');
    expect(r.policies.map((p) => p.id)).toContain('stage.engineering');
    expect(r.presentation.character).toBe('none');
    expect(r.legacyClassLevel).toBe(102);
    expect(r.plan.join('\n')).toMatch(/free-body diagram/);
  });
  it('lets valid teacher overrides win and downgrades what the product cannot do', () => {
    const r = resolveTeaching(beam({ preferences: { character: 'teacher', style: 'coloured', interactive: true } }), { interactive: false, characters: ['student'], scenarios: false }).resolved;
    expect(r.presentation).toMatchObject({ character: 'none', style: 'coloured', interactive: false, extras: false });
    expect(r.rationale.join(' ')).toMatch(/not in the roster/);
  });
  it('adapts guidance to prior knowledge, not age', () => {
    const novice = resolveTeaching(beam({ audience: { audienceVersion: 1, stage: 'undergraduate', year: 3, discipline: 'civil engineering', proficiency: 'beginner' } })).resolved;
    expect(novice.plan.join('\n')).toMatch(/beginner in this topic/);
    expect(resolveTeaching(eye()).resolved.plan.join('\n')).toMatch(/PRIOR KNOWLEDGE: unknown/);
  });
  it('never invents exam marking and keeps excerpts out of the teaching record', () => {
    expect(resolveTeaching(eye()).resolved.plan.join('\n')).toMatch(/Do not present working as an exam marking scheme/);
    const ref = { id: 'own', title: 'My notes', kind: 'teacher-material', licence: 'teacher\'s own material', rights: 'original', excerpt: 'Near point means...' };
    const r = resolveTeaching(eye({ sources: { mode: 'supplied-only', refs: [ref] } })).resolved;
    expect(teachingRecordOf(r, 'rq-1').sources[0]).not.toHaveProperty('excerpt');
  });
  it('refuses an invalid request instead of guessing', () => {
    expect(resolveTeaching({ card: 'problem' }).ok).toBe(false);
  });
});

describe('V4 brief', () => {
  it('builds one prompt through the existing authoring prompt, with the audience fixed by the request', () => {
    const resolved = resolveTeaching(eye()).resolved, brief = teacherBrief({ resolved });
    expect(brief.grade).toBe('Class 11');
    expect(brief.plan).toMatch(/"audience" to exactly \{"audienceVersion":1,"stage":"school","class":11\}/);
    expect(brief.plan).toMatch(/STYLE: whiteboard/);
    expect(brief.plan).not.toMatch(/Colours: white board, ink #17283B/);
    expect(brief.plan).toMatch(/must NOT contain any branch, offer/);
    expect(teacherBrief({ resolved }).requestId).toBe(brief.requestId);
    expect(teacherBrief({ resolved: resolveTeaching(eye({ preferences: { style: 'coloured' } })).resolved }).requestId).not.toBe(brief.requestId);
    const { text, warnings } = buildAuthoringPrompt(cwd(), brief);
    expect(warnings).toEqual([]);
    expect(text).toMatch(/METHOD \(method\.physics\)/);
  });
  it('sets the audience from the request, not from the model reply', () => {
    const resolved = resolveTeaching(beam()).resolved, brief = teacherBrief({ resolved });
    const env = teacherExample('problem', { aspect: 'wide', character: 'none', requestId: brief.requestId });
    env.lesson.metadata.classLevel = 12;
    env.lesson.metadata.sourceRefs.push('vession:audience/1 {"audienceVersion":1,"stage":"school","class":1}');
    const made = prepareCoachLesson(env, brief.settings);
    expect(made.ok).toBe(true);
    expect(made.lesson.metadata.audience).toEqual(resolved.audience);
    expect(made.lesson.metadata.classLevel).toBeUndefined();
    expect(made.lesson.metadata.sourceRefs.some((r) => r.startsWith('vession:audience/'))).toBe(false);
  });
});

describe('presentation style in the Visual Coach chrome', () => {
  const made = (style, character = 'teacher') => {
    const resolved = resolveTeaching(eye({ preferences: { style, character } })).resolved, brief = teacherBrief({ resolved });
    const out = prepareCoachLesson(teacherExample('problem', { aspect: 'wide', character, requestId: brief.requestId }), brief.settings);
    expect(out.ok).toBe(true);
    return { brief, events: out.lesson.scenes.flatMap((s) => s.events) };
  };
  const byId = (events, id) => events.find((e) => e.op === 'ADD' && e.id === id);
  it('whiteboard: plain heading with a short line, black ink, outline-only focus marker', () => {
    const { brief, events } = made('whiteboard');
    expect(byId(events, 'vc-banner').geom.slice(2, 4)).toEqual([64, 4]); expect(byId(events, 'vc-banner').style).toMatchObject({ fill: '#111111' });
    expect(byId(events, 'vc-banner-text').style.color).toBe('#111111');
    const mark = events.find((e) => e.op === 'ADD' && e.id.startsWith('vc-mark-'));
    if (mark) expect(mark.style).toMatchObject({ fill: null, color: '#111111' });
    expect(brief.plan).toMatch(/plain heading at the top left/);
    expect(brief.plan).not.toMatch(/a blue title banner/);
  });
  it('coloured has the plain heading too; a request with no look keeps the V3 banner', () => {
    expect(byId(made('coloured').events, 'vc-banner').style).toMatchObject(COACH_CHROME.coloured.line);
    const env = teacherExample('problem', { aspect: 'wide', character: 'teacher', requestId: 'rq-x' });
    const v3 = prepareCoachLesson(env, { aspect: 'wide', character: 'teacher', requestId: 'rq-x' });
    expect(v3.lesson.scenes[0].events.find((e) => e.id === 'vc-banner').style.fill).toBe('#114C80');
  });
  it('whiteboard note panel (no character) is dashed black, not blue', () => {
    const resolved = resolveTeaching(beam()).resolved, brief = teacherBrief({ resolved });
    const out = prepareCoachLesson(teacherExample('problem', { aspect: 'wide', character: 'none', requestId: brief.requestId }), brief.settings);
    expect(out.lesson.scenes[1].events.find((e) => e.id === 'vc-bubble').style).toMatchObject({ color: '#111111', dash: [10, 6] });
  });
  it('optional examples inherit the style of the main lesson', () => {
    const resolved = resolveTeaching(eye()).resolved, brief = teacherBrief({ resolved });
    const main = prepareCoachLesson(teacherExample('problem', { aspect: 'wide', character: 'teacher', requestId: brief.requestId }), brief.settings);
    const sb = scenarioBrief({ made: main, settings: brief.settings, baseRequestId: brief.requestId, baseDigest: 'md-0', topic: 'eye' });
    expect(sb.plan).toMatch(/STYLE: whiteboard/);
  });
});

describe('speech bubble chunking', () => {
  it('never leaves one or two words alone in a bubble', () => {
    const b = { x: 0, y: 0, w: 380, h: 140, size: 22, lines: 3 };
    const text = 'Place a convex lens before the eye to provide the additional convergence needed for clear near vision and comfortable reading at the usual distance.';
    const chunks = chunkCue(text, b);
    expect(chunks.join(' ')).toBe(text);
    for (const c of chunks) expect(c.split(' ').length).toBeGreaterThanOrEqual(3);
  });
});

describe('legacy audience codes are compatibility only', () => {
  it('teaching decisions follow the descriptor, not the wire code', () => {
    // Same legacy code 102 for two different degree audiences: the resolver still picks different methods.
    const civil = resolveTeaching(beam()).resolved;
    const maths = resolveTeaching(beam({ audience: { audienceVersion: 1, stage: 'undergraduate', year: 2, discipline: 'mathematics' }, subject: 'Linear algebra', topic: 'Eigenvalues', content: 'Find the eigenvalues of [[2,1],[1,2]].' })).resolved;
    expect(civil.legacyClassLevel).toBe(maths.legacyClassLevel);
    expect(civil.policies.map((p) => p.id)).toContain('stage.engineering');
    expect(maths.policies.map((p) => p.id)).not.toContain('stage.engineering');
  });
});
