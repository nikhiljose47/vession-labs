/** AD18 — rights gate for MP4 export, over the existing I14 distribution tracker.
 *  A private preview needs reference rights on whatever intelligence the lesson is known to use; a distributable file needs a named
 *  person's provenance declaration, passes the same closure as lesson packaging and is recorded against the file's digest. */
import { dependencyClosure, type DistributionEntry } from './distribution.js';
import { assessRights, type RightsDossier } from './security.js';
import { IntelService } from './service.js';

export interface VideoRightsRequest {
  intelDir: string; purpose: 'preview' | 'distribution';
  lesson: { lessonId: string; revision: number; locale: string; sha256: string };
  /** sha256 of every asset the lesson carries. */
  assetDigests: readonly string[];
  by?: string; noIntelligenceUsed?: boolean; records?: readonly string[];
}
export interface VideoRights { summary: string; record(videoSha256: string): void }

const KEY = /^[a-z0-9][a-z0-9._-]*@\d+$/i;

export function videoRights(o: VideoRightsRequest): VideoRights {
  const distributing = o.purpose === 'distribution';
  const declared = [...(o.records ?? [])];
  if (distributing) {
    if (!o.by) throw new Error('a distributable export needs --by <your name>');
    if (Boolean(o.noIntelligenceUsed) === declared.length > 0) throw new Error('a distributable export needs --no-intelligence or --records id@revision,... (not both, not neither)');
    const bad = declared.find((k) => !KEY.test(k));
    if (bad) throw new Error(`"${bad}" is not an exact id@revision key`);
  }
  const intel = new IntelService(o.intelDir).distributor(o.by ?? 'local-cli');
  const captured = intel.lineage(o.lesson.sha256);
  const capturedKeys = [...new Set(captured.flatMap((c) => c.keys))];
  const keys = [...new Set([...capturedKeys, ...declared])];
  const lookup = intel.lookup();
  const assets = o.assetDigests.filter((d) => lookup.asset(d));
  const unregistered = o.assetDigests.length - assets.length;
  const note = unregistered ? `; ${unregistered} asset(s) are not in the asset store, so their rights are not machine-checked` : '';

  if (!distributing) {
    const now = new Date().toISOString();
    const problems = [
      ...keys.flatMap((k) => { const s = lookup.record(k); return s ? assessRights(s.rights as RightsDossier | undefined, 'reference', now).problems.map((p) => `record ${k}: ${p}`) : [`record ${k}: missing`]; }),
      ...assets.flatMap((d) => { const m = lookup.asset(d)!; return [...(m.state === 'revoked' || m.state === 'quarantined' ? [`asset ${d.slice(0, 12)}: ${m.state}`] : []), ...assessRights(m.rights as RightsDossier, 'reference', now).problems.map((p) => `asset ${d.slice(0, 12)}: ${p}`)]; }),
    ];
    if (problems.length) throw new Error(`preview rights are missing: ${problems.slice(0, 5).join('; ')}`);
    return { summary: `private preview (not for distribution)${note}`, record: () => undefined };
  }

  const left = capturedKeys.filter((k) => !declared.includes(k));
  if (left.length) throw new Error(`the declaration omits records captured at generation (${left.join(', ')})`);
  if (o.noIntelligenceUsed && assets.length) throw new Error(`declared as using no intelligence, but the lesson ships ${assets.length} file(s) from the asset store`);
  const close = () => {
    const c = dependencyClosure(intel.lookup(), keys, assets, new Date().toISOString());
    if (c.problems.length) throw new Error(`this lesson may not be distributed: ${c.problems.slice(0, 5).join('; ')}`);
    return c;
  };
  close();
  return {
    summary: `distribution by ${o.by}${note}`,
    record: (videoSha256) => intel.locked(() => {
      const c = close(); // re-checked under the write lock, so a revocation cannot slip in
      const entry: DistributionEntry = {
        at: new Date().toISOString(), keys: c.keys, assets: c.assets, originals: c.originals, corrected: c.corrected, rights: c.rights,
        lessons: [{ lessonId: o.lesson.lessonId, revision: o.lesson.revision, locale: o.lesson.locale, lessonSha256: o.lesson.sha256, provenance: captured.length ? 'captured+declared' : 'declared', noIntelligenceUsed: !keys.length && !assets.length, declaredBy: o.by!, requestIds: captured.map((x) => x.requestId), keys, assets }],
      };
      intel.record(videoSha256, entry);
    }),
  };
}
