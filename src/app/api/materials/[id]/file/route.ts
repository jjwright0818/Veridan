import { NextRequest, NextResponse } from 'next/server';
import { createClient as createIdentityClient } from '@/lib/identity/server';
import { findExistingCode } from '@/lib/identity/admin';
import { createAdminClient as createDbAdmin, getMaterialFileSignedUrl } from '@/lib/db/admin';

// Files bucket is private — this is the only path to a raw file, and it
// checks permission before ever generating a signed URL. Owner: always.
// Student: only if enrolled AND access != 'Hidden'.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user || !user.email) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const { id } = await params;
  const db = createDbAdmin();
  const { data: material, error } = await db
    .from('materials')
    .select('storage_path, access, section_id')
    .eq('id', id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!material) return NextResponse.json({ error: 'Material not found.' }, { status: 404 });

  const { data: section } = await db
    .from('sections')
    .select('class_id')
    .eq('id', material.section_id)
    .maybeSingle();
  if (!section) return NextResponse.json({ error: 'Material not found.' }, { status: 404 });

  const { data: klass } = await db.from('classes').select('owner_id').eq('id', section.class_id).maybeSingle();
  if (!klass) return NextResponse.json({ error: 'Material not found.' }, { status: 404 });

  const isOwner = klass.owner_id === user.id;
  if (!isOwner) {
    if (material.access === 'Hidden') {
      return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });
    }
    const enrolled = await findExistingCode(user.email, section.class_id);
    if (!enrolled) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });
  }

  const signedUrl = await getMaterialFileSignedUrl(material.storage_path);
  return NextResponse.redirect(signedUrl);
}
