// Curriculum workspace, probability recipes, semantic (v3) lowering and ownership measures. Fixtures only; no AI, no network, no browser.
/* global URL, structuredClone */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { F, fpow, fstr, parseExpr } from '../prob.mjs';
import { checkAnswer, lowerSemantic, semanticExample } from '../semantic.mjs';
import { buildIndex, itemsOf, slugOf, validateManifest } from '../curriculum.mjs';
import { aggregate, intelligenceRecord, ratio } from '../intelligence.mjs';
import { coachLayout } from '../teacher.mjs';

const J = (f) => JSON.parse(readFileSync(new URL(`../../../knowledge/curriculum/${f}`, import.meta.url), 'utf8'));
const data = () => ({ manifests: [J('ncert-class12-maths-probability.json')], sources: J('sources.json').sources, problems: J('probability-problems.json').problems, knowledge: J('probability-knowledge.json').records });

describe('exact probability arithmetic', () => {
  it('1 - (5/6)^100 is exact and the complement is about 1.2075e-8', () => {
    const none = fpow(F(5n, 6n), 100);
    expect(none.n * 6n ** 100n).toBe(5n ** 100n * none.d); // n/d = 5^100 / 6^100
    expect(Number(none.n) / Number(none.d)).toBeCloseTo(1.2075e-8, 12);
    expect(fstr(F(11n, 36n))).toBe('11/36');
  });
  it('compares an answer with the exact expected value and refuses a wrong one', () => {
    expect(checkAnswer('1-(5/6)^100', ['1-(5/6)^100']).status).toBe('checked');
    expect(checkAnswer('(5/6)^100', ['1-(5/6)^100']).status).toBe('wrong');
    expect(checkAnswer('7/8', ['3 + 2√5 is irrational']).status).toBe('unverified'); expect(checkAnswer('7/8', ['a sentence', '7/8']).status).toBe('checked');
    expect(parseExpr('1/2+1/3').ok ?? true).toBeTruthy();
  });
});

describe('curriculum manifest', () => {
  it('the draft chapter validates, is ordered and stays labelled unverified', () => {
    const d = data(), items = itemsOf(d.manifests[0], buildIndex(d));
    expect(validateManifest(d.manifests[0], d)).toEqual([]);
    expect(items.length).toBe(11);
    expect(items.map((i) => i.order)).toEqual(items.map((_, i) => i + 1));
    expect(d.sources.every((s) => s.reviewStatus !== 'verified')).toBe(true);
  });
  it('refuses a prerequisite cycle and unsafe names become safe slugs', () => {
    const d = data(), m = structuredClone(d.manifests[0]);
    m.topics[0].prerequisites = [m.topics[1].topicId]; m.topics[1].prerequisites = [m.topics[0].topicId];
    expect(validateManifest(m, d).length).toBeGreaterThan(0);
    expect(slugOf('../../Evil Name')).toMatch(/^[a-z0-9-]+$/);
  });
});

describe('semantic lowering', () => {
  it('lowers the shipped example to the canonical envelope without AI coordinates', () => {
    const layout = coachLayout(1280, 720, 'teacher');
    const reply = semanticExample({ requestId: 'rq-test', dependencyDigest: 'dd-test', interactive: true });
    const low = lowerSemantic(reply, { layout, view: [1280, 720], settings: { requestId: 'rq-test', dependencyDigest: 'dd-test', style: 'whiteboard', interactive: true } });
    expect(low.errors).toEqual([]);
    expect(low.envelope.coachContractVersion).toBe(2);
  });
  it('refuses a reply that carries coordinates or a wrong request id', () => {
    const layout = coachLayout(1280, 720, 'teacher');
    const reply = semanticExample({ requestId: 'rq-other', dependencyDigest: 'dd-test', interactive: false });
    reply.steps[0].x = 10;
    const low = lowerSemantic(reply, { layout, view: [1280, 720], settings: { requestId: 'rq-test', dependencyDigest: 'dd-test', style: 'whiteboard', interactive: false } });
    expect(low.errors.length).toBeGreaterThan(0);
  });
});

describe('ownership measures', () => {
  it('counts, never self-rates: zero applicable categories is N/A and unknown earns no credit', () => {
    expect(ratio([]).percent).toBeNull();
    const r = ratio([{ origin: 'internal' }, { origin: 'unknown' }, { origin: 'externalAI', applicable: false }]);
    expect([r.numerator, r.denominator, r.excluded]).toEqual([1, 2, 1]);
    const rec = intelligenceRecord({ made: { ok: true, lesson: { questions: [] }, semantic: null }, settings: {} });
    expect(rec.status.rendered).toBe('NOT RUN');
    expect(aggregate([rec], { plannedItems: 11 }).curriculumCompletion.label).toMatch(/DRAFT/);
  });
});
