import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForMaterial } from '@/lib/ingest/auth';
import { submitBatchGeneration } from '@/lib/chat/walkthrough';

// Teacher-triggered — submits one OpenAI Batch job covering every
// not-yet-cached problem in this material's problem_numbers. Requires
// the problems-review gate (0014) to already be confirmed; returns 409
// rather than silently generating against an unreviewed list.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const result = await submitBatchGeneration(auth.classId, id);
  if (!result) {
    return NextResponse.json(
      { error: 'This material’s problem list hasn’t been reviewed yet — confirm it first.' },
      { status: 409 }
    );
  }
  if (result.problemNumbers.length === 0) {
    return NextResponse.json({ message: 'Nothing to generate — every problem is already cached.', batchId: null });
  }
  return NextResponse.json({ batchId: result.batchId, problemNumbers: result.problemNumbers });
}
