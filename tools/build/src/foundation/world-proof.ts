/** F05 proofs and the contract-only human + Rubik's cube example (build tooling). Uses the shared core from `@vession/runtime/world`. */
import { type Transform, type WorldNode, IDENTITY, Ownership, WorldCoordinator, WorldGraph, compose, identityLost, poseResidual, toRegionLocal, unitBoundary, type FamilyAdapter, rigidAnalyticAdapter, type CoordinatorConfig } from '@vession/runtime/world';
import { articulatedUnavailable, mockFamilyAdapter } from './adapters.js';

/* ----- 7. contract-level human + Rubik's cube example: UNSUPPORTED for playback ----- */
const T = (px: number, py: number, pz: number): Transform => ({ px, py, pz, qx: 0, qy: 0, qz: 0, qw: 1 });
export const HUMAN_RUBIK_CONTRACT = {
  status: 'UNSUPPORTED' as const,
  reason: 'needs an articulated adapter (skeleton + IK + grasp) and rigid contact; neither exists. The hierarchy below is only a contract-level shape.',
  nodes: [
    { id: 'human', kind: 'object', local: T(0, 0, 0) }, { id: 'human.hand.r', kind: 'anchor', parent: 'human', local: T(0.3, 1, 0.4) },
    { id: 'cube', kind: 'object', local: T(2, 0.05, 0) }, { id: 'cube.grip', kind: 'anchor', parent: 'cube', local: IDENTITY },
  ] as WorldNode[],
  /** cross-engine attachment: coordinator-managed, applies only once the cube is reparented under the hand on an explicit event */
  attachEvent: { type: 'reparent', id: 'cube', parent: 'human.hand.r', preserveWorld: true } as const,
  ownership: [['human', 'skeleton', 'articulated.human'], ['cube', 'pose', 'rigid.cube']] as const,
};
export function checkHumanRubikContract(): { graphValid: boolean; playable: boolean; reason: string } {
  let graphValid = true; try { const g = WorldGraph.from(HUMAN_RUBIK_CONTRACT.nodes); g.reparent('cube', 'human.hand.r', true); } catch { graphValid = false; }
  return { graphValid, playable: articulatedUnavailable().descriptor.supported, reason: HUMAN_RUBIK_CONTRACT.reason };
}

