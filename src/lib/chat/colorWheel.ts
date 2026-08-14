// Pure color math for the drawing canvas's color wheel (ColorWheel.tsx):
// HSV<->RGB conversion and the click/drag-to-color mapping. Dependency-
// free (no DOM/canvas) so it's directly unit-testable — same convention
// as writingCanvas.ts/formulaKeyboard.ts.

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

// h in [0, 360), s/v in [0, 1].
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const c = v * s;
  const hh = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 1) [r, g, b] = [c, x, 0];
  else if (hh < 2) [r, g, b] = [x, c, 0];
  else if (hh < 3) [r, g, b] = [0, c, x];
  else if (hh < 4) [r, g, b] = [0, x, c];
  else if (hh < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = v - c;
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// The wheel itself: hue sweeps around the angle, saturation increases
// from center (white) to edge (fully saturated), value fixed at 1 —
// exactly the classic HSV color-wheel layout, and the same math the
// canvas rendering (ColorWheel.tsx) paints via a conic + radial
// gradient, so the visual and the click math always agree.
export function colorAtOffset(dx: number, dy: number, radius: number): string | null {
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (radius <= 0 || distance > radius) return null;
  let angle = Math.atan2(dy, dx) * (180 / Math.PI);
  if (angle < 0) angle += 360;
  const saturation = Math.min(1, distance / radius);
  return rgbToHex(hsvToRgb(angle, saturation, 1));
}
