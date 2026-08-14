import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForMaterial } from '@/lib/ingest/auth';
import { createAdminClient as createDbAdmin } from '@/lib/db/admin';
import { markProblemsReviewed } from '@/lib/chat/walkthrough';
import { toClientMaterial } from '@/lib/ingest/map';
import type { MaterialRow } from '@/lib/ingest/pipeline';

// Confirms the detected topics/problem_numbers (0013) as accurate,
// setting materials.problems_reviewed_at — the gate getOrCreateWalkthrough
// checks before ever opening a walkthrough for this material (0014).
// Separate from /approve's reviewed_at (OCR/classification review) —
// a material can be approved and embedded for ordinary chat while its
// problem list still hasn't been confirmed for walkthrough/batch use.
// Optional body lets the teacher edit either list before confirming,
// same "quick-approve as-is, or edit first" shape as /approve.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const topics = Array.isArray(body.topics) ? body.topics.filter((t: unknown): t is string => typeof t === 'string') : undefined;
  const problemNumbers = Array.isArray(body.problemNumbers)
    ? body.problemNumbers.filter((n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)).sort((a: number, b: number) => a - b)
    : undefined;

  const db = createDbAdmin();
  if (topics || problemNumbers) {
    const update: Record<string, unknown> = {};
    if (topics) update.topics = topics.length > 0 ? topics : null;
    if (problemNumbers) update.problem_numbers = problemNumbers.length > 0 ? problemNumbers : null;
    const { error } = await db.from('materials').update(update).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await markProblemsReviewed(id);

  const { data: fresh, error: fetchError } = await db.from('materials').select('*').eq('id', id).single();
  if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });

  return NextResponse.json(toClientMaterial(fresh as MaterialRow));
}
