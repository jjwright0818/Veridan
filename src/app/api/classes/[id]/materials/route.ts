import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForClass } from '@/lib/ingest/auth';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { toClientMaterial, toClientSection, type SectionRow } from '@/lib/ingest/map';
import type { MaterialRow } from '@/lib/ingest/pipeline';

// Teacher-only for now — this is the Assignments tab's data source.
// A student-facing materials view (access-filtered) would be a
// separate, later endpoint, not this one.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireTeacherForClass(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const db = createDbAdmin();
  const { data: sections, error: sectionsError } = await db
    .from('sections')
    .select('*')
    .eq('class_id', classId)
    .order('position', { ascending: true });
  if (sectionsError) return NextResponse.json({ error: sectionsError.message }, { status: 500 });

  const sectionIds = (sections ?? []).map((s) => s.id);
  let materials: MaterialRow[] = [];
  if (sectionIds.length > 0) {
    const { data, error } = await db
      .from('materials')
      .select('*')
      .in('section_id', sectionIds)
      .order('position', { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    materials = data ?? [];
  }

  const bySection = new Map<string, MaterialRow[]>();
  for (const m of materials) {
    const list = bySection.get(m.section_id) ?? [];
    list.push(m);
    bySection.set(m.section_id, list);
  }

  const result = (sections ?? []).map((s: SectionRow) =>
    toClientSection(
      s,
      (bySection.get(s.id) ?? []).map(toClientMaterial)
    )
  );

  return NextResponse.json({ sections: result });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: classId } = await params;
  const auth = await requireTeacherForClass(classId);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) return NextResponse.json({ error: 'Section title is required.' }, { status: 400 });

  const db = createDbAdmin();
  const { count } = await db
    .from('sections')
    .select('id', { count: 'exact', head: true })
    .eq('class_id', classId);

  const { data, error } = await db
    .from('sections')
    .insert({ class_id: classId, title, position: count ?? 0 })
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(toClientSection(data as SectionRow, []));
}
