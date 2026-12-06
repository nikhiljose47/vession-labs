/** F06/F09 — provider-independent identity for the Intelligence service. Firebase Auth is the first production provider (verified with node:crypto, no SDK).
 *  Local roster mode stays for development/offline use and is refused when VESSION_ENV=production. */
import { createHash, createPublicKey, createVerify, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Actor, Role } from './store.js';

export const ALL_ROLES: Role[] = ['owner', 'contributor', 'reviewer', 'publisher', 'evaluator', 'public'];
/** A verified external identity. Only a provider may construct one, after checking a credential. */
export interface Identity { provider: string; uid: string; email?: string; emailVerified: boolean }
export class AuthError extends Error { constructor(public code: string, msg: string, public status = 401) { super(msg); } }

/** Provider contract: turn the request's credential into a verified identity, or throw AuthError. */
export interface AuthProvider { readonly name: string; readonly production: boolean; verify(headers: Record<string, string | string[] | undefined>): Promise<Identity> }

// ---------- Firebase ID token verification (RS256, Google securetoken certs) ----------
export type CertFetcher = () => Promise<Record<string, string>>;
const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const b64u = (s: string): Buffer => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export function liveCertFetcher(): CertFetcher {
  let cache: { at: number; ttl: number; certs: Record<string, string> } | undefined;
  return async () => {
    if (cache && Date.now() - cache.at < cache.ttl) return cache.certs;
    const r = await fetch(CERT_URL);
    if (!r.ok) throw new AuthError('certs', `could not fetch signing certificates (${r.status})`, 503);
    const m = /max-age=(\d+)/.exec(r.headers.get('cache-control') ?? '');
    cache = { at: Date.now(), ttl: Math.min(Number(m?.[1] ?? 3600), 86400) * 1000, certs: (await r.json()) as Record<string, string> };
    return cache.certs;
  };
}

export class FirebaseAuthProvider implements AuthProvider {
  readonly name = 'firebase'; readonly production = true;
  constructor(private readonly projectId: string, private readonly certs: CertFetcher = liveCertFetcher(), private readonly now: () => number = () => Math.floor(Date.now() / 1000)) {
    if (!/^[a-z0-9-]{4,64}$/.test(projectId)) throw new Error('invalid Firebase project id');
  }
  async verify(headers: Record<string, string | string[] | undefined>): Promise<Identity> {
    const h = String(headers['authorization'] ?? '');
    if (!h.startsWith('Bearer ')) throw new AuthError('no-token', 'sign in required');
    const token = h.slice(7).trim();
    const parts = token.split('.');
    if (parts.length !== 3 || token.length > 4096) throw new AuthError('bad-token', 'malformed token');
    let head: { alg?: string; kid?: string }, p: Record<string, unknown>;
    try { head = JSON.parse(b64u(parts[0] as string).toString('utf8')); p = JSON.parse(b64u(parts[1] as string).toString('utf8')); } catch { throw new AuthError('bad-token', 'malformed token'); }
    if (head.alg !== 'RS256' || !head.kid) throw new AuthError('bad-token', 'unsupported token algorithm');
    const pem = (await this.certs())[head.kid];
    if (!pem) throw new AuthError('bad-token', 'unknown signing key');
    const ok = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(createPublicKey(pem), b64u(parts[2] as string));
    if (!ok) throw new AuthError('bad-token', 'signature check failed');
    const t = this.now(), skew = 300;
    if (p.aud !== this.projectId || p.iss !== `https://securetoken.google.com/${this.projectId}`) throw new AuthError('bad-token', 'wrong audience or issuer');
    if (typeof p.exp !== 'number' || p.exp <= t) throw new AuthError('expired', 'token expired');
    if (typeof p.iat !== 'number' || p.iat > t + skew || typeof p.auth_time !== 'number' || p.auth_time > t + skew) throw new AuthError('bad-token', 'token issued in the future');
    if (typeof p.sub !== 'string' || !p.sub || p.sub.length > 128) throw new AuthError('bad-token', 'missing subject');
    return { provider: 'firebase', uid: p.sub, email: typeof p.email === 'string' ? p.email.toLowerCase() : undefined, emailVerified: p.email_verified === true };
  }
}

