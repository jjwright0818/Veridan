import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForMaterial } from '@/lib/ingest/auth';
import { createAdminClient as createDbAdmin, deleteMaterialFile } from '@/lib/db/admin';
import { embedMaterial } from '@/lib/ingest/pipeline';
import { toClientMaterial } from '@/lib/ingest/map';
import type { MaterialRow } from '@/lib/ingest/pipeline';

const ACCESS_VALUES = ['Students', 'Bot only', 'Hidden'];

// Editing and saving from the item edit page always marks the material
// reviewed — per the "review gates embedding" design, this is one of
// three paths that can flip reviewed_at (the others: quick-approve and
// bulk approve-all).
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const type = typeof body.type === 'string' ? body.type.trim() : '';
  const access = typeof body.access === 'string' ? body.access : '';
  if (!name || !type || !ACCESS_VALUES.includes(access)) {
    return NextResponse.json({ error: 'Name, type, and a valid access level are required.' }, { status: 400 });
  }

  const db = createDbAdmin();
  const { data: updated, error } = await db
    .from('materials')
    .update({
      name,
      type,
      access,
      due_date: body.dueDate ?? null,
      opens_date: body.opensDate ?? null,
      closes_date: body.closesDate ?? null,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  try {
    await embedMaterial(id);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Saved, but embedding failed.' },
      { status: 500 }
    );
  }

  const { data: fresh } = await db.from('materials').select('*').eq('id', id).single();
  return NextResponse.json(toClientMaterial((fresh ?? updated) as MaterialRow));
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const db = createDbAdmin();
  const { data: material, error: fetchError } = await db
    .from('materials')
    .select('storage_path')
    .eq('id', id)
    .single();
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });

  const { error: deleteError } = await db.from('materials').delete().eq('id', id);
  if (deleteError) return NextResponse.json({ error: deleteError.message }, { status: 500 });

  await deleteMaterialFile(material.storage_path).catch(() => {
    // Row is already gone; a stray storage object isn't worth failing the request over.
  });

  return NextResponse.json({ ok: true });
}
