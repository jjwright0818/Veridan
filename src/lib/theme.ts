// Soft rose-red rather than a true red, deliberately, so it doesn't
// read as an error/destructive state next to the app's existing
// #dc2626 error text.
export const DEFAULT_ACCENT = '#e8637a';

function hexRgb(h: string): [number, number, number] {
  const c = h.replace('#', '').padEnd(6, '0');
  const n = parseInt(c, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: number[], b: number[], t: number): number[] {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

function rgbHex(r: number[]): string {
  return '#' + r.map((v) => v.toString(16).padStart(2, '0')).join('');
}

const LIGHT: Record<string, string> = {
  '--app-bg': '#f0f0f0',
  '--panel': '#ebebeb',
  '--surface': '#ffffff',
  '--surface2': '#f8f8f8',
  '--border': 'rgba(0,0,0,0.08)',
  '--border2': 'rgba(0,0,0,0.13)',
  '--text': '#111111',
  '--text2': '#555555',
  '--text3': '#999999',
  '--overlay': 'rgba(0,0,0,0.38)',
};

export function applyTheme(el: HTMLElement, accent: string, dark: boolean) {
  void dark; // light-only for MVP
  for (const [k, v] of Object.entries(LIGHT)) {
    el.style.setProperty(k, v);
  }
  const acc = hexRgb(accent);
  el.style.setProperty('--acc', accent);
  el.style.setProperty('--acc-light', rgbHex(mix([255, 255, 255], acc, 0.13)));
  el.style.setProperty('--acc-text', '#ffffff');
  el.style.setProperty('--acc-hover', rgbHex(mix([0, 0, 0], acc, 0.84)));
  el.style.setProperty('--acc-muted', `rgba(${acc.join(',')},0.1)`);
}
