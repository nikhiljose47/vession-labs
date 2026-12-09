// Restore an Intelligence store from a backup made in the Studio ("Back up now"). Stop the Console first.
//   node tools/pro/intel-restore.mjs local/intelligence-backups/<time> local/intelligence
// The checksums are verified first and the current store is renamed aside, never deleted.
import { restoreStore } from '../build/dist/foundation/daily.js';

const [backup, store] = process.argv.slice(2);
if (!backup || !store) throw new Error('usage: node tools/pro/intel-restore.mjs <backup folder> <store folder>');
console.log(JSON.stringify(restoreStore(backup, store, new Date().toISOString())));
