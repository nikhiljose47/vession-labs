// F04F version pinning, opt-in upgrade and rollback demonstration (dev tool, run from the repository root:
// node apps/console/dev/f04f-pin-demo.mjs [production-id]). Uses a throw-away profile store in the OS temp folder, so it drafts,
// approves and publishes nothing in this checkout. Measures compiled .ves digests; writes local/f04f/pin-demo.json.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clone, defaultInventory } from '../../../lessons/catalog/cf035-core.mjs';
import { compileNative } from '../../../lessons/catalog/cf035-compile.mjs';
import { attachEvidence, draftProfile, eligible, pinProfile, reviewProfile } from '../../../lessons/catalog/cf035-profiles.mjs';
import { readPins, setPin } from '../improve-hub.mjs';

const id = process.argv[2] ?? 'f04f-proof-a', name = `c35-${id}`.slice(0, 36), store = mkdtempSync(join(tmpdir(), 'f04f-pin-'));
const inv = defaultInventory(existsSync('local/cf035/inventory.json') ? JSON.parse(readFileSync('local/cf035/inventory.json', 'utf8')) : {});
const base = JSON.parse(readFileSync(`local/cf035/project/${id}.json`, 'utf8')).present;
base.profiles = {};
for (const s of base.scenes) { delete s.profile; delete s.worldParams; }
const scenes = base.scenes.filter((s) => s.world === 'courtyard').map((s) => s.id);
const P = 'f04f-pin-demo';
for (const params of [{ pathReadability: 0.7 }, { pathReadability: 0.9, keyLightIntensity: 2.8 }]) {
  const r = draftProfile(store, { id: P, kind: 'environment', applies: { world: 'courtyard' }, params, provenance: 'F04F pin demo' });
  if (!r.ok) throw new Error(r.reason);
}
const compileAt = async (version) => {
  const pin = pinProfile(store, clone(base), { id: P, version, sceneIds: scenes });
  if (!pin.ok) throw new Error(pin.reason);
  const c = await compileNative(pin.next, inv);
  if (!c.ok) throw new Error(JSON.stringify(c.reasons));
  return { version, variant: c.variants?.yard ?? null, ves: createHash('sha256').update(readFileSync(`local/cf03/film/${name}-16x9.ves`)).digest('hex') };
};
// isolated approval: only inside the temp store, never the checkout's profile store or intelligence records
for (const v of [1, 2]) { attachEvidence(store, P, v, { kind: 'note', text: 'demo evidence (isolated store)' }); const a = reviewProfile(store, P, v, 'approved', 'pin-demo'); if (!a.ok) throw new Error(a.reason); }
const approvedVersions = eligible(store, 'environment').find((p) => p.id === P)?.versions.map((v) => v.version) ?? [];
const unpinned = await compileNative(clone(base), inv);
if (!unpinned.ok) throw new Error(JSON.stringify(unpinned.reasons));
const baseVes = createHash('sha256').update(readFileSync(`local/cf03/film/${name}-16x9.ves`)).digest('hex');
const steps = [];
steps.push({ step: 'pinned v1', ...(await compileAt(1)) });
steps.push({ step: 'v2 exists, production still pinned v1 (no silent upgrade)', ...(await compileAt(1)) });
steps.push({ step: 'opt-in upgrade to v2', ...(await compileAt(2)) });
steps.push({ step: 'rollback to v1', ...(await compileAt(1)) });
// the dashboard's project pin history for the same three moves (also in the temp folder)
setPin(store, id, 'environments', 'demo-record-v1', 'demo', 'pin v1');
setPin(store, id, 'environments', 'demo-record-v2', 'demo', 'opt-in upgrade');
setPin(store, id, 'environments', 'demo-record-v1', 'demo', 'rollback');
const result = {
  at: new Date().toISOString(), production: id, scenes, steps, pinHistory: readPins(store).history.map(({ from, to, reason }) => ({ from, to, reason })),
  store, approvedVersions, checks: { approvedChangesOutput: steps[0].ves !== baseVes, pinStable: steps[0].ves === steps[1].ves, upgradeChanges: steps[2].ves !== steps[0].ves, rollbackReproduces: steps[3].ves === steps[0].ves },
};
mkdirSync('local/f04f', { recursive: true });
writeFileSync('local/f04f/pin-demo.json', JSON.stringify(result, null, 1));
console.log(JSON.stringify(result.checks), steps.map((s) => `${s.step}: ${s.ves.slice(0, 12)} ${s.variant ?? ''}`).join('\n'));
