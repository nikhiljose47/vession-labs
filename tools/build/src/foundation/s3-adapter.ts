/** F07 — S3-compatible (Cloudflare R2) object adapter, no SDK. Server-side credentials only. Live R2 behaviour is NOT RUN; signing is checked against AWS reference vectors. */
import { createHash, createHmac } from 'node:crypto';
import { AssetError, type AssetManifest } from './assets.js';

export interface S3Config { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region?: string; /** key prefix, e.g. "t/<tenant>/" */ prefix?: string; /** extra permitted host suffixes beyond .r2.cloudflarestorage.com (trusted server config only) */ allowedHostSuffixes?: string[] }
const hex = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');
const hmac = (k: Buffer | string, d: string): Buffer => createHmac('sha256', k).update(d).digest();
const enc = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const stamp = (d: Date): string => d.toISOString().replace(/[:-]|\.\d{3}/g, '');
export const R2_HOST_SUFFIX = '.r2.cloudflarestorage.com';

/** Pure SigV4 core (exported so it can be checked against the official AWS examples). `query` is the already-canonical query string. */
export function sigV4(o: { method: string; path: string; query: string; headers: Record<string, string>; payloadHash: string; region: string; service: string; amzDate: string; secret: string }): { signature: string; signedHeaders: string; scope: string; canonicalRequest: string } {
  const names = Object.keys(o.headers).map((n) => n.toLowerCase()).sort(), lc = Object.fromEntries(Object.entries(o.headers).map(([k, v]) => [k.toLowerCase(), v.trim()]));
  const signedHeaders = names.join(';'), date = o.amzDate.slice(0, 8), scope = `${date}/${o.region}/${o.service}/aws4_request`;
  const canonicalRequest = [o.method, o.path, o.query, ...names.map((n) => `${n}:${lc[n]}`), '', signedHeaders, o.payloadHash].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + o.secret, date), o.region), o.service), 'aws4_request');
  const signature = createHmac('sha256', key).update(['AWS4-HMAC-SHA256', o.amzDate, scope, hex(canonicalRequest)].join('\n')).digest('hex');
  return { signature, signedHeaders, scope, canonicalRequest };
}