// ---------- Registry: permanent contributor IDs, roles, status, invitations, audit ----------
export type UserStatus = 'active' | 'suspended' | 'revoked';
export interface UserRecord { contributorId: string; provider: string; uid: string; email?: string; roles: Role[]; status: UserStatus; invitedBy: string; createdAt: string; statusReason?: string }
export interface Invitation { id: string; emailHash: string; roles: Role[]; invitedBy: string; createdAt: string; expiresAt: string; tokenHash: string; used?: boolean }
export interface AuthEvent { at: string; actor: string; event: string; subject: string; detail: string }
interface Reg { schemaVersion: 1; users: UserRecord[]; invitations: Invitation[]; audit: AuthEvent[] }
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class UserRegistry {
  private d: Reg = { schemaVersion: 1, users: [], invitations: [], audit: [] };
  constructor(private readonly path: string, private readonly now: () => string = () => new Date().toISOString(), private readonly bootstrapOwnerEmail = '') {
    if (existsSync(path)) { const x = JSON.parse(readFileSync(path, 'utf8')) as Reg; if (x.schemaVersion !== 1) throw new Error('unknown registry version'); this.d = x; }
  }
  private save(): void { writeFileSync(this.path + '.tmp', JSON.stringify(this.d)); renameSync(this.path + '.tmp', this.path); }
  private log(actor: string, event: string, subject: string, detail: string): void { this.d.audit.push({ at: this.now(), actor, event, subject, detail }); }
  find(provider: string, uid: string): UserRecord | undefined { return this.d.users.find((u) => u.provider === provider && u.uid === uid); }
  byId(id: string): UserRecord | undefined { return this.d.users.find((u) => u.contributorId === id); }
  /** Registered, active identity -> Actor keyed by the permanent contributor id. Suspended/revoked/unregistered -> undefined. Checked on every request. */
  actorFor(i: Identity): Actor | undefined {
    const u = this.find(i.provider, i.uid);
    return u && u.status === 'active' ? { id: u.contributorId, roles: u.roles } : undefined;
  }
  isOwner(a: Actor): boolean { return a.roles.includes('owner') && this.byId(a.id)?.status === 'active'; }
  /** Invitation-only onboarding. The token is returned once and stored only as a hash. */
  invite(by: Actor, email: string, roles: Role[], ttlHours = 168): { id: string; token: string; expiresAt: string } {
    if (!this.isOwner(by)) throw new AuthError('forbidden', 'owner only', 403);
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]{1,64}@[^@\s]{1,255}$/.test(e)) throw new AuthError('invalid', 'invalid email', 400);
    const r = roles.filter((x) => ALL_ROLES.includes(x) && x !== 'public');
    if (!r.length) throw new AuthError('invalid', 'at least one role is required', 400);
    const token = randomBytes(24).toString('base64url'), id = 'inv-' + randomBytes(5).toString('hex');
    const expiresAt = new Date(Date.parse(this.now()) + ttlHours * 3600_000).toISOString();
    this.d.invitations.push({ id, emailHash: sha(e), roles: r, invitedBy: by.id, createdAt: this.now(), expiresAt, tokenHash: sha(token) });
    this.log(by.id, 'invite', id, `roles ${r.join(',')}`); this.save();
    return { id, token, expiresAt };
  }
  /** An authenticated identity with a verified email redeems an invitation (or, once, the configured bootstrap owner). Roles come only from the invitation. */
  claim(i: Identity, token: string): UserRecord {
    const existing = this.find(i.provider, i.uid);
    if (existing) throw new AuthError('exists', 'this account is already registered', 409);
    if (!i.email || !i.emailVerified) throw new AuthError('email', 'a verified email is required to join', 403);
    let roles: Role[] | undefined, invitedBy = 'bootstrap', invId = 'bootstrap';
    if (!this.d.users.some((u) => u.roles.includes('owner') && u.status === 'active') && this.bootstrapOwnerEmail && i.email === this.bootstrapOwnerEmail.toLowerCase()) roles = ['owner', 'contributor', 'reviewer', 'publisher'];
    else {
      const inv = this.d.invitations.find((x) => !x.used && same(x.tokenHash, sha(String(token))));
      if (!inv || Date.parse(inv.expiresAt) < Date.parse(this.now()) || !same(inv.emailHash, sha(i.email))) throw new AuthError('invitation', 'invitation invalid, used, expired or for another email', 403);
      inv.used = true; roles = inv.roles; invitedBy = inv.invitedBy; invId = inv.id;
    }
    const u: UserRecord = { contributorId: 'c-' + randomBytes(8).toString('hex'), provider: i.provider, uid: i.uid, email: i.email, roles, status: 'active', invitedBy, createdAt: this.now() };
    this.d.users.push(u); this.log(u.contributorId, 'claim', invId, `roles ${roles.join(',')}`); this.save();
    return u;
  }
  private owners(): number { return this.d.users.filter((u) => u.status === 'active' && u.roles.includes('owner')).length; }
  setStatus(by: Actor, id: string, status: UserStatus, reason: string): UserRecord {
    if (!this.isOwner(by)) throw new AuthError('forbidden', 'owner only', 403);
    const u = this.byId(id); if (!u) throw new AuthError('not-found', 'no such contributor', 404);
    if (!reason) throw new AuthError('invalid', 'a reason is required', 400);
    if (status !== 'active' && u.roles.includes('owner') && u.status === 'active' && this.owners() <= 1) throw new AuthError('invalid', 'cannot remove the last active owner', 400);
    this.log(by.id, status, id, reason); u.status = status; u.statusReason = reason; this.save(); return u;
  }
  setRoles(by: Actor, id: string, roles: Role[], reason: string): UserRecord {
    if (!this.isOwner(by)) throw new AuthError('forbidden', 'owner only', 403);
    const u = this.byId(id); if (!u) throw new AuthError('not-found', 'no such contributor', 404);
    const r = roles.filter((x) => ALL_ROLES.includes(x) && x !== 'public');
    if (!r.length || !reason) throw new AuthError('invalid', 'roles and a reason are required', 400);
    if (u.roles.includes('owner') && !r.includes('owner') && u.status === 'active' && this.owners() <= 1) throw new AuthError('invalid', 'cannot remove the last active owner', 400);
    this.log(by.id, 'roles', id, `${u.roles.join(',')} -> ${r.join(',')}: ${reason}`); u.roles = r; this.save(); return u;
  }
  list(by: Actor): { users: UserRecord[]; invitations: Omit<Invitation, 'tokenHash' | 'emailHash'>[]; audit: AuthEvent[] } {
    if (!this.isOwner(by)) throw new AuthError('forbidden', 'owner only', 403);
    return { users: this.d.users, invitations: this.d.invitations.map((x) => ({ id: x.id, roles: x.roles, invitedBy: x.invitedBy, createdAt: x.createdAt, expiresAt: x.expiresAt, used: x.used })), audit: this.d.audit.slice(-200) };
  }
}
