/** F07 x F09 — authorization, tenant isolation and distribution rules around BlobStore/S3. Reuses F09 `assetUsable`; does not change F02/F06/F08/F09 contracts. A service (F08) mounts these methods; identity comes from F09 `resolveIdentity`. */
import { join } from 'node:path';
import { AssetError, BlobStore, modelLimitBytes, type AssetManifest, type AssetRepresentation, type IngestMeta } from './assets.js';
import { assetUsable } from './security.js';
import { type S3Adapter, syncToCloud } from './s3-adapter.js';
import type { Actor, Role } from './store.js';

const TENANT = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const NOT_FOUND = (): AssetError => new AssetError('not-found', 'unknown asset'); // identical for "absent" and "other tenant's"
const has = (a: Actor, ...r: Role[]): boolean => a.roles.some((x) => x === 'owner' || r.includes(x));
export interface AssetAuditEvent { at: string; actor: string; tenant: string; action: string; digest: string; ok: boolean; detail: string }
export interface CloudBindings { priv: (tenant: string) => S3Adapter; playback?: (tenant: string) => S3Adapter }

export class AssetAccess {
  readonly audit: AssetAuditEvent[] = [];
  private stores = new Map<string, BlobStore>();
  /** Re-read manifests written by another process. */
  refresh(): void { this.stores.clear(); }
  constructor(root: string, private readonly cloud?: CloudBindings, private readonly now: () => string = () => new Date().toISOString(), private readonly dirFor: (tenant: string) => string = (t) => join(root, 'tenants', t)) {}

  /** One store per tenant: same bytes in two tenants are two independent objects, so dedup never reveals another tenant's content. */
  private store(tenant: string): BlobStore {
    if (!TENANT.test(tenant)) throw new AssetError('tenant', 'bad tenant id');
    let s = this.stores.get(tenant); if (!s) { s = new BlobStore(this.dirFor(tenant), { maxGlbBytes: modelLimitBytes() }); this.stores.set(tenant, s); } return s;
  }
  private log(a: Actor, tenant: string, action: string, digest: string, ok: boolean, detail: string): void { this.audit.push({ at: this.now(), actor: a.id, tenant, action, digest, ok, detail }); }
  private deny(a: Actor, tenant: string, action: string, digest: string, code: string, msg: string): never { this.log(a, tenant, action, digest, false, msg); throw new AssetError(code, msg); }
  private get(tenant: string, digest: string): AssetManifest { try { return this.store(tenant).manifest(digest); } catch (e) { if (e instanceof AssetError && (e.code === 'not-found' || e.code === 'digest')) throw NOT_FOUND(); throw e; } }

