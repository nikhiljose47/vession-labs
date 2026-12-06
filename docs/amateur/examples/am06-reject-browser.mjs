// A tampered cache must be refused by the player (SHA-256) and the fitted box kept.  Needs npm run demo on 4173.
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';
const s = new BrowserSession(findBrowser(), { gpu: true }); await s.start(); await s.resize(1100, 700);
await s.navigate('http://127.0.0.1:4173/?lesson=deform&tamper=1'); await new Promise((r) => setTimeout(r, 4500));
console.log('message:', await s.evaluate(`document.getElementById('message').textContent`));
await s.close();
