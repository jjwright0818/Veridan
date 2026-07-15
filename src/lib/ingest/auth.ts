import { createClient as createIdentityClient } from '@/lib/identity/server';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';

// Shared by the materials/sections API routes — verifies the caller is
// authenticated and owns the given class. Returns null on either
// failure so callers can respond 401/403 without duplicating the two
// checks in every route.
export async function requireTeacherForClass(
  classId: string
): Promise<{ userId: string } | null> {
  const supabase = await createIdentityClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;

  const db = createDbAdmin();
  const { data: klass } = await db.from('classes').select('owner_id').eq('id', classId).maybeSingle();
  if (!klass || klass.owner_id !== user.id) return null;

  return { userId: user.id };
}

// Verifies the caller owns the class that a given section belongs to.
export async function requireTeacherForSection(
  sectionId: string
): Promise<{ userId: string; classId: string } | null> {
  const db = createDbAdmin();
  const { data: section } = await db
    .from('sections')
    .select('class_id')
    .eq('id', sectionId)
    .maybeSingle();
  if (!section) return null;

  const result = await requireTeacherForClass(section.class_id);
  return result ? { ...result, classId: section.class_id } : null;
}

// Verifies the caller owns the class that a given material belongs to.
export async function requireTeacherForMaterial(
  materialId: string
): Promise<{ userId: string; classId: string; sectionId: string } | null> {
  const db = createDbAdmin();
  const { data: material } = await db
    .from('materials')
    .select('section_id')
    .eq('id', materialId)
    .maybeSingle();
  if (!material) return null;

  const result = await requireTeacherForSection(material.section_id);
  return result ? { userId: result.userId, classId: result.classId, sectionId: material.section_id } : null;
}