/* ----- demo / acceptance: `npm run vession -- foundation world-proof` (reuses the existing analytic rigid rotation) ----- */
export function runWorldProof(print: (s: string) => void): boolean {
  let ok = true;
  const check = (n: string, p: boolean, d = ''): void => { if (!p) ok = false; print(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? ' — ' + d : ''}`); };
  const thrown = (f: () => unknown): string => { try { f(); return 'none'; } catch (e) { return e instanceof Error ? e.message : 'other'; } };
  const near = (a: Transform, b: Transform): boolean => poseResidual(a, b) < 1e-9;
  const rid = rigidAnalyticAdapter().descriptor.adapterId;
  const mkGraph = (): WorldGraph => WorldGraph.from([
    { id: 'body', kind: 'object', local: IDENTITY }, { id: 'anchor', kind: 'anchor', parent: 'body', local: T(1, 0, 0) },
    { id: 'label', kind: 'object', local: T(0, 0.3, 0) }, { id: 'tag', kind: 'part', parent: 'anchor', local: T(0, 0.3, 0) },
  ]);
  const mk = (extra: Partial<CoordinatorConfig> = {}): WorldCoordinator => new WorldCoordinator({ adapters: [rigidAnalyticAdapter()], graph: mkGraph(), ownership: [['body', 'pose', rid], ['anchor', 'pose', rid], ['label', 'pose', rid]], ...extra });
  const prep = (c: WorldCoordinator): WorldCoordinator => { (c as unknown as { adapters: FamilyAdapter[] }).adapters.forEach((a) => a.prepare(10)); return c; };

  // hierarchy
  const g = mkGraph();
  check('parent-child world transform (anchor local (1,0,0) under rotated body)', (() => { const gg = mkGraph(); gg.setLocal('body', { px: 0, py: 0, pz: 0, qx: 0, qy: Math.SQRT1_2, qz: 0, qw: Math.SQRT1_2 }); const w = gg.worldOf('anchor'); return Math.abs(w.px) < 1e-12 && Math.abs(w.pz + 1) < 1e-12; })(), 'rotating (1,0,0) 90° about +y gives (0,0,-1), right-handed');
  check('flat records load as root objects', WorldGraph.fromFlat({ a: IDENTITY, b: T(1, 2, 3) }).ids().every((i) => WorldGraph.fromFlat({ a: IDENTITY, b: T(1, 2, 3) }).get(i).parent === undefined));
  check('missing parent rejected', thrown(() => WorldGraph.from([{ id: 'x', kind: 'part', parent: 'nope', local: IDENTITY }])).includes('missing parent'));
  check('cycle rejected', thrown(() => WorldGraph.from([{ id: 'a', kind: 'part', parent: 'b', local: IDENTITY }, { id: 'b', kind: 'part', parent: 'a', local: IDENTITY }])).includes('cycle'));
  check('reparent into own descendant rejected, graph unchanged', thrown(() => g.reparent('body', 'tag')).includes('cycle') && g.get('body').parent === undefined);
  const chain = Array.from({ length: 33 }, (_, i): WorldNode => ({ id: `n${i}`, kind: 'part', ...(i ? { parent: `n${i - 1}` } : {}), local: IDENTITY }));
  check('depth 32 accepted, 33 rejected', WorldGraph.from(chain.slice(0, 32)).depthOf('n31') === 32 && thrown(() => WorldGraph.from(chain)).includes('depth'));
  const rp = mkGraph(); const w0 = rp.worldOf('tag'); rp.reparent('tag', 'body', true);
  check('reparent preserves world pose by default', near(rp.worldOf('tag'), w0));

  // ownership
  const c0 = new Ownership((w) => (w === 'r' ? 'rigid' : w === 'd' ? 'deformable' : undefined)); c0.claim('x', 'pose', 'r');
  check('conflicting writer rejected', thrown(() => c0.claim('x', 'pose', 'd')).includes('already owned'));
  check('family may not own a foreign field', thrown(() => c0.claim('y', 'skeleton', 'r')).includes('may not own'));
  check('hierarchy cannot be claimed by an adapter', thrown(() => c0.claim('x', 'hierarchy', 'r')).includes('coordinator-owned'));

  // coupling + seeking on the existing rigid rotation adapter
  const c = prep(mk()); const s0 = c.start();
  check('tick 0: anchor at (1,0,0), tag derived 0.3 above, label written by adapter', near(s0['anchor'] as Transform, T(1, 0, 0)) && Math.abs((s0['tag'] as Transform).py - 0.3) < 1e-12 && Math.abs((s0['label'] as Transform).py - 0.3) < 1e-12);
  const s250 = c.seek(250); const direct = JSON.stringify(s250);
  const a250 = s250['anchor'] as Transform; const b250 = s250['body'] as Transform;
  check('anchor follows body; unwritten child tag derives from anchor', near(a250, compose(b250, T(1, 0, 0))) && near(s250['tag'] as Transform, compose(a250, T(0, 0.3, 0))));
  c.advance(c.tick); const adv = prep(mk()); adv.start(); for (let k = 1; k <= 250; k += 8) adv.advance(Math.min(250, k + 7));
  check('seek(250) equals sequential playback to 250', JSON.stringify(adv.committed) === direct);
  c.seek(7); check('seek backwards then forward is repeatable', JSON.stringify(c.seek(250)) === direct);
  check('catch-up beyond bound is rejected, not dropped', thrown(() => adv.advance(adv.tick + 9)).includes('exceeds bound'));
  check('no clock of its own (tick supplied by host)', c.tick === 250);

  // atomicity, constraints, deps, unsupported
  const bad = prep(mk({ authored: () => ({ body: IDENTITY }) }));
  check('adapter + authored writing the same node rejected', thrown(() => bad.start()).includes('conflicting write'));
  const unsupp = prep(mk()); unsupp.start(); const ad = (unsupp as unknown as { adapters: FamilyAdapter[] }).adapters[0] as FamilyAdapter; ad.intents = () => [{ id: 'k', kind: 'contact', a: 'body', b: 'anchor', value: 0 }];
  const before = JSON.stringify(unsupp.committed);
  check('unsupported constraint kind rejected, state not committed', thrown(() => unsupp.advance(1)).includes('unsupported constraint') && JSON.stringify(unsupp.committed) === before && unsupp.tick === 0);
  const mkMock = (id: string): FamilyAdapter => ({ ...rigidAnalyticAdapter(), descriptor: { ...rigidAnalyticAdapter().descriptor, adapterId: id } });
  check('adapter dependency cycle rejected', thrown(() => new WorldCoordinator({ adapters: [mkMock('a'), mkMock('b')], dependencies: [{ from: 'a', to: 'b', reads: [] }, { from: 'b', to: 'a', reads: [] }], graph: mkGraph(), ownership: [] })).includes('cycle'));
  const ev = prep(mk()); ev.start(); ev.post({ tick: 5, type: 'reparent', id: 'tag', parent: 'body', preserveWorld: true }); ev.post({ tick: 5, type: 'transfer', id: 'anchor', field: 'pose', from: rid, to: rid });
  const withEv = JSON.stringify(ev.seek(40)); ev.seek(2);
  check('events replay in order on seek', JSON.stringify(ev.seek(40)) === withEv && ev.graphView.get('tag').parent === 'body');
  check('event in the past rejected until a seek back', thrown(() => ev.post({ tick: 3, type: 'input', adapterId: rid, values: {} })).includes('not after'));

  // seek failure must be explicit for non-seekable stateful adapters
  const nd: FamilyAdapter = { ...rigidAnalyticAdapter(), descriptor: { ...rigidAnalyticAdapter().descriptor, mode: 'fixed-step', deterministic: false } };
  const ns = new WorldCoordinator({ adapters: [nd], graph: mkGraph(), ownership: [['body', 'pose', rid], ['anchor', 'pose', rid], ['label', 'pose', rid]] }); nd.prepare(10);
  check('seek on a non-deterministic stateful adapter fails explicitly', thrown(() => { ns.start(); ns.seek(3); }).includes('seek unsupported'));

  // stateful (fixed-step) seeking with checkpoint restore + ordered replay. LABELLED MOCK adapter: tests the coordinator, not a solver.
  const mkS = (): WorldCoordinator => { const m = mockFamilyAdapter('rigid', 'mock.stateful'); m.prepare(10); return new WorldCoordinator({ adapters: [m], graph: WorldGraph.from([{ id: 'mock-object', kind: 'object', local: IDENTITY }]), ownership: [['mock-object', 'pose', 'mock.stateful']] }); };
  const sa = mkS(); sa.start(); for (let k = 0; k < 100; k += 8) sa.advance(Math.min(100, k + 8)); const seqJson = JSON.stringify(sa.committed);
  const sb = mkS(); sb.start(); const jumped = JSON.stringify(sb.seek(100)); sb.seek(30); const again = JSON.stringify(sb.seek(100));
  check('stateful: seek(100) via replay == sequential == repeated seek', seqJson === jumped && jumped === again, `${sb.checkpointCount} checkpoints`);
  check('stateful: checkpoint taken at the 1 s interval (60 ticks), tick-0 baseline kept', sb.checkpointCount >= 2);
  const small = (() => { const m = mockFamilyAdapter('rigid', 'mock.stateful'); m.prepare(10); return new WorldCoordinator({ adapters: [m], graph: WorldGraph.from([{ id: 'mock-object', kind: 'object', local: IDENTITY }]), ownership: [['mock-object', 'pose', 'mock.stateful']], maxReplayTicks: 50 }); })(); small.start();
  check('replay longer than the bound fails explicitly', thrown(() => small.seek(100)).includes('exceeds bound'));

  // conventions + boundaries + regions + Rubik
  check('unit boundary has no default ratio and rejects bad scale', thrown(() => unitBoundary(0, 'px')).includes('> 0') && unitBoundary(40, 'board').toMetres(80) === 2);
  check('quality change keeps ids', identityLost(new Set(['a', 'b']), new Set(['a', 'b', 'c'])).length === 0 && identityLost(new Set(['a', 'b']), new Set(['a'])).join() === 'b');
  check('region-local origin conversion', toRegionLocal([5, 1, 5], { id: 'r', origin: [4, 0, 4], fidelity: 'low' }).join() === '1,1,1');
  const hr = checkHumanRubikContract();
  check('LABELLED CONTRACT ONLY: human+Rubik hierarchy valid but NOT playable (no articulated adapter)', hr.graphValid && !hr.playable && HUMAN_RUBIK_CONTRACT.status === 'UNSUPPORTED');
  return ok;
}
