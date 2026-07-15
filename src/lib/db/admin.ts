import { randomUUID } from 'crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

// Service-role access to the main app project. Server-only. All
// classes/enrollments reads and writes go through here — the browser
// never queries these tables directly, so RLS has no policies to bypass
// in the first place. Authorization is enforced in the API route
// handlers under src/app/api/classes/.
export function createAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

const MATERIALS_BUCKET = 'materials';

// Raw material files. Private bucket — never served directly, only via a
// signed URL from a route that's already checked the caller's permission
// (see /api/materials/[id]/file).
export async function uploadMaterialFile(
  classId: string,
  filename: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  const path = `${classId}/${randomUUID()}-${filename}`;
  const admin = createAdminClient();
  const { error } = await admin.storage
    .from(MATERIALS_BUCKET)
    .upload(path, buffer, { contentType: mimeType });
  if (error) throw new Error(error.message);
  return path;
}

export async function getMaterialFileSignedUrl(storagePath: string, expiresIn = 60): Promise<string> {
  const admin = createAdminClient();
  const { data, error } = await admin.storage
    .from(MATERIALS_BUCKET)
    .createSignedUrl(storagePath, expiresIn);
  if (error || !data) throw new Error(error?.message ?? 'Could not sign URL');
  return data.signedUrl;
}

export async function deleteMaterialFile(storagePath: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.storage.from(MATERIALS_BUCKET).remove([storagePath]);
  if (error) throw new Error(error.message);
}
