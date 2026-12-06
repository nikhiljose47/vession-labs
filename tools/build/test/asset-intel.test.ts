import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AssetAccess, AssetError, BlobStore, S3Adapter, checkEndpoint, sigV4 } from '../src/foundation/index.js';

const png = (n: number): Uint8Array => { const b = new Uint8Array(40); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 8, 0, 0, 0, 8]); b[30] = n; return b; };
const glb = (json: object): Uint8Array => { let j = new TextEncoder().encode(JSON.stringify(json)); if (j.length % 4) { const p = new Uint8Array(j.length + 4 - (j.length % 4)).fill(32); p.set(j); j = p; } const b = new Uint8Array(20 + j.length), dv = new DataView(b.buffer); dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, b.length, true); dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); b.set(j, 20); return b; };
const rights = { creator: 'in-house', license: 'owned', permittedUses: ['reference', 'commercial-playback', 'redistribution'] as never, evidence: 'generated in-house' };
const actor = (id: string, ...roles: string[]) => ({ id, roles: roles as never });
const tmp = (): string => mkdtempSync(join(tmpdir(), 'f07-'));

describe('F07 SigV4 against AWS reference examples', () => {
  it('header-signed GET', () => {
    const s = sigV4({ method: 'GET', path: '/test.txt', query: '', headers: { host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'x-amz-date': '20130524T000000Z' }, payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', region: 'us-east-1', service: 's3', amzDate: '20130524T000000Z', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' });
    expect(s.signature).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
  it('presigned GET', () => {
    const q = 'X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host';
    const s = sigV4({ method: 'GET', path: '/test.txt', query: q, headers: { host: 'examplebucket.s3.amazonaws.com' }, payloadHash: 'UNSIGNED-PAYLOAD', region: 'us-east-1', service: 's3', amzDate: '20130524T000000Z', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' });
    expect(s.signature).toBe('aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
  });
});

describe('F07 store', () => {
  it('ingests PNG/GLB, shares duplicate bytes, rejects bad input, blocks unknown rights', () => {
    const s = new BlobStore(tmp()), a = s.ingest(png(1), { source: 'x', rights });
    expect(s.ingest(png(1), { source: 'y', rights }).digest).toBe(a.digest);
    expect(s.ingest(glb({ asset: { version: '2.0' }, meshes: [{}] }), { source: 'x', rights }).mediaType).toBe('model/gltf-binary');
    expect(() => s.ingest(glb({ images: [{ uri: 'http://evil/x.png' }] }), { source: 'x', rights })).toThrow(/URI/);
    expect(() => s.ingest(new Uint8Array(64), { source: 'x', rights })).toThrow(AssetError);
    expect(() => s.ingest(png(2), { source: 'x', rights, claimedDigest: 'a'.repeat(64) })).toThrow(/mismatch/);
    expect(() => s.ingest(png(2), { source: 'https://x', rights })).toThrow(/URL/);
    const u = s.ingest(png(3), { source: 'x', rights: { ...rights, license: 'unknown' } });
    expect(() => s.setState(u.digest, 'approved')).toThrow(/rights/);
    expect(() => s.setState(a.digest, 'published')).toThrow(/approve first/);
  });
  it('variants never widen rights and keep anchors', () => {
    const s = new BlobStore(tmp()), o = s.ingest(png(1), { source: 'x', rights, semanticRef: 'tri@1', semanticParts: ['a'] });
    expect(() => s.addVariant(o.digest, png(2), { representation: 'low', tool: 't', toolVersion: '1', semanticParts: ['b'] })).toThrow(/anchors/);
    const v = s.addVariant(o.digest, png(2), { representation: 'low', tool: 't', toolVersion: '1' });
    expect(v.originDigest).toBe(o.digest); expect(v.variantId).toContain(':low:');
  });
});

describe('F07 access: tenants, distribution, revocation', () => {
  const contrib = actor('c1', 'contributor'), rev = actor('r1', 'reviewer'), pub = actor('p1', 'publisher');
  const bindings = { priv: () => new S3Adapter({ endpoint: 'https://acc.r2.cloudflarestorage.com', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' }), playback: () => new S3Adapter({ endpoint: 'https://acc.r2.cloudflarestorage.com', bucket: 'p', accessKeyId: 'k', secretAccessKey: 's' }) };
  it('tenant isolation hides cross-tenant existence', () => {
    const x = new AssetAccess(tmp(), bindings), m = x.submit(contrib, 'tenant-a', png(1), { source: 's', rights });
    x.submit(contrib, 'tenant-b', png(9), { source: 's', rights });
    expect(() => x.inspect(contrib, 'tenant-b', m.digest)).toThrow(/unknown asset/);
    expect(() => x.inspect(contrib, 'tenant-b', 'f'.repeat(64))).toThrow(/unknown asset/);
  });
  it('self-approval denied; display-only never yields bytes; revoked gets no new URL', () => {
    const x = new AssetAccess(tmp(), bindings), m = x.submit(contrib, 't', png(1), { source: 's', rights: { ...rights, permittedUses: ['reference', 'commercial-playback'] as never } });
    expect(() => x.review(actor('c1', 'contributor', 'reviewer'), 't', m.digest, 'approved', '')).toThrow(/own submission/);
    x.review(rev, 't', m.digest, 'approved', 'ok'); x.review(pub, 't', m.digest, 'published', 'ok');
    expect(() => x.readPlayback('t', m.digest)).toThrow(/unknown asset/);
    expect(() => x.presign(pub, 't', m.digest)).toThrow(/unknown asset/);
    const m2 = x.submit(contrib, 't', png(2), { source: 's', rights });
    x.review(rev, 't', m2.digest, 'approved', ''); x.review(pub, 't', m2.digest, 'published', '');
    expect(x.readPlayback('t', m2.digest).length).toBe(40);
    expect(x.presign(pub, 't', m2.digest, 99999)).toContain('X-Amz-Expires=900');
    x.review(pub, 't', m2.digest, 'revoked', 'takedown');
    expect(() => x.presign(pub, 't', m2.digest)).toThrow(/unknown asset/);
    expect(() => x.review(pub, 't', m2.digest, 'published', '')).toThrow(/final/);
  });
  it('unauthorized roles are refused and audited', () => {
    const x = new AssetAccess(tmp(), bindings);
    expect(() => x.submit(actor('a', 'public'), 't', png(1), { source: 's', rights })).toThrow(/role/);
    expect(x.audit.at(-1)?.ok).toBe(false);
  });
});

describe('F07 cloud adapter', () => {
  const cfg = { endpoint: 'https://acc.r2.cloudflarestorage.com', bucket: 'b', accessKeyId: 'k', secretAccessKey: 's' };
  it('endpoint restrictions', () => {
    for (const e of ['http://acc.r2.cloudflarestorage.com', 'https://evil.example.com', 'https://u:p@acc.r2.cloudflarestorage.com', 'https://acc.r2.cloudflarestorage.com/x?y=1']) expect(() => checkEndpoint(e)).toThrow(AssetError);
  });
  it('conditional write: 412 verifies existing bytes; corrupt existing object fails; redirects refused', async () => {
    const good = png(5), d = createHash('sha256').update(good).digest('hex');
    const mk = (put: number, getBody: Uint8Array) => new S3Adapter(cfg, (async (_u: unknown, i: RequestInit) => (i.method === 'PUT' ? new Response(null, { status: put }) : new Response(getBody as BodyInit))) as never);
    expect(await mk(200, good).putIfAbsent(d, good)).toBe('created');
    expect(await mk(412, good).putIfAbsent(d, good)).toBe('exists');
    await expect(mk(412, png(6)).putIfAbsent(d, good)).rejects.toThrow(/integrity/);
    await expect(mk(200, good).putIfAbsent('0'.repeat(64), good)).rejects.toThrow(/digest/);
    const redir = new S3Adapter(cfg, (async () => new Response(null, { status: 302 })) as never);
    await expect(redir.get(d)).rejects.toThrow(/redirect/);
  });
});
