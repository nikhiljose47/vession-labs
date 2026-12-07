/**
 * Private character library (AM04/AM05, ADR 0081). Development-only and never shipped: it holds the semantic rig profile
 * (stable roles -> source joints), the action library (revisioned, rights-approved clips) and the authoring-side resolver.
 * The renderer knows none of this; a lesson carries only integers (`MODEL` version 3 and `CLIP` tracks), which is the
 * "playback projection". Nothing here is specific to one asset family: names come from the data files in knowledge/characters.
 */
/** The part of the runtime's skinned-model summary this library reads (structural, so tooling need not import the runtime). */
export interface SkinnedGlbSummary { joints: number; jointNames: string[]; jointParents: number[]; clips: { name: string; seconds: number; channels: number }[] }

export interface RigProfile {
  schema: 'vession.rig-profile/1'; rigId: string; roleSet: string; assetId: string; assetRevision: number; units: 'metres';
  axes: { up: string; forward: string }; rootMotion: string; requiredRoles: string[]; roles: Record<string, string>;
  anchors: Record<string, { role: string; offset: [number, number, number]; note: string }>;
  jointLimits: Record<string, unknown> | null; restPose: Record<string, { t: number[]; r: number[] }>;
}
export interface CharacterAsset {
  schema: 'vession.character-asset/1'; assetId: string; revision: number; rigId: string; sha256: string; bytes: number; triangles: number; joints: number;
  rights: { sourceLicence: string; commercialUse: string; trainingUse: string; consent: string; approvedForUse: boolean };
  /** AD05: the character family, its quality profile and whether it has individual finger joints. */
  family?: string; quality?: 'desktop' | 'mobile' | 'both'; fingers?: boolean;
}
export interface ActionDef {
  id: string; label: string; revision: number; rigId: string; assetId: string; assetRevision: number; clip: string;
  source: { pack: string; clip: string; range: [number, number] }; durationSeconds: number; loop: boolean; rootMotion: boolean;
  /** AD05: the motion moves individual fingers; a rig without them must not play it. */
  needsFingers?: boolean; contactIntent: string; phases: { label: string; from: number; to: number }[]; limitations: string[];
}
export interface ActionLibrary { schema: 'vession.action-library/1'; library: string; revision: number; actions: ActionDef[] }
export interface Diagnostic { code: string; message: string }

/**
 * Check a rig profile against the skeleton a validated GLB actually holds. Rejects missing required roles, a role naming a
 * joint the file does not have, a joint name that is ambiguous in the file, two roles on one joint, and a cyclic parent chain.
 */
export function checkRigProfile(profile: RigProfile, skin: SkinnedGlbSummary): Diagnostic[] {
  const out: Diagnostic[] = [];
  const count = new Map<string, number>();
  for (const n of skin.jointNames) count.set(n, (count.get(n) ?? 0) + 1);
  for (const role of profile.requiredRoles) if (!profile.roles[role]) out.push({ code: 'ROLE_MISSING', message: `required role "${role}" is not mapped` });
  const used = new Map<string, string>();
  for (const [role, joint] of Object.entries(profile.roles)) {
    const n = count.get(joint) ?? 0;
    if (n === 0) out.push({ code: 'JOINT_UNKNOWN', message: `role "${role}" names joint "${joint}", which the skeleton does not have` });
    else if (n > 1) out.push({ code: 'JOINT_AMBIGUOUS', message: `joint name "${joint}" (role "${role}") appears ${n} times in the skeleton` });
    const other = used.get(joint);
    if (other) out.push({ code: 'ROLE_DUPLICATE', message: `roles "${other}" and "${role}" both map to joint "${joint}"` });
    used.set(joint, role);
  }
  for (const [id, a] of Object.entries(profile.anchors)) if (!profile.roles[a.role]) out.push({ code: 'ANCHOR_ROLE', message: `anchor "${id}" uses unmapped role "${a.role}"` });
  skin.jointParents.forEach((_, start) => {
    let at = start, steps = 0;
    while (at !== -1 && steps++ <= skin.joints) at = skin.jointParents[at]!;
    if (at !== -1) out.push({ code: 'PARENT_CYCLE', message: `joint ${start} has a cyclic parent chain` });
  });
  if (skin.joints !== Object.keys(profile.restPose).length) out.push({ code: 'REST_POSE', message: `the profile records ${Object.keys(profile.restPose).length} rest transforms for ${skin.joints} joints` });
  return out;
}

