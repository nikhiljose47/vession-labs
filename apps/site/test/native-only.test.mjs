// @vitest-environment jsdom
/* global document, window, history, localStorage, sessionStorage */
// The packaged Native 2D copy: the server's tag hides the other kinds of picture; without it nothing changes.
import { beforeEach, describe, expect, it } from 'vitest';
import { currentKind, mountShell, nativeOnly } from '../nav.js';
import { choicePicker } from '../studio-ui.js';
import { viewTeacher } from '../teacher-flow.js';
import { emptyDraft } from '../teacher-flow.mjs';

const tag = () => { const m = document.createElement('meta'); m.name = 'vession-only'; m.content = 'native'; document.head.append(m); };
const drawing = () => {
  sessionStorage.setItem('vession.teacher.v4.draft', JSON.stringify({ ...emptyDraft(), card: 'concept', visual: 'solid' }));
  history.replaceState({}, '', '/create/explanation/teacher?step=content');
  return viewTeacher({ go: () => {}, announce: () => {} }).querySelector('#step-info span').textContent;
};
beforeEach(() => { document.head.replaceChildren(); document.body.replaceChildren(); localStorage.clear(); sessionStorage.clear(); localStorage.setItem('vession.nav.kind', 'solid'); window.fetch = async () => ({ ok: false }); });

describe('Native 2D only', () => {
  it('offers no other kind of picture, even when 3D was chosen before', () => {
    tag(); mountShell();
    expect(nativeOnly()).toBe(true); expect(currentKind()).toBe('native');
    expect(document.querySelector('.vs-nav .vs-kinds')).toBeNull();
    expect(document.querySelector('.vs-nav').textContent).not.toContain('Shot editor');
    expect(choicePicker({})).toHaveLength(4); expect(drawing()).toBe('Native 2D');
    expect(document.querySelector('.vs-solid')).toBeNull();
  });
  it('in the ordinary app has Native and 2.5D at the top left and 3D at the top right', () => {
    mountShell();
    expect(nativeOnly()).toBe(false); expect(currentKind()).toBe('solid');
    expect(document.querySelectorAll('.vs-nav .vs-kinds button')).toHaveLength(2);
    expect(document.querySelector('.vs-head > .vs-solid:last-child').getAttribute('aria-current')).toBe('true');
    expect(choicePicker({})).toHaveLength(5); expect(drawing()).toMatch(/3D/);
  });
});
