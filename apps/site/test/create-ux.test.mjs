import { describe, expect, it } from 'vitest';
import { createPage } from '../../../lessons/catalog/cf035-page.mjs';
import { CATEGORIES, findTemplate } from '../registry.mjs';
import { navFor } from '../workspace.mjs';
import { MACHINE_STARTERS, PURPOSE_CARDS, soundOf, startersFor } from '../purposes.mjs';

describe('Create UX V1 purposes', () => {
  it('has exactly the nine existing category routes, each with a real template', () => {
    expect(PURPOSE_CARDS.map((p) => p.id)).toEqual(CATEGORIES.map((c) => c.id));
    expect(PURPOSE_CARDS).toHaveLength(9);
    for (const p of PURPOSE_CARDS) {
      expect(findTemplate(p.templateId)).not.toBeNull();
      expect(p.example.length).toBeGreaterThan(80);
      expect(p.example.length).toBeLessThan(900);
    }
  });
  it('warns where facts or 3D motion are not covered', () => {
    for (const id of ['science', 'finance', 'engineering', 'industrial']) expect(PURPOSE_CARDS.find((p) => p.id === id).limit).toBeTruthy();
  });
  it('offers machine starters only for mechanical purposes and reads sound from the source', () => {
    expect(MACHINE_STARTERS.map((m) => m.id)).toEqual(['crank-slider', 'compressor', 'workstation']);
    expect(startersFor('engineering')).toHaveLength(3); expect(startersFor('education')).toHaveLength(0);
    expect(soundOf({ narration: [] }).any).toBe(false);
    expect(soundOf({ narration: [{ id: 1 }] }).any).toBe(true);
    expect(soundOf({ narration: [], assets: [{ kind: 'audio' }] }).any).toBe(true);
  });
});

describe('Directed Create page inside the Console', () => {
  it('sends the Console token on every call and hides review-server-only links when embedded', () => {
    const page = createPage({ token: 'tok123', embedded: true });
    expect(page).toContain('"x-console-token":"tok123"');
    expect(page).toContain('EMBED = true');
    expect(page).toContain('href="/create"');
    expect(page).not.toContain('Review page (CF03 films)');
  });
  it('keeps the standalone page unchanged in behaviour', () => {
    const page = createPage();
    expect(page).toContain('EMBED = false');
    expect(page).toContain('Review page (CF03 films)');
  });
});

describe('Workspace menu by role (display only; the server authorises every request)', () => {
  const names = (roles) => navFor(roles).flatMap((g) => g.items.map((i) => i.label));
  it('shows no Team or Dev entries without a role, and fails closed on bad input', () => {
    for (const r of [[], ['public'], undefined, null, 'owner']) {
      expect(names(r)).not.toContain('Improve Vession'); expect(names(r)).not.toContain('Advanced tools'); expect(names(r)).toContain('My videos');
    }
  });
  it('contributor sees Workshop only; reviewer adds reviews; owner adds Advanced tools', () => {
    expect(names(['contributor'])).toContain('Improve Vession'); expect(names(['contributor'])).not.toContain('Examples'); expect(names(['contributor'])).not.toContain('Advanced tools');
    expect(names(['reviewer'])).toEqual(expect.arrayContaining(['Improve Vession', 'Examples'])); expect(names(['reviewer'])).not.toContain('Advanced tools');
    expect(names(['owner'])).toEqual(expect.arrayContaining(['Improve Vession', 'Examples', 'Advanced tools']));
  });
});