/** Resolve a stable anchor to its joint and offset. The offset is in the joint's own frame; it is a pose label, not a contact point. */
export function resolveAnchor(profile: RigProfile, skin: SkinnedGlbSummary, anchorId: string): { joint: string; jointIndex: number; offset: [number, number, number] } | Diagnostic {
  const a = profile.anchors[anchorId];
  if (!a) return { code: 'ANCHOR_UNKNOWN', message: `anchor "${anchorId}" is not defined for rig ${profile.rigId}` };
  const joint = profile.roles[a.role]!;
  const jointIndex = skin.jointNames.indexOf(joint);
  return jointIndex < 0 ? { code: 'JOINT_UNKNOWN', message: `anchor "${anchorId}": joint "${joint}" is not in the skeleton` } : { joint, jointIndex, offset: a.offset };
}

export interface ActionRequest { actionId: string; rigId: string; assetId: string; assetRevision: number; actionRevision?: number }
export interface ResolvedAction { action: ActionDef; clipIndex: number; durationTicks: number }

/**
 * Authoring-side action resolver. Exact rig, asset and (optionally) action revision must match, the asset's rights must be
 * approved, and the clip must exist in the validated file. Anything else is a diagnostic naming the cause; nothing is guessed,
 * substituted or retargeted.
 */
export function resolveAction(library: ActionLibrary, asset: CharacterAsset, skin: SkinnedGlbSummary, req: ActionRequest, tickMs = 100): { ok: true; value: ResolvedAction } | { ok: false; diagnostics: Diagnostic[] } {
  const action = library.actions.find((a) => a.id === req.actionId);
  if (!action) return { ok: false, diagnostics: [{ code: 'ACTION_UNKNOWN', message: `no action "${req.actionId}" in library ${library.library}` }] };
  const d: Diagnostic[] = [];
  if (action.rigId !== req.rigId) d.push({ code: 'RIG_INCOMPATIBLE', message: `action "${action.id}" is for rig ${action.rigId}, not ${req.rigId}; retargeting is not supported` });
  if (asset.assetId !== req.assetId || action.assetId !== req.assetId) d.push({ code: 'ASSET_MISMATCH', message: `action "${action.id}" is authored on asset ${action.assetId}, not ${req.assetId}` });
  if (action.assetRevision !== req.assetRevision || asset.revision !== req.assetRevision) d.push({ code: 'ASSET_REVISION', message: `action "${action.id}" needs asset revision ${action.assetRevision}; asked for ${req.assetRevision}, library holds ${asset.revision}` });
  if (req.actionRevision !== undefined && req.actionRevision !== action.revision) d.push({ code: 'ACTION_REVISION', message: `action "${action.id}" is at revision ${action.revision}; asked for ${req.actionRevision}` });
  if (!asset.rights.approvedForUse) d.push({ code: 'RIGHTS', message: `asset ${asset.assetId} is not approved for use` });
  const clipIndex = skin.clips.findIndex((c) => c.name === action.clip);
  if (clipIndex < 0) d.push({ code: 'CLIP_MISSING', message: `clip "${action.clip}" is not in the validated model` });
  else if (Math.abs(skin.clips[clipIndex]!.seconds - action.durationSeconds) > 0.01) d.push({ code: 'CLIP_DURATION', message: `clip "${action.clip}" lasts ${skin.clips[clipIndex]!.seconds.toFixed(3)} s; the library says ${action.durationSeconds}` });
  if (d.length) return { ok: false, diagnostics: d };
  return { ok: true, value: { action, clipIndex, durationTicks: Math.max(1, Math.round((action.durationSeconds * 1000) / tickMs)) } };
}

export interface ActionStep { actionId: string; fromTick: number; /** Ticks to play; defaults to one clip length. */ durationTicks?: number; speedMilli?: number; offsetMs?: number; loop?: boolean }
export interface ClipEvent { tick: number; op: 'SPATIAL_TRACK'; id: string; track: 'CLIP'; duration: number; params: [number, number, number, number] }

