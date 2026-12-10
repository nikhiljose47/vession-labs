// @vitest-environment jsdom
/* global document, Event, window */
import { describe, expect, it, vi } from 'vitest';
import { viewVideo } from '../../site/create.js';

describe('site create undo synchronization', () => {
  it('resyncs the purpose radio with project.templateId when undoing a purpose switch', () => {
    window.localStorage.clear();
    window.history.replaceState({}, '', '/create/video?template=illustrated-story&step=1');
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    host.append(viewVideo({ go: vi.fn(), announce: vi.fn() }));

    const scriptBox = document.getElementById('script');
    expect(scriptBox).not.toBeNull();
    scriptBox.value = 'First draft line.';
    scriptBox.dispatchEvent(new Event('input', { bubbles: true }));

    const improved = document.getElementById('improved');
    improved.value = 'Improved suggested script line.';
    const compareBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Compare');
    compareBtn.click();

    const useSuggestedBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Use the suggested script');
    expect(useSuggestedBtn).toBeDefined();
    useSuggestedBtn.click();

    const businessPurpose = document.getElementById('purpose-business');
    businessPurpose.checked = true;
    businessPurpose.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.getElementById('purpose-business').checked).toBe(true);
    expect(document.getElementById('goal-product-launch')?.checked).toBe(true);

    const undoBtn = document.getElementById('undo');
    expect(undoBtn).not.toBeNull();
    undoBtn.click();

    expect(document.getElementById('purpose-creator').checked).toBe(true);
    expect(document.getElementById('purpose-business').checked).toBe(false);
    expect(document.getElementById('goal-illustrated-story').checked).toBe(true);
    expect(document.getElementById('script').value).toBe('First draft line.');
  });
});
