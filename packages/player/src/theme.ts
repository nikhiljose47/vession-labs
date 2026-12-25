import type { PlayerTheme } from './learning-api.js';

const DEFAULT_FONT = 'Inter, system-ui, sans-serif';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Sets the theme as CSS variables. An invalid value is ignored, and a pale accent never makes a border or a label unreadable. */
export function applyTheme(root: HTMLElement, theme: PlayerTheme = {}): void {
  const accent = /^#[0-9a-f]{6}$/i.test(theme.accent ?? '') ? theme.accent! : '#111111';
  const font = /^[\w\s,'"-]{1,200}$/.test(theme.fontFamily ?? '') ? theme.fontFamily! : DEFAULT_FONT;
  root.style.setProperty('--vp-accent', accent);
  root.style.setProperty('--vp-on-accent', contrast(accent, '#ffffff') >= 4.5 ? '#ffffff' : '#111111');
  root.style.setProperty('--vp-accent-line', contrast(accent, '#ffffff') >= 3 ? accent : '#111111');
  root.style.setProperty('--vp-font', font);
}

export function createLogo(doc: Document, logo: PlayerTheme['logo']): HTMLImageElement | null {
  if (!logo || !/^(https:\/\/|blob:|\/(?!\/)|data:image\/(png|jpeg|webp);base64,)/i.test(logo.src)) return null;
  const img = doc.createElement('img');
  img.className = 'vp-logo';
  img.alt = logo.alt;
  img.addEventListener('error', () => { img.style.display = 'none'; });
  img.src = logo.src;
  return img;
}
