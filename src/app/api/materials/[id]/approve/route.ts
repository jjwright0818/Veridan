import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForMaterial } from '@/lib/ingest/auth';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { embedMaterial } from '@/lib/ingest/pipeline';
import { toClientMaterial } from '@/lib/ingest/map';
import type { MaterialRow } from '@/lib/ingest/pipeline';

// Quick-approve from the compact Assignments row — confirms the AI's
// estimates as-is (no field edits) and triggers embedding.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const db = createDbAdmin();
  const { error } = await db
    .from('materials')
    .update({ reviewed_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  try {
    await embedMaterial(id);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Approved, but embedding failed.' },
      { status: 500 }
    );
  }

  const { data: fresh, error: fetchError } = await db.from('materials').select('*').eq('id', id).single();
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });

  return NextResponse.json(toClientMaterial(fresh as MaterialRow));
}
