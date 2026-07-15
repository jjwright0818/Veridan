import { NextRequest, NextResponse } from 'next/server';
import { requireClassAccess } from '@/lib/rag/auth';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

// Student-facing materials listing — the attach-material picker in the
// chat composer needs real section/material names, not the full
// teacher-only shape (no confidence data, no review state). Hidden-access
// materials are excluded outright, not just hidden client-side — they
// never appear in the response at all.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireClassAccess(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const db = createDbAdmin();
  const { data: sections, error: sectionsError } = await db
    .from('sections')
    .select('id, title, taught_date')
    .eq('class_id', classId)
    .order('position', { ascending: true });
  if (sectionsError) return NextResponse.json({ error: sectionsError.message }, { status: 500 });

  const sectionIds = (sections ?? []).map((s) => s.id);
  let materials: { id: string; name: string; type: string; section_id: string }[] = [];
  if (sectionIds.length > 0) {
    const { data, error } = await db
      .from('materials')
      .select('id, name, type, section_id')
      .in('section_id', sectionIds)
      .neq('access', 'Hidden')
      .order('position', { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    materials = data ?? [];
  }

  const bySection = new Map<string, { id: string; name: string; type: string }[]>();
  for (const m of materials) {
    const list = bySection.get(m.section_id) ?? [];
    list.push({ id: m.id, name: m.name, type: m.type });
    bySection.set(m.section_id, list);
  }

  const result = (sections ?? [])
    .map((s) => ({ id: s.id, title: s.title, taughtDate: s.taught_date, materials: bySection.get(s.id) ?? [] }))
    .filter((s) => s.materials.length > 0);

  return NextResponse.json({ sections: result });
}
