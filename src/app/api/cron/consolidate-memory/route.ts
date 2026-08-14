import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { createAdminClient } from '@/lib/db/admin';
import { submitMemoryConsolidationBatch, processMemoryConsolidationJob } from '@/lib/chat/memory';

// Vercel Cron trigger for nightly student-memory consolidation
// (vercel.json — "0 9 * * *"). First cron route in this repo (no
// vercel.json, no other /api/cron/* route, no pg_cron usage existed
// before this).
//
// Fails CLOSED on a missing or wrong secret — same pattern as
// verify-signup-key/route.ts's isValidAccessKey, deliberately NOT
// rateLimit.ts's fail-open backstop (that posture is fine for a rate
// limit whose absence just means "don't enforce a budget cap," but
// wrong here: a missing CRON_SECRET must never leave a route that can
// trigger a real, billed OpenAI batch submission callable by anyone).
function isValidCronSecret(authHeader: string | null): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const provided = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// OpenAI batch statuses (see openai.ts's BatchStatus) that will never
// change again on their own — anything else (validating, in_progress,
// finalizing, cancelling) is still worth polling on a future run.
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'expired', 'cancelled']);

function yesterdayUTC(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
}

// Two steps per invocation, same as this app's other batch job runners:
// (1) advance whatever job is still in flight, (2) submit yesterday's
// batch if it hasn't been submitted yet. Both are safe to run on every
// single cron tick regardless of where the previous tick left off —
// processMemoryConsolidationJob no-ops on an already-completed job, and
// submitMemoryConsolidationBatch's memory_batch_jobs.batch_date unique
// constraint (caught as 23505, not an error) no-ops on an already-
// submitted date.
export async function GET(request: NextRequest) {
  if (!isValidCronSecret(request.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const db = createAdminClient();

  const { data: jobs, error: jobsError } = await db
    .from('memory_batch_jobs')
    .select('id, status')
    .order('created_at', { ascending: true });
  if (jobsError) throw new Error(jobsError.message);
  const pending = (jobs ?? []).find((j) => !TERMINAL_STATUSES.has(j.status as string));

  const processed = pending ? { jobId: pending.id, ...(await processMemoryConsolidationJob(pending.id as string)) } : null;

  const batchDate = yesterdayUTC();
  const batchDateStr = batchDate.toISOString().slice(0, 10);
  const { data: existingJob, error: existingError } = await db
    .from('memory_batch_jobs')
    .select('id')
    .eq('batch_date', batchDateStr)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);

  const submitted = existingJob ? null : await submitMemoryConsolidationBatch(batchDate);

  return NextResponse.json({ processed, submitted, batchDate: batchDateStr });
}
