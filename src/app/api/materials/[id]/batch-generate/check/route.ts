import { NextRequest, NextResponse } from 'next/server';
import { requireTeacherForMaterial } from '@/lib/ingest/auth';
import { createAdminClient } from '@/lib/db/admin';
import { processBatchJob } from '@/lib/chat/walkthrough';

// Manual check — no cron/webhook exists yet (deliberately deferred, see
// the earlier discussion on polling mechanism). Teacher clicks this
// later to see if the most recently submitted job for this material has
// finished; if so, writes results into problem_walkthroughs and reports
// what landed vs. what failed.
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireTeacherForMaterial(id);
  if (!auth) return NextResponse.json({ error: 'Not authorized.' }, { status: 403 });

  const db = createAdminClient();
  const { data: job, error } = await db
    .from('material_batch_jobs')
    .select('id')
    .eq('material_id', id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!job) return NextResponse.json({ error: 'No batch job has been submitted for this material yet.' }, { status: 404 });

  const result = await processBatchJob(auth.classId, job.id as string);
  return NextResponse.json(result);
}
