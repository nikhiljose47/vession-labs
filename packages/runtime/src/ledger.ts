/**
 * ADR 0070 phase C — resource ledger. Distinguishes three things a loader can mean:
 * `downloaded` (module code fetched; cannot be unloaded), `initialized` (adapters/instances created by a host) and
 * `live` (resources currently held, e.g. mesh caches). Development/diagnostic only: it never feeds playback and holds no lesson data.
 */
export interface LedgerSnapshot { downloaded: string[]; initialized: Record<string, number>; live: Record<string, number> }
const downloaded = new Set<string>();
const initialized = new Map<string, number>();
const live = new Map<string, number>();

export const ledger = {
  moduleDownloaded(label: string): void { downloaded.add(label); },
  /** Count an initialisation (cumulative); `live` tracks what is held now. */
  initialize(label: string): void { initialized.set(label, (initialized.get(label) ?? 0) + 1); },
  setLive(label: string, count: number): void { if (count > 0) live.set(label, count); else live.delete(label); },
  snapshot(): LedgerSnapshot {
    return { downloaded: [...downloaded].sort(), initialized: Object.fromEntries([...initialized].sort()), live: Object.fromEntries([...live].sort()) };
  },
  /** Test/host reset; code that was downloaded stays downloaded. */
  resetInstances(): void { initialized.clear(); live.clear(); },
};
