import { createAdminClient } from '@/lib/db/admin';

// Per-IP daily OUTPUT-token budget backstop (Step 3.17) — checked/
// incremented in /api/chat/route.ts before any model or embedding call.
// Deliberately DB-backed, not an in-memory counter: Vercel serverless
// functions don't share process memory across invocations, so an
// in-process limiter would silently do nothing once deployed. A shared
// school-network IP (NAT) means this is a backstop against a single bad
// actor, not a precise per-student budget — set generously on purpose.
// Unset ⇒ a generous hardcoded fallback, not fail-closed: a missing
// rate-limit config shouldn't take down chat entirely the way a missing
// signup key correctly blocks all signups.
//
// Tracks output tokens specifically, not input+output combined — output
// is priced several times higher per token than input on both providers,
// so it's the more direct spend signal.
const DEFAULT_MAX_OUTPUT_TOKENS_PER_IP_PER_DAY = 500_000;

function maxOutputTokensPerDay(): number {
  const configured = Number(process.env.MAX_TOKENS_PER_IP_PER_DAY);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_MAX_OUTPUT_TOKENS_PER_IP_PER_DAY;
}

// Vercel sets this on every request; NextRequest.ip isn't reliable on
// Next 15. No header at all (local dev, most likely) ⇒ null, meaning
// "don't enforce" rather than "block everything."
export function extractClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return first || null;
}

function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function checkLimit(ip: string | null): Promise<boolean> {
  if (!ip) return true;
  const db = createAdminClient();
  const { data, error } = await db
    .from('rate_limit_usage')
    .select('output_token_count')
    .eq('ip_address', ip)
    .eq('window_start', todayUTC())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.output_token_count ?? 0) < maxOutputTokensPerDay();
}

// Increments with the ACTUAL output-token usage a provider call
// returned, not a request-count proxy — a real budget signal, not just a
// rate limit. Callers pass only outputTokens, not input+output.
export async function recordUsage(ip: string | null, outputTokens: number, _retried = false): Promise<void> {
  if (!ip || outputTokens <= 0) return;
  const db = createAdminClient();
  const window = todayUTC();

  const { data: existing, error: selectError } = await db
    .from('rate_limit_usage')
    .select('id, output_token_count')
    .eq('ip_address', ip)
    .eq('window_start', window)
    .maybeSingle();
  if (selectError) throw new Error(selectError.message);

  if (existing) {
    const { error } = await db
      .from('rate_limit_usage')
      .update({ output_token_count: (existing.output_token_count as number) + outputTokens })
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await db
    .from('rate_limit_usage')
    .insert({ ip_address: ip, window_start: window, output_token_count: outputTokens });
  if (error) {
    // Another request from the same IP raced this one for the first
    // insert of the day — retry once, which now hits the update path
    // above against the row the other request just created.
    if (error.code === '23505' && !_retried) return recordUsage(ip, outputTokens, true);
    throw new Error(error.message);
  }
}

// Class-wide daily cap on NEW walkthrough generation — a separate axis
// from checkLimit/recordUsage above, not a duplicate. Solving a new
// problem (the one-time Sonnet/Terra precompute call) is a shared,
// class-wide cost that benefits every student who ever asks about that
// problem afterward, not a personal cost of whichever student happened
// to ask first — charging it against that one student's per-IP output
// budget would be unfair. This caps how many *new* problems get solved
// per class per day, independent of who asks. Cache hits never call
// this at all — src/lib/chat/walkthrough.ts's getOrCreateWalkthrough
// only checks/records on an actual cache miss.
const DEFAULT_MAX_WALKTHROUGH_GENERATIONS_PER_CLASS_PER_DAY = 30;

function maxGenerationsPerDay(): number {
  const configured = Number(process.env.MAX_WALKTHROUGH_GENERATIONS_PER_CLASS_PER_DAY);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_MAX_WALKTHROUGH_GENERATIONS_PER_CLASS_PER_DAY;
}

export async function checkGenerationLimit(classId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data, error } = await db
    .from('walkthrough_generation_usage')
    .select('generation_count')
    .eq('class_id', classId)
    .eq('window_start', todayUTC())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.generation_count ?? 0) < maxGenerationsPerDay();
}

// A class hitting this cap is not the student's fault and shouldn't
// block their turn — the caller (getOrCreateWalkthrough) falls through
// to ordinary chat instead of denying anything when checkGenerationLimit
// returns false.
export async function recordGeneration(classId: string, _retried = false): Promise<void> {
  const db = createAdminClient();
  const window = todayUTC();

  const { data: existing, error: selectError } = await db
    .from('walkthrough_generation_usage')
    .select('id, generation_count')
    .eq('class_id', classId)
    .eq('window_start', window)
    .maybeSingle();
  if (selectError) throw new Error(selectError.message);

  if (existing) {
    const { error } = await db
      .from('walkthrough_generation_usage')
      .update({ generation_count: (existing.generation_count as number) + 1 })
      .eq('id', existing.id);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await db
    .from('walkthrough_generation_usage')
    .insert({ class_id: classId, window_start: window, generation_count: 1 });
  if (error) {
    // Same concurrent-first-generation-of-the-day race as recordUsage —
    // retry once against the row the other request just created.
    if (error.code === '23505' && !_retried) return recordGeneration(classId, true);
    throw new Error(error.message);
  }
}
