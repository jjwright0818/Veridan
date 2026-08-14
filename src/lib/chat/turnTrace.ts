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
  // 'distress_flag' — a confirmed real-time safety flag (Tier A keyword
  // match, or Tier B 'clear'/standalone-confirmed) replaced this turn's
  // reply with the crisis redirect (src/lib/chat/distress.ts). An
  // ambiguous signal that the standalone call cleared is NOT its own
  // branch here — that turn's reply proceeded normally, so it's traced
  // under whichever branch it would have been anyway; the cleared outcome
  // itself is recorded in distress_flags, not chat_turn_trace.
  branch: 'ordinary_chat' | 'walkthrough_delivery' | 'problem_not_found' | 'off_topic' | 'distress_flag';
  toolCalls: ToolCallRecord[];
  stepBefore: number | null;
  stepAfter: number | null;
  onTopic: boolean | null;
  needsEscalation: boolean;
  problemComplete: boolean;
  // Bugfix follow-up — true if openai.ts's runToolLoop ever flagged this
  // turn's reply/title for the repairStrayEscapes/hasDangerousControlChars
  // corruption class (rag/prompt.ts's comment has the full incident
  // history). Best-effort production signal only, so incidence can
  // actually be monitored over time — never gates anything, and the
  // reply shipped to the student is always already clean by the time
  // this is true.
  corruptionDetected: boolean;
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
      corruption_detected: trace.corruptionDetected,
    });
  } catch {
    // best-effort
  }
}
