// Single source of truth for the engagement dashboard's color language
// (dashboard readability pass, item 1). Before this file existed, the
// donut/bar colored by TOPIC identity while the heatmap/roster colored
// by SEVERITY — same topic could read as two different colors depending
// on which widget you looked at. Fix: severity drives color everywhere
// a struggle is shown (donut slices, heatmap cells, roster status dots,
// drawer badges); topic is now a plain text label everywhere, never a
// color-coder. Every one of those surfaces imports from here instead of
// keeping its own local copy, so the mapping can't drift apart again.
//
// Values are the exact ones already in use before this pass (severity
// trio + on-track green) — kept unchanged rather than reinvented, per
// the explicit direction that led to this file's creation.
export const SEVERITY_COLOR: Record<'severe' | 'moderate' | 'mild', string> = {
  severe: '#d03b3b',
  moderate: '#eda100',
  mild: '#898781',
};
export const SEVERITY_LABEL: Record<'severe' | 'moderate' | 'mild', string> = {
  severe: 'Severe',
  moderate: 'Moderate',
  mild: 'Mild',
};
export const SEVERITY_RANK: Record<'severe' | 'moderate' | 'mild', number> = { severe: 3, moderate: 2, mild: 1 };

// "On track" is a state, not a topic identity — reuses the app's
// existing "good" green (same hex the roster already used for it).
export const ONTRACK_COLOR = '#0ca30c';

// "Inactive" is absence of signal, not a topic — needs its own swatch
// distinct from "mild" severity's warm gray (#898781) so the two
// grayish states never blur into each other in the donut/legend. Picked
// a cooler, lighter gray (validated via the dataviz palette checker:
// ΔE ~15 vs mild under both deutan and normal vision, the passing
// threshold) rather than reusing mild's hex as the old code did.
export const INACTIVE_COLOR = '#b0b6c0';

// Trend is a SEPARATE axis from severity (direction of change, not how
// bad) and must never be confused with a severity indicator. Two-tone
// (tinted background + colored text) rather than severity's solid-fill
// style, so the two axes are visually distinguishable even before
// reading the label. "New" is calm/informational (new alone isn't bad —
// severity already conveys how bad); "Persisting" reuses the app's
// existing warning amber (AssignmentsTab's unreviewed-file banner:
// #b45309 on a matching light tint) rather than severity's moderate
// amber (#eda100), so a Persisting trend badge is never the same color
// as a Moderate severity dot; "Improving" reuses the on-track green.
export const TREND_COLOR: Record<'new' | 'persisting' | 'improving', { text: string; bg: string }> = {
  new: { text: '#2f6fb3', bg: 'rgba(47,111,179,0.12)' },
  persisting: { text: '#b45309', bg: 'rgba(180,83,9,0.12)' },
  improving: { text: '#0ca30c', bg: 'rgba(12,163,12,0.12)' },
};
export const TREND_LABEL: Record<'new' | 'persisting' | 'improving', string> = {
  new: 'New',
  persisting: 'Persisting',
  improving: 'Improving',
};
