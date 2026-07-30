import { createAdminClient } from '@/lib/db/admin';
import type { ToolCallRecord } from '@/lib/llm/chat';

// Debug-only trace for the Phase 2 router merge — see
// supabase/migrations/0011_chat_turn_trace.sql for why this exists
// alongside llm_usage (cost telemetry only, no behavioral trace).
// toolCalls reuses chat.ts's ToolCallRecord (name/args/summary) directly
// rather than a near-duplicate shape — it's already exactly what a
// per-turn trace needs.
export interface TurnTrace {
  sessionId: string;
  branch: 'ordinary_chat' | 'walkthrough_delivery' | 'problem_not_found' | 'off_topic';
  toolCalls: ToolCallRecord[];
  stepBefore: number | null;
  stepAfter: number | null;
  onTopic: boolean | null;
  needsEscalation: boolean;
  problemComplete: boolean;
}

// Fire-and-forget, same posture as logLlmUsage — a tracing failure must
// never fail the student-facing request it's observing.
export async function logTurnTrace(trace: TurnTrace): Promise<void> {
  try {
    const db = createAdminClient();
    await db.from('chat_turn_trace').insert({
      session_id: trace.sessionId,
      branch: trace.branch,
      tool_calls: trace.toolCalls,
      step_before: trace.stepBefore,
      step_after: trace.stepAfter,
      on_topic: trace.onTopic,
      needs_escalation: trace.needsEscalation,
      problem_complete: trace.problemComplete,
    });
  } catch {
    // best-effort
  }
}