/** Validate a cloud endpoint taken from trusted server config: https, no credentials/path/query, host on the allowlist. */
export function checkEndpoint(endpoint: string, extraSuffixes: string[] = []): URL {
  let u: URL; try { u = new URL(endpoint); } catch { throw new AssetError('config', 'endpoint is not a URL'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) throw new AssetError('config', 'endpoint must be a bare https origin');
  const ok = [R2_HOST_SUFFIX, ...extraSuffixes].some((s) => u.hostname === s.replace(/^\./, '') || u.hostname.endsWith(s.startsWith('.') ? s : '.' + s));
  if (!ok) throw new AssetError('config', 'endpoint host is not on the trusted allowlist');
  return u;
}

/** Read config for 'PRIVATE' or 'PLAYBACK' from VESSION_R2_<ROLE>_* env vars (server side only). Undefined when unconfigured, so local mode stays the default. */
export function s3ConfigFromEnv(role: 'PRIVATE' | 'PLAYBACK', env: Record<string, string | undefined> = process.env): S3Config | undefined {
  const p = `VESSION_R2_${role}_`;
  const [endpoint, bucket, accessKeyId, secretAccessKey] = ['ENDPOINT', 'BUCKET', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY'].map((k) => env[p + k]);
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return undefined;
  const extra = (env.VESSION_R2_ALLOWED_HOST_SUFFIXES ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  checkEndpoint(endpoint, extra);
  return { endpoint: endpoint.replace(/\/$/, ''), bucket, accessKeyId, secretAccessKey, region: env[p + 'REGION'] ?? 'auto', allowedHostSuffixes: extra };
}

export class S3Adapter {
  constructor(private readonly c: S3Config, private readonly fetchFn: typeof fetch = fetch, private readonly now: () => Date = () => new Date()) { checkEndpoint(c.endpoint, c.allowedHostSuffixes); }
  private url(key: string): URL { return new URL(`${this.c.endpoint}/${this.c.bucket}/${((this.c.prefix ?? '') + key).split('/').map(enc).join('/')}`); }
  private async request(method: string, key: string, body?: Uint8Array, extra: Record<string, string> = {}): Promise<Response> {
    const u = this.url(key), t = stamp(this.now()), payload = hex(body ?? '');
    const h: Record<string, string> = { host: u.host, 'x-amz-content-sha256': payload, 'x-amz-date': t, ...extra };
    const s = sigV4({ method, path: u.pathname, query: '', headers: h, payloadHash: payload, region: this.c.region ?? 'auto', service: 's3', amzDate: t, secret: this.c.secretAccessKey });
    h.authorization = `AWS4-HMAC-SHA256 Credential=${this.c.accessKeyId}/${s.scope}, SignedHeaders=${s.signedHeaders}, Signature=${s.signature}`;
    // redirect:'error' — a redirect would carry signed requests to an untrusted host
    const r = await this.fetchFn(u, { method, headers: h, body: body as BodyInit | undefined, redirect: 'error' });
    if (r.status >= 300 && r.status < 400) throw new AssetError('cloud', 'unexpected redirect refused');
    return r;
  }
  /** Atomic create-if-absent. On 412 the existing object is downloaded and its digest verified before reporting 'exists'. */
  async putIfAbsent(digest: string, bytes: Uint8Array): Promise<'created' | 'exists'> {
    if (hex(bytes) !== digest) throw new AssetError('digest', 'refusing to upload bytes that do not match their digest');
    const r = await this.request('PUT', `blobs/${digest}`, bytes, { 'if-none-match': '*' });
    if (r.status === 412) { if (!(await this.get(digest))) throw new AssetError('cloud', 'conflict but object not readable'); return 'exists'; }
    if (!r.ok) throw new AssetError('cloud', `upload failed (${r.status})`);
    return 'created';
  }
  /** Integrity-verified download (throws if the stored bytes do not hash to their key). */
  async get(digest: string): Promise<Uint8Array | undefined> {
    const r = await this.request('GET', `blobs/${digest}`);
    if (r.status === 404) return undefined;
    if (!r.ok) throw new AssetError('cloud', `download failed (${r.status})`);
    const b = new Uint8Array(await r.arrayBuffer());
    if (hex(b) !== digest) throw new AssetError('integrity', 'cloud bytes failed integrity check');
    return b;
  }
  /** Manifest revisions are immutable: a conflict is accepted only if the stored revision is byte-identical. */
  async putManifestIfAbsent(digest: string, revision: number, m: AssetManifest): Promise<'created' | 'exists'> {
    const key = `manifests/${digest}/r${revision}.json`, body = new TextEncoder().encode(JSON.stringify(m));
    const r = await this.request('PUT', key, body, { 'if-none-match': '*' });
    if (r.status === 412) {
      const g = await this.request('GET', key);
      if (!g.ok || hex(new Uint8Array(await g.arrayBuffer())) !== hex(body)) throw new AssetError('conflict', 'manifest revision already exists with different content');
      return 'exists';
    }
    if (!r.ok) throw new AssetError('cloud', `manifest upload failed (${r.status})`);
    return 'created';
  }
  /** Short-lived presigned GET URL (1 s–15 min). LIMITATION: a URL already issued stays valid until it expires (at most 15 min) even if the asset is revoked afterwards; revocation only blocks NEW URLs. Callers must authorize first (see AssetAccess). */
  presignGet(digest: string, ttlSeconds = 300): string {
    const ttl = Math.min(Math.max(1, Math.floor(ttlSeconds)), 900), u = this.url(`blobs/${digest}`), t = stamp(this.now());
    const scope = `${t.slice(0, 8)}/${this.c.region ?? 'auto'}/s3/aws4_request`;
    const qs = [['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'], ['X-Amz-Credential', `${this.c.accessKeyId}/${scope}`], ['X-Amz-Date', t], ['X-Amz-Expires', String(ttl)], ['X-Amz-SignedHeaders', 'host']].map(([k, v]) => `${enc(k as string)}=${enc(v as string)}`).sort().join('&');
    const s = sigV4({ method: 'GET', path: u.pathname, query: qs, headers: { host: u.host }, payloadHash: 'UNSIGNED-PAYLOAD', region: this.c.region ?? 'auto', service: 's3', amzDate: t, secret: this.c.secretAccessKey });
    return `${u.origin}${u.pathname}?${qs}&X-Amz-Signature=${s.signature}`;
  }
}

/** Push a store's assets to the cloud. Called only by AssetAccess.sync after authorization; never automatic. Revoked and unpublishable assets never reach the playback bucket. */
export async function syncToCloud(list: AssetManifest[], read: (d: string) => Uint8Array | undefined, priv: S3Adapter, playback?: S3Adapter): Promise<{ private: number; playback: number }> {
  let p = 0, q = 0;
  for (const m of list) {
    const b = read(m.digest); if (!b) continue;
    if ((await priv.putIfAbsent(m.digest, b)) === 'created') p++;
    await priv.putManifestIfAbsent(m.digest, m.metadataRevision ?? 1, m);
    if (playback && m.state === 'published' && m.rights.permittedUses.includes('commercial-playback') && m.rights.permittedUses.includes('redistribution') && (await playback.putIfAbsent(m.digest, b)) === 'created') q++;
  }
  return { private: p, playback: q };
}