/**
 * Lower an ordered action sequence on one character into `CLIP` track events (the playback projection). Steps may not
 * overlap (the validator would refuse them too), the speed is bounded, and a looping clip is only asked to loop if the
 * library says it loops. Root motion is never requested: every library action is in place.
 */
export function actionSequence(library: ActionLibrary, asset: CharacterAsset, skin: SkinnedGlbSummary, object: { id: string; rigId: string; assetRevision: number }, steps: ActionStep[]): { ok: true; events: ClipEvent[] } | { ok: false; diagnostics: Diagnostic[] } {
  const events: ClipEvent[] = [], diagnostics: Diagnostic[] = [];
  let busyUntil = 0;
  for (const step of steps) {
    const r = resolveAction(library, asset, skin, { actionId: step.actionId, rigId: object.rigId, assetId: asset.assetId, assetRevision: object.assetRevision });
    if (!r.ok) { diagnostics.push(...r.diagnostics); continue; }
    const speed = step.speedMilli ?? 1000;
    if (!(speed >= 0 && speed <= 4000)) { diagnostics.push({ code: 'SPEED', message: `speed ${speed} is outside 0..4000 milli-x` }); continue; }
    const duration = step.durationTicks ?? r.value.durationTicks;
    if (step.fromTick < busyUntil) diagnostics.push({ code: 'OVERLAP', message: `action "${step.actionId}" starts at tick ${step.fromTick} while the previous one runs until ${busyUntil}; one clip owns the skeleton at a time` });
    if (step.loop === true && !r.value.action.loop) diagnostics.push({ code: 'NOT_LOOPABLE', message: `action "${step.actionId}" is not a loop` });
    busyUntil = step.fromTick + duration;
    events.push({ tick: step.fromTick, op: 'SPATIAL_TRACK', id: object.id, track: 'CLIP', duration, params: [r.value.clipIndex, speed, (step.loop ?? r.value.action.loop) ? 1 : 0, step.offsetMs ?? 0] });
  }
  return diagnostics.length ? { ok: false, diagnostics } : { ok: true, events };
}

/** AD05: the same clips on a derived or retargeted variant. Only clips the variant file holds are offered. */
export function variantActions(library: ActionLibrary, variant: CharacterAsset & { clips: string[] }): ActionLibrary {
  return { ...library, actions: library.actions.filter((a) => variant.clips.includes(a.clip) && (!a.needsFingers || variant.fingers === true))
    .map((a) => ({ ...a, rigId: variant.rigId, assetId: variant.assetId, assetRevision: variant.revision, limitations: [...a.limitations, 'variant motion is unreviewed'] })) };
}

/** Joint budgets of the two playback profiles (the runtime draws bone lines above them, ADR 0081). */
export const PROFILE_JOINTS = { desktop: 80, mobile: 40 } as const;

/**
 * AD05: pick a variant for a device profile without silently losing an interaction. A motion that needs fingers only gets a rig
 * with fingers that also fits the joint budget; otherwise the named alternative motion is used, or the request is refused.
 */
export function selectCharacter<T extends CharacterAsset>(variants: readonly T[], req: { profile: keyof typeof PROFILE_JOINTS; action: ActionDef; alternative?: ActionDef }): { ok: true; asset: T; action: ActionDef } | { ok: false; diagnostics: Diagnostic[] } {
  for (const action of [req.action, ...(req.alternative ? [req.alternative] : [])]) {
    const fit = variants.filter((v) => v.joints <= PROFILE_JOINTS[req.profile] && v.rights.approvedForUse && (!action.needsFingers || v.fingers === true));
    const asset = fit.find((v) => v.quality === req.profile) ?? fit.find((v) => v.quality === 'both') ?? fit[0];
    if (asset) return { ok: true, asset, action };
  }
  return { ok: false, diagnostics: [{ code: 'UNSUPPORTED_ON_PROFILE', message: `action "${req.action.id}" needs ${req.action.needsFingers ? 'finger joints' : 'a character'} that no approved variant provides within ${PROFILE_JOINTS[req.profile]} joints (${req.profile})` }] };
}