  /** Contributor submits bytes; always lands quarantined. Response never says whether the digest existed. */
  submit(a: Actor, tenant: string, bytes: Uint8Array, meta: IngestMeta): AssetManifest {
    if (!has(a, 'contributor')) this.deny(a, tenant, 'submit', '', 'forbidden', 'role cannot submit assets');
    const m = this.store(tenant).ingest(bytes, { ...meta, submittedBy: a.id });
    this.log(a, tenant, 'submit', m.digest, true, 'quarantined'); return m;
  }
  /** A derived variant of an existing asset: quarantined, same or narrower rights, lineage kept. */
  derive(a: Actor, tenant: string, originDigest: string, bytes: Uint8Array, v: { representation: AssetRepresentation; tool: string; toolVersion: string }): AssetManifest {
    if (!has(a, 'contributor')) this.deny(a, tenant, 'derive', originDigest, 'forbidden', 'role cannot submit assets');
    this.get(tenant, originDigest);
    const m = this.store(tenant).addVariant(originDigest, bytes, { ...v, submittedBy: a.id });
    this.log(a, tenant, 'derive', m.digest, true, `from ${originDigest.slice(0, 12)}`);
    return m;
  }
  /** Inspect: contributors see their own tenant's manifest; the public sees nothing but published, redistributable assets. */
  inspect(a: Actor, tenant: string, digest: string): AssetManifest {
    const m = this.get(tenant, digest);
    if (!has(a, 'contributor', 'reviewer', 'publisher') && !(m.state === 'published' && assetUsable(m, 'commercial-playback').ok)) throw NOT_FOUND();
    return m;
  }
  /** Same visibility as inspect for non-public callers: the tenant's asset list (contributor, reviewer, publisher or owner only). */
  list(a: Actor, tenant: string): AssetManifest[] {
    if (!has(a, 'contributor', 'reviewer', 'publisher')) this.deny(a, tenant, 'list', '', 'forbidden', 'role cannot list assets');
    return this.store(tenant).list();
  }
  /** Audit trail for this tenant (owner, reviewer or publisher). */
  auditFor(a: Actor, tenant: string): AssetAuditEvent[] {
    if (!has(a, 'reviewer', 'publisher')) this.deny(a, tenant, 'audit', '', 'forbidden', 'role cannot read the asset audit');
    return this.audit.filter((e) => e.tenant === tenant).slice(-100);
  }
  /** Review: reviewer approves/rejects (never their own submission); publisher publishes/revokes. Rights gates live in BlobStore.setState + F09 assetUsable. */
  review(a: Actor, tenant: string, digest: string, to: 'approved' | 'published' | 'revoked' | 'quarantined', reason: string): AssetManifest {
    const m = this.get(tenant, digest);
    const need: Role[] = to === 'approved' || to === 'quarantined' ? ['reviewer'] : ['publisher'];
    if (!has(a, ...need)) this.deny(a, tenant, `review:${to}`, digest, 'forbidden', `role cannot move asset to ${to}`);
    if (to === 'approved' && m.submittedBy === a.id) this.deny(a, tenant, 'review:approved', digest, 'self-review', 'cannot approve your own submission');
    if (to === 'published') { const u = assetUsable({ rights: m.rights, state: 'approved' }, 'commercial-playback'); if (!u.ok) this.deny(a, tenant, 'review:published', digest, 'rights', u.problems.join('; ')); }
    const r = this.store(tenant).setState(digest, to); this.log(a, tenant, `review:${to}`, digest, true, reason.slice(0, 200)); return r;
  }
  /** Private (intelligence-side) read for authors/reviewers in the same tenant. */
  readPrivate(a: Actor, tenant: string, digest: string): Uint8Array {
    if (!has(a, 'contributor', 'reviewer', 'publisher')) this.deny(a, tenant, 'read-private', digest, 'forbidden', 'role cannot read private assets');
    const m = this.get(tenant, digest); const b = this.store(tenant).readBlob(m.digest); if (!b) throw NOT_FOUND();
    this.log(a, tenant, 'read-private', digest, true, ''); return b;
  }
  /** Public playback bytes require published state AND explicit redistribution permission (display alone never permits download). */
  readPlayback(tenant: string, digest: string): Uint8Array {
    const m = this.get(tenant, digest);
    const ok = assetUsable(m, 'commercial-playback').ok && assetUsable(m, 'redistribution').ok && m.state === 'published';
    if (!ok) throw NOT_FOUND();
    return this.store(tenant).readPublic(digest);
  }
  /** Presigned URL for playback bytes: same gate as readPlayback, so revoked/unpublished/non-redistributable assets get none. */
  presign(a: Actor | undefined, tenant: string, digest: string, ttlSeconds = 300): string {
    const m = this.get(tenant, digest);
    if (m.state !== 'published' || !assetUsable(m, 'commercial-playback').ok || !assetUsable(m, 'redistribution').ok) { if (a) this.log(a, tenant, 'presign', digest, false, `state ${m.state}`); throw NOT_FOUND(); }
    if (!this.cloud?.playback) throw new AssetError('cloud', 'no playback bucket configured');
    const url = this.cloud.playback(tenant).presignGet(digest, ttlSeconds); if (a) this.log(a, tenant, 'presign', digest, true, `ttl<=${Math.min(ttlSeconds, 900)}s`); return url;
  }
  /** Publisher-only, explicit. Playback bucket only receives published + redistributable assets (enforced in syncToCloud). */
  async sync(a: Actor, tenant: string): Promise<{ private: number; playback: number }> {
    if (!has(a, 'publisher')) this.deny(a, tenant, 'sync', '', 'forbidden', 'role cannot sync to cloud');
    if (!this.cloud) throw new AssetError('cloud', 'cloud not configured (local mode)');
    const s = this.store(tenant), live = s.list().filter((m) => m.state !== 'revoked');
    const r = await syncToCloud(live, (d) => s.readBlob(d), this.cloud.priv(tenant), this.cloud.playback?.(tenant));
    this.log(a, tenant, 'sync', '', true, JSON.stringify(r)); return r;
  }
}
