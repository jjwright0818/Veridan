'use client';

import { useState } from 'react';

export interface DonutSlice {
  label: string;
  count: number;
  color: string;
}

// Ring geometry (visual diameter) is deliberately decoupled from the SVG
// canvas size below — the outside % labels sit at RADIUS + STROKE/2 + 18
// from center, which is further out than the ring's own edge, so a
// canvas sized to just the ring clips any label near due-left/right (a
// real bug: the previous canvas was exactly ring-sized, silently
// clipping/cutting off labels for slices whose midpoint landed near 0°
// or 180° — only labels near the top survived). CANVAS_SIZE gives the
// labels room; the ring itself stays the same visual size.
const SIZE = 232;
const STROKE = 36;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const LABEL_OFFSET = 18;
const LABEL_RADIUS = RADIUS + STROKE / 2 + LABEL_OFFSET;
// Half of a bold "100%" at this font size, plus a little breathing room
// — the canvas needs to reach at least LABEL_RADIUS + this much in every
// direction for a label centered there to never clip.
const LABEL_HALF_WIDTH = 30;
const CANVAS_SIZE = Math.ceil((LABEL_RADIUS + LABEL_HALF_WIDTH) * 2);
const CENTER = CANVAS_SIZE / 2;
const GAP_PX = 3; // surface-color gap between adjacent slices (dataviz skill: 2px spacer, rounded up for a hairline-thin ring)
const MIN_LABEL_FRACTION = 0.05; // skip an outside % label for slivers too thin to hold one without colliding

// Real donut (hollow center) built from stroke-dasharray arcs on
// concentric <circle> elements, not filled pie wedges — no chart
// library in this app, and a handful of slices doesn't need one.
// Percent labels sit outside the ring (reference layout the user
// shared: concentric ring, % labels outside, legend alongside), a
// legend is always rendered below (2+ series here) so identity never
// depends on color alone, and a hover tooltip gives the exact count.
//
// Display-only — not a filter control. An earlier pass made slices
// click-to-filter by severity, but that was removed again: the roster's
// own severity facet chips already do this, and having the chart itself
// be clickable wasn't adding anything beyond a second, less-discoverable
// way to do the same thing.
export default function StruggleDonutChart({ slices }: { slices: DonutSlice[] }) {
  const total = slices.reduce((sum, s) => sum + s.count, 0);
  const [hovered, setHovered] = useState<number | null>(null);

  if (total === 0) {
    return <div style={{ color: '#bbb', fontSize: 14, padding: '32px 0' }}>No roster data yet.</div>;
  }

  let cumulative = 0;
  const arcs = slices.map((s, i) => {
    const frac = s.count / total;
    const dash = Math.max(frac * CIRCUMFERENCE - GAP_PX, 0);
    const offset = -(cumulative / total) * CIRCUMFERENCE;
    const midFrac = cumulative / total + frac / 2;
    cumulative += s.count;
    const angleDeg = midFrac * 360 - 90;
    const angleRad = (angleDeg * Math.PI) / 180;
    const labelX = CENTER + LABEL_RADIUS * Math.cos(angleRad);
    const labelY = CENTER + LABEL_RADIUS * Math.sin(angleRad);
    return { ...s, frac, dash, offset, labelX, labelY, index: i };
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
      <div style={{ position: 'relative', width: CANVAS_SIZE, height: CANVAS_SIZE }}>
        <svg width={CANVAS_SIZE} height={CANVAS_SIZE} viewBox={`0 0 ${CANVAS_SIZE} ${CANVAS_SIZE}`}>
          <circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke="#f0efec" strokeWidth={STROKE} />
          <g>
            {arcs.map((a) => (
              <circle
                key={a.label}
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                fill="none"
                stroke={a.color}
                strokeWidth={hovered === a.index ? STROKE + 4 : STROKE}
                strokeDasharray={`${a.dash} ${CIRCUMFERENCE - a.dash}`}
                strokeDashoffset={a.offset}
                transform={`rotate(-90 ${CENTER} ${CENTER})`}
                style={{ transition: 'stroke-width 0.12s', cursor: 'default' }}
                onMouseEnter={() => setHovered(a.index)}
                onMouseLeave={() => setHovered(null)}
              >
                <title>{`${a.label}: ${a.count} student${a.count === 1 ? '' : 's'} (${Math.round(a.frac * 100)}%)`}</title>
              </circle>
            ))}
          </g>
          {arcs
            .filter((a) => a.frac >= MIN_LABEL_FRACTION)
            .map((a) => (
              <text
                key={`label-${a.label}`}
                x={a.labelX}
                y={a.labelY}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={12.5}
                fontWeight={700}
                fill="#555"
              >
                {Math.round(a.frac * 100)}%
              </text>
            ))}
        </svg>
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 26, fontWeight: 700, color: '#111' }}>{total}</div>
          <div style={{ fontSize: 11.5, color: '#999' }}>student{total === 1 ? '' : 's'}</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px 16px', maxWidth: 360 }}>
        {slices.map((s, i) => (
          <div
            key={s.label}
            onMouseEnter={() => setHovered(i)}
            onMouseLeave={() => setHovered(null)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#444', cursor: 'default' }}
          >
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
            {s.label} <span style={{ color: '#aaa' }}>({s.count})</span>
          </div>
        ))}
      </div>
    </div>
  );
}
