import { describe, it, expect } from 'vitest';
import { hsvToRgb, rgbToHex, colorAtOffset } from './colorWheel';

// Pure color math for the drawing canvas's color wheel — informally
// verified earlier this session; locking that verification in as a real
// regression test.
describe('hsvToRgb', () => {
  it('maps pure red (h=0, s=1, v=1)', () => {
    expect(hsvToRgb(0, 1, 1)).toEqual({ r: 255, g: 0, b: 0 });
  });

  it('maps pure green (h=120, s=1, v=1)', () => {
    expect(hsvToRgb(120, 1, 1)).toEqual({ r: 0, g: 255, b: 0 });
  });

  it('maps pure blue (h=240, s=1, v=1)', () => {
    expect(hsvToRgb(240, 1, 1)).toEqual({ r: 0, g: 0, b: 255 });
  });

  it('maps s=0 to white regardless of hue', () => {
    expect(hsvToRgb(200, 0, 1)).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('maps v=0 to black regardless of hue/saturation', () => {
    expect(hsvToRgb(50, 1, 0)).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('wraps hue values outside [0, 360) the same as the equivalent in-range hue', () => {
    expect(hsvToRgb(360, 1, 1)).toEqual(hsvToRgb(0, 1, 1));
    expect(hsvToRgb(-120, 1, 1)).toEqual(hsvToRgb(240, 1, 1));
    expect(hsvToRgb(480, 1, 1)).toEqual(hsvToRgb(120, 1, 1));
  });
});

describe('rgbToHex', () => {
  it('formats and zero-pads correctly', () => {
    expect(rgbToHex({ r: 255, g: 0, b: 0 })).toBe('#ff0000');
    expect(rgbToHex({ r: 0, g: 0, b: 0 })).toBe('#000000');
    expect(rgbToHex({ r: 1, g: 2, b: 3 })).toBe('#010203');
  });

  it('clamps out-of-range values', () => {
    expect(rgbToHex({ r: 300, g: -10, b: 128 })).toBe('#ff0080');
  });
});

describe('colorAtOffset', () => {
  it('returns null outside the wheel radius', () => {
    expect(colorAtOffset(100, 100, 50)).toBeNull();
  });

  it('returns null for a non-positive radius', () => {
    expect(colorAtOffset(0, 0, 0)).toBeNull();
  });

  it('returns white at dead center (distance 0 -> saturation 0)', () => {
    expect(colorAtOffset(0, 0, 50)).toBe('#ffffff');
  });

  it('returns a fully saturated color exactly at the edge', () => {
    // dx = radius, dy = 0 -> angle 0 (red), distance == radius -> saturation 1
    expect(colorAtOffset(50, 0, 50)).toBe(rgbToHex(hsvToRgb(0, 1, 1)));
  });

  it('matches the wheel math for an arbitrary interior point', () => {
    const dx = 30;
    const dy = 40;
    const radius = 100;
    const result = colorAtOffset(dx, dy, radius);
    const distance = Math.sqrt(dx * dx + dy * dy);
    let angle = Math.atan2(dy, dx) * (180 / Math.PI);
    if (angle < 0) angle += 360;
    const expected = rgbToHex(hsvToRgb(angle, distance / radius, 1));
    expect(result).toBe(expected);
  });
});
