// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { showcaseSection } from '../../site/showcase.js';

vi.mock('../../site/player.js', () => ({ playBundle: vi.fn(), stopPlayer: vi.fn() }));

it('features familiar subjects and keeps the rest of the available samples in the library', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} });
  try {
    const items = ['two-rooms-low', 'ad07-cube', 'cloth-and-effects', 'pa03-handover', 'i15-1-theorem-2d']
      .map((bundle) => ({ bundle, title: bundle, group: 'Demo' }));
    const section = showcaseSection(Promise.resolve(items));
    await Promise.resolve();
    const names = () => [...section.querySelectorAll('.sc-name')].map((el) => el.textContent);
    expect(names()).toHaveLength(4);
    expect(names()[0]).toBe('Explore the chords of a circle');
    section.querySelector('.sc-more').click();
    expect(names()).toContain('two-rooms-low');
    section.querySelector('.sc-more').click();
    expect(names()).toHaveLength(4);
  } finally { vi.unstubAllGlobals(); }
});
