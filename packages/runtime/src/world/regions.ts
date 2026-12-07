/** I12 (ADR 0097, experimental) — bounded multi-region residency with level of detail. Presentation only: it decides which hash-addressed region
 *  assets are held; object ids and simulation state live elsewhere and are never unloaded here. No clock, DOM or URL: the host's trusted resolver
 *  is injected and `update` is called by the host. Budgets are KAI's PROPOSED engineering limits, not measured device capacity. */
export type RegionProfileId = 'low-mobile' | 'standard-mobile' | 'desktop';
export const REGION_PROFILES: Readonly<Record<RegionProfileId, { bytes: number; triangles: number; /** most detailed level this profile draws */ finest: number }>> = {
  'low-mobile': { bytes: 64 * 1024 * 1024, triangles: 100_000, finest: 1 },
  'standard-mobile': { bytes: 128 * 1024 * 1024, triangles: 300_000, finest: 0 },
  desktop: { bytes: 512 * 1024 * 1024, triangles: 1_000_000, finest: 0 },
};
/** Which region the view is in and which others are worth holding. The default is authored adjacency; a grid or terrain tile index plugs in here. */
export type RegionSelect = (position: readonly [number, number, number], regions: readonly RegionSpec[]) => { current: string; nearby: readonly string[] };
export const adjacencySelect: RegionSelect = (position, regions) => {
  const near = (r: RegionSpec): number => Math.hypot(position[0] - r.centre[0], position[1] - r.centre[1], position[2] - r.centre[2]) / r.radius;
  const current = [...regions].sort((a, b) => near(a) - near(b) || (a.id < b.id ? -1 : 1))[0]!;
  return { current: current.id, nearby: current.neighbours };
};
export const REGION_LIMITS = { regions: 16, assetsPerRegion: 64, variants: 3, concurrent: 4 } as const;

export interface RegionVariant { hash: string; bytes: number; triangles: number }
export interface RegionSpec {
  id: string; centre: readonly [number, number, number]; radius: number; neighbours: readonly string[];
  /** Each asset lists its variants from most to least detailed. */
  assets: readonly { role: string; variants: readonly RegionVariant[] }[];
}
export interface RegionReport {
  current: string;
  /** Region id to the level of detail held (0 is most detailed). */
  resident: Record<string, number>;
  /** Neighbours left out because of the budget, or whose assets failed to load. */
  skipped: string[];
  /** Required regions (current or pinned) that failed: the host must not show the frame as correct. */
  blocked: string[];
  bytes: number; triangles: number;
  /** True when a later update replaced this one before it finished. */
  stale: boolean;
}
export interface RegionOptions<T> {
  profile: RegionProfileId;
  load(hash: string, signal: AbortSignal): Promise<T>;
  release(hash: string, value: T): void;
  concurrent?: number;
  select?: RegionSelect;
}
interface Held<T> { abort: AbortController; done: Promise<boolean>; value?: T; bytes: number; triangles: number }

export class RegionResidency<T> {
  private readonly byId = new Map<string, RegionSpec>();
  private readonly held = new Map<string, Held<T>>();
  private readonly levels = new Map<string, number>();
  private readonly waiting: (() => void)[] = [];
  private active = 0;
  private epoch = 0;
  private disposed = false;

  constructor(regions: readonly RegionSpec[], private readonly options: RegionOptions<T>) {
    if (!regions.length || regions.length > REGION_LIMITS.regions) throw new RangeError(`1..${REGION_LIMITS.regions} regions are supported`);
    for (const r of regions) {
      if (this.byId.has(r.id)) throw new RangeError(`duplicate region ${r.id}`);
      if (!(r.radius > 0) || !r.centre.every(Number.isFinite) || r.assets.length > REGION_LIMITS.assetsPerRegion) throw new RangeError(`${r.id}: bad bounds or too many assets`);
      for (const a of r.assets) {
        if (!a.variants.length || a.variants.length > REGION_LIMITS.variants) throw new RangeError(`${r.id}/${a.role}: 1..${REGION_LIMITS.variants} variants`);
        for (const v of a.variants) if (!/^[0-9a-f]{64}$/.test(v.hash) || !(v.bytes >= 0) || !(v.triangles >= 0)) throw new RangeError(`${r.id}/${a.role}: a variant needs a sha256 hash and sizes`);
      }
      this.byId.set(r.id, r);
    }
    for (const r of regions) for (const n of r.neighbours) if (!this.byId.has(n)) throw new RangeError(`${r.id}: unknown neighbour ${n}`);
  }

