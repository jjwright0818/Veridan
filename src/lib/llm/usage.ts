import { createAdminClient } from '@/lib/db/admin';
import type { TokenUsage } from './chat';

// One row per outbound model call — the verification mechanism for every
// cost-refactor phase's savings claims (Phase 0 onward). Fire-and-forget
// by design: a logging failure must never fail the student-facing
// request it's measuring, so callers don't await this on the critical
// path in a way that would surface an error to the caller — errors are
// swallowed here, not propagated.
export async function logLlmUsage(
  callSite: string,
  provider: 'anthropic' | 'openai',
  model: string,
  sessionId: string | null,
  usage: TokenUsage
): Promise<void> {
  try {
    const db = createAdminClient();
    await db.from('llm_usage').insert({
      call_site: callSite,
      provider,
      model,
      session_id: sessionId,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      cache_read_tokens: usage.cacheReadTokens,
      cache_creation_tokens: usage.cacheCreationTokens,
    });
  } catch {
    // Telemetry is best-effort — never let a logging failure surface as
    // a chat/ingestion failure.
  }
}
