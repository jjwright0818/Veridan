-- Hash-based dedupe (catch accidental re-uploads of byte-identical files)
-- and Mathpix per-line confidence data, surfaced to teachers during
-- review rather than gating upload. See claude/implementation.md.

alter table materials add column file_hash text;
alter table materials add column min_confidence real;
alter table materials add column flagged_line_count integer not null default 0;
-- Full per-line {text, confidence} list, kept temporarily for gate
-- calibration (cross-checking real confidence scores against actual
-- transcription accuracy) — see scripts/export-materials.ts. Once the
-- gate is set from real data, this should shrink to only below-gate
-- lines rather than every line (no future use for the ones that passed).
alter table materials add column line_confidences jsonb;
