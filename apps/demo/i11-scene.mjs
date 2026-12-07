// I11 demo scene (dev only): the ONE definition of the articulated and rigid writers, used by the lesson builder, the node proof and the browser host.
// A figure's two hands (real Rig + two-bone IK adapter) hold a towel; a ball (real rigid solver) slides along a shelf into it. The cloth names what it
// follows by canonical id in its spec (`h.gripL`, `h.gripR`, `ball`); no positions are copied between the three.
export const I11_TICKS = 60;
export function i11Writers(W, rigs) {
  const rig = W.Rig.from(rigs.humanoidRig({ id: 'h' }));
  // hand targets as a function of the lesson tick: lower, then lift
  const target = (sx, tick) => { const u = Math.min(1, Math.max(0, (tick - 15) / 30)); return [sx * 0.35, 1.3 - 0.18 * Math.sin(u * Math.PI), 0.35]; };
  const base = (tick) => {
    let pose = W.NEUTRAL;
    for (const [s, sx] of [['L', 1], ['R', -1]]) {
      const r = W.twoBoneIK(rig, pose, { upper: `upperArm${s}`, lower: `forearm${s}`, effector: `grip${s}` }, target(sx, tick), { pole: [sx * 0.4, -1, -0.2], flex: [0, 2.5] });
      if (!r.reachable || r.residual > 1e-6) throw new Error(`hand ${s} cannot reach its target at tick ${tick} (residual ${r.residual.toFixed(3)} m)`);
      pose = r.pose;
    }
    return pose;
  };
  const rigid = W.rigidAdapter({ bodies: [
    { id: 'shelf', mode: 'static', shape: { kind: 'box', half: [0.5, 0.05, 0.9] }, position: [0, 0.5, 0.7], friction: 0.02 },
    { id: 'ball', mode: 'dynamic', shape: { kind: 'sphere', radius: 0.15 }, mass: 1, position: [0, 0.7, 1.2], velocity: [0, 0, -0.6], friction: 0.02 },
  ] });
  return { articulated: W.articulatedAdapter(rig, { base }), rigid, rig, base };
}
/** The coupled world for a parsed world-coupled cloth spec at a solver profile. `C` is `@vession/runtime/cloth`. */
export function i11World(W, C, rigs, spec, profileId, asset) {
  const p = C.CLOTH_PROFILES[profileId];
  const cloth = W.clothAdapter(C.clothConfigFor(spec, p.resolution, p.substeps, p.iterations));
  const { articulated, rigid } = i11Writers(W, rigs);
  const driver = W.createCoupledWorld({ writers: [articulated, rigid], cloth, asset, allow: Object.fromEntries(spec.interactive.map((r) => [r.key, [r.min, r.max]])) });
  return { driver, cloth };
}