  /** `position` is what the view looks at. With `eye`, a neighbour wholly behind the camera is held one level coarser and admitted last. */
  async update(view: { position: readonly [number, number, number]; eye?: readonly [number, number, number]; pinned?: readonly string[] }): Promise<RegionReport> {
    if (this.disposed) throw new Error('disposed');
    const epoch = ++this.epoch;
    const distance = (r: RegionSpec): number => Math.hypot(view.position[0] - r.centre[0], view.position[1] - r.centre[1], view.position[2] - r.centre[2]);
    const order = (a: RegionSpec, b: RegionSpec): number => distance(a) / a.radius - distance(b) / b.radius || (a.id < b.id ? -1 : 1);
    const selected = (this.options.select ?? adjacencySelect)(view.position, [...this.byId.values()]);
    const current = this.byId.get(selected.current);
    if (!current) throw new RangeError(`unknown current region ${selected.current}`);
    const behind = (r: RegionSpec): boolean => {
      const e = view.eye; if (!e) return false;
      const to = [r.centre[0] - e[0], r.centre[1] - e[1], r.centre[2] - e[2]] as const;
      return to[0] * (view.position[0] - e[0]) + to[1] * (view.position[1] - e[1]) + to[2] * (view.position[2] - e[2]) < 0 && Math.hypot(...to) > r.radius;
    };
    const required = new Set([current.id]);
    for (const id of view.pinned ?? []) { if (!this.byId.has(id)) throw new RangeError(`unknown pinned region ${id}`); required.add(id); }
    const optional = selected.nearby.filter((id) => !required.has(id) && this.byId.has(id)).map((id) => this.byId.get(id)!).sort((a, b) => Number(behind(a)) - Number(behind(b)) || order(a, b));

    const budget = REGION_PROFILES[this.options.profile];
    const wanted = new Map<string, RegionVariant>();
    const plan = new Map<string, { level: number; hashes: string[] }>();
    const skipped: string[] = []; let bytes = 0; let triangles = 0;
    const admit = (r: RegionSpec, from: number): boolean => {
      for (let level = Math.max(from, budget.finest); level < REGION_LIMITS.variants; level++) {
        const picked = r.assets.map((a) => a.variants[Math.min(level, a.variants.length - 1)]!);
        const fresh = [...new Map(picked.filter((v) => !wanted.has(v.hash)).map((v) => [v.hash, v])).values()];
        const b = bytes + fresh.reduce((s, v) => s + v.bytes, 0); const t = triangles + fresh.reduce((s, v) => s + v.triangles, 0);
        if (b > budget.bytes || t > budget.triangles) continue;
        bytes = b; triangles = t;
        for (const v of fresh) wanted.set(v.hash, v);
        plan.set(r.id, { level, hashes: picked.map((v) => v.hash) });
        return true;
      }
      return false;
    };
    // Required regions first, so optional detail can never push them out.
    for (const id of required) if (!admit(this.byId.get(id)!, this.level(this.byId.get(id)!, distance(this.byId.get(id)!)))) throw new RangeError(`${id} does not fit the ${this.options.profile} budget even at its lowest detail`);
    for (const r of optional) if (!admit(r, Math.min(REGION_LIMITS.variants - 1, this.level(r, distance(r)) + Number(behind(r))))) skipped.push(r.id);

    // Unwanted loads in flight are cancelled at once. Unwanted ready assets stay until their replacements arrive (no gap on a level
    // change), unless both together would exceed the budget: then they are released first.
    let peakBytes = bytes; let peakTriangles = triangles;
    for (const [hash, h] of this.held) {
      if (wanted.has(hash)) continue;
      if (h.value === undefined) this.drop(hash, h);
      else { peakBytes += h.bytes; peakTriangles += h.triangles; }
    }
    const releaseUnwanted = (): void => { for (const [hash, h] of this.held) if (!wanted.has(hash)) this.drop(hash, h); };
    if (peakBytes > budget.bytes || peakTriangles > budget.triangles) releaseUnwanted();
    const results = new Map<string, boolean>();
    await Promise.all([...wanted.values()].map(async (v) => results.set(v.hash, await (this.held.get(v.hash) ?? this.start(v)).done)));
    if (epoch === this.epoch) releaseUnwanted();

    const resident: Record<string, number> = {}; const blocked: string[] = [];
    for (const [id, p] of plan) {
      if (p.hashes.every((h) => results.get(h))) resident[id] = p.level;
      else (required.has(id) ? blocked : skipped).push(id);
    }
    return { current: current.id, resident, skipped, blocked, bytes, triangles, stale: epoch !== this.epoch };
  }

  dispose(): void {
    this.disposed = true; this.epoch++;
    for (const [hash, h] of this.held) this.drop(hash, h);
  }

  /** Distance bands at 1.5 and 3 radii; a level changes only 10 % past a band edge, so it does not flicker. */
  private level(r: RegionSpec, distance: number): number {
    const d = distance / r.radius;
    const at = (x: number): number => (x < 1.5 ? 0 : x < 3 ? 1 : 2);
    const was = this.levels.get(r.id);
    const next = was === undefined ? at(d) : at(d * 0.9) > was ? at(d * 0.9) : at(d * 1.1) < was ? at(d * 1.1) : was;
    this.levels.set(r.id, next);
    return next;
  }

