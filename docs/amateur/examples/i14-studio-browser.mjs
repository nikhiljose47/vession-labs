// I14 contributor loop in a real headless Chrome/Edge, driven through the Intelligence Studio UI (shared mount of Studio and Console).
// Uses a TEMPORARY store, never local/intelligence. All records are synthetic. Needs: npm run build.
//   node docs/amateur/examples/i14-studio-browser.mjs   -> screenshots in local/i14/
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleIntel } from '../../../apps/console/intel-mount.mjs';
import { BrowserSession, findBrowser } from '../../../tools/caretaker/dist/cdp.js';

const root = mkdtempSync(join(tmpdir(), 'vession-i14-'));
const send = (res, status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
const ctx = { root, token: 't', tokenHeader: 'x-test-token', send, fail: (res, s, m) => send(res, s, { error: m }), readBody: async (req) => { let s = ''; for await (const c of req) s += c; return s; }, authorised: (req) => req.headers['x-test-token'] === 't' };
const server = createServer(async (req, res) => { if (!(await handleIntel(req, res, new URL(req.url, 'http://x'), ctx))) send(res, 404, { error: 'not found' }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
mkdirSync('local/i14', { recursive: true });

const s = new BrowserSession(findBrowser()); await s.start(); await s.resize(1400, 900);
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${ok ? '' : detail}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (code) => s.evaluate(code);
const txt = (id) => js(`document.getElementById(${JSON.stringify(id)}).innerText`);
const set = (values) => js(`(()=>{for(const [id,v] of Object.entries(${JSON.stringify(values)})){const e=document.getElementById(id);if(e.type==='checkbox')e.checked=v;else e.value=v;}})()`);
const click = async (id) => { await js(`document.getElementById(${JSON.stringify(id)}).click()`); await sleep(500); };
const press = async (box, label) => { const hit = await js(`(()=>{const b=[...document.querySelectorAll('#${box} button')].find((x)=>x.textContent===${JSON.stringify(label)});if(b)b.click();return !!b;})()`); if (!hit) check(`button "${label}" in #${box}`, false, 'missing'); await sleep(600); };
const as = async (actor, roles) => { await set({ actor, roles }); await click('refresh'); };
const state = async (key) => (await js(`document.getElementById('detail').textContent`)).split('\n')[0].includes(key) ? (await txt('detail')).split('\n')[0] : '';
const rubric = (on) => js(`document.querySelectorAll('#rubric input').forEach((c)=>{c.checked=${on};})`);

await s.navigate(`http://127.0.0.1:${server.address().port}/intelligence`); await sleep(1200);
const KEY = 'test-valve-wheel@1';

await as('alice', 'contributor');
await set({ rid: 'test-valve-wheel', name: 'Synthetic valve wheel', tags: 'valve', parts: 'rim:graspSurface', summary: 'A synthetic hand wheel used only by this check.', license: 'authored for this check', source: 'synthetic', 'use-commercial-playback': true, 'use-redistribution': true, 'use-training': true, 'use-external-provider': true, providers: 'manual-copy' });
await click('submit');
check('submitting without a risk declaration is refused with words', (await txt('edmsg')).includes('Before submitting'), await txt('edmsg'));
await set({ eapp: 'teaching-illustration', econs: 'illustrative-teaching' });
await click('submit'); await sleep(1500);
check('contributor drafts and submits through the form', (await state(KEY)).includes('submitted'), (await txt('edmsg')) + (await state(KEY)));

await as('bob', 'reviewer'); await click('wkgo');
check('reviewer sees it in "Waiting for my review"', (await txt('wk')).includes('Waiting for my review (1)'), await txt('wk'));
await press('wk', KEY); await set({ reason: 'taking this one' }); await press('actions', 'Start review'); await set({ reason: 'name the closing direction' }); await press('actions', 'Request changes');
check('reviewer requests changes', (await state(KEY)).includes('changes_requested'), await txt('rvmsg'));

await as('alice', 'contributor');
check('author sees the requested change and its reason', /Changes requested from me \(1\)[\s\S]*bob: name the closing direction/.test(await txt('wk')), await txt('wk'));
await press('wk', KEY); await press('actions', 'Edit in form'); await set({ summary: 'A synthetic hand wheel. Clockwise closes it.' }); await set({ eapp: 'teaching-illustration', econs: 'illustrative-teaching' }); await click('save'); await sleep(1200);
await set({ reason: 'direction added' }); await press('actions', 'Resubmit');
check('author edits and resubmits', (await state(KEY)).includes('submitted'), await txt('rvmsg'));

await as('bob', 'reviewer'); await press('wk', KEY); await set({ reason: 'checked again' }); await press('actions', 'Start review');
await set({ rlevel: 'STANDARD', reason: 'synthetic teaching record' }); await press('gatebtns', 'Assess risk');
await rubric(true); await set({ reason: 'meets the rubric', rmin: '7' }); await press('gatebtns', 'Record review: approve');
await set({ reason: 'approved' }); await press('actions', 'Approve');
check('independent reviewer approves', (await state(KEY)).includes('approved'), await txt('rvmsg'));

await as('carol', 'publisher'); await click('wkgo');
check('publisher sees it waiting to publish', (await txt('wk')).includes('waiting for me to publish (1)'), await txt('wk'));
await press('wk', KEY); await set({ reason: 'publish' }); await press('actions', 'Publish');
check('publisher publishes', (await state(KEY)).includes('published'), await txt('rvmsg'));

await set({ gtext: 'synthetic valve wheel', gmode: 'auto' }); await click('gen'); await sleep(800);
check('published record is retrieved for generation', (await txt('gout')).includes(`Included snippets: ${KEY}`), (await txt('gout')).slice(0, 300));

await as('alice', 'contributor');
for (const n of [1, 2]) {
  await js(`[...document.querySelectorAll('#recs button')].find((b)=>b.getAttribute('aria-label')==='Open ${KEY}').click()`); await sleep(800);
  await set({ cfail: `wheel turned the wrong way, report ${n}`, cclass: 'motion', ckind: 'factual', reason: 'clockwise closes', crepro: 'compile then seek to 4 s', cmetric: 'direction matches the rule' });
  await click('corr'); await sleep(1200);
}
await click('cmgo'); await sleep(600);
const cm = (await txt('cmsum')) + (await txt('cmrows'));
check('corrections list shows both, their detail and the repeat', cm.includes('2 shown of 2') && cm.includes('test-valve-wheel motion x2') && cm.includes('compile then seek to 4 s'), cm);

await js(`[...document.querySelectorAll('#recs button')].find((b)=>b.getAttribute('aria-label')==='Open ${KEY}').click()`); await sleep(800);
await set({ reason: 'apply the correction' }); await press('actions', 'Start new revision'); await sleep(1000);
await press('actions', 'Edit in form'); await set({ summary: 'A synthetic hand wheel. Clockwise closes; anticlockwise opens.' }); await click('save'); await sleep(1500);
const hist = await txt('hist');
check('revision history lists both revisions with decisions', hist.includes('Revision 1') && hist.includes('Revision 2') && hist.includes('in_review -> approved'), hist.slice(0, 400));
await click('cmp'); await sleep(600);
check('two chosen revisions compare field by field', (await txt('cmpout')).includes('body.summary'), await txt('cmpout'));

await click('stgo');
check('statistics are refused to a plain contributor', (await txt('stsum')).includes('forbidden'), await txt('stsum'));
await click('dsgo');
check('dataset manifest is refused to a plain contributor', (await txt('dssum')).includes('owner or evaluator only'), await txt('dssum'));
await as('olive', 'owner,reviewer');
await click('stgo');
const st = (await txt('stsum')) + (await txt('strows'));
check('statistics: one approval, one change request, 50 %', st.includes('1 approved, 1 changes requested, 0 rejected') && st.includes('50.0 %') && st.includes('alice'), st);
await click('dsgo');
const ds = (await txt('dssum')) + (await txt('dsrows'));
check('manifest holds the published training-permitted revision only', ds.includes('1 eligible') && ds.includes(KEY) && !ds.includes('test-valve-wheel@2'), ds);
check('download button is enabled after building', (await js(`document.getElementById('dsdl').disabled`)) === false);

await set({ afam: 'valve', aperson: 'alice', anote: 'two more wheels' }); await click('assign');
await as('alice', 'contributor');
check('contributor sees the assignment', (await txt('wkas')).includes('valve -> alice [open]'), await txt('wkas'));
await as('olive', 'owner'); await set({ afam: 'x' }); await click('wkgo'); await press('wkas', 'Mark done');
check('owner closes the assignment', (await txt('wkas')).includes('[done]'), await txt('wkas'));

await as('olive', 'owner'); await click('stgo');
check('statistics report the reviewer minutes', (await txt('stsum')).includes('Reported review minutes: 7 (1 report'), await txt('stsum'));
await js(`(()=>{const t=document.getElementById('tpl');t.value='material';t.onchange();})()`); await sleep(500);
check('material template sets kind and hints, and no value', (await js(`document.getElementById('kind').value+'|'+document.getElementById('props').placeholder+'|'+document.getElementById('props').value`)) === 'material|thickness 2 mm|', await txt('tplguide'));

writeFileSync('local/i14/desktop.png', await s.screenshot(6000));
/* ----- guided motion contribution with views and a rig, through to retrieval ----- */
await as('alice', 'contributor');
await js(`(()=>{const m=document.getElementById('edmode');m.value='guided';m.onchange();const t=document.getElementById('tpl');t.value='action';t.onchange();})()`); await sleep(800);
check('guided mode hides expert fields and shows the action and rig fields', await js(`document.getElementById('caps').hidden && !!document.getElementById('x-precondition') && !document.getElementById('rg').hidden`));
await js(`(()=>{const n=document.getElementById('name');n.value='Turn the test wheel';n.dispatchEvent(new Event('input'));})()`);
check('guided mode makes the record id from the name', (await js(`document.getElementById('rid').value`)) === 'turn-the-test-wheel');
await click('rg-fill'); await sleep(600);
await set({ 'rg-on': true, 'rg-family': 'humanoid-a', 'rg-dims': 'armLength 0.6', 'actor-role': 'operator', 'anchor-roles': 'graspSurface', 'x-precondition': 'wheel reachable', 'x-postcondition': 'wheel turned', summary: 'Synthetic motion used only by this check.', rels: 'actsOn test-valve-wheel@1', license: 'authored for this check', 'use-commercial-playback': true, views: 'front, side', eapp: 'teaching-illustration', econs: 'illustrative-teaching' });
await js(`(()=>{const png=(c)=>{const k=document.createElement('canvas');k.width=k.height=4;const g=k.getContext('2d');g.fillStyle=c;g.fillRect(0,0,4,4);return new File([Uint8Array.from(atob(k.toDataURL('image/png').split(',')[1]),(x)=>x.charCodeAt(0))],c+'.png',{type:'image/png'});};const d=new DataTransfer();d.items.add(png('red'));d.items.add(png('blue'));document.getElementById('img').files=d.files;})()`);
await click('submit'); await sleep(3000);
const M = 'turn-the-test-wheel@1';
check('motion is submitted with two named views and its rig', /view-front-[^]*view-side-/.test(await txt('detail')) && (await txt('detail')).includes('Rig: humanoid-a r1') && (await state(M)).includes('submitted'), (await txt('edmsg')) + (await txt('detail')).slice(-300));
await as('bob', 'reviewer'); await press('wk', M); await set({ reason: 'start' }); await press('actions', 'Start review');
await set({ rlevel: 'STANDARD', reason: 'synthetic' }); await press('gatebtns', 'Assess risk'); await rubric(true); await set({ reason: 'meets the rubric' }); await press('gatebtns', 'Record review: approve'); await set({ reason: 'approved' }); await press('actions', 'Approve');
await as('carol', 'publisher'); await press('wk', M); await set({ reason: 'publish' }); await press('actions', 'Publish'); await sleep(800);
check('motion is approved and published by other people', (await state(M)).includes('published'), await txt('rvmsg'));
await set({ 'rt-text': 'turn the test wheel', 'rt-rig': true }); await click('rt-go'); await sleep(900);
check('retrieval returns it as DIRECT for the same rig', (await txt('rt-out')).includes(`rig ${M}: DIRECT`), await txt('rt-out'));
await set({ 'rg-dims': 'armLength 0.9' }); await click('rt-go'); await sleep(900);
check('retrieval rejects it for a differently sized rig', (await txt('rt-out')).includes(`rig ${M}: INCOMPATIBLE`) && !(await txt('rt-out')).includes(`record ${M}`), await txt('rt-out'));
{ // a second process on the same folder (standalone Studio beside the Console)
  const { IntelService } = await import('../../../tools/build/dist/foundation/service.js');
  const other = new IntelService(join(root, 'local', 'intelligence'));
  const r = other.handle('POST', '/draft', new URLSearchParams(), { record: { recordId: 'from-other-process', revision: 1, schemaVersion: 1, kind: 'object', name: 'Written elsewhere', aliases: [], tags: [], domain: 'physics', language: 'en', provenanceRefs: ['check'], reviewState: 'draft', authorId: 'dave', reviewerIds: [], createdAt: new Date().toISOString(), factStatus: 'unknown', capabilities: ['core2d'], relations: [], parts: [], params: [], body: {} }, submissionId: 'other-1' }, 'dave:contributor');
  await as('olive', 'owner'); await sleep(800);
  check('a draft written by another process appears without restart', r.status === 200 && (await txt('recs')).includes('from-other-process@1'), JSON.stringify(r.body));
}

// Views added with review cost and dataset versions: who sees them, and that the buttons answer in words.
const hidden = (sel) => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].every((e) => e.closest('section').hidden)`);
// A person typing in the roles box fires `change`; setting the value from here does not, so fire it.
const viewAs = async (actor, roles) => { await as(actor, roles); await js(`document.getElementById('roles').dispatchEvent(new Event('change'))`); };
await viewAs('alice', 'contributor');
check('a contributor gets the simple view: no review or owner panels', (await hidden('#h-rv')) && (await hidden('#h-ow')));
await viewAs('olive', 'owner');
check('the owner sees the owner panel', !(await hidden('#h-ow')));
await click('daygo');
check('the daily view loads', (await txt('dayout')) !== 'Not loaded.' && !/forbidden|owner only/i.test(await txt('dayout')), await txt('dayout'));
await set({ rdef: '600' }); await click('rsave'); await click('costgo');
// Minutes reported before a rate existed stay unpriced, by design.
check('review rates save and the cost report loads', /^Total: /.test(await txt('costout')), await txt('costout'));
await click('dsver');
check('dataset versions answer', (await txt('dsout')) !== 'Not loaded.', await txt('dsout'));
await s.resize(390, 844); await sleep(600);
const overflow = await js('document.documentElement.scrollWidth - window.innerWidth');
check('no horizontal page overflow at 390 px', overflow <= 1, `${overflow} px`);
writeFileSync('local/i14/narrow.png', await s.screenshot(6000));
const errors = s.drainErrors().filter((e) => !/status of (4\d\d)/.test(e));
check('no script errors', errors.length === 0, errors.join(' | '));
await s.close(); server.close();
console.log(`\n${results.filter(Boolean).length} pass / ${results.filter((x) => !x).length} fail`);
process.exit(results.every(Boolean) ? 0 : 1);
