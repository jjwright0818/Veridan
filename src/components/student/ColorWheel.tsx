'use client';

import { useEffect, useRef } from 'react';
import { colorAtOffset } from '@/lib/chat/colorWheel';

// A genuine circular color wheel — click or drag anywhere on it to pick
// a color directly. Deliberately NOT the native <input type="color">:
// that opens the OS/browser's own picker dialog (RGB sliders, hex
// field, swatches) on click, which is exactly the "no RGB or any
// values" surface this replaces. This is just the wheel, nothing else.
//
// Rendered as a conic (hue) + radial (white-to-transparent, desaturating
// toward the center) gradient composited with the canvas's default
// 'source-over' blending — this is the same HSV-wheel math
// colorAtOffset (colorWheel.ts) computes for a click, so the visible
// wheel and the picked color always agree.

interface ColorWheelProps {
  size: number;
  value: string;
  onChange: (hex: string) => void;
}

export default function ColorWheel({ size, value, onChange }: ColorWheelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const radius = size / 2;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(radius, radius, radius, 0, Math.PI * 2);
    ctx.clip();

    // Hue sweep, full saturation/value, all the way around.
    const conic = ctx.createConicGradient(0, radius, radius);
    const hueStops = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'];
    hueStops.forEach((color, i) => conic.addColorStop(i / (hueStops.length - 1), color));
    ctx.fillStyle = conic;
    ctx.fillRect(0, 0, size, size);

    // White fading to transparent from center to edge — blended on top,
    // this desaturates toward the center exactly the way colorAtOffset's
    // saturation-by-distance math expects.
    const radial = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
    radial.addColorStop(0, 'rgba(255,255,255,1)');
    radial.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }, [size]);

  function pick(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const radius = size / 2;
    const dx = e.clientX - rect.left - radius;
    const dy = e.clientY - rect.top - radius;
    const hex = colorAtOffset(dx, dy, radius);
    if (hex) onChange(hex);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    pick(e);
  }
  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (draggingRef.current) pick(e);
  }
  function handlePointerEnd() {
    draggingRef.current = false;
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      role="slider"
      aria-label="Color wheel"
      aria-valuenow={0}
      aria-valuetext={value}
      style={{ display: 'block', cursor: 'crosshair', touchAction: 'none', borderRadius: '50%' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    />
  );
}
