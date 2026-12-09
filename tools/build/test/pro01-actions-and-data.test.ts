// Pro 0.1: PA03 character actions (ADR 0122) and the PA05 daily contribution helpers (ADR 0125).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { NEUTRAL, Rig, vlen, vsub, type V3 } from '@vession/runtime/world';
import { buildTimeline, type Step } from '../src/character/locomotion.js';
import { leanToReach, squareTorso, valveAngle, valveHolds, type ValveSpec } from '../src/character/manipulation.js';
import { humanoidRig } from '../src/character/rigs.js';
import { backupStore, FAMILIES, intakeProblems, restoreStore, starterDrafts } from '../src/foundation/daily.js';
import { clearedFor, demoScene, planActions } from '../src/foundation/index.js';
import { profileById } from '../src/foundation/route.js';

const rig = Rig.from(humanoidRig({ id: 'human' }));
const body = { rig, profile: { roles: Object.fromEntries(rig.spec.bones.filter((b) => b.role).map((b) => [b.role!, b.id])), anchors: {},
  jointLimits: Object.fromEntries(['spine', 'chest'].map((r) => [r, { dofs: [{ name: 'flexion', axis: [1, 0, 0], min: 0, max: 45, restOffset: 0 }], runtime: null }])) } };
const frame = { x: 0, z: 0, yaw: 0, distance: 0 };

describe('PA03 character actions', () => {
  it('refuses a finger action to a palm-only actor instead of faking it', () => {
    const scene = demoScene();
    scene.entities = scene.entities.filter((e) => e.id !== 'solver1').map((e) => (e.id === 'person1' ? { ...e, anchors: [...e.anchors, 'palmOnly'] } : e));
    const result = planActions({ scene, goal: ['turned-face:cube1'], allowedCapabilities: profileById('articulated3d')!.allowed, cleared: clearedFor('articulated3d') });
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => d.code)).toContain('unsupported-capability');
  });

  it('bends only when the hand cannot reach, and leaves the pose alone otherwise', () => {
    const shoulder = rig.world(NEUTRAL).get(body.profile.roles['upperArmL']!)!;
    const hold = (at: V3) => [{ side: 'L' as const, ticks: [0, 1, 2, 3, 100, 101] as [number, number, number, number, number, number], at: () => at }];
    const near = leanToReach(body, NEUTRAL, frame, hold([shoulder.px, shoulder.py - 0.2, shoulder.pz + 0.2]), 10);
    expect(near.radians).toBe(0);
    expect(near.pose).toBe(NEUTRAL);
    const low = leanToReach(body, NEUTRAL, frame, hold([shoulder.px, shoulder.py - 0.65, shoulder.pz + 0.35]), 10);
    expect(low.radians).toBeGreaterThan(0);
    expect(squareTorso(body, NEUTRAL, 0)).toBe(NEUTRAL);
  });

  it('turns a handwheel in two regripped turns, with both hands staying on the rim', () => {
    const valve: ValveSpec = { centre: [0, 1.2, 0.4], radius: 0.14, normal: [0, 0, -1], grips: { L: 40, R: -40 }, turns: [{ tick: 20, duration: 20, degrees: 60 }, { tick: 60, duration: 20, degrees: 60 }] };
    expect(valveAngle(valve, 0)).toBe(0);
    expect(valveAngle(valve, 90)).toBeCloseTo((120 * Math.PI) / 180, 9);
    const holds = valveHolds(valve);
    expect(holds).toHaveLength(4);
    // 20 mm in front of a 140 mm rim
    for (const [i, h] of holds.entries()) { const tick = valve.turns[Math.floor(i / 2)]!.tick + 10; expect(vlen(vsub(h.at(tick), valve.centre))).toBeCloseTo(Math.hypot(0.14, 0.02), 9); }
  });

  it('chains two walks without stopping when speed is carried across', () => {
    const walk = (to: number, extra: Partial<Extract<Step, { do: 'walk' }>>): Step => ({ do: 'walk', points: [[0, to - 2], [0, to]], speed: 1, clip: 'walk', stride: 1, ...extra });
    const slowest = (steps: Step[]): number => {
      const keys = buildTimeline({ at: [0, 0], yaw: 0 }, steps).body;
      const per = keys.slice(1).map((k, i) => k.distance - keys[i]!.distance);
      const mid = keys.findIndex((k) => k.distance >= 2);
      return Math.min(...per.slice(mid - 2, mid + 1));
    };
    expect(slowest([walk(2, { exit: 1 }), walk(4, { enter: 1 })])).toBeGreaterThan(slowest([walk(2, {}), walk(4, {})]));
  });
});

describe('PA05 daily contributions', () => {
  const root = mkdtempSync(join(tmpdir(), 'vession-daily-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('starts a family as two unreviewed drafts and says what is still missing', () => {
    const [object, action] = starterDrafts(FAMILIES[0]!, 'owner', '2026-12-09T00:00:00.000Z', true);
    expect([object!.reviewState, action!.reviewState]).toEqual(['draft', 'draft']);
    expect(object!.reviewerIds).toEqual([]);
    expect(intakeProblems(object!, null).join(' ')).toMatch(/rights are incomplete/);
  });

  it('backs up, restores beside the old store, and refuses a changed backup', () => {
    const store = join(root, 'store-live');
    backupSeed(store);
    const backup = backupStore(store, join(root, 'backups'), '2026-12-09T01:00:00.000Z');
    writeFileSync(join(store, 'record.json'), '{"v":2}');
    const restored = restoreStore(backup.path, store, '2026-12-09T02:00:00.000Z');
    expect(readFileSync(join(store, 'record.json'), 'utf8')).toBe('{"v":1}');
    expect(restored.previous).not.toBeNull();
    writeFileSync(join(backup.path, 'store', 'record.json'), '{"v":9}');
    expect(() => restoreStore(backup.path, store, '2026-12-09T03:00:00.000Z')).toThrow(/does not match/);
    expect(() => backupStore(store, join(store, 'inside'), '2026-12-09T04:00:00.000Z')).toThrow(/outside/);
  });

  function backupSeed(store: string): void {
    mkdirSync(store);
    writeFileSync(join(store, 'record.json'), '{"v":1}');
  }
});
