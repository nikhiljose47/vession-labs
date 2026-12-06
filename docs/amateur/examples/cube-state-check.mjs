import { solvedCube, applyMoves, applyMove, cubeProblems, isSolved, cubeRecipe, assertVariantCompatible } from '../../../packages/authoring/dist/index.js';
const log = [];
const t = (n, ok) => { log.push((ok ? 'PASS ' : 'FAIL ') + n); };
const s0 = solvedCube();
t('solved: 26 cubies, 54 stickers, valid', s0.cubies.length === 26 && cubeProblems(s0).length === 0 && isSolved(s0));
for (const f of 'UDLRFB') t(`${f} x4 = identity`, isSolved(applyMoves(s0, [f, f, f, f])));
for (const f of 'UDLRFB') t(`${f} ${f}' = identity, ${f}2 = ${f}${f}`, isSolved(applyMoves(s0, [f, f + "'"])) && JSON.stringify(applyMove(s0, f + '2')) === JSON.stringify(applyMoves(s0, [f, f])));
let s = s0; for (let i = 0; i < 6; i++) s = applyMoves(s, "R U R' U'"); t("(R U R' U')^6 = identity (order 6)", isSolved(s));
s = s0; for (let i = 0; i < 105; i++) s = applyMoves(s, 'R U'); t("(R U)^105 = identity (order 105)", isSolved(s));
const sc = applyMoves(s0, "R U R' U'"); t('scramble valid and not solved', cubeProblems(sc).length === 0 && !isSolved(sc));
// clockwise sense: U turn moves F-face top-row cubie (0,1,1) to the L side (-1,1,0)... F top edge goes to L under clockwise U seen from above
const u = applyMove(s0, 'U'); const fe = u.cubies.find((c) => c.id === 'czpp'); t('U clockwise: front-top edge goes to left', fe.pos.join() === '-1,1,0');
const A = cubeRecipe({ variant: 'schematic', state: sc }), B = cubeRecipe({ variant: 'rich', state: sc });
assertVariantCompatible(A, B); t('variants interchangeable (same ids/anchors)', true);
t('triangles 26*12 + 54*12 = 960', A.triangles === 960 && B.triangles === 960);
let rej = 0; for (const f of [() => cubeRecipe({ size: 0 }), () => cubeRecipe({ size: 5 }), () => cubeRecipe({ size: NaN }), () => cubeRecipe({ variant: 'x' }), () => cubeRecipe({ state: { cubies: s0.cubies.slice(1) } }), () => assertVariantCompatible(A, cubeRecipe({ id: 'other' }))]) { try { f(); } catch { rej++; } }
t('6 invalid inputs rejected', rej === 6);
console.log(log.join('\n')); process.exit(log.some((l) => l.startsWith('FAIL')) ? 1 : 0);
