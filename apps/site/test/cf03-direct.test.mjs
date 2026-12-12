import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildPrompt, checkReply, commit, parseInstruction, proposeEdit, redo, undo } from '../../../lessons/catalog/cf03-direct.mjs';

const d = JSON.parse(readFileSync(new URL('./fixtures/cf03-direction.json', import.meta.url), 'utf8'));
const proj = () => ({ name: 't', past: [], present: d, future: [], log: [] });

describe('CF03 direction engine', () => {
  it('a hold edit changes only the target shot timing and later cues; unrelated data is identical', () => {
    const p = parseInstruction(d, 'Hold the notebook close-up one second longer');
    expect(p.ok).toBe(true);
    const e = proposeEdit(d, p.edit);
    expect(e.ok).toBe(true);
    expect(e.next.revision).toBe(d.revision + 1);
    expect(e.next.scenes.map((s) => s.shots.map((h) => [h.id, h.camera, h.subject, h.source]))).toEqual(d.scenes.map((s) => s.shots.map((h) => [h.id, h.camera, h.subject, h.source])));
    expect(e.next.context).toEqual(d.context);
    expect(e.next.sound.beds).toEqual(d.sound.beds);
    expect(e.consequences.seconds.after - e.consequences.seconds.before).toBe(1);
    expect(e.consequences.cues.every((c) => c.after - c.before === 1)).toBe(true);
    expect(e.consequences.cues.some((c) => c.id === 'paper-contact')).toBe(false); // the cue before the hold does not move
  });
  it('refuses a hold in the middle of baked motion', () => {
    expect(proposeEdit(d, { type: 'hold', shot: 'y2-track', seconds: 1 }).ok).toBe(false);
  });
  it('reframe touches one shot only', () => {
    const e = proposeEdit(d, { type: 'reframe', shot: 'r2-medium', framing: 'wide' });
    expect(e.ok).toBe(true);
    const changed = e.next.scenes.flatMap((s) => s.shots).filter((h, i) => JSON.stringify(h) !== JSON.stringify(d.scenes.flatMap((s) => s.shots)[i]));
    expect(changed.map((h) => h.id)).toEqual(['r2-medium']);
  });
  it('undo and redo restore exact revisions', () => {
    const e = proposeEdit(d, { type: 'hold', shot: 'r3-insert', seconds: 1 });
    const a = commit(proj(), e.next, 'hold');
    const b = undo(a);
    expect(b.present).toEqual(d);
    expect(redo(b).present).toEqual(e.next);
  });
  it('replies: stale revision, unsupported action, link text and script change are rejected; scope is enforced', () => {
    const base = { schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 'B', targetIds: ['s-table'], proposals: [{ sceneId: 's-table', shots: [{ id: 'a', subject: 'maya', framing: 'medium', actionPhase: 'set-down', start: 43.2, end: 66, camera: { side: 'side', move: 'static' } }] }] };
    const code = (r, x) => checkReply(d, JSON.stringify(r), x).diagnostics.map((q) => q.code);
    expect(checkReply(d, JSON.stringify(base)).ok).toBe(true);
    expect(code({ ...base, baseRevision: 0 })).toContain('STALE_REVISION');
    expect(code({ ...base, proposals: [{ sceneId: 's-table', shots: [{ ...base.proposals[0].shots[0], actionPhase: 'wave' }] }] })).toContain('UNSUPPORTED_ACTION');
    expect(code({ ...base, proposals: [{ sceneId: 's-table', shots: [{ ...base.proposals[0].shots[0], look: 'see https://x.test' }] }] })).toContain('FORBIDDEN_CONTENT');
    expect(code({ ...base, proposals: [{ sceneId: 's-table', shots: [{ ...base.proposals[0].shots[0], text: 'new' }] }] })).toContain('SCRIPT_CHANGE');
    expect(code(base, { stage: 'B', targetIds: ['s-room'] })).toContain('UNAUTHORIZED_SCOPE');
    expect(checkReply(d, 'not json').diagnostics[0].code).toBe('NOT_JSON');
  });
  it('an applied reply leaves other scenes byte-identical', () => {
    const r = checkReply(d, JSON.stringify({ schemaVersion: 1, productionId: d.productionId, baseRevision: d.revision, stage: 'B', targetIds: ['s-table'], proposals: [{ sceneId: 's-table', shots: [{ id: 'a', subject: 'maya', framing: 'medium', actionPhase: 'set-down', start: 43.2, end: 66, camera: { side: 'side', move: 'static' } }] }] }));
    expect(r.ok).toBe(true);
    expect(r.next.scenes.filter((s) => s.id !== 's-table')).toEqual(d.scenes.filter((s) => s.id !== 's-table'));
  });
  it('prompts carry the revision and forbid script changes', () => {
    expect(buildPrompt(d, { stage: 'A' })).toContain(`"baseRevision": ${d.revision}`);
    expect(buildPrompt(d, { stage: 'B', sceneIds: ['s-table'] })).toContain('READ-ONLY');
  });
});