  private start({ hash, bytes, triangles }: RegionVariant): Held<T> {
    const abort = new AbortController();
    const h: Held<T> = { abort, done: Promise.resolve(false), bytes, triangles };
    this.held.set(hash, h);
    const limit = Math.min(REGION_LIMITS.concurrent, Math.max(1, this.options.concurrent ?? 2));
    h.done = (async () => {
      while (this.active >= limit) await new Promise<void>((wake) => this.waiting.push(wake));
      if (abort.signal.aborted) { this.waiting.shift()?.(); return false; }
      this.active++;
      try {
        const value = await this.options.load(hash, abort.signal);
        if (this.held.get(hash) !== h) { this.options.release(hash, value); return false; }
        h.value = value;
        return true;
      } catch {
        if (this.held.get(hash) === h) this.held.delete(hash); // a later update may retry
        return false;
      } finally {
        this.active--;
        this.waiting.shift()?.();
      }
    })();
    return h;
  }

  private drop(hash: string, h: Held<T>): void {
    this.held.delete(hash);
    h.abort.abort();
    if (h.value !== undefined) this.options.release(hash, h.value);
  }
}

/** The lesson's `vession.regions1` declaration (ADR 0100). Variants name MODEL assets of the same lesson; the first variant of each role is the
 *  asset that scene objects name, the rest are lower levels of detail. No URL, path or hash is read from it: hashes and sizes come from the lesson. */
export interface RegionDeclaration { regions: RegionSpec[]; /** hash -> lesson asset id */ assetOf: Map<string, number>; roles: { region: string; variants: { asset: number; triangles: number }[] }[] }
export function parseRegionsAsset(bytes: Uint8Array, models: ReadonlyMap<number, { sha256: Uint8Array; sizeBytes: number }>): RegionDeclaration {
  if (bytes.length > 65_536) throw new RangeError('region declaration is too large');
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as { format?: unknown; version?: unknown; regions?: unknown };
  if (doc.format !== 'vession.regions1' || doc.version !== 1 || !Array.isArray(doc.regions)) throw new RangeError('not a vession.regions1 version 1 declaration');
  const out: RegionDeclaration = { regions: [], assetOf: new Map(), roles: [] };
  const name = (v: unknown): string => { if (typeof v !== 'string' || !/^[A-Za-z0-9_.-]{1,40}$/.test(v)) throw new RangeError('bad region or role name'); return v; };
  for (const r of doc.regions.slice(0, REGION_LIMITS.regions + 1) as { id: unknown; centre: unknown; radius: unknown; neighbours: unknown; assets: unknown }[]) {
    const id = name(r.id);
    if (!Array.isArray(r.centre) || r.centre.length !== 3 || typeof r.radius !== 'number' || !Array.isArray(r.neighbours) || !Array.isArray(r.assets)) throw new RangeError(`${id}: centre, radius, neighbours and assets are required`);
    const assets = (r.assets as { role: unknown; variants: unknown }[]).map((a) => {
      if (!Array.isArray(a.variants)) throw new RangeError(`${id}: variants are required`);
      const picked = (a.variants as { asset: unknown; triangles: unknown }[]).map((v) => {
        const record = typeof v.asset === 'number' ? models.get(v.asset) : undefined;
        if (!record || !Number.isInteger(v.triangles) || (v.triangles as number) < 1) throw new RangeError(`${id}: a variant must name a model asset of this lesson and its triangle count`);
        const hash = [...record.sha256].map((b) => b.toString(16).padStart(2, '0')).join('');
        out.assetOf.set(hash, v.asset as number);
        return { asset: v.asset as number, hash, bytes: record.sizeBytes, triangles: v.triangles as number };
      });
      out.roles.push({ region: id, variants: picked.map((p) => ({ asset: p.asset, triangles: p.triangles })) });
      return { role: name(a.role), variants: picked.map((p) => ({ hash: p.hash, bytes: p.bytes, triangles: p.triangles })) };
    });
    out.regions.push({ id, centre: r.centre as unknown as [number, number, number], radius: r.radius, neighbours: (r.neighbours as unknown[]).map(name), assets });
  }
  return out;
}

/** What each object's model asset should be drawn with: a resident variant, or null (not resident: the fitted box, nothing fetched). */
export function regionVariantMap(d: RegionDeclaration, resident: Readonly<Record<string, number>>): Map<number, { asset: number; triangles: number } | null> {
  const map = new Map<number, { asset: number; triangles: number } | null>();
  for (const role of d.roles) if (!map.has(role.variants[0]!.asset)) map.set(role.variants[0]!.asset, null);
  // An object reused by several regions is drawn at the most detailed level any resident one holds.
  for (const role of d.roles) {
    const level = resident[role.region]; if (level === undefined) continue;
    const pick = role.variants[Math.min(level, role.variants.length - 1)]!; const was = map.get(role.variants[0]!.asset);
    if (!was || pick.triangles > was.triangles) map.set(role.variants[0]!.asset, pick);
  }
  return map;
}
