import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForClass } from '@/lib/ingest/auth';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { embedMaterial } from '@/lib/ingest/pipeline';

// Bulk-approves every unreviewed material across the whole class in one
// click — the "teacher uploaded mid-class and wants it live now" path.
// Sequential, synchronous (no job queue) — fine at demo scale.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireTeacherForClass(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const db = createDbAdmin();
  const { data: sections, error: sectionsError } = await db
    .from('sections')
    .select('id')
    .eq('class_id', classId);
  if (sectionsError) return NextResponse.json({ error: sectionsError.message }, { status: 500 });

  const sectionIds = (sections ?? []).map((s) => s.id);
  if (sectionIds.length === 0) return NextResponse.json({ approved: 0 });

  const { data: pending, error: pendingError } = await db
    .from('materials')
    .select('id')
    .in('section_id', sectionIds)
    .is('reviewed_at', null);
  if (pendingError) return NextResponse.json({ error: pendingError.message }, { status: 500 });

  const ids = (pending ?? []).map((m) => m.id);
  if (ids.length === 0) return NextResponse.json({ approved: 0 });

  const { error: updateError } = await db
    .from('materials')
    .update({ reviewed_at: new Date().toISOString() })
    .in('id', ids);
  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 });

  for (const materialId of ids) {
    await embedMaterial(materialId).catch(() => {
      // Individual embed failures don't block the rest of the batch —
      // status = 'failed' on that material is enough of a signal.
    });
  }

  return NextResponse.json({ approved: ids.length });
}
