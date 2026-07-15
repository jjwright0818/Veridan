import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForMaterial } from '@/lib/ingest/auth';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import type { LineConfidence } from '@/lib/ingest/mathpix';
import { toClientMaterial } from '@/lib/ingest/map';
import type { MaterialRow } from '@/lib/ingest/pipeline';

// Teacher has looked at one specific flagged line and either approved it
// as-is, or replaced it with their own description (rewrite — plain
// English describing the concept/formula is fine, this is a
// replacement, not a precision edit of the OCR text). Either way the
// entry is removed from line_confidences rather than just hidden
// client-side, consistent with line_confidences being temporary
// calibration data with no ongoing purpose once a line's been dealt with
// (see claude/implementation.md).
//
// A rewrite is appended to content rather than spliced in at the
// original line's position — Mathpix's line text doesn't always match a
// substring of the saved markdown exactly (formatting differences), so
// in-place replacement would sometimes silently fail to find its target.
// Appending can't fail that way.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const body = await request.json();
  const index = body.index;
  const rewrite = typeof body.rewrite === 'string' && body.rewrite.trim() ? body.rewrite.trim() : null;
  if (typeof index !== 'number') {
    return NextResponse.json({ error: 'index is required.' }, { status: 400 });
  }

  const db = createDbAdmin();
  const { data: material, error: fetchError } = await db
    .from('materials')
    .select('line_confidences, content')
    .eq('id', id)
    .single();
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });

  const lines = (material.line_confidences ?? []) as LineConfidence[];
  if (index < 0 || index >= lines.length) {
    return NextResponse.json({ error: 'That line no longer exists.' }, { status: 400 });
  }

  // line_confidences only ever holds already-flagged lines (both gate
  // stages are applied before it's ever stored) — everything remaining
  // after removing this one entry is still flagged, by construction.
  // min_confidence is a whole-document quality signal computed once at
  // ingestion; it doesn't get recomputed when one flagged line clears.
  const remaining = lines.filter((_, i) => i !== index);

  const update: { line_confidences: LineConfidence[] | null; flagged_line_count: number; content?: string } = {
    line_confidences: remaining.length > 0 ? remaining : null,
    flagged_line_count: remaining.length,
  };
  if (rewrite) {
    const original = lines[index].text;
    update.content = `${material.content ?? ''}\n\n--- Teacher clarification (replacing: "${original}") ---\n\n${rewrite}`;
  }

  const { data: updated, error: updateError } = await db
    .from('materials')
    .update(update)
    .eq('id', id)
    .select('*')
    .single();
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

  return NextResponse.json(toClientMaterial(updated as MaterialRow));
}
