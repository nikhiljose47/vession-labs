import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SkinnedGlbSummary } from '@vession/runtime';
import { actionSequence, checkRigProfile, resolveAction, resolveAnchor, type ActionLibrary, type CharacterAsset, type RigProfile } from '../src/character/index.js';

const json = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../../knowledge/characters/${f}`, import.meta.url), 'utf8')) as T;
const profile = json<RigProfile>('humanoid-ubc65.rig.json'), library = json<ActionLibrary>('actions.json'), asset = json<CharacterAsset>('character-ubc-ual-humanoid.asset.json');
const names = Object.keys(profile.restPose);
const skin: SkinnedGlbSummary = {
  joints: names.length, jointNames: names, vertices: 1, rootJoint: 0, rootName: 'root', jointParents: names.map((_, i) => i - 1),
  clips: [{ name: 'Idle_Loop', seconds: 2.5, channels: 195 }, { name: 'Walk_Loop', seconds: 1.3333, channels: 195 }, { name: 'Jog_Fwd_Loop', seconds: 0.9333, channels: 195 }, { name: 'Interact', seconds: 2, channels: 195 }],
};
const req = { actionId: 'walk-in-place', rigId: profile.rigId, assetId: asset.assetId, assetRevision: 1 };

describe('rig profile and action resolver', () => {
  it('accepts the shipped humanoid profile', () => expect(checkRigProfile(profile, skin)).toEqual([]));
  it('rejects a missing required role, an unknown joint, an ambiguous name and a cycle', () => {
    const missing = { ...profile, roles: { ...profile.roles, hand_r: '' } };
    expect(checkRigProfile(missing, skin).map((d) => d.code)).toContain('ROLE_MISSING');
    expect(checkRigProfile({ ...profile, roles: { ...profile.roles, head: 'nope' } }, skin).map((d) => d.code)).toContain('JOINT_UNKNOWN');
    expect(checkRigProfile(profile, { ...skin, jointNames: skin.jointNames.map((n) => (n === 'Head' ? 'pelvis' : n)) }).map((d) => d.code)).toContain('JOINT_AMBIGUOUS');
    expect(checkRigProfile(profile, { ...skin, jointParents: skin.jointParents.map((p, i) => (i === 0 ? 1 : p)) }).map((d) => d.code)).toContain('PARENT_CYCLE');
  });
  it('resolves stable anchors independent of display names', () => {
    expect(resolveAnchor(profile, skin, 'hand_r_origin')).toMatchObject({ joint: 'hand_r' });
    expect(resolveAnchor(profile, skin, 'nope')).toMatchObject({ code: 'ANCHOR_UNKNOWN' });
  });
  it('resolves an action to a clip index by name and rejects unsupported rigs, revisions and rights', () => {
    expect(resolveAction(library, asset, skin, req)).toMatchObject({ ok: true, value: { clipIndex: 1, durationTicks: 13 } });
    const code = (r: ReturnType<typeof resolveAction>) => (r.ok ? [] : r.diagnostics.map((d) => d.code));
    expect(code(resolveAction(library, asset, skin, { ...req, rigId: 'quadruped' }))).toContain('RIG_INCOMPATIBLE');
    expect(code(resolveAction(library, asset, skin, { ...req, actionId: 'swim' }))).toEqual(['ACTION_UNKNOWN']);
    expect(code(resolveAction(library, asset, skin, { ...req, assetRevision: 2 }))).toContain('ASSET_REVISION');
    expect(code(resolveAction(library, asset, skin, { ...req, actionRevision: 9 }))).toContain('ACTION_REVISION');
    expect(code(resolveAction(library, { ...asset, rights: { ...asset.rights, approvedForUse: false } }, skin, req))).toContain('RIGHTS');
    expect(code(resolveAction(library, asset, { ...skin, clips: [] }, req))).toContain('CLIP_MISSING');
  });
  it('lowers a sequence to CLIP tracks and refuses overlap, bad speed and looping a one-shot', () => {
    const o = { id: 'person', rigId: profile.rigId, assetRevision: 1 };
    const ok = actionSequence(library, asset, skin, o, [{ actionId: 'idle', fromTick: 0, durationTicks: 25 }, { actionId: 'reach-gesture', fromTick: 25 }]);
    expect(ok).toMatchObject({ ok: true });
    expect(ok.ok && ok.events[1]!.params).toEqual([3, 1000, 0, 0]);
    const bad = actionSequence(library, asset, skin, o, [{ actionId: 'idle', fromTick: 0, durationTicks: 25 }, { actionId: 'walk-in-place', fromTick: 10, speedMilli: 9000 }, { actionId: 'reach-gesture', fromTick: 30, loop: true }]);
    expect(!bad.ok && bad.diagnostics.map((d) => d.code).sort()).toEqual(['NOT_LOOPABLE', 'SPEED']);
  });
});
